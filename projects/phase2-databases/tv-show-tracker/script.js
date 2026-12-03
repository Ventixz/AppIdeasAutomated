/*
 * script.js — the browser UI for the TV Show Tracker.
 * All date/schedule/reminder logic lives in tracker-core.js; this file is only
 * wiring, rendering and localStorage persistence.
 */
'use strict';
(function () {
  const C = window.TrackerCore;
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'tv-show-tracker-v1';

  let store = new C.TrackerStore();
  let selectedId = null;

  /* ---- persistence ---- */
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) store = new C.TrackerStore(raw);
    } catch (e) { console.warn('load failed', e); }
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, store.serialize()); } catch (e) { console.warn('save failed', e); }
  }

  /* ---- "today" (pinnable for demos) ---- */
  function todayStr() {
    const v = $('today').value;
    if (v && C.isValidDate(v)) return v;
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2200);
  }

  /* ---- rendering ---- */
  function renderAll() { renderStats(); renderShowList(); renderDetail(); renderSchedule(); renderReminders(); save(); }

  function renderStats() {
    const s = store.stats();
    const h = Math.floor(s.unwatchedMinutes / 60), m = s.unwatchedMinutes % 60;
    const cards = [
      { n: s.totalShows, l: 'shows tracked', sub: s.running + ' running' },
      { n: s.totalEpisodes, l: 'episodes', sub: s.watched + ' watched' },
      { n: s.unwatched, l: 'to watch', sub: h + 'h ' + m + 'm backlog' },
      { n: store.dueReminders({ asOf: todayStr(), lead: +($('leadDays').value || 1) }).length, l: 'reminders due', sub: 'in the lead window' },
    ];
    $('statCards').innerHTML = cards.map(c =>
      `<div class="card"><div class="n">${c.n}</div><div class="l">${c.l}</div><div class="sub">${c.sub}</div></div>`).join('');
  }

  function statusPill(status) { return `<span class="pill ${status}">${status}</span>`; }

  function renderShowList() {
    const q = $('search').value;
    const rows = store.searchShows(q);
    const host = $('showList');
    if (!rows.length) { host.innerHTML = `<li class="empty" style="padding:24px">No shows${q ? ' match “' + escapeHtml(q) + '”' : ' yet'}.</li>`; return; }
    host.innerHTML = rows.map(s => {
      const p = store.progress(s.id);
      return `<li><button class="show-item ${s.id === selectedId ? 'active' : ''}" data-id="${s.id}">
        <div class="t">${escapeHtml(s.title)}</div>
        <div class="meta">${statusPill(s.status)}${s.network ? '<span>' + escapeHtml(s.network) + '</span>' : ''}<span>${p.watched}/${p.total}</span></div>
        <div class="mini-progress"><i style="width:${p.percent}%"></i></div>
      </button></li>`;
    }).join('');
    host.querySelectorAll('.show-item').forEach(b =>
      b.addEventListener('click', () => { selectedId = +b.dataset.id; renderShowList(); renderDetail(); }));
  }

  function renderDetail() {
    const show = selectedId != null ? store.getShow(selectedId) : null;
    if (!show) { $('detail').hidden = true; $('detailEmpty').hidden = false; return; }
    $('detailEmpty').hidden = true; $('detail').hidden = false;
    $('dTitle').textContent = show.title;
    $('dMeta').innerHTML = statusPill(show.status) +
      (show.network ? ' · ' + escapeHtml(show.network) : '') + (show.genre ? ' · ' + escapeHtml(show.genre) : '');
    const p = store.progress(show.id);
    $('dProgressFill').style.width = p.percent + '%';
    $('dProgressText').textContent = p.watched + ' / ' + p.total + ' watched (' + p.percent + '%)';
    const nx = store.nextUnwatched(show.id, { airedBy: todayStr() });
    const nxAny = store.nextUnwatched(show.id);
    if (nx) $('dNext').innerHTML = 'Next up: <b>' + C.epCode(nx) + '</b>' + (nx.title ? ' — ' + escapeHtml(nx.title) : '');
    else if (nxAny) $('dNext').innerHTML = 'Caught up to air date — next is <b>' + C.epCode(nxAny) + '</b> on ' + (nxAny.airDate || 'TBA');
    else $('dNext').innerHTML = '🎉 All caught up!';

    const eps = store.episodesOf(show.id);
    $('epBody').innerHTML = eps.map(e => `
      <tr class="${e.watched ? 'watched' : ''}">
        <td class="checkcell"><input type="checkbox" data-ep="${e.id}" ${e.watched ? 'checked' : ''}></td>
        <td class="code">${C.epCode(e)}</td>
        <td class="date">${e.airDate || '—'}</td>
        <td class="ep-title">${escapeHtml(e.title || '')}${e.runtime ? ' <span class="date">· ' + e.runtime + 'm</span>' : ''}</td>
        <td><button class="rowdel" data-del="${e.id}" title="Delete episode">✕</button></td>
      </tr>`).join('') || `<tr><td colspan="5" class="empty" style="padding:18px">No episodes yet.</td></tr>`;

    $('epBody').querySelectorAll('input[type=checkbox]').forEach(cb =>
      cb.addEventListener('change', () => { store.markWatchedById(+cb.dataset.ep, cb.checked); renderAll(); }));
    $('epBody').querySelectorAll('[data-del]').forEach(b =>
      b.addEventListener('click', () => { store.removeEpisode(+b.dataset.del); renderAll(); }));
  }

  function renderSchedule() {
    const days = clampInt($('windowDays').value, 1, 60, 7);
    const sched = store.schedule({ asOf: todayStr(), days });
    const host = $('schedule');
    if (!sched.length) { host.innerHTML = `<p class="hint">Nothing airing in the next ${days} days.</p>`; return; }
    host.innerHTML = sched.map(day => {
      const d0 = day.episodes[0].daysUntil;
      const soon = d0 <= 1 ? ` · <span class="soon">${d0 === 0 ? 'today' : 'tomorrow'}</span>` : '';
      return `<div class="sched-day"><div class="d">${day.weekday} ${day.date}${soon}</div>` +
        day.episodes.map(e => `<div class="sched-ep"><span class="s">${escapeHtml(e.showTitle)}</span>
          <span class="c">${C.epCode(e)}</span>${e.title ? ' — ' + escapeHtml(e.title) : ''}
          <div class="n">${e.network ? escapeHtml(e.network) + ' · ' : ''}in ${e.daysUntil}d</div></div>`).join('') +
        `</div>`;
    }).join('');
  }

  function renderReminders() {
    const lead = clampInt($('leadDays').value, 0, 30, 1);
    const asOf = todayStr();
    const due = store.dueReminders({ asOf, lead });
    const sent = store.dueReminders({ asOf, lead, includeSent: true }).filter(e => store.reminded[e.id]);
    const host = $('reminders');
    const all = [...due.map(e => ({ e, sent: false })), ...sent.map(e => ({ e, sent: true }))]
      .sort((a, b) => C.toOrdinal(a.e.airDate) - C.toOrdinal(b.e.airDate));
    if (!all.length) { host.innerHTML = `<p class="hint">No unwatched episodes airing within ${lead} day(s).</p>`; $('sendRemindersBtn').hidden = true; return; }
    host.innerHTML = all.map(({ e, sent }) => {
      const when = e.daysUntil === 0 ? 'airs today' : 'airs in ' + e.daysUntil + ' day(s)';
      return `<div class="rem ${sent ? 'sent' : ''}">
        <span class="s">${escapeHtml(e.showTitle)}</span> <span class="c">${C.epCode(e)}</span>
        ${e.title ? '— ' + escapeHtml(e.title) : ''}
        <div class="when">${sent ? '✓ reminder sent' : when + ' · ' + e.airDate}</div></div>`;
    }).join('');
    $('sendRemindersBtn').hidden = due.length === 0;
    $('sendRemindersBtn').textContent = 'Send ' + due.length + ' reminder' + (due.length === 1 ? '' : 's');
  }

  /* ---- helpers ---- */
  function clampInt(v, lo, hi, dflt) { const n = parseInt(v, 10); if (isNaN(n)) return dflt; return Math.max(lo, Math.min(hi, n)); }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  /* ---- events ---- */
  $('sampleBtn').addEventListener('click', () => {
    if (store.shows.length && !confirm('Replace the current library with the sample?')) return;
    store = new C.TrackerStore();
    seedSample();
    selectedId = store.shows[0] ? store.shows[0].id : null;
    renderAll(); toast('Sample library loaded');
  });

  $('showForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    try {
      const s = store.addShow({ title: $('sTitle').value, network: $('sNetwork').value, status: $('sStatus').value, genre: $('sGenre').value });
      selectedId = s.id; $('showForm').reset();
      document.querySelector('.addshow').open = false;
      renderAll(); toast('Added “' + s.title + '”');
    } catch (e) { toast(e.message); }
  });

  $('epForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (selectedId == null) return;
    try {
      store.addEpisode({
        showId: selectedId, season: $('eSeason').value, number: $('eNumber').value,
        title: $('eTitle').value, airDate: $('eDate').value, runtime: $('eRuntime').value,
      });
      $('eTitle').value = ''; $('eDate').value = ''; $('eRuntime').value = '';
      $('eNumber').value = (parseInt($('eNumber').value, 10) || 0) + 1; // bump for the next add
      renderAll();
    } catch (e) { toast(e.message); }
  });

  $('removeShowBtn').addEventListener('click', () => {
    const show = store.getShow(selectedId);
    if (show && confirm('Remove “' + show.title + '” and all its episodes?')) {
      store.removeShow(selectedId); selectedId = null; renderAll();
    }
  });

  $('sendRemindersBtn').addEventListener('click', () => {
    const batch = store.sendReminders({ asOf: todayStr(), lead: clampInt($('leadDays').value, 0, 30, 1) });
    renderAll(); toast('Sent ' + batch.length + ' reminder' + (batch.length === 1 ? '' : 's'));
  });

  $('exportBtn').addEventListener('click', () => {
    const blob = new Blob([store.exportCSV()], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'tv-shows.csv'; a.click();
    URL.revokeObjectURL(a.href);
  });

  $('importFile').addEventListener('change', (ev) => {
    const file = ev.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = store.importCSV(String(reader.result));
      renderAll();
      toast('Imported ' + res.episodesAdded + ' episode(s)' + (res.errors.length ? ', ' + res.errors.length + ' skipped' : ''));
    };
    reader.readAsText(file);
    ev.target.value = '';
  });

  ['search'].forEach(id => $(id).addEventListener('input', renderShowList));
  ['windowDays'].forEach(id => $(id).addEventListener('input', () => { renderSchedule(); }));
  ['leadDays'].forEach(id => $(id).addEventListener('input', () => { renderStats(); renderReminders(); }));
  $('today').addEventListener('change', renderAll);

  /* ---- sample data ---- */
  function seedSample() {
    const base = todayStr();
    const add = (showId, season, number, title, offset, runtime, watched) =>
      store.addEpisode({ showId, season, number, title, airDate: offset == null ? '' : C.addDays(base, offset), runtime, watched });
    const sev = store.addShow({ title: 'Severance', network: 'Apple TV+', status: 'running', genre: 'Thriller' });
    add(sev.id, 1, 1, 'Good News About Hell', -40, 59, true);
    add(sev.id, 2, 1, 'Hello, Ms. Cobel', -7, 52, true);
    add(sev.id, 2, 2, 'Goodbye, Mrs. Selvig', 1, 50, false);
    add(sev.id, 2, 3, 'Who Is Alive?', 8, 50, false);
    const bear = store.addShow({ title: 'The Bear', network: 'FX', status: 'running', genre: 'Drama' });
    add(bear.id, 3, 8, 'Ice Chips', -5, 32, true);
    add(bear.id, 3, 9, 'Apologies', 2, 38, false);
    add(bear.id, 3, 10, 'Forever', 2, 41, false);
    const ted = store.addShow({ title: 'Ted Lasso', network: 'Apple TV+', status: 'ended', genre: 'Comedy' });
    add(ted.id, 3, 11, 'Mom City', -210, 61, false);
    add(ted.id, 3, 12, 'So Long, Farewell', -203, 75, false);
    const pyn = store.addShow({ title: 'Pluribus', network: 'Apple TV+', status: 'upcoming', genre: 'Sci-Fi' });
    add(pyn.id, 1, 1, 'Pilot', 5, 60, false);
  }

  /* ---- boot ---- */
  load();
  if (!store.shows.length) seedSample();
  selectedId = store.shows[0] ? store.shows[0].id : null;
  renderAll();
})();
