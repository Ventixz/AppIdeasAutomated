/*
 * script.js — browser controller. The engine (scheduler-core.js) does all the
 * date math, recurrence, conflicts and storage; this file only talks to the DOM.
 * Persistence is the EventStore's own serialize()/deserialize() dropped into
 * localStorage, so the browser "database" is the exact same JSON the CLI writes.
 */
'use strict';

(function () {
  const C = window.SchedulerCore;
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'event-scheduler.db.v1';

  // ---- state -------------------------------------------------------------
  let store = loadStore();
  let view = firstOfThisMonth();            // {y, m}
  let weekStart = 0;                         // 0 Sun, 1 Mon
  let editing = null;                        // {id, originalDate} or null
  let bydaySel = new Set();                  // selected weekdays in the editor
  let hiddenCals = new Set();                // calendars toggled off

  function firstOfThisMonth() {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() + 1 };
  }
  function todayStr() {
    const d = new Date();
    return C.fmtDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  // ---- persistence -------------------------------------------------------
  function loadStore() {
    try {
      const txt = localStorage.getItem(STORAGE_KEY);
      if (txt) return C.EventStore.deserialize(txt);
    } catch (e) { /* ignore corrupt storage */ }
    return new C.EventStore();
  }
  function persist() {
    try { localStorage.setItem(STORAGE_KEY, store.serialize()); }
    catch (e) { /* storage may be unavailable; app still works in-memory */ }
  }

  function seedDemo() {
    const s = new C.EventStore();
    const base = view;
    const d = (day) => C.fmtDate(base.y, base.m, day);
    s.add({ title: 'Team standup', date: d(2), start: '09:00', duration: 30, calendar: 'work',
      recurrence: { freq: 'WEEKLY', byWeekday: [1, 2, 3, 4, 5] }, location: 'Room 2' });
    s.add({ title: 'Gym', date: d(2), start: '18:00', duration: 60, calendar: 'personal',
      recurrence: { freq: 'WEEKLY', byWeekday: [1, 3] } });
    s.add({ title: 'Dentist', date: d(12), start: '14:30', duration: 45, calendar: 'personal', location: 'Dr. Lee' });
    s.add({ title: 'Conference', date: d(18), allDay: true, duration: 3 * 1440, calendar: 'work' });
    s.add({ title: 'Payday', date: d(Math.min(28, 28)), allDay: true, calendar: 'personal', recurrence: { freq: 'MONTHLY' } });
    s.add({ title: 'Project review', date: d(10), start: '09:15', duration: 60, calendar: 'work' }); // clashes w/ standup
    store = s;
    persist();
  }

  // ---- rendering ---------------------------------------------------------
  const MONTHS = C.MONTH_NAMES;

  function render() {
    $('monthlabel').textContent = `${MONTHS[view.m - 1]} ${view.y}`;
    renderWeekhead();
    renderGrid();
    renderConflicts();
    renderUpNext();
    renderCalFilters();
    renderLegend();
  }

  function renderWeekhead() {
    const wh = $('weekhead');
    wh.innerHTML = '';
    for (const name of C.weekdayHeaders(weekStart)) {
      const el = document.createElement('div');
      el.textContent = name;
      wh.appendChild(el);
    }
  }

  function windowForGrid() {
    const first = C.fmtDate(view.y, view.m, 1);
    return { from: C.addDays(first, -7), to: C.addDays(first, 45) };
  }

  function visibleOccurrences() {
    const { from, to } = windowForGrid();
    return store.queryRange(from, to).filter((o) => !hiddenCals.has(o.calendar));
  }

  function renderGrid() {
    const occs = visibleOccurrences();
    const cells = C.monthGrid(view.y, view.m, occs, weekStart);
    const conflictKeys = conflictKeySet(occs);
    const grid = $('grid');
    grid.innerHTML = '';
    const today = todayStr();

    for (const cell of cells) {
      const el = document.createElement('div');
      el.className = 'cell' + (cell.inMonth ? '' : ' out') + (cell.date === today ? ' today' : '');
      el.dataset.date = cell.date;

      const head = document.createElement('div');
      head.innerHTML = `<span class="daynum">${cell.d}</span>`;
      if (cell.occurrences.length > 3) {
        const more = document.createElement('span');
        more.className = 'count';
        more.textContent = cell.occurrences.length;
        head.appendChild(more);
      }
      el.appendChild(head);

      const shown = cell.occurrences.slice(0, 3);
      for (const o of shown) el.appendChild(chip(o, conflictKeys));
      if (cell.occurrences.length > 3) {
        const more = document.createElement('span');
        more.className = 'chip-more';
        more.textContent = `+${cell.occurrences.length - 3} more`;
        el.appendChild(more);
      }

      el.addEventListener('click', (e) => {
        if (e.target.closest('.chip')) return;
        openEditor(null, cell.date);
      });
      grid.appendChild(el);
    }
  }

  function chip(o, conflictKeys) {
    const el = document.createElement('span');
    el.className = `chip cal-${cssCal(o.calendar)}` + (o.allDay ? ' allday' : '') +
      (conflictKeys.has(occKey(o)) ? ' conflict' : '');
    const rep = o.isRecurring ? '<span class="rep">↻ </span>' : '';
    if (o.allDay) el.innerHTML = `${rep}${escapeHtml(o.title)}`;
    else el.innerHTML = `${rep}<span class="time">${C.fmtTime(o.start)}</span>${escapeHtml(o.title)}`;
    el.title = `${C.formatOccurrence(o)}${o.location ? '  @ ' + o.location : ''}`;
    el.addEventListener('click', (e) => { e.stopPropagation(); openEditor(o); });
    return el;
  }

  function cssCal(name) { return ['work', 'personal', 'default'].includes(name) ? name : 'default'; }
  function occKey(o) { return `${o.eventId}@${o.date}#${o.start}`; }

  function conflictKeySet(occs) {
    const set = new Set();
    for (const [a, b] of C.findConflicts(occs)) { set.add(occKey(a)); set.add(occKey(b)); }
    return set;
  }

  function renderConflicts() {
    const { from, to } = { from: C.fmtDate(view.y, view.m, 1), to: C.addDays(C.fmtDate(view.y, view.m, 1), C.daysInMonth(view.y, view.m)) };
    const occs = store.queryRange(from, to).filter((o) => !hiddenCals.has(o.calendar));
    const conflicts = C.findConflicts(occs);
    const box = $('conflicts');
    if (!conflicts.length) { box.textContent = 'No overlapping events.'; return; }
    box.innerHTML = '';
    const seen = new Set();
    for (const [a, b] of conflicts) {
      const key = a.date;
      const div = document.createElement('div');
      div.className = 'clash';
      div.innerHTML = `<b>${a.date}</b>${escapeHtml(a.title)} <span class="time">(${a.allDay ? 'all day' : C.fmtTime(a.start)})</span>` +
        ` ✕ ${escapeHtml(b.title)} <span class="time">(${b.allDay ? 'all day' : C.fmtTime(b.start)})</span>`;
      box.appendChild(div);
      seen.add(key);
    }
  }

  function renderUpNext() {
    const now = new Date();
    const n = store.nextUp(todayStr(), now.getHours() * 60 + now.getMinutes());
    const box = $('upnext');
    if (!n) { box.textContent = 'Nothing coming up.'; return; }
    const p = C.parseDate(n.date);
    const when = `${C.WEEKDAY_FULL[C.dayOfWeek(p.y, p.m, p.d)]} ${n.date}` + (n.allDay ? ', all day' : `, ${C.fmtTime(n.start)}`);
    box.innerHTML = `<strong>${escapeHtml(n.title)}</strong><div class="when">${when}${n.location ? ' · ' + escapeHtml(n.location) : ''}</div>`;
  }

  function renderCalFilters() {
    const cals = new Set(['default', 'work', 'personal']);
    for (const r of store.all()) cals.add(r.calendar);
    const box = $('calfilters');
    box.innerHTML = '';
    for (const name of cals) {
      const label = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = !hiddenCals.has(name);
      cb.addEventListener('change', () => { cb.checked ? hiddenCals.delete(name) : hiddenCals.add(name); render(); });
      const dot = document.createElement('span');
      dot.className = 'dot'; dot.style.background = `var(--cal-${cssCal(name)})`;
      label.appendChild(cb); label.appendChild(dot);
      label.appendChild(document.createTextNode(name));
      box.appendChild(label);
    }
  }

  function renderLegend() {
    $('legend').innerHTML = ['default', 'work', 'personal']
      .map((c) => `<span><span class="dot" style="background:var(--cal-${c})"></span>${c}</span>`).join('');
  }

  // ---- editor ------------------------------------------------------------
  function buildBydayButtons() {
    const wrap = $('f-byday');
    wrap.innerHTML = '';
    for (let w = 0; w < 7; w++) {
      const b = document.createElement('span');
      b.className = 'd'; b.textContent = C.WEEKDAY_NAMES[w]; b.dataset.w = w;
      b.addEventListener('click', () => {
        const n = +b.dataset.w;
        if (bydaySel.has(n)) { bydaySel.delete(n); b.classList.remove('on'); }
        else { bydaySel.add(n); b.classList.add('on'); }
        updateRecurUI();
      });
      wrap.appendChild(b);
    }
  }

  function openEditor(occ, dateHint) {
    $('form-err').hidden = true;
    bydaySel = new Set();
    document.querySelectorAll('#f-byday .d').forEach((d) => d.classList.remove('on'));

    if (occ) {
      // editing an existing event (by its occurrence)
      const row = store.get(occ.eventId);
      editing = { id: occ.eventId, originalDate: occ.originalDate };
      $('modal-title').textContent = 'Edit event';
      $('btn-delete').hidden = false;
      $('f-title').value = occ.title;
      $('f-date').value = occ.date;
      $('f-allday').checked = row.allDay;
      $('f-start').value = C.fmtTime(row.allDay ? 540 : occ.start);
      $('f-dur').value = row.allDay ? Math.round(row.duration / 1440) * 1440 : occ.duration;
      $('f-cal').value = row.calendar;
      $('f-loc').value = row.location || '';
      $('f-notes').value = row.notes || '';
      const r = row.recurrence;
      $('f-freq').value = r ? r.freq : '';
      $('f-interval').value = r ? r.interval : 1;
      if (r && r.byWeekday) { bydaySel = new Set(r.byWeekday); document.querySelectorAll('#f-byday .d').forEach((d) => { if (bydaySel.has(+d.dataset.w)) d.classList.add('on'); }); }
      if (r && r.count) { $('f-end').value = 'count'; $('f-count').value = r.count; }
      else if (r && r.until) { $('f-end').value = 'until'; $('f-until').value = r.until; }
      else $('f-end').value = 'never';
      $('scope-wrap').hidden = !row.recurrence;
    } else {
      editing = null;
      $('modal-title').textContent = 'New event';
      $('btn-delete').hidden = true;
      $('f-title').value = '';
      $('f-date').value = dateHint || todayStr();
      $('f-allday').checked = false;
      $('f-start').value = '09:00';
      $('f-dur').value = 60;
      $('f-cal').value = 'default';
      $('f-loc').value = '';
      $('f-notes').value = '';
      $('f-freq').value = '';
      $('f-interval').value = 1;
      $('f-end').value = 'never';
      $('scope-wrap').hidden = true;
    }
    syncAllday();
    updateRecurUI();
    $('backdrop').hidden = false;
    $('f-title').focus();
  }

  function closeEditor() { $('backdrop').hidden = true; editing = null; }

  function syncAllday() {
    const allday = $('f-allday').checked;
    document.querySelectorAll('.row.timed').forEach((r) => r.style.display = allday ? 'none' : 'flex');
    // Keep the (now hidden) duration field coherent: all-day events are measured
    // in whole days, timed events in minutes.
    const dur = parseInt($('f-dur').value, 10) || 0;
    if (allday && dur < 1440) $('f-dur').value = 1440;
    if (!allday && dur >= 1440) $('f-dur').value = 60;
  }

  function updateRecurUI() {
    const freq = $('f-freq').value;
    const units = { DAILY: 'day(s)', WEEKLY: 'week(s)', MONTHLY: 'month(s)', YEARLY: 'year(s)' };
    $('interval-unit').textContent = units[freq] || '—';
    $('f-byday-wrap').style.display = freq === 'WEEKLY' ? 'flex' : 'none';
    const end = $('f-end').value;
    $('f-count-wrap').hidden = end !== 'count';
    $('f-until-wrap').hidden = end !== 'until';
    document.querySelectorAll('.recur .row, .recur .ends, .recur-desc, .recur .byday').forEach((e) => {});
    const disabled = !freq;
    $('f-interval').disabled = disabled; $('f-end').disabled = disabled;
    $('recur-desc').textContent = freq ? C.describeRecurrence(readRecurrence()) + '.' : 'Does not repeat.';
  }

  function readRecurrence() {
    const freq = $('f-freq').value;
    if (!freq) return null;
    const rule = { freq, interval: Math.max(1, parseInt($('f-interval').value, 10) || 1) };
    if (freq === 'WEEKLY' && bydaySel.size) rule.byWeekday = [...bydaySel].sort((a, b) => a - b);
    const end = $('f-end').value;
    if (end === 'count') rule.count = Math.max(1, parseInt($('f-count').value, 10) || 1);
    else if (end === 'until' && $('f-until').value) rule.until = $('f-until').value;
    return rule;
  }

  function readForm() {
    const allDay = $('f-allday').checked;
    const ev = {
      title: $('f-title').value,
      date: $('f-date').value,
      allDay,
      calendar: $('f-cal').value,
      location: $('f-loc').value,
      notes: $('f-notes').value,
    };
    if (allDay) ev.duration = Math.max(1, parseInt($('f-dur').value, 10) || 1440);
    else { ev.start = $('f-start').value; ev.duration = Math.max(1, parseInt($('f-dur').value, 10) || 60); }
    const r = readRecurrence();
    if (r) ev.recurrence = r;
    return ev;
  }

  function saveEvent(e) {
    e.preventDefault();
    const scope = (document.querySelector('input[name=scope]:checked') || {}).value || 'all';
    try {
      const data = readForm();
      if (editing) {
        const row = store.get(editing.id);
        if (row.recurrence && scope === 'one') {
          // override just this occurrence (keep the series, move/retitle one slot)
          store.overrideOccurrence(editing.id, editing.originalDate, {
            date: data.date,
            start: data.allDay ? undefined : C.parseTime(data.start),
            duration: data.duration,
            title: data.title,
          });
        } else {
          store.update(editing.id, data);
        }
      } else {
        store.add(data);
      }
      persist();
      closeEditor();
      render();
    } catch (err) {
      const box = $('form-err');
      box.textContent = err.message;
      box.hidden = false;
    }
  }

  function deleteEvent() {
    if (!editing) return;
    const row = store.get(editing.id);
    const scope = (document.querySelector('input[name=scope]:checked') || {}).value || 'all';
    if (row.recurrence && scope === 'one') {
      store.cancelOccurrence(editing.id, editing.originalDate);
    } else {
      store.remove(editing.id);
    }
    persist();
    closeEditor();
    render();
  }

  // ---- import / export ---------------------------------------------------
  function exportDb() {
    const blob = new Blob([store.serialize()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `calendar-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function importDb(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try { store = C.EventStore.deserialize(String(reader.result)); persist(); render(); }
      catch (e) { alert('Could not import: ' + e.message); }
    };
    reader.readAsText(file);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---- wire up -----------------------------------------------------------
  function init() {
    buildBydayButtons();
    $('prev').onclick = () => { view.m--; if (view.m < 1) { view.m = 12; view.y--; } render(); };
    $('next').onclick = () => { view.m++; if (view.m > 12) { view.m = 1; view.y++; } render(); };
    $('btn-today').onclick = () => { view = firstOfThisMonth(); render(); };
    $('btn-new').onclick = () => openEditor(null, todayStr());
    $('weekstart').onchange = (e) => { weekStart = +e.target.value; render(); };
    $('btn-export').onclick = exportDb;
    $('btn-import').onclick = () => $('file-import').click();
    $('file-import').onchange = (e) => { if (e.target.files[0]) importDb(e.target.files[0]); e.target.value = ''; };
    $('btn-demo').onclick = () => { if (store.size === 0 || confirm('Replace the current calendar with sample data?')) seedDemo(), render(); };

    $('modal-close').onclick = closeEditor;
    $('btn-cancel').onclick = closeEditor;
    $('backdrop').addEventListener('click', (e) => { if (e.target === $('backdrop')) closeEditor(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('backdrop').hidden) closeEditor(); });
    $('f-allday').onchange = () => { syncAllday(); updateRecurUI(); };
    $('f-freq').onchange = updateRecurUI;
    $('f-interval').oninput = updateRecurUI;
    $('f-end').onchange = updateRecurUI;
    $('f-count').oninput = updateRecurUI;
    $('f-until').onchange = updateRecurUI;
    $('event-form').onsubmit = saveEvent;
    $('btn-delete').onclick = deleteEvent;

    if (store.size === 0) seedDemo();
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
