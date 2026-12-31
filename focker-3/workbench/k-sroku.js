// Planning core from https://github.com/pentaoo/k-sroku/tree/8d8efebb9487bfbd0dae2f6b0aedda7c9bf1c047/web
// Local bundle of time.js, schedule.js and extractDeadline from intake.js.
// No application storage, network, Telegram or service worker dependencies.
const KS = (() => {
  // web/time.js
  var fmt = /* @__PURE__ */ new Map();
  function local(zone = Intl.DateTimeFormat().resolvedOptions().timeZone, date = /* @__PURE__ */ new Date()) {
    if (!fmt.has(zone)) {
      fmt.set(
        zone,
        new Intl.DateTimeFormat("sv-SE", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23"
        })
      );
    }
    return fmt.get(zone).format(date).replace(" ", "T");
  }
  var day = (s) => s.slice(0, 10);
  var hm = (s) => s.slice(11, 16);
  var pad = (n) => String(n).padStart(2, "0");
  var minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(-2));
  var clock = (n) => pad(Math.floor(n / 60)) + ":" + pad(n % 60);
  var dateOf = (d) => /* @__PURE__ */ new Date(day(d) + "T12:00:00Z");
  function shift(d, n = 0) {
    const dt = dateOf(d);
    dt.setUTCDate(dt.getUTCDate() + n);
    return dt.toISOString().slice(0, 10);
  }
  var weekDay = (d) => (dateOf(d).getUTCDay() + 6) % 7;
  var validDay = (d) => typeof d === "string" && /^20\d\d-\d\d-\d\d$/.test(d) && !isNaN(+dateOf(d)) && shift(d) === d;
  var validTime = (t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  var validMoment = (s) => typeof s === "string" && s.length === 16 && s[10] === "T" && validDay(day(s)) && validTime(hm(s));
  var addMinutes = (start, n) => new Date(Date.parse(start + ":00Z") + n * 6e4).toISOString().slice(0, 16);
  var duration = (n) => [n >= 60 ? Math.floor(n / 60) + " ч" : "", n % 60 ? n % 60 + " мин" : ""].filter(Boolean).join(" ") || "0 мин";
  var labels = /* @__PURE__ */ new Map();
  function ruDate(s, options = { day: "numeric", month: "long" }) {
    const key = JSON.stringify(options);
    if (!fmt.has(key)) fmt.set(key, new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", ...options }));
    const id = day(s) + key;
    if (!labels.has(id)) {
      if (labels.size >= 800) labels.clear();
      labels.set(id, fmt.get(key).format(dateOf(s)));
    }
    return labels.get(id);
  }
  function when(s, today) {
    const d = day(s);
    return (d === today ? "Сегодня" : d === shift(today, 1) ? "Завтра" : d === shift(today, -1) ? "Вчера" : ruDate(d)) + (s.length > 10 ? ", " + hm(s) : "");
  }
  var uid = () => crypto.randomUUID();

  // web/schedule.js
  function requireThat(flag, message) {
    if (!flag) throw new Error(message);
  }
  function freeTime(state, now, due, except = "", skipExamples = false) {
    const { hours, blocks, projects } = state;
    const taken = /* @__PURE__ */ new Map();
    const recurring = [];
    function reserve(d, start, end) {
      if (!d) {
        recurring.push([start, end]);
        return;
      }
      if (!taken.has(d)) taken.set(d, []);
      taken.get(d).push([start, end]);
    }
    for (const b of blocks) reserve(b.date, minutes(b.from), minutes(b.to));
    for (const p of projects) {
      if (p.id === except || skipExamples && p.example) continue;
      for (const t of p.tasks) {
        if (t.done || !t.start) continue;
        const m = minutes(hm(t.start));
        reserve(day(t.start), m - hours.gap, m + t.min + hours.gap);
      }
    }
    const slots = [];
    for (let d = day(now); d <= day(due); d = shift(d, 1)) {
      let cursor = Math.max(minutes(hours.from), d === day(now) ? Math.ceil(minutes(hm(now)) / 5) * 5 : 0);
      const limit = Math.min(minutes(hours.to), d === day(due) ? minutes(hm(due)) : 1440);
      if (cursor >= limit) continue;
      for (const [a, b] of [...recurring, ...taken.get(d) || []].sort((u, v) => u[0] - v[0])) {
        if (a >= limit) break;
        if (a > cursor) slots.push({ d, a: cursor, b: a });
        cursor = Math.max(cursor, b);
      }
      if (cursor < limit) slots.push({ d, a: cursor, b: limit });
    }
    return slots;
  }
  function ordered(tasks, slots, gap) {
    let i = 0, cursor = 0;
    const positions = /* @__PURE__ */ new Map();
    for (const t of tasks) {
      while (i < slots.length && Math.max(slots[i].a, cursor) + t.min > slots[i].b) {
        i++;
        cursor = 0;
      }
      if (i >= slots.length) return null;
      const s = slots[i], m = Math.max(s.a, cursor);
      positions.set(t.id, s.d + "T" + clock(m));
      cursor = m + t.min + gap;
    }
    return positions;
  }
  function flexible(tasks, slots, gap) {
    const sorted = [...tasks].sort((a, b) => b.min - a.min);
    const free = slots.map((s) => s.b - s.a);
    const bins = slots.map(() => []);
    let budget = 24e3;
    function fit(index) {
      if (index === sorted.length) return true;
      const t = sorted[index], seen = /* @__PURE__ */ new Set();
      for (let i = 0; i < slots.length; i++) {
        if (--budget < 0) return false;
        const size = free[i];
        if (size < t.min || seen.has(size)) continue;
        seen.add(size);
        free[i] -= t.min + gap;
        bins[i].push(t);
        if (fit(index + 1)) return true;
        bins[i].pop();
        free[i] = size;
      }
      return false;
    }
    if (!fit(0)) return null;
    return ordered(bins.flat(), slots, gap);
  }
  function plan(state, project, now, skipExamples = false) {
    const { tasks, due } = project;
    const open = tasks.filter((t) => !t.done);
    requireThat(validMoment(due), "Укажите дату и время сдачи.");
    requireThat(!open.length || due > now, "Этот срок уже прошёл. Выберите новую дату или время.");
    requireThat(day(due) <= shift(now, 366), "План можно составить на год вперёд.");
    const start = project.earliest && project.earliest > day(now) ? project.earliest + "T00:00" : now;
    requireThat(!open.length || start < due, "Дата начала позже срока. Выберите более раннее начало.");
    const slots = freeTime(state, start, due, project.id, skipExamples);
    const total = slots.reduce((n, s) => n + s.b - s.a, 0);
    const needed = open.reduce((n, t) => n + t.min, 0);
    const result = { total, needed };
    if (total < needed)
      return {
        ...result,
        error: "Не хватает " + duration(needed - total) + ". Сдвиньте срок или уменьшите объём работы."
      };
    const longest = Math.max(0, ...slots.map((s) => s.b - s.a));
    const oversized = open.find((t) => t.min > longest);
    if (oversized)
      return {
        ...result,
        error: "Самое длинное окно — " + duration(longest) + ". Разделите «" + oversized.title + "» на части или измените срок."
      };
    let pos = ordered(open, slots, state.hours.gap);
    if (!pos) {
      pos = flexible(open, slots, state.hours.gap);
      if (!pos)
        return {
          ...result,
          error: "Не удалось разместить всё целиком. Измените перерывы, занятость или срок."
        };
      result.reordered = true;
      if (!project.flex)
        result.error = "В исходном порядке дела не помещаются. Разрешите поменять их местами, если они независимы.";
    }
    result.tasks = tasks.map((t) => t.done ? t : { ...t, start: pos.get(t.id) });
    return result;
  }
  function overlaps(state, block) {
    return state.projects.flatMap((p) => p.tasks).filter(
      (t) => !t.done && t.start && (!block.date || day(t.start) === block.date) && hm(t.start) < block.to && minutes(hm(t.start)) + t.min > minutes(block.from)
    );
  }

  // web/intake.js
  var days = ["понедельник", "вторник", "сред", "четверг", "пятниц", "суббот", "воскресен"];
  var months = [
    "январ",
    "феврал",
    "март",
    "апрел",
    "ма[яй]",
    "июн",
    "июл",
    "август",
    "сентябр",
    "октябр",
    "ноябр",
    "декабр"
  ];
  var rel = "сегодня|завтра|послезавтра|(?:" + days.join("|") + ")[а-яё]*";
  var full = "\\d{1,2}\\s+(?:" + months.join("|") + ")[а-яё]*(?:\\s+20\\d{2})?";
  var dateRx = new RegExp(
    "(?<![а-яё0-9])(?:20\\d\\d-\\d\\d-\\d\\d|\\d{1,2}[./]\\d{1,2}(?:[./](?:20)?\\d\\d)?|" + full + "|" + rel + ")(?![а-яё0-9])",
    "giu"
  );
  var timeRx = /(?:^|\s)(?:(?:до|к|в|на)\s+)?(\d{1,2}):(\d\d)(?!\d)|(?:^|\s)(?:до|к|в|на)\s+(\d{1,2})(?![\d.:/])(?:\s+час[а-яё]*)?(?=\s*[!.,;]?(?:\s|$))/iu;
  function parseDate(token, today) {
    const t = token.toLowerCase();
    if (t === "сегодня") return today;
    if (t === "завтра") return shift(today, 1);
    if (t === "послезавтра") return shift(today, 2);
    const wd = days.findIndex((d2) => t.startsWith(d2));
    if (wd >= 0) return shift(today, (wd - weekDay(today) + 7) % 7);
    if (t.includes("-")) return t;
    const [d, m, y] = t.split(/[./\s]+/);
    const mo = +m || months.findIndex((p) => new RegExp("^" + p).test(m)) + 1;
    let year = y ? Number(y.length === 2 ? "20" + y : y) : Number(today.slice(0, 4));
    const tail = "-" + pad(mo) + "-" + pad(+d);
    if (!y && year + tail < today) year++;
    return year + tail;
  }
  function extractDeadline(text, today) {
    const dates = [...text.matchAll(dateRx)];
    const unique = new Set(dates.map((x) => parseDate(x[0], today)));
    const date = unique.size ? [...unique].at(-1) : null;
    const tm = text.replace(dateRx, " ").match(timeRx);
    const time = tm ? pad(+(tm[1] || tm[3])) + ":" + (tm[2] || "00") : null;
    let warning = "";
    if (unique.size > 1 || new Set(text.match(/\d{1,2}:\d{2}/g)).size > 1)
      warning = "В тексте несколько сроков. Проверьте общий срок или создайте отдельные планы.";
    if (date && !validDay(date) || time && !validTime(time))
      warning = "Дата или время не распознаны. Укажите их вручную.";
    return { date: validDay(date) ? date : null, time: validTime(time) ? time : null, warning };
  }

  // <stdin>
  return ({ local, day, shift, hm, when, addMinutes, duration, validMoment, uid, plan, overlaps, extractDeadline });
})();
