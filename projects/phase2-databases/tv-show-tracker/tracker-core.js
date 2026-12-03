/*
 * tracker-core.js — the engine and "database" for the TV Show Tracker.
 *
 * One dependency-free module, shared by the browser UI, the CLI and the tests.
 * It holds the three things that make a TV tracker correct rather than merely
 * plausible:
 *
 *   1. EPISODE ORDER IS (season, number), NOT AIR DATE. "What do I watch next"
 *      follows production order; a special that aired between seasons, or a
 *      pilot re-run with a later date, must not jump the queue. Sorting by air
 *      date gets this subtly wrong, so "next unwatched" walks (season, number).
 *   2. SCHEDULE MATH IS TIMEZONE-FREE INTEGER DATE ARITHMETIC. Air dates are
 *      date-only (YYYY-MM-DD). "Airs in the next N days" is computed on day
 *      ordinals, never by subtracting host Date objects (which drift across
 *      DST and time zones). addDays / daysBetween are exact inverses.
 *   3. REMINDERS FIRE EXACTLY ONCE. The task is "email me before a show airs".
 *      dueReminders(asOf, lead) is a pure read; sendReminders(...) returns the
 *      same batch AND records each episode as reminded, so calling it again for
 *      the same window returns nothing. The reminder log is part of the store.
 *
 * Runs in Node (module.exports) and the browser (window.TrackerCore).
 */
'use strict';

/* =========================================================================
 * Dates — timezone-free. Every date is a YYYY-MM-DD string; all arithmetic
 * goes through a day ordinal (days since 1970-01-01) so spans are exact and
 * never routed through a host Date object.
 * ========================================================================= */

function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
function daysInMonth(y, m) {
  if (m < 1 || m > 12) throw new Error('daysInMonth: month out of range');
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}
function pad2(n) { return String(n).padStart(2, '0'); }
function pad4(n) { const neg = n < 0; return (neg ? '-' : '') + String(Math.abs(n)).padStart(4, '0'); }

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function parseDate(s) {
  const m = DATE_RE.exec(String(s));
  if (!m) throw new Error('date: expected YYYY-MM-DD, got "' + s + '"');
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12) throw new Error('date: bad month in "' + s + '"');
  if (d < 1 || d > daysInMonth(y, mo)) throw new Error('date: bad day in "' + s + '"');
  return { y, m: mo, d };
}
function isValidDate(s) { try { parseDate(s); return true; } catch (_) { return false; } }

// Days since 1970-01-01 (Howard Hinnant's days_from_civil).
function toOrdinal(dateStr) {
  const { y, m, d } = typeof dateStr === 'string' ? parseDate(dateStr) : dateStr;
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor((yy >= 0 ? yy : yy - 399) / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
// Inverse of toOrdinal (civil_from_days): ordinal -> 'YYYY-MM-DD'.
function fromOrdinal(z) {
  z += 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const year = m <= 2 ? y + 1 : y;
  return pad4(year) + '-' + pad2(m) + '-' + pad2(d);
}
function addDays(dateStr, n) { return fromOrdinal(toOrdinal(dateStr) + n); }
function daysBetween(a, b) { return toOrdinal(b) - toOrdinal(a); } // b - a, signed
const WEEKDAYS = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed']; // 1970-01-01 was a Thursday
function weekday(dateStr) { return WEEKDAYS[((toOrdinal(dateStr) % 7) + 7) % 7]; }

/* =========================================================================
 * Records — the shows and episodes the store keeps.
 * ========================================================================= */

const STATUSES = ['running', 'ended', 'upcoming'];

function normalizeShow(s) {
  if (!s || typeof s !== 'object') throw new Error('show: expected object');
  const title = (s.title == null ? '' : String(s.title)).trim();
  if (!title) throw new Error('show: title required');
  const network = (s.network == null ? '' : String(s.network)).trim();
  let status = (s.status == null ? '' : String(s.status)).trim().toLowerCase();
  if (!status) status = 'running';
  if (!STATUSES.includes(status)) throw new Error('show: status must be running|ended|upcoming');
  const genre = (s.genre == null ? '' : String(s.genre)).trim();
  const out = { title, network, status, genre };
  if (s.id != null) out.id = s.id;
  return out;
}

// season/number: non-negative integers (season 0 = specials). number >= 0.
function toInt(v, name) {
  if (typeof v === 'number') { if (!Number.isInteger(v)) throw new Error(name + ': must be an integer'); return v; }
  const s = String(v).trim();
  if (!/^-?\d+$/.test(s)) throw new Error(name + ': must be an integer, got "' + v + '"');
  return parseInt(s, 10);
}

function parseBool(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'watched', 'seen'].includes(s)) return true;
  if (['', '0', 'false', 'no', 'n', 'unwatched', 'unseen'].includes(s)) return false;
  throw new Error('watched: cannot parse "' + v + '"');
}

