'use strict';
/* script.js — browser UI for the Event Scheduler. Uses calendar-core.js as the
 * engine and localStorage as the database. No framework, no dependencies. */

(function () {
  const C = window.CalendarCore;
  const $ = (sel) => document.querySelector(sel);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  const STORAGE_KEY = 'event-scheduler.v1';
  const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // ---- state ----
  let store;
  const now = new Date();
  let viewYear = now.getFullYear();
  let viewMonth = now.getMonth() + 1; // 1..12
  let selected = iso(now);
  let editState = null; // null | {mode:'new'|'edit', id, occurrenceDate, recurring}

  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const todayIso = iso(now);

  // ---- persistence ----
  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return C.EventStore.fromJSON(JSON.parse(raw));
    } catch (e) { /* ignore, start fresh */ }
    return new C.EventStore();
  }
  function saveStore() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store.toJSON())); } catch (e) { /* quota/full */ }
  }

  // ---- calendar rendering ----
  function render() {
    renderMonth();
    renderAgenda();
    $('#seed-wrap').style.display = store.size ? 'none' : '';
  }

  function renderMonth() {
    $('#month-label').textContent = C.MONTH_NAMES[viewMonth - 1] + ' ' + viewYear;

    const dowRow = $('#dow-row');
    dowRow.innerHTML = '';
    for (const d of DOW_SHORT) dowRow.appendChild(el('div', 'dow', d));

    const grid = C.monthMatrix(viewYear, viewMonth, 0);
    const first = grid[0][0].date, last = grid[5][6].date;
    const occ = store.occurrencesInRange(first, last);
    const byDate = {};
    for (const o of occ) (byDate[o.date] = byDate[o.date] || []).push(o);

    // conflict set across the whole visible range
    const conflictIds = new Set();
    for (const [a, b] of C.findConflicts(occ)) {
      conflictIds.add(a.eventId + '@' + a.date);
      conflictIds.add(b.eventId + '@' + b.date);
    }

    const mg = $('#month-grid');
    mg.innerHTML = '';
    for (const week of grid) {
      for (const cell of week) {
        const div = el('div', 'cell' + (cell.inMonth ? '' : ' out')
          + (cell.date === todayIso ? ' today' : '')
          + (cell.date === selected ? ' selected' : ''));
        div.dataset.date = cell.date;
        div.appendChild(el('span', 'd', String(cell.day)));
        const list = (byDate[cell.date] || []).slice().sort((a, b) => a.startTs - b.startTs);
        const shown = list.slice(0, 3);
        for (const o of shown) {
          const chip = el('div', 'chip' + (o.recurring ? ' recur' : '')
            + (conflictIds.has(o.eventId + '@' + o.date) ? ' conflict' : ''));
          chip.textContent = (o.allDay ? '' : o.startTime + ' ') + o.subject;
          chip.title = o.subject + (o.location ? ' @ ' + o.location : '');
          div.appendChild(chip);
        }
        if (list.length > shown.length) div.appendChild(el('div', 'more', '+' + (list.length - shown.length) + ' more'));
        div.addEventListener('click', () => { selected = cell.date; render(); });
        mg.appendChild(div);
      }
    }
  }

  function renderAgenda() {
    const box = $('#agenda');
    box.innerHTML = '';
    const d = C.parseDate(selected);
    box.appendChild(el('p', 'agenda-date', C.WEEKDAY_NAMES[C.weekdayOf(d)] + ', '
      + C.MONTH_NAMES[d.m - 1] + ' ' + d.d + ', ' + d.y));

    const occ = store.occurrencesOn(selected);
    box.appendChild(el('p', 'agenda-sub', occ.length + ' event' + (occ.length === 1 ? '' : 's')));

    const conflicts = C.findConflicts(occ);
    if (conflicts.length) {
      box.appendChild(el('div', 'conflict-banner',
        '⚠ ' + conflicts.length + ' scheduling conflict' + (conflicts.length === 1 ? '' : 's') + ' on this day.'));
    }
    const conflictKeys = new Set();
    for (const [a, b] of conflicts) { conflictKeys.add(occKey(a)); conflictKeys.add(occKey(b)); }

    if (!occ.length) {
      box.appendChild(el('p', 'empty', 'Nothing scheduled.'));
      return;
    }
    for (const o of occ) {
      const row = el('div', 'occ' + (conflictKeys.has(occKey(o)) ? ' conflict' : ''));
      row.appendChild(el('div', 'time', o.allDay ? 'all day' : o.startTime + '–' + o.endTime));
      const body = el('div', 'body');
      const subj = el('div', 'subj');
      subj.textContent = o.subject;
      if (o.recurring) subj.appendChild(el('span', 'badge', 'repeats'));
      if (o.override) subj.appendChild(el('span', 'badge', 'edited'));
      body.appendChild(subj);
      if (o.location) body.appendChild(el('div', 'meta', '@ ' + o.location));
      if (o.recurring) body.appendChild(el('div', 'meta', C.describeRecurrence(store.get(o.eventId).recurrence)));
      row.appendChild(body);

      const actions = el('div', 'actions');
      const editBtn = el('button', 'small ghost', 'Edit');
      editBtn.addEventListener('click', () => openEdit(o));
      actions.appendChild(editBtn);

      if (o.recurring) {
        const skip = el('button', 'small ghost', 'Skip');
        skip.title = 'Delete just this occurrence';
        skip.addEventListener('click', () => { store.deleteOccurrence(o.eventId, o.occurrenceDate); saveStore(); render(); });
        actions.appendChild(skip);
      }
      const del = el('button', 'small danger', o.recurring ? 'Delete all' : 'Delete');
      del.title = o.recurring ? 'Delete the whole series' : 'Delete this event';
      del.addEventListener('click', () => { store.delete(o.eventId); saveStore(); if (editState && editState.id === o.eventId) closeForm(); render(); });
      actions.appendChild(del);

      row.appendChild(actions);
      box.appendChild(row);
    }
  }

  function occKey(o) { return o.eventId + '@' + o.date + '@' + o.startTs; }

  // ---- form ----
  function buildBydayPicker() {
    const box = $('#byday');
    box.innerHTML = '';
    for (let i = 0; i < 7; i++) {
      const label = el('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = String(i);
      cb.className = 'byday-cb';
      label.appendChild(cb);
      label.appendChild(document.createTextNode(DOW_SHORT[i]));
      box.appendChild(label);
    }
  }

  function syncRepeatUI() {
    const freq = $('#f-repeat').value;
    $('#repeat-opts').classList.toggle('on', !!freq);
    $('#byday-field').hidden = freq !== 'WEEKLY';
    const mode = $('#f-end-mode').value;
    $('#count-field').hidden = mode !== 'count';
    $('#until-field').hidden = mode !== 'until';
    updateHint();
  }

  function collectRecurrence() {
    const freq = $('#f-repeat').value;
    if (!freq) return null;
    const rec = { freq, interval: Math.max(1, +$('#f-interval').value || 1) };
    const mode = $('#f-end-mode').value;
    if (mode === 'count') rec.count = Math.max(1, +$('#f-count').value || 1);
    else if (mode === 'until' && $('#f-until').value) rec.until = $('#f-until').value;
    if (freq === 'WEEKLY') {
      const days = Array.from(document.querySelectorAll('.byday-cb:checked')).map((c) => +c.value);
      if (days.length) rec.byweekday = days;
    }
    return rec;
  }

  function updateHint() {
    try {
      const rec = collectRecurrence();
      $('#form-hint').textContent = rec ? 'Repeats: ' + C.describeRecurrence(C.normalizeRecurrence(rec)) : '';
    } catch (e) { $('#form-hint').textContent = ''; }
  }

  function openNew() {
    editState = { mode: 'new' };
    $('#form-title').textContent = 'New event';
    $('#f-subject').value = '';
    $('#f-date').value = selected;
    $('#f-location').value = '';
    $('#f-start').value = '09:00';
    $('#f-end').value = '10:00';
    $('#f-allday').checked = false;
    $('#f-repeat').value = '';
    $('#f-interval').value = '1';
    $('#f-end-mode').value = 'never';
    $('#f-until').value = '';
    $('#f-count').value = '10';
    document.querySelectorAll('.byday-cb').forEach((c) => { c.checked = false; });
    removeScope();
    $('#f-date').disabled = false;
    $('#f-repeat').disabled = false;
    syncRepeatUI();
    showForm();
  }

  function openEdit(o) {
    const ev = store.get(o.eventId);
    editState = { mode: 'edit', id: ev.id, occurrenceDate: o.occurrenceDate, recurring: !!ev.recurrence };
    $('#form-title').textContent = 'Edit event';
    $('#f-subject').value = o.subject;
    $('#f-date').value = ev.date;
    $('#f-location').value = o.location || '';
    $('#f-start').value = o.allDay ? '09:00' : o.startTime;
    $('#f-end').value = o.allDay ? '10:00' : o.endTime;
    $('#f-allday').checked = o.allDay;
    const rec = ev.recurrence;
    $('#f-repeat').value = rec ? rec.freq : '';
    $('#f-interval').value = rec ? rec.interval : 1;
    $('#f-end-mode').value = rec ? (rec.count != null ? 'count' : rec.until ? 'until' : 'never') : 'never';
    $('#f-count').value = rec && rec.count != null ? rec.count : 10;
    $('#f-until').value = rec && rec.until ? rec.until : '';
    document.querySelectorAll('.byday-cb').forEach((c) => { c.checked = rec && rec.byweekday ? rec.byweekday.includes(+c.value) : false; });

    if (ev.recurrence) addScope(o.occurrenceDate); else removeScope();
    syncRepeatUI();
    applyScope();
    showForm();
  }

  // scope radios for editing one occurrence vs the whole series
  function addScope(occurrenceDate) {
    removeScope();
    const wrap = el('div', 'field full');
    wrap.id = 'scope-wrap';
    wrap.appendChild(Object.assign(el('label'), { textContent: 'Apply changes to' }));
    const row = el('div');
    row.style.display = 'flex'; row.style.gap = '1rem';
    for (const [val, text] of [['occurrence', 'This event only (' + occurrenceDate + ')'], ['series', 'The whole series']]) {
      const lab = el('label');
      lab.style.textTransform = 'none'; lab.style.display = 'inline-flex'; lab.style.gap = '.3rem'; lab.style.alignItems = 'center';
      const r = document.createElement('input');
      r.type = 'radio'; r.name = 'scope'; r.value = val; r.style.width = 'auto';
      if (val === 'occurrence') r.checked = true;
      r.addEventListener('change', applyScope);
      lab.appendChild(r); lab.appendChild(document.createTextNode(text));
      row.appendChild(lab);
    }
    wrap.appendChild(row);
    $('.form-grid').appendChild(wrap);
  }
  function removeScope() { const w = $('#scope-wrap'); if (w) w.remove(); }
  function scopeValue() {
    const r = document.querySelector('input[name="scope"]:checked');
    return r ? r.value : 'series';
  }
  function applyScope() {
    // when editing a single occurrence, date + recurrence belong to the series
    const occScope = editState && editState.recurring && scopeValue() === 'occurrence';
    $('#f-date').disabled = !!occScope;
    $('#f-repeat').disabled = !!occScope;
  }

  function showForm() { $('#form-panel').hidden = false; $('#f-subject').focus(); }
  function closeForm() { $('#form-panel').hidden = true; editState = null; }

  function onSubmit(e) {
    e.preventDefault();
    const subject = $('#f-subject').value.trim();
    if (!subject) { $('#f-subject').focus(); return; }
    const allDay = $('#f-allday').checked;
    const base = {
      subject,
      location: $('#f-location').value.trim(),
      date: $('#f-date').value,
      allDay,
      startTime: $('#f-start').value,
      endTime: $('#f-end').value,
    };
    try {
      if (editState && editState.mode === 'edit') {
        if (editState.recurring && scopeValue() === 'occurrence') {
          store.updateOccurrence(editState.id, editState.occurrenceDate, {
            subject, location: base.location,
            startTime: allDay ? '00:00' : base.startTime,
            endTime: allDay ? '23:59' : base.endTime,
          });
        } else {
          store.update(editState.id, Object.assign({}, base, { recurrence: collectRecurrence() }));
        }
      } else {
        store.create(Object.assign({}, base, { recurrence: collectRecurrence() }));
      }
    } catch (err) {
      $('#form-hint').textContent = 'Error: ' + err.message;
      return;
    }
    saveStore();
    closeForm();
    render();
  }

  function seed() {
    store.create({ subject: 'Daily Standup', date: '2026-07-06', startTime: '09:00', endTime: '09:15',
      location: 'Zoom', recurrence: { freq: 'WEEKLY', byweekday: [1, 2, 3, 4, 5], count: 20 } });
    store.create({ subject: 'Gym', date: '2026-07-06', startTime: '18:00', endTime: '19:00',
      recurrence: { freq: 'WEEKLY', byweekday: [1, 3, 5], until: '2026-09-30' } });
    store.create({ subject: 'Rent due', date: '2026-07-01', allDay: true,
      recurrence: { freq: 'MONTHLY', count: 12 } });
    store.create({ subject: 'Lunch with Sam', date: '2026-07-07', startTime: '12:30', endTime: '13:30', location: 'Café Nero' });
    store.create({ subject: 'Design review', date: '2026-07-08', startTime: '09:00', endTime: '10:00', location: 'Room 4' });
    saveStore();
    viewYear = 2026; viewMonth = 7; selected = '2026-07-08';
    render();
  }

  // ---- wire up ----
  function init() {
    store = loadStore();
    buildBydayPicker();

    $('#prev').addEventListener('click', () => { viewMonth--; if (viewMonth < 1) { viewMonth = 12; viewYear--; } renderMonth(); });
    $('#next').addEventListener('click', () => { viewMonth++; if (viewMonth > 12) { viewMonth = 1; viewYear++; } renderMonth(); });
    $('#today-btn').addEventListener('click', () => { viewYear = now.getFullYear(); viewMonth = now.getMonth() + 1; selected = todayIso; render(); });
    $('#new-btn').addEventListener('click', openNew);
    $('#cancel-btn').addEventListener('click', closeForm);
    $('#seed-btn').addEventListener('click', seed);
    $('#event-form').addEventListener('submit', onSubmit);
    $('#f-repeat').addEventListener('change', syncRepeatUI);
    $('#f-end-mode').addEventListener('change', syncRepeatUI);
    for (const id of ['f-interval', 'f-count', 'f-until']) $('#' + id).addEventListener('input', updateHint);
    $('#byday').addEventListener('change', updateHint);

    render();
  }

  // expose a tiny hook for the e2e test
  window.__cal = { get store() { return store; }, render, seed };

  init();
})();
