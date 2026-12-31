// An independent plan for Forma. Editing a plan never mutates Lab or Factory.
;(() => {
  'use strict'
  const key = 'focker3/forma/plan/v1'
  const dialog = $('#project-plan'),
    body = $('#plan-body'),
    error = $('#plan-error')
  const times = [10, 15, 20, 30, 45, 60, 90, 120]
  const names = { lab: 'Design Lab', factory: 'Factory', workspace: 'Workspace' }
  const fields = {
    title: 'Заголовок',
    button: 'Кнопка',
    hint: 'Подсказка',
    error: 'Сообщение об ошибке',
    type: 'Размер заголовка',
    weight: 'Начертание',
    padding: 'Внутренний отступ',
    gap: 'Интервал',
    height: 'Высота кнопки',
  }
  const canonical = (value) => value.trim().replace(/\s+/g, ' ').toLowerCase()
  const idOK = (value) => typeof value === 'string' && /^[a-z0-9-]{1,64}$/i.test(value)
  let items = [],
    editing = null,
    shown = '',
    fromList = false,
    snapshot,
    readError = ''
  function read() {
    readError = ''
    try {
      snapshot = localStorage.getItem(key)
      const list = snapshot === null ? [] : JSON.parse(snapshot)
      if (
        !Array.isArray(list) ||
        new Set(list.map((item) => item.id)).size !== list.length ||
        list.some(
          (a) =>
            !idOK(a.id) ||
            !['lab', 'factory'].includes(a.from) ||
            typeof a.text !== 'string' ||
            typeof a.original !== 'string' ||
            !KS.validMoment(a.due) ||
            !KS.validMoment(a.start) ||
            !times.includes(a.min) ||
            typeof a.done !== 'boolean' ||
            ![320, 640].includes(a.width) ||
            !['normal', 'error'].includes(a.condition),
        )
      )
        throw Error()
      items = list
    } catch {
      items = []
      readError =
        'Не удалось открыть план. Проверь доступ к хранилищу браузера. Данные проекта сохранены отдельно.'
    }
  }

  function commit(next) {
    if (readError) return false
    try {
      if (localStorage.getItem(key) !== snapshot) {
        fail('План изменился в другой вкладке. Закрой и открой его заново.')
        return false
      }
      const data = JSON.stringify(next)
      localStorage.setItem(key, data)
      items = next
      snapshot = data
    } catch {
      fail('Не удалось сохранить. Проверь свободное место и разрешение на хранение данных в браузере.')
      return false
    }
    refresh()
    return true
  }

  function labText() {
    const current = currentForm()
    const review = s.compare && s.job === 'review'
    const form = review ? factoryProposal() : editForm()
    // Once applied, keep the visible changes available for follow-up.
    const base = review || isDirty() ? current : DEFAULT_FORM
    const changes = Object.keys(fields).filter((k) => base[k] !== form[k])
    if (changes.length) {
      const rows = changes.map((k) => {
        const v = form[k]
        if (typeof v === 'number') return fields[k] + ' — ' + v + (k === 'weight' ? '' : ' px')
        return fields[k] + (v.trim() ? ' — «' + v.trim() + '»' : ' — заполнить текст')
      })
      return (review ? 'Проверить вариант Factory. ' : '') + rows.join('\n')
    }
    if (s.condition === 'error') {
      return (
        'Проверить, понятно ли, как исправить email при ошибке «' +
        form.error +
        '» на ширине ' +
        s.width +
        ' px.'
      )
    }
    return form.button === DEFAULT_FORM.button
      ? 'Заменить «Отправить» на «Запросить доступ» в форме регистрации.'
      : 'Проверить кнопку «' + form.button + '» в форме регистрации на ширине ' + s.width + ' px.'
  }
  function source(from) {
    return {
      from,
      original: from === 'lab' ? labText() : String(s.task || '').trim(),
      width: s.width,
      condition: s.condition,
      compare: from === 'lab' && s.compare,
    }
  }
  function findSource(src) {
    const q = canonical(src.original)
    return q && items.find((a) => canonical(a.original) === q || canonical(a.text) === q)
  }
  function refresh() {
    const count = items.filter((a) => !a.done).length
    $('#open-plan').hidden = !s.entered
    $('#plan-count').hidden = !count
    $('#plan-count').textContent = count || ''
    $('#open-plan').title = 'К сроку · План Forma'
    for (const button of $$('[data-plan-from]')) {
      const from = button.dataset.planFrom
      button.hidden =
        from === 'lab' ? !ready() : !['draft', 'rejected', 'review', 'applied'].includes(s.job)
      if (button.hidden) continue
      const item = findSource(source(from))
      button.querySelector('span').textContent = item ? (item.done ? 'Выполнено' : 'В плане') : 'В план'
      button.classList.toggle('saved', !!item)
      button.title = item ? 'Открыть сохранённую правку' : 'Добавить правку в план «К сроку»'
    }
  }
  function fail(message) {
    error.textContent = message
    if (message) error.scrollIntoView({ block: 'nearest' })
  }
  function reset() {
    error.textContent = ''
    body.replaceChildren()
    dialog.scrollTop = 0
  }
  function focus(selector) {
    dialog.scrollTop = 0
    $(selector)?.focus({ preventScroll: true })
  }
  function context(a) {
    return (
      'Forma / Регистрация · ' +
      names[a.from] +
      (a.from === 'lab' ? ' · ' + a.width + ' px' + (a.condition === 'error' ? ' · Ошибка' : '') : '')
    )
  }
  function start(from) {
    const src = source(from)
    const existing = findSource(src)
    if (existing) return list(existing.id, 'Уже в плане')
    const today = KS.day(KS.local())
    // Layout measurements are not deadlines. Only interpret dates in a written task.
    const parsed =
      from === 'factory'
        ? KS.extractDeadline(src.original.replace(/\d+\s*(?:px|пиксел[а-я]*)/gi, ''), today)
        : {}
    const due = (parsed.date || KS.shift(today, 1)) + 'T' + (parsed.time || '18:00')
    edit({ ...src, id: KS.uid(), text: src.original, due, min: 15, done: false }, parsed.warning)
  }
  function open(button) {
    read()
    refresh()
    fromList = false
    dialog.showModal()
    if (readError) {
      reset()
      fail(readError)
      return
    }
    if (button.dataset.planFrom) start(button.dataset.planFrom)
    else list()
  }
  function edit(item, warning = '') {
    reset()
    editing = item
    const known = items.some((x) => x.id === item.id)
    body.innerHTML = `
      <p class="plan-sub">${context(item)}</p>
      <form id="plan-edit" novalidate>
        <label for="plan-text">Что сделать</label>
        <textarea id="plan-text" rows="4" required></textarea>
        <div class="plan-fields">
          <label>Срок<input id="plan-date" type="date" value="${KS.day(item.due)}" required></label>
          <label>До<input id="plan-time" type="time" value="${KS.hm(item.due)}" required></label>
          <label>На правку<select id="plan-min">${times.map((m) => '<option value="' + m + '" ' + (m === item.min ? 'selected' : '') + '>' + KS.duration(m) + '</option>').join('')}</select></label>
        </div>
        ${warning ? '<p class="plan-warning">' + esc(warning) + '</p>' : ''}
        <div class="plan-slot" aria-live="polite" id="plan-slot"></div>
        <div class="plan-actions">
          <button class="secondary" type="button" data-plan-action="cancel">Отмена</button>
          <button class="primary" id="save-plan" type="submit">${known ? 'Сохранить изменения' : 'Сохранить в плане'}</button>
        </div>
      </form>`
    $('#plan-text').value = item.text
    $('#plan-date').min = KS.day(KS.local())
    $('#plan-date').max = KS.shift(KS.local(), 366)
    $('#plan-edit').addEventListener('input', () => calculate(false))
    $('#plan-edit').addEventListener('submit', (e) => {
      e.preventDefault()
      const value = calculate(true)
      if (!value) return
      if (commit([value, ...items.filter((x) => x.id !== value.id)]))
        list(value.id, known ? 'Изменения сохранены' : 'Правка в плане')
    })
    calculate(false)
    focus('#close-plan')
  }
  function scheduleState() {
    return {
      hours: { from: '09:00', to: '21:00', gap: 5 },
      blocks: [],
      projects: items.map((x) => ({ id: x.id, tasks: [x] })),
    }
  }
  function calculate(submitting) {
    const text = $('#plan-text').value.trim()
    const due = $('#plan-date').value + 'T' + $('#plan-time').value
    const min = Number($('#plan-min').value)
    const slot = $('#plan-slot'),
      now = KS.local()
    fail('')
    slot.classList.remove('invalid')
    $('#plan-text').removeAttribute('aria-invalid')
    $('#save-plan').disabled = false
    if (!text) {
      slot.textContent = 'Опиши правку, которую нужно сделать.'
      $('#plan-text').setAttribute('aria-invalid', 'true')
      $('#save-plan').disabled = true
      return
    }
    const duplicate = items.find(
      (a) => a.id !== editing.id && [a.text, a.original].some((t) => canonical(t) === canonical(text)),
    )
    if (duplicate) {
      slot.innerHTML =
        'Такая правка уже есть. <button type="button" class="plan-link" data-plan-action="existing" data-id="' +
        duplicate.id +
        '">Открыть в плане</button>'
      $('#save-plan').disabled = true
      return
    }
    try {
      const job = { id: editing.id, due, tasks: [{ id: editing.id, title: text, min, done: false }] }
      const result = KS.plan(scheduleState(), job, now)
      if (result.error) throw Error(result.error)
      const start = result.tasks[0].start
      const moved = submitting && shown !== start
      shown = start
      slot.innerHTML =
        '<span>Свободное время</span><strong>' +
        esc(KS.when(start, KS.day(now))) +
        '–' +
        KS.hm(KS.addMinutes(start, min)) +
        '</strong>'
      if (moved) {
        fail('Свободное время изменилось. Проверь его и сохрани ещё раз.')
        return
      }
      return { ...editing, text, due, min, start }
    } catch (e) {
      slot.classList.add('invalid')
      slot.textContent = e.message
      $('#save-plan').disabled = true
    }
  }
  function list(highlight = '', message = '') {
    reset()
    editing = null
    const now = KS.local(),
      today = KS.day(now)
    const ordered = [...items].sort(
      (a, b) => Number(a.done) - Number(b.done) || a.due.localeCompare(b.due),
    )
    const canAdd =
      (s.tab === 'lab' && ready()) ||
      (s.tab === 'factory' && ['draft', 'review', 'applied', 'rejected'].includes(s.job))
    body.innerHTML = `
      <div class="plan-sub" role="status">${message || 'План проекта Forma'}</div>
      <div class="plan-list">${ordered
        .map(
          (a) => `
        <article class="plan-item ${a.id === highlight ? 'current' : ''} ${a.done ? 'done' : ''}" data-id="${a.id}">
          <label class="plan-check"><input type="checkbox" aria-label="${a.done ? 'Вернуть в работу' : 'Отметить выполненной'} «${esc(a.text)}»" ${a.done ? 'checked' : ''}></label>
          <div>
            <div class="plan-origin">${context(a)}</div>
            <p class="plan-copy">${esc(a.text)}</p>
            <p class="plan-deadline ${!a.done && a.due < now ? 'late' : ''}">${a.done ? 'Выполнено · ' : a.due < now ? 'Срок прошёл · ' : ''}Срок · ${esc(KS.when(a.due, today))}</p>
            ${a.done ? '' : '<p class="plan-window">В плане · ' + esc(KS.when(a.start, today)) + '–' + KS.hm(KS.addMinutes(a.start, a.min)) + '</p>'}
            <div class="plan-tools">
              ${a.done ? '' : '<button data-plan-action="edit">Изменить</button>'}
              <button data-plan-action="source">К правке в ${a.from === 'lab' ? 'Lab' : 'Factory'} →</button>
            </div>
          </div>
        </article>`,
        )
        .join('')}</div>
      ${items.length ? '' : '<div class="plan-empty"><h3>В плане пока пусто</h3><p>Добавь правку из Design Lab или Factory. Здесь можно выбрать время и отметить, что уже готово.</p></div>'}
      <div class="plan-actions">
        ${!items.length && canAdd ? '<button class="primary" data-plan-action="new">Добавить правку</button>' : ''}
        <button class="${items.length ? 'primary' : 'secondary'}" data-plan-action="back">Вернуться в ${names[s.tab]}</button>
      </div>
      <p class="plan-local">План Forma хранится в этом браузере.</p>`
    focus('#close-plan')
    if (highlight) body.querySelector('.current')?.scrollIntoView({ block: 'nearest' })
  }
  function complete(item, input) {
    if (item.done) {
      const state = scheduleState()
      const gap = state.hours.gap
      const block = {
        date: KS.day(item.start),
        from: KS.hm(KS.addMinutes(item.start, -gap)),
        to: KS.hm(KS.addMinutes(item.start, item.min + gap)),
      }
      const past = item.start < KS.local()
      if (past || KS.overlaps(state, block).length) {
        input.checked = true
        fromList = true
        edit(
          { ...item, done: false },
          past
            ? 'Прежнее время прошло. Проверь срок и новое время.'
            : 'Прежнее время уже занято. Проверь новое время.',
        )
        return
      }
    }
    if (commit(items.map((a) => (a.id === item.id ? { ...a, done: !a.done } : a)))) {
      list(item.id, item.done ? 'Правка снова в работе' : 'Правка выполнена')
      $('.plan-item.current input')?.focus({ preventScroll: true })
    } else input.checked = item.done
  }
  function toSource(a) {
    dialog.close()
    // Change the view only. A newer draft always wins over the text saved in the plan.
    let update = a.from !== s.tab
    if (a.from === 'lab') {
      const compare = !!a.compare && (isDirty() || s.job === 'review')
      update ||= s.condition !== a.condition || s.width !== a.width || s.compare !== compare
      s.condition = a.condition
      s.width = a.width
      s.compare = compare
    }
    if (update) setTab(a.from, 'silent')
    let target
    if (a.from === 'factory') {
      target = $('#task') || $('#factory-body h2') || $('#new-task')
    } else if (!ready()) {
      target = $('#lab-off button')
    } else if (s.compare) {
      target = $('#compare')
    } else {
      const field =
        Object.keys(fields).find((k) => a.original.includes(fields[k] + ' — ')) ||
        (a.condition === 'error' ? 'error' : 'button')
      target = $('#ed-' + field)
    }
    if (target) {
      target.scrollIntoView({ block: 'center' })
      target.focus({ preventScroll: true })
    }
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('#open-plan,[data-plan-from]')
    if (button) open(button)
  })
  $('#close-plan').addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      editing = null
      body.replaceChildren()
    }
  })
  body.addEventListener('change', (e) => {
    if (e.target.type === 'checkbox')
      complete(
        items.find((a) => a.id === e.target.closest('article').dataset.id),
        e.target,
      )
  })
  body.addEventListener('click', (e) => {
    const button = e.target.closest('[data-plan-action]')
    if (!button) return
    const id = button.closest('[data-id]')?.dataset.id
    const item = items.find((a) => a.id === id)
    switch (button.dataset.planAction) {
      case 'cancel':
        return fromList ? list(editing.id) : dialog.close()
      case 'back':
        return dialog.close()
      case 'new':
        fromList = true
        return start(s.tab)
      case 'existing':
        return list(id, 'Уже в плане')
      case 'edit':
        fromList = true
        return edit(item)
      case 'source':
        return toSource(item)
    }
  })
  window.addEventListener('storage', (e) => {
    if (e.key !== key && e.key !== null) return
    if (dialog.open && editing) {
      fail('План изменён в другой вкладке. Открой его заново.')
      return
    }
    read()
    refresh()
    if (dialog.open) list()
  })
  read()
  window.refreshPlanButtons = refresh
  refresh()
})()