function normalizeEpisode(e) {
  if (!e || typeof e !== 'object') throw new Error('episode: expected object');
  if (e.showId == null || e.showId === '') throw new Error('episode: showId required');
  const season = toInt(e.season == null ? 1 : e.season, 'season');
  const number = toInt(e.number == null ? 1 : e.number, 'number');
  if (season < 0) throw new Error('episode: season must be >= 0');
  if (number < 0) throw new Error('episode: number must be >= 0');
  const title = (e.title == null ? '' : String(e.title)).trim();
  let airDate = e.airDate == null ? '' : String(e.airDate).trim();
  if (airDate && !isValidDate(airDate)) throw new Error('episode: invalid airDate "' + airDate + '"');
  const runtime = e.runtime == null || e.runtime === '' ? 0 : toInt(e.runtime, 'runtime');
  if (runtime < 0) throw new Error('episode: runtime must be >= 0');
  const watched = e.watched == null ? false : parseBool(e.watched);
  const out = { showId: e.showId, season, number, title, airDate, runtime, watched };
  if (e.id != null) out.id = e.id;
  return out;
}

// Canonical episode ordering: season, then number. (NOT by air date.)
function episodeOrder(a, b) {
  return (a.season - b.season) || (a.number - b.number);
}
// "S02E07" style label.
function epCode(ep) { return 'S' + pad2(ep.season) + 'E' + pad2(ep.number); }

/* =========================================================================
 * TrackerStore — the "database": shows + episodes + a reminder log, with
 * stable ids, JSON persistence, and the schedule/reminder queries.
 * ========================================================================= */

class TrackerStore {
  constructor(state) {
    this.shows = [];        // [{id, title, network, status, genre}]
    this.episodes = [];     // [{id, showId, season, number, title, airDate, runtime, watched}]
    this.reminded = {};     // episodeId -> { at: 'YYYY-MM-DD' }  (reminders already issued)
    this._seq = 0;
    if (state) this._load(state);
  }

  _load(state) {
    const s = typeof state === 'string' ? JSON.parse(state) : state;
    this._seq = s._seq || 0;
    this.shows = [];
    this.episodes = [];
    this.reminded = {};
    for (const raw of (s.shows || [])) {
      const sh = normalizeShow(raw); sh.id = raw.id; this.shows.push(sh);
      if (typeof raw.id === 'number' && raw.id > this._seq) this._seq = raw.id;
    }
    for (const raw of (s.episodes || [])) {
      const ep = normalizeEpisode(raw); ep.id = raw.id; this.episodes.push(ep);
      if (typeof raw.id === 'number' && raw.id > this._seq) this._seq = raw.id;
    }
    if (s.reminded) for (const k of Object.keys(s.reminded)) this.reminded[k] = s.reminded[k];
  }

  toJSON() {
    return {
      _seq: this._seq,
      shows: this.shows.map(s => ({ ...s })),
      episodes: this.episodes.map(e => ({ ...e })),
      reminded: { ...this.reminded },
    };
  }
  serialize() { return JSON.stringify(this.toJSON()); }
  _nextId() { return ++this._seq; }

