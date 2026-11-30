/*
 * calendar-core.js — Event Scheduler and Calendar engine.
 *
 * Source 2 (karan/Projects) · Databases · "Make an app which can be used as a
 * calendar to schedule events. The events should be stored in a database and
 * restored every time the app starts."
 *
 * Dependency-free. Runs unchanged in Node and the browser. Exposes a single
 * namespace `CalendarCore` with:
 *   - pure Gregorian date math (no JS Date, no timezones)
 *   - recurrence expansion (DAILY/WEEKLY/MONTHLY/YEARLY) with COUNT/UNTIL/EXDATE
 *   - half-open interval overlap + conflict detection
 *   - a month-grid builder
 *   - an EventStore with CRUD, validation and JSON round-trip persistence
 *
 * All wall-clock, no timezone: an event has a date (YYYY-MM-DD), an optional
 * time (HH:MM) and a duration in minutes. That is the honest scope for a
 * scheduler whose "database" is a flat list restored on start.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalendarCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Pure Gregorian date math. A "date" is {y, m, d} with m in 1..12, d in 1..31.
  // We convert to an integer ordinal (days since 0000-03-01 proleptic) so that
  // date arithmetic is just integer arithmetic — no Date object, no timezone,
  // no DST surprises. Minutes-of-day are layered on top for absolute ordering.
  // ---------------------------------------------------------------------------

  const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const TIME_RE = /^(\d{2}):(\d{2})$/;

  function isLeap(y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  }

  const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function daysInMonth(y, m) {
    if (m === 2 && isLeap(y)) return 29;
    return DAYS_IN_MONTH[m - 1];
  }

  // Gregorian date -> ordinal day number. Based on the well-known civil-from/to
  // days algorithm (Howard Hinnant). Shift months so March = 0 to sidestep the
  // leap-day bump.
  function toOrdinal(y, m, d) {
    const yy = m <= 2 ? y - 1 : y;
    const era = Math.floor((yy >= 0 ? yy : yy - 399) / 400);
    const yoe = yy - era * 400; // [0, 399]
    const mp = (m + 9) % 12; // Mar=0 ... Feb=11
    const doy = Math.floor((153 * mp + 2) / 5) + (d - 1); // [0, 365]
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468; // 0 == 1970-01-01
  }

  function fromOrdinal(n) {
    const z = n + 719468;
    const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
    const doe = z - era * 146097; // [0, 146096]
    const yoe = Math.floor(
      (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365
    );
    const y = yoe + era * 400;
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153); // [0, 11], Mar=0
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1; // [1, 31]
    const m = mp < 10 ? mp + 3 : mp - 9; // [1, 12]
    return { y: m <= 2 ? y + 1 : y, m, d };
  }

  function parseDate(s) {
    const mm = DATE_RE.exec(s);
    if (!mm) throw new Error('invalid date (want YYYY-MM-DD): ' + s);
    const y = +mm[1], m = +mm[2], d = +mm[3];
    if (m < 1 || m > 12) throw new Error('month out of range: ' + s);
    if (d < 1 || d > daysInMonth(y, m)) throw new Error('day out of range: ' + s);
    return { y, m, d };
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function formatDate(obj) {
    return obj.y + '-' + pad2(obj.m) + '-' + pad2(obj.d);
  }

  function dateToOrdinal(s) { const o = parseDate(s); return toOrdinal(o.y, o.m, o.d); }
  function ordinalToDate(n) { return formatDate(fromOrdinal(n)); }

  // Day of week: 0 = Sunday .. 6 = Saturday. 1970-01-01 (ordinal 0) was Thursday.
  function weekdayOfOrdinal(n) {
    return ((n % 7) + 4 + 7) % 7;
  }
  function weekday(dateStr) { return weekdayOfOrdinal(dateToOrdinal(dateStr)); }

  function addDays(dateStr, n) { return ordinalToDate(dateToOrdinal(dateStr) + n); }

  // Add months, clamping the day to the target month's length. Returns null when
  // clamping would be needed and `strict` is set — the caller (MONTHLY/YEARLY
  // recurrence) uses strict mode so a "day 31" series SKIPS short months rather
  // than silently landing on the 28th/30th (matches iCalendar RRULE default).
  function addMonthsStrict(y, m, d, months) {
    let total = (y * 12 + (m - 1)) + months;
    const ny = Math.floor(total / 12);
    const nm = (total % 12 + 12) % 12 + 1;
    if (d > daysInMonth(ny, nm)) return null; // invalid in target month -> skip
    return { y: ny, m: nm, d };
  }

  function parseTime(s) {
    const mm = TIME_RE.exec(s);
    if (!mm) throw new Error('invalid time (want HH:MM): ' + s);
    const h = +mm[1], min = +mm[2];
    if (h > 23 || min > 59) throw new Error('time out of range: ' + s);
    return h * 60 + min;
  }
  function formatTime(minutes) {
    return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
  }

  // Absolute minute: a single comparable integer for ordering occurrences and
  // computing overlaps across day boundaries.
  function absMinute(dateStr, minutesOfDay) {
    return dateToOrdinal(dateStr) * 1440 + minutesOfDay;
  }

  const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  // ---------------------------------------------------------------------------
  // Event validation / normalization.
  // ---------------------------------------------------------------------------

  const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

  function normalizeRecurrence(r) {
    if (r == null) return null;
    if (typeof r !== 'object') throw new Error('recurrence must be an object or null');
    const freq = String(r.freq || '').toUpperCase();
    if (FREQS.indexOf(freq) === -1) throw new Error('recurrence.freq must be one of ' + FREQS.join('/'));
    const interval = r.interval == null ? 1 : Math.trunc(r.interval);
    if (!(interval >= 1)) throw new Error('recurrence.interval must be >= 1');

    let byWeekday = null;
    if (r.byWeekday != null) {
      if (!Array.isArray(r.byWeekday)) throw new Error('recurrence.byWeekday must be an array');
      byWeekday = r.byWeekday.map((n) => {
        const v = Math.trunc(n);
        if (v < 0 || v > 6) throw new Error('byWeekday entries must be 0..6');
        return v;
      });
      byWeekday = Array.from(new Set(byWeekday)).sort((a, b) => a - b);
      if (byWeekday.length === 0) byWeekday = null;
    }
    if (byWeekday && freq !== 'WEEKLY') throw new Error('byWeekday only applies to WEEKLY recurrence');

    let count = null;
    if (r.count != null) {
      count = Math.trunc(r.count);
      if (count < 1) throw new Error('recurrence.count must be >= 1');
    }
    let until = null;
    if (r.until != null) { parseDate(r.until); until = r.until; }
    if (count != null && until != null) throw new Error('recurrence: set count OR until, not both');

    let exdates = [];
    if (r.exdates != null) {
      if (!Array.isArray(r.exdates)) throw new Error('recurrence.exdates must be an array');
      r.exdates.forEach((d) => parseDate(d));
      exdates = Array.from(new Set(r.exdates)).sort();
    }
    return { freq, interval, byWeekday, count, until, exdates };
  }

  let _idSeq = 0;
  function makeId() {
    _idSeq += 1;
    return 'evt_' + Date.now().toString(36) + '_' + _idSeq.toString(36);
  }

  // Build a validated, fully-populated event from a partial spec.
  function makeEvent(spec) {
    if (!spec || typeof spec !== 'object') throw new Error('event spec required');
    const title = String(spec.title == null ? '' : spec.title).trim();
    if (!title) throw new Error('event.title is required');
    parseDate(spec.date); // throws on bad date

    const allDay = !!spec.allDay;
    let time = null;
    let durationMin;
    if (allDay) {
      durationMin = 1440;
    } else {
      time = spec.time == null ? '00:00' : spec.time;
      parseTime(time); // validate
      durationMin = spec.durationMin == null ? 60 : Math.trunc(spec.durationMin);
      if (!(durationMin > 0)) throw new Error('durationMin must be > 0');
      if (durationMin > 1440) throw new Error('durationMin must be <= 1440 (one day)');
    }

    const now = (spec.updatedAt || new Date().toISOString());
    return {
      id: spec.id || makeId(),
      title,
      date: spec.date,
      time,
      durationMin,
      allDay,
      location: spec.location == null ? '' : String(spec.location),
      notes: spec.notes == null ? '' : String(spec.notes),
      recurrence: normalizeRecurrence(spec.recurrence),
      createdAt: spec.createdAt || now,
      updatedAt: now,
    };
  }

  // ---------------------------------------------------------------------------
  // Recurrence expansion. Given an event and an inclusive date window
  // [winStart, winEnd], yield the occurrences that fall inside it.
  //
  // Two traps live here:
  //   * COUNT counts from the TRUE first occurrence, not from the window. So we
  //     always iterate from the event's start date and track the occurrence
  //     index, emitting only those inside the window. A naive "start at the
  //     window" would over-count.
  //   * MONTHLY/YEARLY on a day that some months lack (31st, Feb 29) must SKIP
  //     those periods, not clamp them. addMonthsStrict returns null to skip.
  // ---------------------------------------------------------------------------

  function startMinutes(ev) { return ev.allDay ? 0 : parseTime(ev.time); }

  function makeOccurrence(ev, dateStr) {
    const sMin = startMinutes(ev);
    const start = absMinute(dateStr, sMin);
    return {
      id: ev.id,
      title: ev.title,
      date: dateStr,
      time: ev.allDay ? null : formatTime(sMin),
      allDay: ev.allDay,
      durationMin: ev.durationMin,
      start,                 // absolute start minute
      end: start + ev.durationMin, // half-open [start, end)
      location: ev.location,
      notes: ev.notes,
      recurring: ev.recurrence != null,
      event: ev,
    };
  }

  // A hard cap so a malformed infinite series can never hang the engine.
  const MAX_ITER = 100000;

  function expandEvent(ev, winStart, winEnd) {
    const winStartOrd = dateToOrdinal(winStart);
    const winEndOrd = dateToOrdinal(winEnd);
    if (winEndOrd < winStartOrd) return [];

    const exset = ev.recurrence ? new Set(ev.recurrence.exdates) : new Set();
    const out = [];

    // Non-recurring: a single occurrence.
    if (!ev.recurrence) {
      const ord = dateToOrdinal(ev.date);
      if (ord >= winStartOrd && ord <= winEndOrd && !exset.has(ev.date)) {
        out.push(makeOccurrence(ev, ev.date));
      }
      return out;
    }

    const r = ev.recurrence;
    const untilOrd = r.until != null ? dateToOrdinal(r.until) : Infinity;
    const start = parseDate(ev.date);
    let emitted = 0; // counts toward r.count
    let generated = 0; // raw candidates incl. exdates (COUNT includes exdates in iCal)

    function consider(dateStr, ord) {
      // Returns false to signal "stop the whole series".
      if (ord > untilOrd) return false;
      if (r.count != null && generated >= r.count) return false;
      generated += 1;
      if (ord >= winStartOrd && ord <= winEndOrd && !exset.has(dateStr)) {
        out.push(makeOccurrence(ev, dateStr));
        emitted += 1;
      }
      return true;
    }

    if (r.freq === 'DAILY') {
      let ord = dateToOrdinal(ev.date);
      let iter = 0;
      while (iter++ < MAX_ITER) {
        if (ord > winEndOrd && ord > untilOrd) break;
        if (ord > winEndOrd && r.count == null) break; // past window, unbounded
        if (!consider(ordinalToDate(ord), ord)) break;
        ord += r.interval;
        if (ord > winEndOrd && r.count == null) break;
      }
    } else if (r.freq === 'WEEKLY') {
      const days = r.byWeekday || [weekday(ev.date)];
      // Anchor to the Sunday of the event's starting week.
      const startOrd = dateToOrdinal(ev.date);
      let weekStart = startOrd - weekdayOfOrdinal(startOrd); // Sunday ordinal
      let iter = 0;
      let stopped = false;
      while (!stopped && iter++ < MAX_ITER) {
        for (let k = 0; k < days.length; k++) {
          const ord = weekStart + days[k];
          if (ord < startOrd) continue; // before the event's own start
          if (ord > winEndOrd && (r.count == null) && ord > untilOrd) { stopped = true; break; }
          if (!consider(ordinalToDate(ord), ord)) { stopped = true; break; }
        }
        if (stopped) break;
        weekStart += 7 * r.interval;
        if (weekStart - 6 > winEndOrd && r.count == null && weekStart - 6 > untilOrd) break;
        if (weekStart > winEndOrd && r.count == null) break;
      }
    } else if (r.freq === 'MONTHLY' || r.freq === 'YEARLY') {
      const stepUnit = r.freq === 'MONTHLY' ? 1 : 12;
      let step = 0;
      let iter = 0;
      while (iter++ < MAX_ITER) {
        const cand = addMonthsStrict(start.y, start.m, start.d, step * r.interval * stepUnit);
        step += 1;
        if (cand === null) {
          // This period lacks the day (e.g. day 31 in Feb) — skip it entirely.
          // Guard against runaway: if we're already far past the window, stop.
          const probe = addMonthsStrict(start.y, start.m, 1, step * r.interval * stepUnit);
          if (probe && toOrdinal(probe.y, probe.m, probe.d) > winEndOrd && r.count == null && toOrdinal(probe.y, probe.m, probe.d) > untilOrd) break;
          continue;
        }
        const ord = toOrdinal(cand.y, cand.m, cand.d);
        if (ord > winEndOrd && r.count == null && ord > untilOrd) break;
        if (!consider(formatDate(cand), ord)) break;
      }
    }

    return out;
  }

  // Expand many events over a window, flattened and sorted by (start, title).
  function expandEvents(events, winStart, winEnd) {
    const all = [];
    for (const ev of events) {
      const occ = expandEvent(ev, winStart, winEnd);
      for (const o of occ) all.push(o);
    }
    all.sort((a, b) => (a.start - b.start) || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
    return all;
  }

  // ---------------------------------------------------------------------------
  // Overlap + conflict detection. Half-open intervals: [start, end). Two
  // occurrences overlap iff a.start < b.end && b.start < a.end — so touching
  // edges (one ends exactly when the next begins) do NOT conflict.
  // ---------------------------------------------------------------------------

  function overlaps(a, b) {
    return a.start < b.end && b.start < a.end;
  }

  // Find all conflicting pairs among a window's occurrences. Occurrences of the
  // SAME event (same id, different recurrence dates) never conflict with each
  // other. Runs a sweep: sort by start, compare against an active set.
  function findConflicts(occurrences) {
    const occ = occurrences.slice().sort((a, b) => a.start - b.start);
    const conflicts = [];
    const active = [];
    for (const cur of occ) {
      // drop finished
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].end <= cur.start) active.splice(i, 1);
      }
      for (const other of active) {
        if (other.id !== cur.id && overlaps(other, cur)) {
          conflicts.push([other, cur]);
        }
      }
      active.push(cur);
    }
    return conflicts;
  }

  function hasConflict(occurrences) {
    return findConflicts(occurrences).length > 0;
  }

  // ---------------------------------------------------------------------------
  // Month-grid builder — a 6x7 matrix of cells for a calendar view. Each cell
  // carries its date, whether it's in the target month, and its occurrences.
  // ---------------------------------------------------------------------------

  function monthGrid(year, month, events) {
    if (month < 1 || month > 12) throw new Error('month must be 1..12');
    const firstOrd = toOrdinal(year, month, 1);
    const lead = weekdayOfOrdinal(firstOrd); // how many days of prev month to show
    const gridStart = firstOrd - lead;
    const gridEndExclusive = gridStart + 42; // always 6 weeks
    const winStart = ordinalToDate(gridStart);
    const winEnd = ordinalToDate(gridEndExclusive - 1);

    const occ = expandEvents(events, winStart, winEnd);
    const byDate = new Map();
    for (const o of occ) {
      if (!byDate.has(o.date)) byDate.set(o.date, []);
      byDate.get(o.date).push(o);
    }

    const weeks = [];
    for (let w = 0; w < 6; w++) {
      const row = [];
      for (let d = 0; d < 7; d++) {
        const ord = gridStart + w * 7 + d;
        const dateStr = ordinalToDate(ord);
        const parts = fromOrdinal(ord);
        const dayOcc = byDate.get(dateStr) || [];
        row.push({
          date: dateStr,
          day: parts.d,
          inMonth: parts.m === month && parts.y === year,
          weekday: weekdayOfOrdinal(ord),
          occurrences: dayOcc,
          conflicted: hasConflict(dayOcc),
        });
      }
      weeks.push(row);
    }
    return { year, month, monthName: MONTH_NAMES[month - 1], weeks };
  }

  // ---------------------------------------------------------------------------
  // EventStore — the "database". Holds events keyed by id, validates on write,
  // and round-trips to a stable JSON string so the app can be restored on start.
  // A persistence adapter (localStorage, a file, ...) is injected; the store
  // itself just serializes/deserializes.
  // ---------------------------------------------------------------------------

  const SCHEMA_VERSION = 1;

  function EventStore(adapter) {
    this.adapter = adapter || null;
    this.events = new Map();
    this.loaded = false;
  }

  EventStore.prototype.add = function (spec) {
    const ev = makeEvent(spec);
    this.events.set(ev.id, ev);
    this._persist();
    return ev;
  };

  EventStore.prototype.update = function (id, patch) {
    const existing = this.events.get(id);
    if (!existing) throw new Error('no event with id ' + id);
    const merged = Object.assign({}, existing, patch, {
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    });
    const ev = makeEvent(merged);
    this.events.set(id, ev);
    this._persist();
    return ev;
  };

  EventStore.prototype.remove = function (id) {
    const had = this.events.delete(id);
    if (had) this._persist();
    return had;
  };

  EventStore.prototype.get = function (id) { return this.events.get(id) || null; };

  // All events, sorted by (date, start-minute, title) for a stable listing.
  EventStore.prototype.all = function () {
    const list = Array.from(this.events.values());
    list.sort((a, b) => {
      const oa = dateToOrdinal(a.date), ob = dateToOrdinal(b.date);
      if (oa !== ob) return oa - ob;
      const ma = startMinutes(a), mb = startMinutes(b);
      if (ma !== mb) return ma - mb;
      return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
    });
    return list;
  };

  EventStore.prototype.count = function () { return this.events.size; };

  // Occurrences across all events over a window.
  EventStore.prototype.occurrencesBetween = function (winStart, winEnd) {
    return expandEvents(Array.from(this.events.values()), winStart, winEnd);
  };

  EventStore.prototype.monthGrid = function (year, month) {
    return monthGrid(year, month, Array.from(this.events.values()));
  };

  EventStore.prototype.conflictsBetween = function (winStart, winEnd) {
    return findConflicts(this.occurrencesBetween(winStart, winEnd));
  };

  // Stable serialization: fixed schema version, events sorted by id, object keys
  // in a fixed order. Serializing the same store twice yields identical bytes.
  EventStore.prototype.serialize = function () {
    const ids = Array.from(this.events.keys()).sort();
    const events = ids.map((id) => {
      const e = this.events.get(id);
      return {
        id: e.id,
        title: e.title,
        date: e.date,
        time: e.time,
        durationMin: e.durationMin,
        allDay: e.allDay,
        location: e.location,
        notes: e.notes,
        recurrence: e.recurrence,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      };
    });
    return JSON.stringify({ schema: SCHEMA_VERSION, events }, null, 2);
  };

  EventStore.prototype.loadFromJSON = function (json) {
    this.events = new Map();
    if (!json) { this.loaded = true; return this; }
    let data;
    try { data = JSON.parse(json); }
    catch (e) { throw new Error('store JSON is corrupt: ' + e.message); }
    if (!data || typeof data !== 'object') throw new Error('store JSON must be an object');
    const events = Array.isArray(data.events) ? data.events : [];
    for (const raw of events) {
      const ev = makeEvent(raw); // re-validate every row on load
      this.events.set(ev.id, ev);
    }
    this.loaded = true;
    return this;
  };

  // Load from the injected adapter (restore on start).
  EventStore.prototype.load = function () {
    if (this.adapter && typeof this.adapter.read === 'function') {
      return this.loadFromJSON(this.adapter.read());
    }
    this.loaded = true;
    return this;
  };

  EventStore.prototype._persist = function () {
    if (this.adapter && typeof this.adapter.write === 'function') {
      this.adapter.write(this.serialize());
    }
  };

  // ---------------------------------------------------------------------------
  // Agenda rendering — a plain-text list of a window's occurrences, grouped by
  // day. Used by the CLI and reusable anywhere.
  // ---------------------------------------------------------------------------

  function renderAgenda(occurrences) {
    if (occurrences.length === 0) return '(no events)';
    const byDate = new Map();
    for (const o of occurrences) {
      if (!byDate.has(o.date)) byDate.set(o.date, []);
      byDate.get(o.date).push(o);
    }
    const dates = Array.from(byDate.keys()).sort();
    const lines = [];
    for (const d of dates) {
      const parts = fromOrdinal(dateToOrdinal(d));
      lines.push(WEEKDAY_NAMES[weekday(d)] + ' ' + d + ' (' + MONTH_NAMES[parts.m - 1] + ' ' + parts.d + ')');
      const list = byDate.get(d).slice().sort((a, b) => a.start - b.start);
      for (const o of list) {
        let when;
        if (o.allDay) {
          when = 'all day';
        } else {
          const startMin = parseTime(o.time);
          const endMin = startMin + o.durationMin; // may spill past 24:00
          when = o.time + '–' + formatTime(endMin % 1440) + (endMin >= 1440 ? '+' : '');
        }
        const tag = o.recurring ? ' ↻' : '';
        lines.push('  ' + when.padEnd(14) + ' ' + o.title + tag + (o.location ? '  @ ' + o.location : ''));
      }
      lines.push('');
    }
    return lines.join('\n').trimEnd();
  }

  return {
    // date math
    isLeap, daysInMonth, toOrdinal, fromOrdinal, parseDate, formatDate,
    dateToOrdinal, ordinalToDate, weekday, weekdayOfOrdinal, addDays,
    addMonthsStrict, parseTime, formatTime, absMinute,
    WEEKDAY_NAMES, MONTH_NAMES,
    // events
    makeEvent, normalizeRecurrence, makeId,
    expandEvent, expandEvents, makeOccurrence, startMinutes,
    overlaps, findConflicts, hasConflict, monthGrid, renderAgenda,
    EventStore, SCHEMA_VERSION,
  };
});
