/*
 * script.js — browser UI for the TV Show Tracker.
 * All logic lives in tv-core.js (window.TVCore); this file is glue + rendering.
 * Library persists in localStorage. "Now" can be pinned with the picker so
 * reminders/airings are reproducible; otherwise the real clock is used.
 */
'use strict';
(function () {
  const TV = window.TVCore;
  const LS_KEY = 'tv-show-tracker:v1';
  const $ = (s) => document.querySelector(s);

  let store = load();
  let editingId = null;
  let pinnedNow = null; // epoch minutes UTC, or null for live

  /* ---- persistence ---- */
  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return TV.TVStore.fromJSON(JSON.parse(raw));
    } catch (e) { /* ignore corrupt/blocked storage */ }
    return new TV.TVStore();
  }
  function persist() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(store.toJSON())); } catch (e) { /* ignore */ }
  }

  /* ---- now ---- */
  function nowEpochMin() {
    if (pinnedNow != null) return pinnedNow;
    return Math.floor(Date.now() / 60000);
  }
  // A datetime-local value is local wall time; convert using the browser's offset
  // so "now" means what the user sees. getTimezoneOffset is minutes behind UTC.
  function datetimeLocalToEpochMin(val) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(val);
    if (!m) return null;
    const browserOffsetMin = -new Date().getTimezoneOffset(); // east-of-UTC
    return TV.localToEpochMin(+m[1], +m[2], +m[3], (+m[4]) * 60 + (+m[5]), browserOffsetMin);
  }

  /* ---- rendering ---- */
  function render() {
    renderCards();
    renderReminders();
    renderUpcoming();
    renderTable();
  }

  function renderCards() {
    const shows = store.shows;
    let watched = 0, caught = 0, watching = 0;
    for (const s of shows) {
      const p = TV.progress(s);
      watched += p.watched;
      if (p.caughtUp) caught++;
      if (s.status === 'watching') watching++;
    }
    $('#cShows').textContent = shows.length;
    $('#cWatching').textContent = watching;
    $('#cWatched').textContent = watched;
    $('#cCaught').textContent = caught;
  }

  function renderReminders() {
    const due = store.dueReminders(nowEpochMin());
    const panel = $('#reminderPanel'), list = $('#reminderList');
    if (!due.length) { panel.hidden = true; list.innerHTML = ''; return; }
    panel.hidden = false;
    list.innerHTML = '';
    for (const r of due) {
      const li = document.createElement('li');
      const main = document.createElement('div');
      main.innerHTML = `<b>${esc(r.title)}</b>${r.episode ? ' ' + r.episode : ''} starts in ${r.startsInMin} min${r.channel ? ' on ' + esc(r.channel) : ''}`;
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = TV.formatAiring(r.airingEpochMin, r.offsetMin);
      li.appendChild(main); li.appendChild(meta);
      list.appendChild(li);
    }
  }

  function renderUpcoming() {
    const rows = store.upcoming(nowEpochMin(), 14 * TV.MINS_PER_DAY);
    const ul = $('#upcomingList');
    ul.innerHTML = '';
    if (!rows.length) { ul.innerHTML = '<li class="empty">No scheduled airings in the next 14 days.</li>'; return; }
    for (const r of rows) {
      const li = document.createElement('li');
      const left = document.createElement('div');
      left.innerHTML = `<span class="name">${esc(r.title)}</span>` +
        (r.episode ? ` <span class="ep">${r.episode}</span>` : '') +
        (r.channel ? ` <span class="submon">on ${esc(r.channel)}</span>` : '');
      const right = document.createElement('div');
      right.className = 'when';
      right.textContent = TV.formatAiring(r.airingEpochMin, r.offsetMin);
      li.appendChild(left); li.appendChild(right);
      ul.appendChild(li);
    }
  }

  function renderTable() {
    const filter = $('#statusFilter').value;
    let shows = store.shows.slice().sort((a, b) => a.title.localeCompare(b.title));
    if (filter) shows = shows.filter((s) => s.status === filter);
    const tbody = $('#rows');
    tbody.innerHTML = '';
    $('#emptyMsg').hidden = store.shows.length > 0;
    const now = nowEpochMin();

    for (const s of shows) {
      const p = TV.progress(s);
      const next = TV.nextUnwatched(s);
      const active = s.status !== 'completed' && s.status !== 'dropped';
      const nextAir = active ? TV.nextAiringFrom(s, now) : null;
      const tr = document.createElement('tr');

      tr.innerHTML =
        `<td class="title-cell">${esc(s.title)}<span class="pill ${s.status}" style="margin-left:.4rem">${s.status}</span>` +
          (s.note ? `<div class="note-cell">${esc(s.note)}</div>` : '') + `</td>` +
        `<td>${esc(s.channel) || '—'}</td>` +
        `<td class="submon">${TV.hasSchedule(s) ? TV.WEEKDAY_ABBR[s.airWeekday] + ' ' + TV.formatTime(s.airTime) + ' ' + TV.formatOffset(s.offsetMin) : '—'}</td>` +
        `<td><div class="pbar ${p.caughtUp ? 'done' : ''}"><span style="width:${p.pct}%"></span></div>` +
          `<div class="ptext mono">${p.watched}/${p.total} · ${p.pct}%</div></td>` +
        `<td class="mono">${next ? TV.formatEp(next.season, next.episode) : '—'}</td>` +
        `<td class="submon">${nextAir != null ? TV.formatAiring(nextAir, s.offsetMin) : '—'}</td>`;

      const actions = document.createElement('td');
      actions.className = 'r';
      const nextBtn = mkBtn('+1 ep', 'iconbtn', () => { store.watchNext(s.id); persist(); render(); });
      nextBtn.disabled = p.caughtUp;
      if (p.caughtUp) nextBtn.title = 'Caught up';
      const editBtn = mkBtn('Edit', 'iconbtn', () => startEdit(s.id));
      const delBtn = mkBtn('✕', 'iconbtn danger', () => { if (confirm('Delete "' + s.title + '"?')) { store.remove(s.id); persist(); render(); } });
      actions.append(nextBtn, editBtn, delBtn);
      tr.appendChild(actions);
      tbody.appendChild(tr);
    }
  }

  function mkBtn(label, cls, onclick) {
    const b = document.createElement('button');
    b.className = cls; b.textContent = label; b.type = 'button';
    b.style.marginLeft = '.3rem';
    b.addEventListener('click', onclick);
    return b;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ---- form (add / edit) ---- */
  function formValues() {
    const f = $('#form');
    const g = (n) => f.elements[n].value.trim();
    const seasons = g('seasons').split(/[\s,|]+/).filter(Boolean).map(Number);
    return {
      title: g('title'),
      channel: g('channel'),
      offset: parseInt(g('offset'), 10),
      airWeekday: g('airWeekday') === '' ? null : parseInt(g('airWeekday'), 10),
      airTime: g('airWeekday') === '' ? null : (g('airTime') || null),
      episodeCounts: seasons,
      watched: g('watched') === '' ? 0 : parseInt(g('watched'), 10),
      premiere: g('premiere') || null,
      leadMinutes: g('leadMinutes') === '' ? 30 : parseInt(g('leadMinutes'), 10),
      status: g('status'),
      note: g('note'),
    };
  }

  function startEdit(id) {
    const s = store.get(id);
    if (!s) return;
    editingId = id;
    const f = $('#form');
    f.elements.title.value = s.title;
    f.elements.channel.value = s.channel;
    f.elements.offset.value = String(s.offsetMin);
    f.elements.airWeekday.value = s.airWeekday == null ? '' : String(s.airWeekday);
    f.elements.airTime.value = s.airTime == null ? '21:00' : TV.formatTime(s.airTime);
    f.elements.seasons.value = s.episodeCounts.join(' ');
    f.elements.watched.value = String(s.watched);
    f.elements.premiere.value = s.premiere ? TV.formatDate(s.premiere.y, s.premiere.m, s.premiere.d) : '';
    f.elements.leadMinutes.value = String(s.leadMinutes);
    f.elements.status.value = s.status;
    f.elements.note.value = s.note;
    $('#submitBtn').textContent = 'Save changes';
    $('#cancelEdit').hidden = false;
    f.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function resetForm() {
    editingId = null;
    $('#form').reset();
    $('#form').elements.offset.value = '-300';
    $('#form').elements.airTime.value = '21:00';
    $('#form').elements.leadMinutes.value = '30';
    $('#submitBtn').textContent = 'Add show';
    $('#cancelEdit').hidden = true;
  }

  $('#form').addEventListener('submit', (e) => {
    e.preventDefault();
    let vals;
    try { vals = formValues(); } catch (err) { alert(err.message); return; }
    try {
      if (editingId != null) store.update(editingId, vals);
      else store.add(vals, nowEpochMin());
    } catch (err) { alert('Could not save: ' + err.message); return; }
    persist(); resetForm(); render();
  });
  $('#cancelEdit').addEventListener('click', resetForm);
  $('#statusFilter').addEventListener('change', renderTable);

  /* ---- toolbar ---- */
  $('#seed').addEventListener('click', () => {
    if (store.shows.length && !confirm('Replace the current library with the sample set?')) return;
    store = new TV.TVStore();
    const samples = [
      { title: 'Severance', channel: 'Apple TV+', offset: '-05:00', airWeekday: 'Fri', airTime: '00:00', episodeCounts: [9, 10], watched: 9, premiere: '2022-02-18', leadMinutes: 30, note: 'Lumon Industries' },
      { title: 'The Last of Us', channel: 'HBO', offset: '-05:00', airWeekday: 'Sun', airTime: '21:00', episodeCounts: [9, 7], watched: 9, premiere: '2023-01-15', leadMinutes: 15 },
      { title: 'Shogun', channel: 'FX', offset: '-05:00', airWeekday: 'Tue', airTime: '22:00', episodeCounts: [10], watched: 10, premiere: '2024-02-27', status: 'completed', note: 'limited series' },
      { title: 'Andor', channel: 'Disney+', offset: '-05:00', airWeekday: 'Wed', airTime: '00:00', episodeCounts: [12, 12], watched: 12, premiere: '2022-09-21', leadMinutes: 60 },
      { title: 'The Bear', channel: 'FX', offset: '-05:00', airWeekday: 'Thu', airTime: '00:00', episodeCounts: [8, 10, 10], watched: 15, premiere: '2022-06-23', leadMinutes: 30, note: 'yes chef' },
    ];
    for (const s of samples) store.add(s, nowEpochMin());
    persist(); render();
  });

  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([TV.toCSV(store.shows)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'tv-shows.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('#importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { shows, errors } = TV.fromCSV(String(reader.result));
      for (const s of shows) store.add(s, nowEpochMin());
      persist(); render();
      let msg = 'Imported ' + shows.length + ' show(s).';
      if (errors.length) msg += '\n' + errors.length + ' row(s) skipped:\n' + errors.map((x) => '  row ' + x.row + ': ' + x.message).join('\n');
      alert(msg);
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  $('#nowInput').addEventListener('change', (e) => {
    const em = datetimeLocalToEpochMin(e.target.value);
    pinnedNow = em;
    render();
  });
  $('#nowReset').addEventListener('click', () => { pinnedNow = null; $('#nowInput').value = ''; render(); });

  render();
})();