  /* ---- show CRUD ---- */
  addShow(show) {
    const s = normalizeShow(show);
    s.id = this._nextId();
    this.shows.push(s);
    return s;
  }
  getShow(id) { return this.shows.find(s => s.id === id) || null; }
  findShowByTitle(title) {
    const t = String(title).trim().toLowerCase();
    return this.shows.find(s => s.title.toLowerCase() === t) || null;
  }
  updateShow(id, patch) {
    const s = this.getShow(id);
    if (!s) throw new Error('updateShow: no show #' + id);
    const merged = normalizeShow({ ...s, ...patch, id });
    merged.id = id;
    this.shows[this.shows.indexOf(s)] = merged;
    return merged;
  }
  removeShow(id) {
    const i = this.shows.findIndex(s => s.id === id);
    if (i < 0) return false;
    this.shows.splice(i, 1);
    // cascade: drop episodes and any reminder records for them
    const gone = this.episodes.filter(e => e.showId === id).map(e => e.id);
    this.episodes = this.episodes.filter(e => e.showId !== id);
    for (const eid of gone) delete this.reminded[eid];
    return true;
  }

  // substring match on title (case-insensitive), sorted by title.
  searchShows(query) {
    const q = String(query == null ? '' : query).trim().toLowerCase();
    const rows = q ? this.shows.filter(s => s.title.toLowerCase().includes(q)) : this.shows.slice();
    rows.sort((a, b) => a.title.localeCompare(b.title));
    return rows;
  }

  /* ---- episode CRUD ---- */
  _findEp(showId, season, number) {
    return this.episodes.find(e => e.showId === showId && e.season === season && e.number === number) || null;
  }
  addEpisode(ep) {
    const e = normalizeEpisode(ep);
    if (!this.getShow(e.showId)) throw new Error('addEpisode: no show #' + e.showId);
    if (this._findEp(e.showId, e.season, e.number)) {
      throw new Error('addEpisode: duplicate ' + epCode(e) + ' for show #' + e.showId);
    }
    e.id = this._nextId();
    this.episodes.push(e);
    return e;
  }
  getEpisode(id) { return this.episodes.find(e => e.id === id) || null; }
  updateEpisode(id, patch) {
    const e = this.getEpisode(id);
    if (!e) throw new Error('updateEpisode: no episode #' + id);
    const merged = normalizeEpisode({ ...e, ...patch, id });
    merged.id = id;
    // guard against colliding with another episode's (season, number)
    const clash = this._findEp(merged.showId, merged.season, merged.number);
    if (clash && clash.id !== id) throw new Error('updateEpisode: ' + epCode(merged) + ' already exists');
    this.episodes[this.episodes.indexOf(e)] = merged;
    return merged;
  }
  removeEpisode(id) {
    const i = this.episodes.findIndex(e => e.id === id);
    if (i < 0) return false;
    this.episodes.splice(i, 1);
    delete this.reminded[id];
    return true;
  }

  // Episodes of a show, in canonical (season, number) order.
  episodesOf(showId) {
    return this.episodes.filter(e => e.showId === showId).slice().sort(episodeOrder);
  }

  /* ---- watchlist ---- */
  markWatched(showId, season, number, watched) {
    const e = this._findEp(showId, toInt(season, 'season'), toInt(number, 'number'));
    if (!e) throw new Error('markWatched: no such episode');
    e.watched = watched === undefined ? true : !!watched;
    return e;
  }
  markWatchedById(id, watched) {
    const e = this.getEpisode(id);
    if (!e) throw new Error('markWatched: no episode #' + id);
    e.watched = watched === undefined ? true : !!watched;
    return e;
  }
  // Mark everything up to and including (season, number) watched (a "caught up
  // to here" action). Order is by (season, number), not air date.
  markWatchedUpTo(showId, season, number, watched) {
    const s = toInt(season, 'season'), n = toInt(number, 'number');
    let count = 0;
    for (const e of this.episodesOf(showId)) {
      if (episodeOrder(e, { season: s, number: n }) <= 0) {
        e.watched = watched === undefined ? true : !!watched;
        count++;
      }
    }
    return count;
  }

