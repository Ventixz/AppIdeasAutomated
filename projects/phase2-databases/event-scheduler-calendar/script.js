/* script.js — browser UI for the Event Scheduler and Calendar.
   Wires calendar-core.js to a localStorage-backed store and a month grid. */
(function () {
  'use strict';
  const C = window.CalendarCore;
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'event-scheduler-db-v1';

  // localStorage persistence adapter — the browser's "database file".
  const adapter = {
    read() {
      try { return localStorage.getItem(STORAGE_KEY); }
      catch (e) { return null; }
    },
    write(txt) {
      try { localStorage.setItem(STORAGE_KEY, txt); }
      catch (e) { /* private mode / quota — the in-memory store still works */ }
    },
  };

  const store = new C.EventStore(adapter);
  try { store.load(); } catch (e) { console.warn('store load failed, starting empty:', e.message); }

  // view state
  const now = new Date();
  let viewYear = now.getFullYear();
  let viewMonth = now.getMonth() + 1;
  let selectedDate = isoToday();
  let selectedWeekdays = new Set();

  function isoToday() {
    return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ---- rendering -----------------------------------------------------------
  function renderWeekdayHeader() {
    $('weekdayRow').innerHTML = C.WEEKDAY_NAMES.map((w) => '<span>' + w + '</span>').join('');
  }

  function renderGrid() {
    const g = store.monthGrid(viewYear, viewMonth);
    $('monthLabel').textContent = g.monthName + ' ' + g.year;
    const grid = $('grid');
    grid.innerHTML = '';
    const todayIso = isoToday();
    for (const week of g.weeks) {
      for (const cell of week) {
        const div = document.createElement('div');
        div.className = 'cell' + (cell.inMonth ? '' : ' out') + (cell.date === todayIso ? ' today' : '');
        div.dataset.date = cell.date;
        const num = document.createElement('div');
        num.className = 'daynum';
        num.textContent = cell.day;
        div.appendChild(num);
        const shown = cell.occurrences.slice(0, 4);
        for (const o of shown) {
          const ev = document.createElement('div');
          ev.className = 'ev' + (o.recurring ? ' recurring' : '') + (cell.conflicted ? ' conflict' : '');
          ev.innerHTML = (o.allDay ? '' : '<span class="evtime">' + o.time + '</span> ') + escapeHtml(o.title);
          ev.dataset.id = o.id;
          ev.title = o.title + (o.allDay ? ' (all day)' : ' at ' + o.time);
          ev.addEventListener('click', (e) => { e.stopPropagation(); editEvent(o.id); });
          div.appendChild(ev);
        }
        if (cell.occurrences.length > shown.length) {
          const more = document.createElement('div');
          more.className = 'ev';
          more.style.opacity = '.7';
          more.textContent = '+' + (cell.occurrences.length - shown.length) + ' more';
          div.appendChild(more);
        }
        div.addEventListener('click', () => selectDay(cell.date, true));
        grid.appendChild(div);
      }
    }
    renderAgenda();
    renderDbView();
  }

  function renderAgenda() {
    $('agendaDate').textContent = selectedDate || '';
    const box = $('agenda');
    if (!selectedDate) { box.innerHTML = '<p class="muted">Pick a day.</p>'; return; }
    const occ = store.occurrencesBetween(selectedDate, selectedDate);
    const conflicts = C.findConflicts(occ);
    const inConflict = new Set();
    conflicts.forEach((pair) => { inConflict.add(pair[0]); inConflict.add(pair[1]); });
    if (occ.length === 0) { box.innerHTML = '<p class="muted">Nothing scheduled.</p>'; return; }
    box.innerHTML = '';
    occ.sort((a, b) => a.start - b.start);
    for (const o of occ) {
      const item = document.createElement('div');
      item.className = 'a-item';
      const t = document.createElement('div');
      t.className = 'a-time';
      t.textContent = o.allDay ? 'all day' : o.time + '–' + C.formatTime((C.parseTime(o.time) + o.durationMin) % 1440);
      const title = document.createElement('div');
      title.className = 'a-title' + (inConflict.has(o) ? ' conflict' : '');
      title.innerHTML = escapeHtml(o.title) + (o.recurring ? ' <span class="a-badge">↻</span>' : '') +
        (o.location ? ' <span class="muted">@ ' + escapeHtml(o.location) + '</span>' : '');
      title.style.cursor = 'pointer';
      title.addEventListener('click', () => editEvent(o.id));
      item.appendChild(t);
      item.appendChild(title);
      box.appendChild(item);
    }
    if (conflicts.length) {
      const warn = document.createElement('p');
      warn.className = 'err';
      warn.textContent = conflicts.length + ' overlapping pair' + (conflicts.length === 1 ? '' : 's') + ' on this day.';
      box.appendChild(warn);
    }
  }

  function renderDbView() {
    $('dbView').value = store.serialize();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function selectDay(date, prefillForm) {
    selectedDate = date;
    if (prefillForm && !$('eventId').value) $('f_date').value = date;
    renderAgenda();
  }

  // ---- form ----------------------------------------------------------------
  function resetForm() {
    $('eventForm').reset();
    $('eventId').value = '';
    $('formTitle').textContent = 'New event';
    $('saveBtn').textContent = 'Add event';
    $('deleteBtn').classList.add('hidden');
    $('cancelBtn').classList.add('hidden');
    $('f_time').value = '09:00';
    $('f_dur').value = '60';
    $('f_interval').value = '1';
    $('f_date').value = selectedDate || isoToday();
    selectedWeekdays = new Set();
    syncRecurUI();
    renderWeekdayPicker();
    $('formErr').classList.add('hidden');
  }

  function editEvent(id) {
    const ev = store.get(id);
    if (!ev) return;
    $('eventId').value = ev.id;
    $('f_title').value = ev.title;
    $('f_date').value = ev.date;
    $('f_allday').checked = ev.allDay;
    $('f_time').value = ev.time || '09:00';
    $('f_dur').value = ev.durationMin;
    $('f_loc').value = ev.location || '';
    $('f_freq').value = ev.recurrence ? ev.recurrence.freq : '';
    selectedWeekdays = new Set(ev.recurrence && ev.recurrence.byWeekday ? ev.recurrence.byWeekday : []);
    if (ev.recurrence) {
      $('f_interval').value = ev.recurrence.interval;
      if (ev.recurrence.until) { $('f_endmode').value = 'until'; $('f_until').value = ev.recurrence.until; }
      else if (ev.recurrence.count) { $('f_endmode').value = 'count'; $('f_count').value = ev.recurrence.count; }
      else $('f_endmode').value = 'never';
    }
    $('formTitle').textContent = 'Edit event';
    $('saveBtn').textContent = 'Save changes';
    $('deleteBtn').classList.remove('hidden');
    $('cancelBtn').classList.remove('hidden');
    syncRecurUI();
    renderWeekdayPicker();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderWeekdayPicker() {
    const box = $('weekdayPicker');
    box.innerHTML = '';
    C.WEEKDAY_NAMES.forEach((name, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name[0];
      b.title = name;
      if (selectedWeekdays.has(i)) b.classList.add('on');
      b.addEventListener('click', () => {
        if (selectedWeekdays.has(i)) selectedWeekdays.delete(i); else selectedWeekdays.add(i);
        renderWeekdayPicker();
      });
      box.appendChild(b);
    });
  }

  function syncRecurUI() {
    const allday = $('f_allday').checked;
    $('timeRow').classList.toggle('hidden', allday);
    const freq = $('f_freq').value;
    $('recurOpts').classList.toggle('hidden', !freq);
    $('weekdayWrap').classList.toggle('hidden', freq !== 'WEEKLY');
    const mode = $('f_endmode').value;
    $('untilWrap').classList.toggle('hidden', mode !== 'until');
    $('countWrap').classList.toggle('hidden', mode !== 'count');
  }

  function buildRecurrenceFromForm() {
    const freq = $('f_freq').value;
    if (!freq) return null;
    const rec = { freq, interval: parseInt($('f_interval').value, 10) || 1 };
    if (freq === 'WEEKLY' && selectedWeekdays.size) rec.byWeekday = Array.from(selectedWeekdays);
    const mode = $('f_endmode').value;
    if (mode === 'until' && $('f_until').value) rec.until = $('f_until').value;
    if (mode === 'count') rec.count = parseInt($('f_count').value, 10) || 1;
    return rec;
  }

  function onSubmit(e) {
    e.preventDefault();
    const err = $('formErr');
    err.classList.add('hidden');
    const spec = {
      title: $('f_title').value,
      date: $('f_date').value,
      allDay: $('f_allday').checked,
      time: $('f_allday').checked ? undefined : $('f_time').value,
      durationMin: $('f_allday').checked ? undefined : parseInt($('f_dur').value, 10),
      location: $('f_loc').value,
      recurrence: buildRecurrenceFromForm(),
    };
    try {
      const id = $('eventId').value;
      if (id) store.update(id, spec); else store.add(spec);
    } catch (ex) {
      err.textContent = ex.message;
      err.classList.remove('hidden');
      return;
    }
    selectedDate = spec.date;
    resetForm();
    renderGrid();
  }

  // ---- data panel ----------------------------------------------------------
  function exportJson() {
    const blob = new Blob([store.serialize()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'calendar-db.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function seedSample() {
    const base = viewYear + '-' + pad(viewMonth) + '-';
    const samples = [
      { title: 'Daily standup', date: base + '02', time: '09:00', durationMin: 30, recurrence: { freq: 'WEEKLY', byWeekday: [1, 2, 3, 4, 5] } },
      { title: 'Design review', date: base + '03', time: '09:15', durationMin: 60, location: 'Room A' },
      { title: 'Pay rent', date: viewYear + '-' + pad(viewMonth) + '-28', recurrence: { freq: 'MONTHLY' } },
      { title: 'Gym', date: base + '06', time: '18:00', durationMin: 90, recurrence: { freq: 'WEEKLY', byWeekday: [1, 3, 5] } },
      { title: 'Team lunch', date: base + '15', time: '12:00', durationMin: 90, location: 'Cafe' },
    ];
    for (const s of samples) { try { store.add(s); } catch (e) { /* skip bad */ } }
    renderGrid();
  }

  function clearAll() {
    if (!confirm('Delete all events? This clears the stored database.')) return;
    for (const e of store.all()) store.remove(e.id);
    resetForm();
    renderGrid();
  }

  // ---- wiring --------------------------------------------------------------
  function stepMonth(delta) {
    viewMonth += delta;
    while (viewMonth > 12) { viewMonth -= 12; viewYear++; }
    while (viewMonth < 1) { viewMonth += 12; viewYear--; }
    renderGrid();
  }

  $('prevMonth').addEventListener('click', () => stepMonth(-1));
  $('nextMonth').addEventListener('click', () => stepMonth(1));
  $('todayBtn').addEventListener('click', () => {
    viewYear = now.getFullYear(); viewMonth = now.getMonth() + 1;
    selectedDate = isoToday(); renderGrid();
  });
  $('eventForm').addEventListener('submit', onSubmit);
  $('f_allday').addEventListener('change', syncRecurUI);
  $('f_freq').addEventListener('change', syncRecurUI);
  $('f_endmode').addEventListener('change', syncRecurUI);
  $('deleteBtn').addEventListener('click', () => {
    const id = $('eventId').value;
    if (id && confirm('Delete this event?')) { store.remove(id); resetForm(); renderGrid(); }
  });
  $('cancelBtn').addEventListener('click', resetForm);
  $('exportBtn').addEventListener('click', exportJson);
  $('seedBtn').addEventListener('click', seedSample);
  $('clearBtn').addEventListener('click', clearAll);

  // ---- boot ----------------------------------------------------------------
  renderWeekdayHeader();
  resetForm();
  renderGrid();
})();
