/*
 * scheduler-core.js — the engine behind the Event Scheduler and Calendar.
 *
 * DOM-free and dependency-free. Runs unchanged in Node and the browser. It is
 * the single source of truth for four hard problems:
 *
 *   1. CIVIL DATE MATH.  Everything is wall-clock civil time (year/month/day +
 *      minutes from midnight). No JavaScript `Date`, no UTC, no timezone — so a
 *      meeting at 09:00 is 09:00 on every machine and the tests are
 *      deterministic. Date arithmetic goes through Howard Hinnant's
 *      days-from-civil algorithm, which is exact for any date.
 *
 *   2. RECURRENCE IS A RULE, NOT ROWS.  A weekly standup is ONE stored row with
 *      a recurrence rule; its occurrences are *computed* over a window. Monthly
 *      on the 31st skips February (an invalid date is not rolled into March 3rd),
 *      COUNT and UNTIL bound the series, and a single occurrence can be excluded
 *      (EXDATE) or overridden (moved / retitled) without touching its siblings.
 *
 *   3. OVERLAP IS A HALF-OPEN INTERVAL.  Two bookings collide when
 *      [start, end) intervals intersect. Back-to-back (one ends exactly when the
 *      next starts) is NOT a conflict. Detection runs across *expanded*
 *      occurrences, not stored rows, so two recurring series are compared
 *      occurrence-by-occurrence.
 *
 *   4. THE STORE IS A LITTLE DATABASE.  Events live in a table with a schema, an
 *      auto-increment primary key, validation on write, a range query, and a
 *      serialize/deserialize pair that round-trips a whole calendar — rules,
 *      exceptions and overrides included — byte-for-byte.
 */
'use strict';

/* ------------------------------------------------------------------ *
 * 1. Civil date & time primitives
 * ------------------------------------------------------------------ */

// Days from the civil date 1970-01-01 (which is day 0). Hinnant's algorithm:
// correct for any y/m/d in the proleptic Gregorian calendar, no Date object.
function daysFromCivil(y, m, d) {
  y = m <= 2 ? y - 1 : y;
  const era = Math.floor((y >= 0 ? y : y - 399) / 400);
  const yoe = y - era * 400;                              // [0, 399]
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1; // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy; // [0, 146096]
  return era * 146097 + doe - 719468;
}

// Inverse: civil date from a day number.
function civilFromDays(z) {
  z += 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;                           // [0, 146096]
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365); // [0, 399]
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)); // [0, 365]
  const mp = Math.floor((5 * doy + 2) / 153);             // [0, 11]
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;     // [1, 31]
  const m = mp < 10 ? mp + 3 : mp - 9;                    // [1, 12]
  return { y: m <= 2 ? y + 1 : y, m, d };
}

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

const MONTH_LEN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function daysInMonth(y, m) {
  return m === 2 && isLeap(y) ? 29 : MONTH_LEN[m - 1];
}