  // Watched / total for a show.
  progress(showId) {
    const eps = this.episodes.filter(e => e.showId === showId);
    const total = eps.length;
    const watched = eps.filter(e => e.watched).length;
    const percent = total === 0 ? 0 : Math.round(watched / total * 100);
    return { total, watched, unwatched: total - watched, percent };
  }

  // The next episode to watch: earliest unwatched by (season, number).
  // If opts.airedBy is given, only episodes that have already aired on/before
  // that date count (so you don't get told to "watch" something unreleased).
  nextUnwatched(showId, opts) {
    opts = opts || {};
    const airedBy = opts.airedBy ? toOrdinal(opts.airedBy) : null;
    const eps = this.episodesOf(showId).filter(e => !e.watched);
    for (const e of eps) {
      if (airedBy != null) {
        if (!e.airDate) continue;                 // unscheduled: not watchable yet
        if (toOrdinal(e.airDate) > airedBy) continue;
      }
      return e;
    }
    return null;
  }

  /* ---- schedule & reminders ---- */

  // Episodes airing in the inclusive window [asOf, asOf+days], across all
  // tracked shows (or one show via opts.showId). Unscheduled episodes are
  // skipped. Sorted by air date, then (season, number). Each row carries the
  // show title/network and daysUntil (0 = airs today).
  upcoming(opts) {
    opts = opts || {};
    const asOf = opts.asOf;
    if (!isValidDate(asOf)) throw new Error('upcoming: asOf must be YYYY-MM-DD');
    const days = opts.days == null ? 7 : toInt(opts.days, 'days');
    const lo = toOrdinal(asOf), hi = lo + days;
    const out = [];
    for (const e of this.episodes) {
      if (opts.showId != null && e.showId !== opts.showId) continue;
      if (!e.airDate) continue;
      const o = toOrdinal(e.airDate);
      if (o < lo || o > hi) continue;
      const show = this.getShow(e.showId);
      out.push({
        ...e,
        showTitle: show ? show.title : '(unknown)',
        network: show ? show.network : '',
        daysUntil: o - lo,
        weekday: weekday(e.airDate),
      });
    }
    out.sort((a, b) => (toOrdinal(a.airDate) - toOrdinal(b.airDate)) || episodeOrder(a, b) ||
      a.showTitle.localeCompare(b.showTitle));
    return out;
  }

  // The upcoming window grouped by air date: [{date, weekday, episodes:[...]}].
  schedule(opts) {
    const rows = this.upcoming(opts);
    const map = new Map();
    for (const e of rows) {
      if (!map.has(e.airDate)) map.set(e.airDate, { date: e.airDate, weekday: e.weekday, episodes: [] });
      map.get(e.airDate).episodes.push(e);
    }
    return [...map.values()].sort((a, b) => toOrdinal(a.date) - toOrdinal(b.date));
  }

  // Reminders DUE at asOf: episodes airing within the next `lead` days
  // (0 <= airDate - asOf <= lead), not already watched, not already reminded.
  // Pure read — does not touch the reminder log.
  dueReminders(opts) {
    opts = opts || {};
    const asOf = opts.asOf;
    if (!isValidDate(asOf)) throw new Error('dueReminders: asOf must be YYYY-MM-DD');
    const lead = opts.lead == null ? 1 : toInt(opts.lead, 'lead');
    const lo = toOrdinal(asOf), hi = lo + lead;
    const out = [];
    for (const e of this.episodes) {
      if (!e.airDate || e.watched) continue;
      if (this.reminded[e.id] && !opts.includeSent) continue;
      const o = toOrdinal(e.airDate);
      if (o < lo || o > hi) continue;
      const show = this.getShow(e.showId);
      out.push({
        ...e,
        showTitle: show ? show.title : '(unknown)',
        network: show ? show.network : '',
        daysUntil: o - lo,
      });
    }
    out.sort((a, b) => (toOrdinal(a.airDate) - toOrdinal(b.airDate)) || a.showTitle.localeCompare(b.showTitle));
    return out;
  }

