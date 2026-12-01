/*
 * calendar-core.js — the engine behind the Event Scheduler and Calendar.
 *
 * Source 2 (karan/Projects) · Databases · "Create an application which allows
 * you to create / view / edit / delete calendar events."
 *
 * One dependency-free module, usable from Node and the browser. It is three
 * things stacked:
 *
 *   1. A pure date/time layer that never touches the host `Date` for logic —
 *      day numbers are computed with a Gregorian algorithm so results don't
 *      drift with the machine's timezone or DST.
 *   2. A recurrence engine that EXPANDS a stored rule (one row) into concrete
 *      occurrences within a window, honouring COUNT / UNTIL against the rule's
 *      own sequence, per-occurrence exceptions (EXDATE) and overrides.
 *   3. An EventStore — the "database": CRUD over events, plus the
 *      single-occurrence edits ("this event only") that make a calendar a
 *      calendar, serialisation, querying by day/range, and conflict detection.
 *
 * No dependencies.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CalendarCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // 1. Pure date / time arithmetic (no host Date in any computation)
  // ---------------------------------------------------------------------------

  const MIN_PER_DAY = 1440;
  const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  function isLeap(y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  }

  function daysInMonth(y, m) {
    // m is 1..12
    if (m < 1 || m > 12) throw new RangeError('month out of range: ' + m);
    const table = [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return table[m - 1];
  }

  // Days since 1970-01-01 (that date is ordinal 0). Howard Hinnant's algorithm.
  function toOrdinal(d) {
    const y = d.y - (d.m <= 2 ? 1 : 0);
    const era = Math.floor((y >= 0 ? y : y - 399) / 400);
    const yoe = y - era * 400;
    const mp = (d.m + 9) % 12; // March = 0
    const doy = Math.floor((153 * mp + 2) / 5) + (d.d - 1);
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }

  function fromOrdinal(n) {
    let z = n + 719468;
    const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
    const doe = z - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const y = yoe + era * 400;
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    const m = mp < 10 ? mp + 3 : mp - 9;
    return { y: m <= 2 ? y + 1 : y, m, d };
  }

  function parseDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s).trim());
    if (!m) throw new Error('bad date (want YYYY-MM-DD): ' + s);
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12) throw new Error('bad month in date: ' + s);
    if (d < 1 || d > daysInMonth(y, mo)) throw new Error('bad day in date: ' + s);
    return { y, m: mo, d };
  }

  const p2 = (n) => String(n).padStart(2, '0');
  const p4 = (n) => String(n).padStart(4, '0');

  function formatDate(d) {
    return p4(d.y) + '-' + p2(d.m) + '-' + p2(d.d);
  }

  function parseTime(s) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim());
    if (!m) throw new Error('bad time (want HH:MM): ' + s);
    const h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) throw new Error('time out of range: ' + s);
    return h * 60 + mi;
  }

  function formatTime(min) {
    min = ((min % MIN_PER_DAY) + MIN_PER_DAY) % MIN_PER_DAY;
    return p2(Math.floor(min / 60)) + ':' + p2(min % 60);
  }

  // weekday: 0 = Sunday .. 6 = Saturday. 1970-01-01 (ordinal 0) was a Thursday (4).
  function weekdayOfOrdinal(n) {
    return (((n % 7) + 4) % 7 + 7) % 7;
  }
  function weekdayOf(d) {
    return weekdayOfOrdinal(toOrdinal(d));
  }

  function addDays(d, n) {
    return fromOrdinal(toOrdinal(d) + n);
  }

  function compareDate(a, b) {
    return toOrdinal(a) - toOrdinal(b);
  }

  // ---------------------------------------------------------------------------
  // 2. Event model + duration (handles midnight-crossing)
  // ---------------------------------------------------------------------------
  //
  // An event is stored once. Its *shape in time* is: a start date, a start
  // time-of-day and a duration in minutes. Duration — not an end time-of-day —
  // is what survives being shifted to another day by a recurrence, and it is
  // what lets an event legitimately cross midnight.

  function durationFromTimes(startTime, endTime, allDay) {
    if (allDay) return MIN_PER_DAY;
    const s = parseTime(startTime);
    const e = parseTime(endTime);
    let dur = e - s;
    if (dur < 0) dur += MIN_PER_DAY; // crosses midnight: 23:00 -> 01:00 = 120 min
    return dur;
  }

  // Validate + normalise a recurrence rule, or null.
  function normalizeRecurrence(rec) {
    if (rec == null) return null;
    const freq = String(rec.freq || '').toUpperCase();
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) {
      throw new Error('bad recurrence freq: ' + rec.freq);
    }
    const out = { freq };
    out.interval = rec.interval == null ? 1 : Math.trunc(rec.interval);
    if (out.interval < 1) throw new Error('recurrence interval must be >= 1');
    if (rec.count != null && rec.until != null) {
      throw new Error('recurrence cannot set both count and until');
    }
    if (rec.count != null) {
      out.count = Math.trunc(rec.count);
      if (out.count < 1) throw new Error('recurrence count must be >= 1');
    }
    if (rec.until != null) out.until = formatDate(parseDate(rec.until));
    if (freq === 'WEEKLY' && rec.byweekday != null) {
      const arr = Array.from(new Set(rec.byweekday.map((n) => Math.trunc(n)))).sort((a, b) => a - b);
      for (const w of arr) if (w < 0 || w > 6) throw new Error('byweekday out of range: ' + w);
      if (arr.length) out.byweekday = arr;
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // 3. Recurrence expansion
  // ---------------------------------------------------------------------------
  //
  // This is the heart of the thing. The COUNT / UNTIL limits apply to the
  // RULE's own sequence counted from its start — NOT to the query window — so
  // we walk the true sequence and only then intersect it with the window.

  const SAFETY_MAX = 200000; // hard cap on sequence steps, never hit in practice

  // Yields { y, m, d } occurrence dates of the rule's sequence, in order,
  // stopping at COUNT / UNTIL or when past `hardStopOrdinal` (an upper bound so
  // an unbounded rule still terminates). EXDATE/overrides are applied later.
  function* sequenceDates(startDate, rec, hardStopOrdinal) {
    const startOrd = toOrdinal(startDate);
    const untilOrd = rec && rec.until ? toOrdinal(parseDate(rec.until)) : Infinity;
    const limitOrd = Math.min(untilOrd, hardStopOrdinal);
    let emitted = 0;
    const countCap = rec && rec.count != null ? rec.count : Infinity;

    if (!rec) {
      if (startOrd <= hardStopOrdinal) yield startDate;
      return;
    }

    const interval = rec.interval;

    if (rec.freq === 'DAILY') {
      for (let k = 0, steps = 0; steps < SAFETY_MAX; k++, steps++) {
        const ord = startOrd + k * interval;
        if (ord > limitOrd) return;
        yield fromOrdinal(ord);
        if (++emitted >= countCap) return;
      }
    } else if (rec.freq === 'WEEKLY') {
      if (rec.byweekday && rec.byweekday.length) {
        // Anchor weeks to the Sunday on/just before the start date. A day is in
        // the sequence iff its weekday is selected AND its week-block index is a
        // multiple of `interval`.
        const weekStartOrd = startOrd - weekdayOfOrdinal(startOrd); // Sunday of start's week
        for (let ord = startOrd, steps = 0; ord <= limitOrd && steps < SAFETY_MAX; ord++, steps++) {
          const wd = weekdayOfOrdinal(ord);
          if (!rec.byweekday.includes(wd)) continue;
          const blockIndex = Math.floor((ord - weekStartOrd) / 7);
          if (blockIndex % interval !== 0) continue;
          yield fromOrdinal(ord);
          if (++emitted >= countCap) return;
        }
      } else {
        for (let k = 0, steps = 0; steps < SAFETY_MAX; k++, steps++) {
          const ord = startOrd + k * interval * 7;
          if (ord > limitOrd) return;
          yield fromOrdinal(ord);
          if (++emitted >= countCap) return;
        }
      }
    } else if (rec.freq === 'MONTHLY') {
      const day = startDate.d;
      let y = startDate.y, m = startDate.m;
      for (let steps = 0; steps < SAFETY_MAX; steps++) {
        if (day <= daysInMonth(y, m)) {
          const cand = { y, m, d: day };
          const ord = toOrdinal(cand);
          if (ord > limitOrd) return;
          if (ord >= startOrd) {
            yield cand;
            if (++emitted >= countCap) return;
          }
        }
        // advance `interval` months
        m += interval;
        while (m > 12) { m -= 12; y += 1; }
        // bail if we've marched past the limit even for day 1 of the month
        if (toOrdinal({ y, m, d: 1 }) > limitOrd) return;
      }
    } else if (rec.freq === 'YEARLY') {
      const mo = startDate.m, day = startDate.d;
      for (let y = startDate.y, steps = 0; steps < SAFETY_MAX; y += interval, steps++) {
        if (day <= daysInMonth(y, mo)) { // skips Feb 29 in non-leap years
          const cand = { y, m: mo, d: day };
          const ord = toOrdinal(cand);
          if (ord > limitOrd) return;
          yield cand;
          if (++emitted >= countCap) return;
        }
        // Safe early stop: day 28 always exists, so if even the clamped date of
        // the next step is past the limit, the real candidate is too. (The
        // leap-day skip means we can't stop merely because one year was skipped.)
        if (toOrdinal({ y: y + interval, m: mo, d: Math.min(day, 28) }) > limitOrd) return;
      }
    }
  }

  // Build concrete occurrence objects for one event within [rangeStart, rangeEnd]
  // (inclusive dates). Each occurrence carries absolute start/end timestamps in
  // minutes so overlap tests are plain integer comparisons.
  function occurrencesOf(event, rangeStart, rangeEnd) {
    const startDate = parseDate(event.date);
    const rec = event.recurrence ? normalizeRecurrence(event.recurrence) : null;
    const rangeStartOrd = toOrdinal(parseDate(formatDate(rangeStart)));
    const rangeEndOrd = toOrdinal(parseDate(formatDate(rangeEnd)));
    if (rangeEndOrd < rangeStartOrd) return [];

    const exdates = new Set(event.exdates || []);
    const overrides = event.overrides || {};
    const dur = event.durationMin;
    const startMin = event.allDay ? 0 : parseTime(event.startTime);

    // The hard stop for an unbounded rule is the end of the query window.
    const hardStop = rangeEndOrd;
    const out = [];
    for (const d of sequenceDates(startDate, rec, hardStop)) {
      const ord = toOrdinal(d);
      if (ord < rangeStartOrd || ord > rangeEndOrd) continue;
      const key = formatDate(d);
      if (exdates.has(key)) continue;

      let subject = event.subject;
      let location = event.location;
      let occStartMin = startMin;
      let occDur = dur;
      const ov = overrides[key];
      if (ov) {
        if ('subject' in ov) subject = ov.subject;
        if ('location' in ov) location = ov.location;
        if ('startTime' in ov) occStartMin = parseTime(ov.startTime);
        if ('durationMin' in ov) occDur = ov.durationMin;
      }

      const startTs = ord * MIN_PER_DAY + occStartMin;
      out.push({
        eventId: event.id,
        occurrenceDate: key,     // the ORIGINAL sequence date — the override key
        subject,
        location,
        allDay: !!event.allDay,
        date: key,
        startTime: formatTime(occStartMin),
        endTime: formatTime((occStartMin + occDur) % MIN_PER_DAY),
        durationMin: occDur,
        startTs,
        endTs: startTs + occDur,
        recurring: !!rec,
        override: !!ov,
      });
    }
    out.sort((a, b) => a.startTs - b.startTs || a.eventId - b.eventId);
    return out;
  }

  // ---------------------------------------------------------------------------
  // 4. Conflict / overlap detection
  // ---------------------------------------------------------------------------
  //
  // Intervals are half-open [start, end): two occurrences conflict iff
  // aStart < bEnd AND bStart < aEnd (strict). So 10:00-11:00 and 11:00-12:00
  // do NOT conflict. A sweep line makes it O(n log n).

  function overlaps(a, b) {
    return a.startTs < b.endTs && b.startTs < a.endTs;
  }

  function findConflicts(occurrences) {
    const sorted = occurrences.slice().sort((a, b) => a.startTs - b.startTs || a.endTs - b.endTs);
    const pairs = [];
    const active = []; // occurrences whose endTs > current start
    for (const occ of sorted) {
      // drop finished intervals
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].endTs <= occ.startTs) active.splice(i, 1);
      }
      for (const a of active) {
        if (overlaps(a, occ)) pairs.push([a, occ]);
      }
      active.push(occ);
    }
    return pairs;
  }

  // ---------------------------------------------------------------------------
  // 5. EventStore — the "database"
  // ---------------------------------------------------------------------------

  class EventStore {
    constructor() {
      this._events = new Map();
      this._nextId = 1;
    }

    get size() { return this._events.size; }

    // Create an event. Required: subject, date. For a timed event give
    // startTime + endTime (or allDay:true). Optional: location, recurrence.
    create(input) {
      if (!input || typeof input !== 'object') throw new Error('create needs an object');
      if (!input.subject || !String(input.subject).trim()) throw new Error('subject is required');
      const date = formatDate(parseDate(input.date)); // validates

      const allDay = !!input.allDay;
      let startTime, durationMin;
      if (allDay) {
        startTime = '00:00';
        durationMin = MIN_PER_DAY;
      } else {
        if (input.startTime == null || input.endTime == null) {
          throw new Error('timed event needs startTime and endTime (or allDay:true)');
        }
        startTime = formatTime(parseTime(input.startTime));
        durationMin = durationFromTimes(input.startTime, input.endTime, false);
      }

      const rec = input.recurrence ? normalizeRecurrence(input.recurrence) : null;

      const ev = {
        id: this._nextId++,
        subject: String(input.subject),
        location: input.location == null ? '' : String(input.location),
        date,
        allDay,
        startTime,
        durationMin,
        recurrence: rec,
        exdates: [],
        overrides: {},
      };
      this._events.set(ev.id, ev);
      return this._clone(ev);
    }

    get(id) {
      const ev = this._events.get(id);
      return ev ? this._clone(ev) : null;
    }

    all() {
      return Array.from(this._events.values()).map((e) => this._clone(e));
    }

    // Edit the whole series / event. Pass any of subject, location, date,
    // allDay, startTime, endTime, recurrence. Editing start/end/allDay
    // recomputes duration. Returns the updated event.
    update(id, patch) {
      const ev = this._events.get(id);
      if (!ev) throw new Error('no event with id ' + id);
      if ('subject' in patch) {
        if (!patch.subject || !String(patch.subject).trim()) throw new Error('subject is required');
        ev.subject = String(patch.subject);
      }
      if ('location' in patch) ev.location = patch.location == null ? '' : String(patch.location);
      if ('date' in patch) ev.date = formatDate(parseDate(patch.date));
      if ('allDay' in patch) ev.allDay = !!patch.allDay;

      const wantsTimeRecalc = 'startTime' in patch || 'endTime' in patch || 'allDay' in patch;
      if (wantsTimeRecalc) {
        if (ev.allDay) {
          ev.startTime = '00:00';
          ev.durationMin = MIN_PER_DAY;
        } else {
          const st = 'startTime' in patch ? patch.startTime : ev.startTime;
          const et = 'endTime' in patch ? patch.endTime
            : formatTime((parseTime(ev.startTime) + ev.durationMin) % MIN_PER_DAY);
          ev.startTime = formatTime(parseTime(st));
          ev.durationMin = durationFromTimes(st, et, false);
        }
      }
      if ('recurrence' in patch) {
        ev.recurrence = patch.recurrence ? normalizeRecurrence(patch.recurrence) : null;
        if (!ev.recurrence) { ev.exdates = []; ev.overrides = {}; }
      }
      return this._clone(ev);
    }

    // Delete the whole event.
    delete(id) {
      return this._events.delete(id);
    }

    // --- single-occurrence editing of a recurring series ---------------------
    // "This event only": these touch exdates/overrides, never the master rule.

    deleteOccurrence(id, occurrenceDate) {
      const ev = this._events.get(id);
      if (!ev) throw new Error('no event with id ' + id);
      if (!ev.recurrence) {
        // a non-recurring event has exactly one occurrence; deleting it deletes the event
        if (ev.date === formatDate(parseDate(occurrenceDate))) return this.delete(id);
        return false;
      }
      const key = formatDate(parseDate(occurrenceDate));
      if (!ev.exdates.includes(key)) ev.exdates.push(key);
      if (ev.overrides[key]) delete ev.overrides[key];
      return true;
    }

    // Override one occurrence's fields (subject/location/startTime/endTime).
    // Keyed by the occurrence's ORIGINAL sequence date, so the master is intact.
    updateOccurrence(id, occurrenceDate, patch) {
      const ev = this._events.get(id);
      if (!ev) throw new Error('no event with id ' + id);
      const key = formatDate(parseDate(occurrenceDate));
      if (!ev.recurrence) {
        // no series: this is just a normal edit
        return this.update(id, patch);
      }
      const ov = Object.assign({}, ev.overrides[key] || {});
      if ('subject' in patch) {
        if (!patch.subject || !String(patch.subject).trim()) throw new Error('subject is required');
        ov.subject = String(patch.subject);
      }
      if ('location' in patch) ov.location = patch.location == null ? '' : String(patch.location);
      if ('startTime' in patch || 'endTime' in patch) {
        const baseStart = ev.startTime;
        const baseEnd = formatTime((parseTime(ev.startTime) + ev.durationMin) % MIN_PER_DAY);
        const st = 'startTime' in patch ? patch.startTime : baseStart;
        const et = 'endTime' in patch ? patch.endTime : baseEnd;
        ov.startTime = formatTime(parseTime(st));
        ov.durationMin = durationFromTimes(st, et, false);
      }
      ev.overrides[key] = ov;
      return this._clone(ev);
    }

    // --- querying -----------------------------------------------------------

    // All occurrences on a single date, sorted by time.
    occurrencesOn(dateStr) {
      const d = parseDate(dateStr);
      return this._gather(d, d);
    }

    // All occurrences within [startDate, endDate] inclusive, sorted by time.
    occurrencesInRange(startDate, endDate) {
      return this._gather(parseDate(startDate), parseDate(endDate));
    }

    _gather(startD, endD) {
      const out = [];
      for (const ev of this._events.values()) {
        const occ = occurrencesOf(ev, startD, endD);
        for (const o of occ) out.push(o);
      }
      out.sort((a, b) => a.startTs - b.startTs || a.eventId - b.eventId);
      return out;
    }

    // Conflicting occurrence pairs within a window.
    conflictsInRange(startDate, endDate) {
      return findConflicts(this.occurrencesInRange(startDate, endDate));
    }

    // --- persistence --------------------------------------------------------

    toJSON() {
      return {
        version: 1,
        nextId: this._nextId,
        events: Array.from(this._events.values()).map((e) => this._clone(e)),
      };
    }

    static fromJSON(data) {
      const store = new EventStore();
      if (!data || !Array.isArray(data.events)) return store;
      for (const e of data.events) {
        const ev = {
          id: e.id,
          subject: e.subject,
          location: e.location || '',
          date: e.date,
          allDay: !!e.allDay,
          startTime: e.startTime,
          durationMin: e.durationMin,
          recurrence: e.recurrence ? normalizeRecurrence(e.recurrence) : null,
          exdates: Array.isArray(e.exdates) ? e.exdates.slice() : [],
          overrides: e.overrides ? JSON.parse(JSON.stringify(e.overrides)) : {},
        };
        store._events.set(ev.id, ev);
      }
      store._nextId = data.nextId || (store.size ? Math.max(...store.all().map((x) => x.id)) + 1 : 1);
      return store;
    }

    _clone(ev) {
      return {
        id: ev.id,
        subject: ev.subject,
        location: ev.location,
        date: ev.date,
        allDay: ev.allDay,
        startTime: ev.startTime,
        endTime: formatTime((parseTime(ev.startTime) + ev.durationMin) % MIN_PER_DAY),
        durationMin: ev.durationMin,
        recurrence: ev.recurrence ? Object.assign({}, ev.recurrence, {
          byweekday: ev.recurrence.byweekday ? ev.recurrence.byweekday.slice() : undefined,
        }) : null,
        exdates: ev.exdates.slice(),
        overrides: JSON.parse(JSON.stringify(ev.overrides)),
      };
    }
  }

  // ---------------------------------------------------------------------------
  // 6. View helpers (month grid, agenda) + formatting
  // ---------------------------------------------------------------------------

  // Build a 6-row x 7-col month matrix. weekStart: 0 = Sunday (default), 1 = Monday.
  function monthMatrix(year, month, weekStart) {
    weekStart = weekStart || 0;
    const first = { y: year, m: month, d: 1 };
    const firstWd = weekdayOf(first);
    const lead = ((firstWd - weekStart) % 7 + 7) % 7;
    const gridStart = toOrdinal(first) - lead;
    const weeks = [];
    for (let w = 0; w < 6; w++) {
      const row = [];
      for (let dow = 0; dow < 7; dow++) {
        const ord = gridStart + w * 7 + dow;
        const date = fromOrdinal(ord);
        row.push({
          date: formatDate(date),
          day: date.d,
          inMonth: date.y === year && date.m === month,
          weekday: weekdayOfOrdinal(ord),
        });
      }
      weeks.push(row);
    }
    return weeks;
  }

  function describeRecurrence(rec) {
    if (!rec) return 'does not repeat';
    const n = rec.interval;
    const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[rec.freq];
    let s = n === 1 ? 'every ' + unit : 'every ' + n + ' ' + unit + 's';
    if (rec.freq === 'WEEKLY' && rec.byweekday && rec.byweekday.length) {
      s += ' on ' + rec.byweekday.map((w) => WEEKDAY_NAMES[w]).join(', ');
    }
    if (rec.count != null) s += ', ' + rec.count + ' time' + (rec.count === 1 ? '' : 's');
    if (rec.until) s += ', until ' + rec.until;
    return s;
  }

  return {
    // date/time
    isLeap, daysInMonth, toOrdinal, fromOrdinal,
    parseDate, formatDate, parseTime, formatTime,
    weekdayOf, weekdayOfOrdinal, addDays, compareDate,
    WEEKDAY_NAMES, MONTH_NAMES, MIN_PER_DAY,
    // model / recurrence
    durationFromTimes, normalizeRecurrence, sequenceDates, occurrencesOf,
    // conflicts
    overlaps, findConflicts,
    // store
    EventStore,
    // views
    monthMatrix, describeRecurrence,
  };
});