// Day of week, 0 = Sunday .. 6 = Saturday.
function dayOfWeek(y, m, d) {
  const z = daysFromCivil(y, m, d);
  return ((z % 7) + 4 + 7) % 7; // 1970-01-01 was a Thursday (4)
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Parse 'YYYY-MM-DD' into {y,m,d}, rejecting impossible dates (2026-02-30).
function parseDate(s) {
  const mm = DATE_RE.exec(s);
  if (!mm) throw new Error(`bad date: ${JSON.stringify(s)} (want YYYY-MM-DD)`);
  const y = +mm[1], m = +mm[2], d = +mm[3];
  if (m < 1 || m > 12) throw new Error(`bad month in ${s}`);
  if (d < 1 || d > daysInMonth(y, m)) throw new Error(`no such day: ${s}`);
  return { y, m, d };
}

function pad(n, w = 2) { return String(Math.abs(n)).padStart(w, '0'); }
function fmtDate(y, m, d) { return `${pad(y, 4)}-${pad(m)}-${pad(d)}`; }
function dateToStr(dt) { return fmtDate(dt.y, dt.m, dt.d); }

// Minutes-from-midnight <-> 'HH:MM'.
function parseTime(s) {
  const mm = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!mm) throw new Error(`bad time: ${JSON.stringify(s)} (want HH:MM)`);
  const h = +mm[1], min = +mm[2];
  if (h > 23 || min > 59) throw new Error(`bad time: ${s}`);
  return h * 60 + min;
}
function fmtTime(mins) {
  mins = ((mins % 1440) + 1440) % 1440;
  return `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
}

// Add n days to a 'YYYY-MM-DD' string, returning a string.
function addDays(dateStr, n) {
  const { y, m, d } = parseDate(dateStr);
  return dateToStr(civilFromDays(daysFromCivil(y, m, d) + n));
}

// A single sortable integer for an instant: absolute minute number.
function instant(dateStr, minutes) {
  const { y, m, d } = parseDate(dateStr);
  return daysFromCivil(y, m, d) * 1440 + minutes;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/* ------------------------------------------------------------------ *
 * 2. Event validation & normalization
 * ------------------------------------------------------------------ */

const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

// Validate and normalize a recurrence rule. Returns a fresh, canonical object
// or null. Throws on nonsense (unknown freq, interval < 1, count AND until).
function normalizeRecurrence(rule) {
  if (rule == null) return null;
  if (typeof rule !== 'object') throw new Error('recurrence must be an object or null');
  const freq = String(rule.freq || '').toUpperCase();
  if (!FREQS.includes(freq)) throw new Error(`recurrence.freq must be one of ${FREQS.join(', ')}`);
  const interval = rule.interval == null ? 1 : rule.interval;
  if (!Number.isInteger(interval) || interval < 1) throw new Error('recurrence.interval must be a positive integer');
  if (rule.count != null && rule.until != null) {
    throw new Error('recurrence cannot set both count and until');
  }
  let count = null;
  if (rule.count != null) {
    if (!Number.isInteger(rule.count) || rule.count < 1) throw new Error('recurrence.count must be a positive integer');
    count = rule.count;
  }
  let until = null;
  if (rule.until != null) { parseDate(rule.until); until = rule.until; }

  let byWeekday = null;
  if (freq === 'WEEKLY' && rule.byWeekday != null) {
    if (!Array.isArray(rule.byWeekday)) throw new Error('recurrence.byWeekday must be an array');
    const set = new Set();
    for (const w of rule.byWeekday) {
      if (!Number.isInteger(w) || w < 0 || w > 6) throw new Error('byWeekday entries are 0..6 (Sun..Sat)');
      set.add(w);
    }
    byWeekday = [...set].sort((a, b) => a - b);
    if (byWeekday.length === 0) byWeekday = null;
  }

  const out = { freq, interval };
  if (byWeekday) out.byWeekday = byWeekday;
  if (count != null) out.count = count;
  if (until != null) out.until = until;
  return out;
}

// Validate & normalize a whole event (not yet assigned an id).
function normalizeEvent(ev) {
  if (!ev || typeof ev !== 'object') throw new Error('event must be an object');
  const title = String(ev.title == null ? '' : ev.title).trim();
  if (!title) throw new Error('event.title is required');

  const date = dateToStr(parseDate(ev.date)); // throws on bad date
  const allDay = !!ev.allDay;

  let start = 0, duration;
  if (allDay) {
    start = 0;
    duration = ev.duration == null ? 1440 : ev.duration;
  } else {
    start = typeof ev.start === 'number' ? ev.start : parseTime(String(ev.start == null ? '00:00' : ev.start));
    if (!Number.isInteger(start) || start < 0 || start > 1439) throw new Error('event.start must be 00:00..23:59');
    duration = ev.duration == null ? 60 : ev.duration;
  }
  if (!Number.isInteger(duration) || duration <= 0) throw new Error('event.duration must be a positive integer (minutes)');
  if (!allDay && duration > 1440) throw new Error('a timed event cannot be longer than 24h; use allDay / multi-day');

  const recurrence = normalizeRecurrence(ev.recurrence);

  // Exceptions: dates (of the SERIES) to skip entirely.
  let exdates = [];
  if (ev.exdates != null) {
    if (!Array.isArray(ev.exdates)) throw new Error('event.exdates must be an array of YYYY-MM-DD');
    exdates = [...new Set(ev.exdates.map((s) => dateToStr(parseDate(s))))].sort();
  }

  // Overrides: per-occurrence edits keyed by the occurrence's ORIGINAL date.
  // Value may set {date, start, duration, title, cancelled}.
  const overrides = {};
  if (ev.overrides != null) {
    if (typeof ev.overrides !== 'object') throw new Error('event.overrides must be an object keyed by date');
    for (const [k, v] of Object.entries(ev.overrides)) {
      const key = dateToStr(parseDate(k));
      const o = {};
      if (v.cancelled) { overrides[key] = { cancelled: true }; continue; }
      if (v.date != null) o.date = dateToStr(parseDate(v.date));
      if (v.title != null) o.title = String(v.title).trim();
      if (v.start != null) o.start = typeof v.start === 'number' ? v.start : parseTime(String(v.start));
      if (v.duration != null) {
        if (!Number.isInteger(v.duration) || v.duration <= 0) throw new Error('override.duration must be positive');
        o.duration = v.duration;
      }
      overrides[key] = o;
    }
  }

  const out = {
    title, date, allDay, start, duration,
    calendar: String(ev.calendar || 'default'),
    location: ev.location == null ? '' : String(ev.location),
    notes: ev.notes == null ? '' : String(ev.notes),
  };
  if (recurrence) out.recurrence = recurrence;
  if (exdates.length) out.exdates = exdates;
  if (Object.keys(overrides).length) out.overrides = overrides;
  return out;
}

/* ------------------------------------------------------------------ *
 * 3. Recurrence expansion
 * ------------------------------------------------------------------ */

// Generate the ORIGINAL start dates (YYYY-MM-DD) of a series, in order, up to a
// hard ceiling. Honors interval, byWeekday (WEEKLY), count and until. Monthly /
// yearly skip dates that don't exist (31st of a 30-day month, Feb 29 off a leap
// year) rather than rolling forward. `limitDate` is an inclusive upper bound so
// an infinite series can be walked lazily over a window.
function* seriesDates(event, limitDate) {
  const rule = event.recurrence;
  const base = parseDate(event.date);
  if (!rule) { yield event.date; return; }

  const untilDays = rule.until ? daysFromCivil(...Object.values(parseDate(rule.until))) : Infinity;
  const limitDays = limitDate ? daysFromCivil(...Object.values(parseDate(limitDate))) : Infinity;
  const ceiling = Math.min(untilDays, limitDays);
  const maxCount = rule.count == null ? Infinity : rule.count;

  let produced = 0;
  // Generous iteration guard so a sparse rule (monthly 31st) still terminates.
  const HARD_STOP = 200000;

  if (rule.freq === 'DAILY') {
    let z = daysFromCivil(base.y, base.m, base.d);
    for (let i = 0; i < HARD_STOP; i++) {
      if (z > ceiling || produced >= maxCount) return;
      const c = civilFromDays(z);
      produced++; yield fmtDate(c.y, c.m, c.d);
      z += rule.interval;
    }
    return;
  }

  if (rule.freq === 'WEEKLY') {
    const week = rule.byWeekday && rule.byWeekday.length ? rule.byWeekday : [dayOfWeek(base.y, base.m, base.d)];
    // Anchor to the Sunday of DTSTART's week, then step whole weeks * interval.
    const baseZ = daysFromCivil(base.y, base.m, base.d);
    const weekStart = baseZ - dayOfWeek(base.y, base.m, base.d); // Sunday of that week
    for (let w = 0; w < HARD_STOP; w++) {
      const blockStart = weekStart + w * 7 * rule.interval;
      if (blockStart > ceiling) return;
      for (const wd of week) {
        const z = blockStart + wd;
        if (z < baseZ) continue;       // weekdays before DTSTART in the first week
        if (z > ceiling) return;
        const c = civilFromDays(z);
        produced++; yield fmtDate(c.y, c.m, c.d);
        if (produced >= maxCount) return;
      }
    }
    return;
  }

  if (rule.freq === 'MONTHLY') {
    let y = base.y, m = base.m;
    for (let i = 0; i < HARD_STOP; i++) {
      if (base.d <= daysInMonth(y, m)) {               // skip months with no such day
        const z = daysFromCivil(y, m, base.d);
        if (z > ceiling) return;
        if (z >= daysFromCivil(base.y, base.m, base.d)) {
          produced++; yield fmtDate(y, m, base.d);
          if (produced >= maxCount) return;
        }
      } else {
        // still check we haven't walked past the ceiling with a long dry spell
        if (daysFromCivil(y, m, 1) > ceiling) return;
      }
      m += rule.interval;
      while (m > 12) { m -= 12; y += 1; }
    }
    return;
  }

  if (rule.freq === 'YEARLY') {
    let y = base.y;
    for (let i = 0; i < HARD_STOP; i++) {
      if (base.d <= daysInMonth(y, base.m)) {          // skip Feb 29 in non-leap years
        const z = daysFromCivil(y, base.m, base.d);
        if (z > ceiling) return;
        if (z >= daysFromCivil(base.y, base.m, base.d)) {
          produced++; yield fmtDate(y, base.m, base.d);
          if (produced >= maxCount) return;
        }
      } else if (daysFromCivil(y, 1, 1) > ceiling) return;
      y += rule.interval;
    }
    return;
  }
}

// Expand an event into concrete OCCURRENCES whose [start,end) intersects the
// half-open window [rangeStart, rangeEnd). Each occurrence is a flat object
// ready to place on a calendar. Honors exdates (skip) and overrides (edit/move).
function expandEvent(event, rangeStart, rangeEnd) {
  const ev = event; // assumed normalized
  const out = [];
  const winStart = instant(rangeStart, 0);
  const winEnd = instant(rangeEnd, 0);
  const exdates = new Set(ev.exdates || []);
  const overrides = ev.overrides || {};

  // Walk original series dates up to rangeEnd. For a count/until series we must
  // walk from the start (count is relative to DTSTART); the generator stops at
  // the ceiling, so pass rangeEnd as the limit but let count/until cut earlier.
  const limit = addDays(rangeEnd, 0); // exclusive window end -> dates strictly before it still allowed
  for (const origDate of seriesDates(ev, limit)) {
    if (exdates.has(origDate)) continue;
    const ov = overrides[origDate];
    if (ov && ov.cancelled) continue;

    let date = origDate;
    let start = ev.allDay ? 0 : ev.start;
    let duration = ev.duration;
    let title = ev.title;
    if (ov) {
      if (ov.date != null) date = ov.date;
      if (ov.start != null) start = ov.start;
      if (ov.duration != null) duration = ov.duration;
      if (ov.title != null) title = ov.title;
    }

    const startInstant = instant(date, ev.allDay ? 0 : start);
    const endInstant = startInstant + duration;
    // half-open intersection with the window
    if (startInstant < winEnd && endInstant > winStart) {
      const endCivil = civilFromDays(Math.floor((endInstant - (ev.allDay ? 0 : 0)) / 1440));
      out.push({
        eventId: ev.id,
        title,
        date,
        originalDate: origDate,
        allDay: ev.allDay,
        start,
        duration,
        startInstant,
        endInstant,
        endDate: dateToStr(civilFromDays(Math.floor((endInstant - 1) / 1440))), // last day it touches
        calendar: ev.calendar,
        location: ev.location,
        notes: ev.notes,
        isRecurring: !!ev.recurrence,
        isOverride: !!ov,
      });
    }
    if (startInstant >= winEnd && !ev.allDay && ev.recurrence) {
      // occurrences only move forward; once past the window we can stop early
      break;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 4. Conflict detection (half-open intervals)
 * ------------------------------------------------------------------ */

function occurrencesOverlap(a, b) {
  return a.startInstant < b.endInstant && b.startInstant < a.endInstant;
}

// Given a flat list of occurrences, return the pairs that collide. O(n log n):
// sort by start, sweep, compare each against the still-open ones.
function findConflicts(occurrences) {
  const sorted = [...occurrences].sort((a, b) => a.startInstant - b.startInstant || a.endInstant - b.endInstant);
  const conflicts = [];
  const open = [];
  for (const occ of sorted) {
    // drop finished intervals (end <= this start => back-to-back is fine)
    for (let i = open.length - 1; i >= 0; i--) {
      if (open[i].endInstant <= occ.startInstant) open.splice(i, 1);
    }
    for (const other of open) {
      if (occ.calendar === other.calendar || true) { // report across calendars too
        if (occurrencesOverlap(occ, other)) conflicts.push([other, occ]);
      }
    }
    open.push(occ);
  }
  return conflicts;
}

/* ------------------------------------------------------------------ *
 * 5. Calendar grid
 * ------------------------------------------------------------------ */

// Build a month view: a flat array of 6*7 = 42 day cells starting on
// `firstDayOfWeek` (0=Sun..6=Sat), each tagged in/out of the target month, and
// carrying the occurrences that touch that day (multi-day events appear on each
// day they cover). `occurrences` should already be expanded for a window that
// covers the grid.
function monthGrid(year, month, occurrences, firstDayOfWeek = 0) {
  const firstDow = dayOfWeek(year, month, 1);
  let lead = (firstDow - firstDayOfWeek + 7) % 7;
  const firstCellDays = daysFromCivil(year, month, 1) - lead;

  // Index occurrences by each date they touch (for multi-day spans).
  const byDate = new Map();
  for (const occ of occurrences) {
    let z = Math.floor(occ.startInstant / 1440);
    const lastZ = Math.floor((occ.endInstant - 1) / 1440);
    for (; z <= lastZ; z++) {
      const c = civilFromDays(z);
      const key = fmtDate(c.y, c.m, c.d);
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(occ);
    }
  }

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const c = civilFromDays(firstCellDays + i);
    const key = fmtDate(c.y, c.m, c.d);
    const dayOccs = (byDate.get(key) || []).slice().sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;       // all-day first
      return a.startInstant - b.startInstant || a.title.localeCompare(b.title);
    });
    cells.push({
      date: key, y: c.y, m: c.m, d: c.d,
      inMonth: c.m === month && c.y === year,
      isToday: false, // filled by callers that know "today"
      weekday: dayOfWeek(c.y, c.m, c.d),
      occurrences: dayOccs,
    });
  }
  return cells;
}

// Header labels (weekday names) in the order the grid uses.
function weekdayHeaders(firstDayOfWeek = 0) {
  return Array.from({ length: 7 }, (_, i) => WEEKDAY_NAMES[(firstDayOfWeek + i) % 7]);
}

/* ------------------------------------------------------------------ *
 * 6. The store (the little database)
 * ------------------------------------------------------------------ */

const DB_VERSION = 1;

class EventStore {
  constructor() {
    this._rows = new Map(); // id -> event
    this._nextId = 1;
  }

  get size() { return this._rows.size; }

  // INSERT. Validates, assigns an auto-increment id, returns the stored row.
  add(ev) {
    const row = normalizeEvent(ev);
    row.id = this._nextId++;
    this._rows.set(row.id, row);
    return this._clone(row);
  }

  get(id) {
    const r = this._rows.get(id);
    return r ? this._clone(r) : null;
  }

  all() {
    return [...this._rows.values()].map((r) => this._clone(r)).sort((a, b) => a.id - b.id);
  }

  // UPDATE. Merge patch over the existing row, re-validate the whole thing.
  update(id, patch) {
    const cur = this._rows.get(id);
    if (!cur) throw new Error(`no event with id ${id}`);
    const merged = normalizeEvent({ ...cur, ...patch });
    merged.id = id;
    this._rows.set(id, merged);
    return this._clone(merged);
  }

  remove(id) {
    return this._rows.delete(id);
  }

  // Cancel a single occurrence of a recurring series (adds an override, not an
  // exdate, so the slot is remembered as explicitly cancelled).
  cancelOccurrence(id, originalDate) {
    const cur = this._rows.get(id);
    if (!cur) throw new Error(`no event with id ${id}`);
    const key = dateToStr(parseDate(originalDate));
    const overrides = { ...(cur.overrides || {}), [key]: { cancelled: true } };
    return this.update(id, { overrides });
  }

  // Move / edit a single occurrence of a series.
  overrideOccurrence(id, originalDate, changes) {
    const cur = this._rows.get(id);
    if (!cur) throw new Error(`no event with id ${id}`);
    const key = dateToStr(parseDate(originalDate));
    const overrides = { ...(cur.overrides || {}), [key]: { ...changes } };
    return this.update(id, { overrides });
  }

  // QUERY: every occurrence of every event intersecting [rangeStart, rangeEnd).
  queryRange(rangeStart, rangeEnd) {
    parseDate(rangeStart); parseDate(rangeEnd);
    if (instant(rangeEnd, 0) < instant(rangeStart, 0)) throw new Error('rangeEnd before rangeStart');
    const out = [];
    for (const row of this._rows.values()) {
      for (const occ of expandEvent(row, rangeStart, rangeEnd)) out.push(occ);
    }
    out.sort((a, b) => a.startInstant - b.startInstant || a.title.localeCompare(b.title));
    return out;
  }

  // Conflicts across the whole store within a window.
  conflictsInRange(rangeStart, rangeEnd) {
    return findConflicts(this.queryRange(rangeStart, rangeEnd));
  }

  // The next occurrence of any event strictly after `afterDate` (+ optional
  // minutes), scanning a bounded horizon. Returns the occurrence or null.
  nextUp(afterDate, afterMinutes = 0, horizonDays = 366) {
    const start = afterDate;
    const end = addDays(afterDate, horizonDays);
    const after = instant(afterDate, afterMinutes);
    const occs = this.queryRange(start, end).filter((o) => o.startInstant > after);
    return occs.length ? occs[0] : null;
  }

  // SERIALIZE the whole database to a plain JSON-ready object.
  toJSON() {
    return {
      version: DB_VERSION,
      nextId: this._nextId,
      events: this.all(),
    };
  }

  serialize(pretty = true) {
    return JSON.stringify(this.toJSON(), null, pretty ? 2 : 0);
  }

  // DESERIALIZE. Tolerant of junk: bad rows are dropped, ids are repaired, the
  // id counter is advanced past the max so no future insert collides.
  static fromJSON(obj) {
    const store = new EventStore();
    if (!obj || typeof obj !== 'object') return store;
    const events = Array.isArray(obj.events) ? obj.events : [];
    let maxId = 0;
    for (const raw of events) {
      let row;
      try { row = normalizeEvent(raw); } catch { continue; } // skip corrupt rows
      let id = Number.isInteger(raw.id) && raw.id > 0 ? raw.id : null;
      if (id == null || store._rows.has(id)) id = ++maxId > 0 ? Math.max(maxId, store._nextId) : store._nextId;
      row.id = id;
      store._rows.set(id, row);
      if (id > maxId) maxId = id;
    }
    store._nextId = Math.max(maxId + 1, Number.isInteger(obj.nextId) ? obj.nextId : 1);
    return store;
  }

  static deserialize(text) {
    let obj;
    try { obj = JSON.parse(text); } catch { throw new Error('database file is not valid JSON'); }
    return EventStore.fromJSON(obj);
  }

  _clone(row) {
    // Deep-ish clone so callers can't mutate stored state through a reference.
    return JSON.parse(JSON.stringify(row));
  }
}

/* ------------------------------------------------------------------ *
 * 7. Formatting helpers (shared by CLI and UI)
 * ------------------------------------------------------------------ */

function formatOccurrence(occ) {
  if (occ.allDay) return `${occ.date}  all day   ${occ.title}`;
  const s = fmtTime(occ.start);
  const e = fmtTime(occ.start + occ.duration);
  return `${occ.date}  ${s}-${e}  ${occ.title}`;
}

function describeRecurrence(rule) {
  if (!rule) return 'does not repeat';
  const every = rule.interval === 1 ? '' : `every ${rule.interval} `;
  let base;
  switch (rule.freq) {
    case 'DAILY': base = rule.interval === 1 ? 'daily' : `${every}days`; break;
    case 'WEEKLY':
      if (rule.byWeekday && rule.byWeekday.length) {
        const days = rule.byWeekday.map((w) => WEEKDAY_NAMES[w]).join(', ');
        base = `${rule.interval === 1 ? 'weekly' : every + 'weeks'} on ${days}`;
      } else base = rule.interval === 1 ? 'weekly' : `${every}weeks`;
      break;
    case 'MONTHLY': base = rule.interval === 1 ? 'monthly' : `${every}months`; break;
    case 'YEARLY': base = rule.interval === 1 ? 'yearly' : `${every}years`; break;
    default: base = rule.freq.toLowerCase();
  }
  if (rule.count) base += `, ${rule.count} times`;
  if (rule.until) base += `, until ${rule.until}`;
  return base;
}

/* ------------------------------------------------------------------ */

const api = {
  // date/time
  daysFromCivil, civilFromDays, isLeap, daysInMonth, dayOfWeek,
  parseDate, fmtDate, dateToStr, parseTime, fmtTime, addDays, instant,
  WEEKDAY_NAMES, WEEKDAY_FULL, MONTH_NAMES,
  // model
  normalizeRecurrence, normalizeEvent,
  // recurrence
  seriesDates, expandEvent,
  // conflicts
  occurrencesOverlap, findConflicts,
  // calendar
  monthGrid, weekdayHeaders,
  // store
  EventStore, DB_VERSION,
  // formatting
  formatOccurrence, describeRecurrence,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.SchedulerCore = api;