  // Issue the due reminders: record each as reminded (so it won't fire again)
  // and return the batch — the "emails" a caller would send. Idempotent per
  // episode: a second call for the same window returns nothing new.
  sendReminders(opts) {
    const due = this.dueReminders(opts);
    const asOf = (opts || {}).asOf;
    for (const e of due) this.reminded[e.id] = { at: asOf };
    return due;
  }
  clearReminders() { this.reminded = {}; }
  // Drop reminder records for episodes that have already aired before asOf, so
  // a long-lived store doesn't accumulate them forever.
  pruneReminders(asOf) {
    if (!isValidDate(asOf)) throw new Error('pruneReminders: asOf must be YYYY-MM-DD');
    const cut = toOrdinal(asOf);
    let n = 0;
    for (const id of Object.keys(this.reminded)) {
      // reminder keys are stored episode ids; ids are numbers, so coerce.
      const e = this.getEpisode(Number(id));
      if (!e || !e.airDate || toOrdinal(e.airDate) < cut) { delete this.reminded[id]; n++; }
    }
    return n;
  }

  // Library-wide counts for a dashboard.
  stats() {
    const totalShows = this.shows.length;
    const totalEpisodes = this.episodes.length;
    const watched = this.episodes.filter(e => e.watched).length;
    const running = this.shows.filter(s => s.status === 'running').length;
    const unwatchedMinutes = this.episodes.filter(e => !e.watched).reduce((s, e) => s + e.runtime, 0);
    return { totalShows, totalEpisodes, watched, unwatched: totalEpisodes - watched, running, unwatchedMinutes };
  }

  /* ---- CSV interchange ---- */
  exportCSV(opts) { return toCSV(this, opts); }
  importCSV(text, opts) {
    const { shows, episodes, errors } = fromCSV(text, opts);
    // reconstruct shows (dedupe by title), remembering old->new id, then episodes
    const idMap = new Map();
    for (const s of shows) {
      let existing = this.findShowByTitle(s.title);
      if (!existing) existing = this.addShow(s);
      idMap.set(s._key, existing.id);
    }
    let added = 0;
    for (const e of episodes) {
      const showId = idMap.get(e._showKey);
      if (showId == null) { errors.push({ line: e._line, message: 'episode references unknown show', raw: e._raw }); continue; }
      try {
        if (!this._findEp(showId, e.season, e.number)) { this.addEpisode({ ...e, showId }); added++; }
      } catch (err) { errors.push({ line: e._line, message: err.message, raw: e._raw }); }
    }
    return { showsAdded: idMap.size, episodesAdded: added, errors };
  }
}

/* =========================================================================
 * CSV — RFC-4180 round-trip. Each row is one episode, carrying its show's
 * identity (title/network/status) so the whole library travels in one file.
 * A show with no episodes is emitted as a row with blank episode fields, so
 * it survives the round trip too. Fields with commas, quotes or newlines are
 * quoted and embedded quotes doubled; the parser is a state machine that
 * reverses it exactly.
 * ========================================================================= */

const CSV_COLUMNS = ['show', 'network', 'status', 'season', 'episode', 'title', 'airdate', 'runtime', 'watched'];

function csvEscapeField(value) {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCSV(storeOrData, opts) {
  opts = opts || {};
  const shows = storeOrData.shows || [];
  const episodes = storeOrData.episodes || [];
  const showById = new Map(shows.map(s => [s.id, s]));
  const rows = [];
  if (opts.header !== false) rows.push(CSV_COLUMNS.join(','));
  const showsWithEps = new Set();
  // episodes in a stable order: by show title, then (season, number)
  const eps = episodes.slice().sort((a, b) => {
    const sa = showById.get(a.showId), sb = showById.get(b.showId);
    const ta = sa ? sa.title : '', tb = sb ? sb.title : '';
    return ta.localeCompare(tb) || episodeOrder(a, b);
  });
  for (const e of eps) {
    const s = showById.get(e.showId) || { title: '(unknown)', network: '', status: 'running' };
    showsWithEps.add(e.showId);
    rows.push([
      csvEscapeField(s.title), csvEscapeField(s.network), csvEscapeField(s.status),
      csvEscapeField(e.season), csvEscapeField(e.number), csvEscapeField(e.title),
      csvEscapeField(e.airDate), csvEscapeField(e.runtime || 0), csvEscapeField(e.watched ? 'yes' : 'no'),
    ].join(','));
  }
  // shows with no episodes -> one row with blank episode columns
  for (const s of shows) {
    if (showsWithEps.has(s.id)) continue;
    rows.push([
      csvEscapeField(s.title), csvEscapeField(s.network), csvEscapeField(s.status),
      '', '', '', '', '', '',
    ].join(','));
  }
  return rows.join('\r\n');
}

function parseCSVGrid(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false, i = 0, sawAny = false;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; sawAny = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; sawAny = true; i++; continue; }
    if (c === '\r') { row.push(field); rows.push(row); row = []; field = ''; sawAny = false; i += (text[i + 1] === '\n') ? 2 : 1; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; sawAny = false; i++; continue; }
    field += c; sawAny = true; i++;
  }
  if (field !== '' || row.length > 0 || sawAny) { row.push(field); rows.push(row); }
  return rows;
}

// Parse CSV into { shows:[{...,_key}], episodes:[{...,_showKey,_line,_raw}], errors }.
// Shows are keyed by lowercased title so duplicate rows collapse to one show.
function fromCSV(text, opts) {
  opts = opts || {};
  const grid = parseCSVGrid(text);
  if (grid.length === 0) return { shows: [], episodes: [], errors: [] };

  let startRow = 0;
  let cols = CSV_COLUMNS.slice();
  const first = grid[0].map(s => s.trim().toLowerCase());
  const aliases = { name: 'show', series: 'show', channel: 'network', ep: 'episode', number: 'episode', air: 'airdate', date: 'airdate', seen: 'watched', length: 'runtime' };
  const known = new Set([...CSV_COLUMNS, 'name', 'series', 'channel', 'ep', 'number', 'air', 'date', 'seen', 'length']);
  const mapped = first.map(h => (aliases[h] ? aliases[h] : h));
  if (first.length > 1 && first.every(h => known.has(h)) && mapped.includes('show')) {
    cols = mapped;
    startRow = 1;
  }

  const showMap = new Map(); // key -> show record
  const episodes = [];
  const errors = [];
  for (let r = startRow; r < grid.length; r++) {
    const cells = grid[r];
    if (cells.length === 1 && cells[0].trim() === '') continue;
    const obj = {};
    for (let c = 0; c < cols.length; c++) obj[cols[c]] = cells[c] != null ? cells[c].trim() : '';
    const raw = cells.join(',');
    const title = (obj.show || '').trim();
    if (!title) { errors.push({ line: r + 1, message: 'row has no show title', raw }); continue; }
    const key = title.toLowerCase();
    if (!showMap.has(key)) {
      try {
        const s = normalizeShow({ title, network: obj.network, status: obj.status || 'running' });
        s._key = key; showMap.set(key, s);
      } catch (e) { errors.push({ line: r + 1, message: e.message, raw }); continue; }
    }
    // a blank episode column set = show-only row, no episode to add
    if ((obj.season === '' && obj.episode === '')) continue;
    try {
      const ep = normalizeEpisode({
        showId: '__pending__', season: obj.season, number: obj.episode,
        title: obj.title, airDate: obj.airdate, runtime: obj.runtime, watched: obj.watched || false,
      });
      delete ep.showId;
      ep._showKey = key; ep._line = r + 1; ep._raw = raw;
      episodes.push(ep);
    } catch (e) { errors.push({ line: r + 1, message: e.message, raw }); }
  }
  return { shows: [...showMap.values()], episodes, errors };
}

/* ========================================================================= */

const api = {
  // dates
  isLeap, daysInMonth, parseDate, isValidDate, toOrdinal, fromOrdinal, addDays, daysBetween, weekday,
  // records
  normalizeShow, normalizeEpisode, episodeOrder, epCode, parseBool, STATUSES,
  // store
  TrackerStore,
  // csv
  CSV_COLUMNS, csvEscapeField, toCSV, parseCSVGrid, fromCSV,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.TrackerCore = api;
