/*
 * tests.js — checks for the Event Scheduler and Calendar engine.
 * Dependency-free. Run with:  node tests.js
 */
'use strict';

const C = require('./scheduler-core.js');

let passed = 0;
let failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error('  FAIL:', msg); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  ok(A === B, `${msg}  (got ${A}, want ${B})`);
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch { threw = true; }
  ok(threw, `should throw: ${msg}`);
}
function section(name) { console.log('\n# ' + name); }

/* ---------------------------------------------------------------- *
 * Civil date & time math
 * ---------------------------------------------------------------- */
section('civil date math');

eq(C.daysFromCivil(1970, 1, 1), 0, '1970-01-01 is day 0');
eq(C.daysFromCivil(1970, 1, 2), 1, '1970-01-02 is day 1');
eq(C.daysFromCivil(1969, 12, 31), -1, '1969-12-31 is day -1');
eq(C.civilFromDays(0), { y: 1970, m: 1, d: 1 }, 'day 0 -> 1970-01-01');
eq(C.civilFromDays(-1), { y: 1969, m: 12, d: 31 }, 'day -1 -> 1969-12-31');

// Round-trip a swathe of dates including leap days and a negative year.
(() => {
  let bad = 0;
  for (let z = -400000; z <= 400000; z += 777) {
    const c = C.civilFromDays(z);
    if (C.daysFromCivil(c.y, c.m, c.d) !== z) bad++;
  }
  ok(bad === 0, `civil<->days round-trips (${bad} failures)`);
})();

eq(C.dayOfWeek(1970, 1, 1), 4, '1970-01-01 is a Thursday');
eq(C.dayOfWeek(2000, 1, 1), 6, '2000-01-01 is a Saturday');
eq(C.dayOfWeek(2026, 11, 29), 0, '2026-11-29 is a Sunday');

ok(C.isLeap(2024), '2024 is a leap year');
ok(!C.isLeap(2026), '2026 is not a leap year');
ok(C.isLeap(2000), '2000 is a leap year (÷400)');
ok(!C.isLeap(1900), '1900 is not a leap year (÷100 not ÷400)');
eq(C.daysInMonth(2024, 2), 29, 'Feb 2024 has 29 days');
eq(C.daysInMonth(2026, 2), 28, 'Feb 2026 has 28 days');
eq(C.daysInMonth(2026, 4), 30, 'Apr has 30 days');

eq(C.addDays('2026-01-31', 1), '2026-02-01', 'addDays rolls over month end');
eq(C.addDays('2026-12-31', 1), '2027-01-01', 'addDays rolls over year end');
eq(C.addDays('2024-02-28', 1), '2024-02-29', 'addDays into leap day');
eq(C.addDays('2026-03-01', -1), '2026-02-28', 'addDays backwards');

throws(() => C.parseDate('2026-02-30'), 'Feb 30 is not a real date');
throws(() => C.parseDate('2026-13-01'), 'month 13 is invalid');
throws(() => C.parseDate('2026-00-10'), 'month 0 is invalid');
throws(() => C.parseDate('not-a-date'), 'garbage date string');
eq(C.parseDate('2024-02-29'), { y: 2024, m: 2, d: 29 }, 'Feb 29 2024 parses');

eq(C.parseTime('09:30'), 570, '09:30 -> 570 minutes');
eq(C.parseTime('00:00'), 0, 'midnight -> 0');
eq(C.parseTime('23:59'), 1439, '23:59 -> 1439');
eq(C.fmtTime(570), '09:30', '570 -> 09:30');
eq(C.fmtTime(0), '00:00', '0 -> 00:00');
throws(() => C.parseTime('24:00'), '24:00 is invalid');
throws(() => C.parseTime('10:60'), '10:60 is invalid');

eq(C.instant('1970-01-02', 60), 1440 + 60, 'instant = day*1440 + minutes');

/* ---------------------------------------------------------------- *
 * Event normalization
 * ---------------------------------------------------------------- */
section('event normalization');

throws(() => C.normalizeEvent({ date: '2026-01-01' }), 'title is required');
throws(() => C.normalizeEvent({ title: '  ', date: '2026-01-01' }), 'blank title rejected');
throws(() => C.normalizeEvent({ title: 'x', date: 'bad' }), 'bad date rejected');

(() => {
  const e = C.normalizeEvent({ title: '  Standup ', date: '2026-01-05', start: '09:00', duration: 30 });
  eq(e.title, 'Standup', 'title trimmed');
  eq(e.start, 540, 'start parsed to minutes');
  eq(e.duration, 30, 'duration kept');
  eq(e.allDay, false, 'not all-day by default');
  eq(e.calendar, 'default', 'default calendar');
})();

(() => {
  const e = C.normalizeEvent({ title: 'Holiday', date: '2026-07-04', allDay: true });
  eq(e.allDay, true, 'all-day flag');
  eq(e.start, 0, 'all-day starts at 0');
  eq(e.duration, 1440, 'all-day defaults to a full day');
})();

eq(C.normalizeEvent({ title: 'x', date: '2026-01-01' }).start, 0, 'timed start defaults 00:00');
eq(C.normalizeEvent({ title: 'x', date: '2026-01-01' }).duration, 60, 'timed duration defaults 60');
throws(() => C.normalizeEvent({ title: 'x', date: '2026-01-01', duration: 0 }), 'zero duration rejected');
throws(() => C.normalizeEvent({ title: 'x', date: '2026-01-01', duration: 2000 }), 'timed > 24h rejected');

/* ---------------------------------------------------------------- *
 * Recurrence rule validation
 * ---------------------------------------------------------------- */
section('recurrence validation');

eq(C.normalizeRecurrence(null), null, 'null rule -> null');
throws(() => C.normalizeRecurrence({ freq: 'HOURLY' }), 'unknown freq rejected');
throws(() => C.normalizeRecurrence({ freq: 'DAILY', interval: 0 }), 'interval 0 rejected');
throws(() => C.normalizeRecurrence({ freq: 'DAILY', count: 3, until: '2026-01-01' }), 'count + until rejected');
throws(() => C.normalizeRecurrence({ freq: 'WEEKLY', byWeekday: [7] }), 'weekday 7 rejected');

(() => {
  const r = C.normalizeRecurrence({ freq: 'weekly', byWeekday: [5, 1, 1, 3] });
  eq(r.freq, 'WEEKLY', 'freq upper-cased');
  eq(r.byWeekday, [1, 3, 5], 'byWeekday deduped and sorted');
  eq(r.interval, 1, 'interval defaults to 1');
})();

/* ---------------------------------------------------------------- *
 * Recurrence expansion — the core traps
 * ---------------------------------------------------------------- */
section('recurrence expansion');

const dates = (ev, from, to) =>
  C.expandEvent(C.normalizeEvent(ev), from, to).map((o) => o.date);

// Daily with COUNT (count includes the first occurrence / DTSTART).
eq(
  dates({ title: 'd', date: '2026-01-01', recurrence: { freq: 'DAILY', count: 5 } }, '2026-01-01', '2026-02-01'),
  ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'],
  'daily count=5 yields 5 consecutive days'
);

// Daily interval=2.
eq(
  dates({ title: 'd', date: '2026-01-01', recurrence: { freq: 'DAILY', interval: 2, count: 3 } }, '2026-01-01', '2026-02-01'),
  ['2026-01-01', '2026-01-03', '2026-01-05'],
  'daily every 2 days'
);

// UNTIL is inclusive.
eq(
  dates({ title: 'd', date: '2026-01-01', recurrence: { freq: 'DAILY', until: '2026-01-03' } }, '2026-01-01', '2026-02-01'),
  ['2026-01-01', '2026-01-02', '2026-01-03'],
  'daily until is inclusive'
);

// Weekly on multiple weekdays — every occurrence lands on a requested weekday,
// and the count spans across weekdays (not weeks).
(() => {
  const occs = C.expandEvent(
    C.normalizeEvent({ title: 'class', date: '2026-01-05', recurrence: { freq: 'WEEKLY', byWeekday: [1, 3], count: 4 } }),
    '2026-01-01', '2026-03-01'
  );
  eq(occs.length, 4, 'weekly byWeekday count=4 -> 4 occurrences');
  const allMonWed = occs.every((o) => { const p = C.parseDate(o.date); const w = C.dayOfWeek(p.y, p.m, p.d); return w === 1 || w === 3; });
  ok(allMonWed, 'every weekly occurrence is a Mon or Wed');
  eq(occs.map((o) => o.date), ['2026-01-05', '2026-01-07', '2026-01-12', '2026-01-14'], 'weekly dates interleave Mon/Wed across two weeks');
})();

// Weekly interval=2 (biweekly), single implied weekday from DTSTART.
(() => {
  const ds = dates({ title: 'x', date: '2026-01-05', recurrence: { freq: 'WEEKLY', interval: 2, count: 3 } }, '2026-01-01', '2026-04-01');
  eq(ds, ['2026-01-05', '2026-01-19', '2026-02-02'], 'biweekly steps 14 days');
})();

// MONTHLY on the 31st — skips months without a 31st (Feb/Apr/Jun/Sep/Nov).
(() => {
  const ds = dates({ title: 'm', date: '2026-01-31', recurrence: { freq: 'MONTHLY' } }, '2026-01-01', '2027-01-01');
  eq(ds, ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31', '2026-08-31', '2026-10-31', '2026-12-31'],
    'monthly-on-31 skips short months (never rolls to the 1st)');
})();

// MONTHLY on the 30th — skips only February.
(() => {
  const ds = dates({ title: 'm', date: '2026-01-30', recurrence: { freq: 'MONTHLY', count: 3 } }, '2026-01-01', '2027-01-01');
  eq(ds, ['2026-01-30', '2026-03-30', '2026-04-30'], 'monthly-on-30 skips Feb then continues');
})();

// MONTHLY interval=2.
eq(
  dates({ title: 'm', date: '2026-01-15', recurrence: { freq: 'MONTHLY', interval: 2, count: 3 } }, '2026-01-01', '2027-01-01'),
  ['2026-01-15', '2026-03-15', '2026-05-15'],
  'every 2 months'
);

// YEARLY on Feb 29 — only lands on leap years.
(() => {
  const ds = dates({ title: 'leap', date: '2024-02-29', recurrence: { freq: 'YEARLY', count: 3 } }, '2024-01-01', '2040-01-01');
  eq(ds, ['2024-02-29', '2028-02-29', '2032-02-29'], 'yearly Feb-29 skips non-leap years');
})();

// EXDATE removes a single occurrence.
(() => {
  const ds = dates({ title: 'd', date: '2026-01-01', recurrence: { freq: 'DAILY', count: 4 }, exdates: ['2026-01-03'] }, '2026-01-01', '2026-02-01');
  eq(ds, ['2026-01-01', '2026-01-02', '2026-01-04'], 'exdate removes one occurrence, others intact');
})();

// Override: move a single occurrence to another day/time.
(() => {
  const occs = C.expandEvent(
    C.normalizeEvent({ title: 'standup', date: '2026-01-05', start: '09:00', duration: 30,
      recurrence: { freq: 'DAILY', count: 3 }, overrides: { '2026-01-06': { date: '2026-01-06', start: '14:00', title: 'standup (moved)' } } }),
    '2026-01-01', '2026-02-01'
  );
  const moved = occs.find((o) => o.originalDate === '2026-01-06');
  eq(moved.date, '2026-01-06', 'override keeps/moves the date');
  eq(moved.start, 840, 'override changes the start time to 14:00');
  eq(moved.title, 'standup (moved)', 'override changes the title');
  ok(moved.isOverride, 'moved occurrence flagged isOverride');
  eq(occs.filter((o) => o.originalDate === '2026-01-05')[0].start, 540, 'sibling occurrence unchanged at 09:00');
})();

// Override: cancel a single occurrence.
(() => {
  const ds = dates({ title: 'd', date: '2026-01-01', recurrence: { freq: 'DAILY', count: 4 }, overrides: { '2026-01-02': { cancelled: true } } }, '2026-01-01', '2026-02-01');
  eq(ds, ['2026-01-01', '2026-01-03', '2026-01-04'], 'cancelled occurrence removed');
})();

// Windowing: a narrow query returns only intersecting occurrences.
(() => {
  const ds = dates({ title: 'd', date: '2026-01-01', recurrence: { freq: 'DAILY' } }, '2026-01-10', '2026-01-13');
  eq(ds, ['2026-01-10', '2026-01-11', '2026-01-12'], 'window [10,13) yields 10,11,12 (half-open end)');
})();

// Non-recurring event appears once if it intersects, zero times otherwise.
eq(dates({ title: 'one', date: '2026-05-05' }, '2026-05-01', '2026-06-01'), ['2026-05-05'], 'single event in range');
eq(dates({ title: 'one', date: '2026-05-05' }, '2026-06-01', '2026-07-01'), [], 'single event out of range');

/* ---------------------------------------------------------------- *
 * Multi-day events
 * ---------------------------------------------------------------- */
section('multi-day events');

(() => {
  // An all-day event lasting 3 days (duration 3*1440).
  const occ = C.expandEvent(C.normalizeEvent({ title: 'trip', date: '2026-02-10', allDay: true, duration: 3 * 1440 }), '2026-02-01', '2026-03-01')[0];
  eq(occ.date, '2026-02-10', 'multi-day start date');
  eq(occ.endDate, '2026-02-12', 'multi-day end date spans 3 calendar days');
  // It should appear in a window that only touches its tail.
  const tail = C.expandEvent(C.normalizeEvent({ title: 'trip', date: '2026-02-10', allDay: true, duration: 3 * 1440 }), '2026-02-12', '2026-02-13');
  eq(tail.length, 1, 'multi-day event found by a window over its last day only');
})();

/* ---------------------------------------------------------------- *
 * Conflict detection (half-open intervals)
 * ---------------------------------------------------------------- */
section('conflict detection');

function occ(date, start, dur, title) {
  const o = C.expandEvent(C.normalizeEvent({ title, date, start, duration: dur }), '2000-01-01', '2100-01-01')[0];
  return o;
}

(() => {
  const a = occ('2026-01-01', '09:00', 60, 'A'); // 09:00-10:00
  const b = occ('2026-01-01', '09:30', 60, 'B'); // 09:30-10:30 overlaps
  ok(C.occurrencesOverlap(a, b), 'overlapping intervals conflict');
})();

(() => {
  const a = occ('2026-01-01', '09:00', 60, 'A'); // 09:00-10:00
  const b = occ('2026-01-01', '10:00', 60, 'B'); // 10:00-11:00 back-to-back
  ok(!C.occurrencesOverlap(a, b), 'back-to-back (end == start) does NOT conflict');
})();

(() => {
  const a = occ('2026-01-01', '09:00', 120, 'A'); // 09:00-11:00
  const b = occ('2026-01-01', '09:30', 15, 'B');  // fully inside A
  ok(C.occurrencesOverlap(a, b), 'contained interval conflicts');
})();

(() => {
  const list = [
    occ('2026-01-01', '09:00', 60, 'A'),
    occ('2026-01-01', '09:30', 60, 'B'),
    occ('2026-01-01', '10:00', 60, 'C'), // back-to-back with A, overlaps B (09:30-10:30)
    occ('2026-01-02', '09:00', 60, 'D'), // different day, no conflict
  ];
  const conflicts = C.findConflicts(list);
  // A-B overlap, B-C overlap. A-C is back-to-back (no). => 2 pairs.
  eq(conflicts.length, 2, 'sweep finds exactly the two true conflict pairs');
})();

// Conflicts across recurring series expanded in a window.
(() => {
  const store = new C.EventStore();
  store.add({ title: 'Standup', date: '2026-01-05', start: '09:00', duration: 30, recurrence: { freq: 'DAILY' } });
  store.add({ title: 'Gym', date: '2026-01-07', start: '09:15', duration: 45 }); // collides with that day's standup
  const conflicts = store.conflictsInRange('2026-01-05', '2026-01-10');
  eq(conflicts.length, 1, 'one occurrence of a daily series conflicts with a one-off');
})();

/* ---------------------------------------------------------------- *
 * Calendar grid
 * ---------------------------------------------------------------- */
section('calendar grid');

(() => {
  const cells = C.monthGrid(2026, 2, [], 0); // Feb 2026, week starts Sunday
  eq(cells.length, 42, 'month grid is always 6x7 = 42 cells');
  // Feb 1 2026 is a Sunday, so with Sunday-first there is no lead padding.
  eq(cells[0].date, '2026-02-01', 'Feb 2026 Sunday-first grid starts on Feb 1');
  eq(cells[0].weekday, 0, 'first cell is a Sunday');
  eq(cells[27].date, '2026-02-28', 'Feb 28 is the 28th cell');
  ok(cells[28].date.startsWith('2026-03'), 'trailing cells spill into March');
  ok(!cells[28].inMonth, 'trailing March cell flagged out-of-month');
  ok(cells[0].inMonth, 'Feb 1 flagged in-month');
})();

(() => {
  // Monday-first grid for a month that does NOT start on Monday needs lead pad.
  const cells = C.monthGrid(2026, 1, [], 1); // Jan 2026; Jan 1 2026 is a Thursday
  eq(cells[0].weekday, 1, 'Monday-first grid starts on a Monday');
  // Jan 1 2026 is Thursday -> 3 lead days (Mon,Tue,Wed from Dec).
  ok(!cells[0].inMonth && !cells[1].inMonth && !cells[2].inMonth, 'three Dec lead cells');
  eq(cells[3].date, '2026-01-01', 'Jan 1 sits in the 4th cell (Thursday column)');
})();

(() => {
  // A 3-day event shows up on each day it covers.
  const occs = C.expandEvent(C.normalizeEvent({ title: 'Conf', date: '2026-02-10', allDay: true, duration: 3 * 1440 }), '2026-01-25', '2026-03-08');
  const cells = C.monthGrid(2026, 2, occs, 0);
  const withConf = cells.filter((c) => c.occurrences.some((o) => o.title === 'Conf')).map((c) => c.date);
  eq(withConf, ['2026-02-10', '2026-02-11', '2026-02-12'], 'multi-day event appears on all three grid days');
})();

eq(C.weekdayHeaders(0), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], 'Sunday-first headers');
eq(C.weekdayHeaders(1), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], 'Monday-first headers');

/* ---------------------------------------------------------------- *
 * The store (the little database)
 * ---------------------------------------------------------------- */
section('event store');

(() => {
  const s = new C.EventStore();
  const a = s.add({ title: 'A', date: '2026-01-01' });
  const b = s.add({ title: 'B', date: '2026-01-02' });
  eq(a.id, 1, 'first insert gets id 1');
  eq(b.id, 2, 'second insert gets id 2');
  eq(s.size, 2, 'store size tracks rows');
  eq(s.get(1).title, 'A', 'get by id');
  eq(s.get(999), null, 'get missing id -> null');
})();

(() => {
  const s = new C.EventStore();
  const a = s.add({ title: 'A', date: '2026-01-01', start: '09:00' });
  const u = s.update(a.id, { title: 'A2', start: '10:00' });
  eq(u.title, 'A2', 'update changes title');
  eq(u.start, 600, 'update changes start');
  eq(s.get(a.id).start, 600, 'update persisted');
  throws(() => s.update(a.id, { date: '2026-02-30' }), 'update re-validates (bad date rejected)');
  eq(s.get(a.id).start, 600, 'rejected update left row unchanged');
  throws(() => s.update(123, {}), 'update missing id throws');
})();

(() => {
  const s = new C.EventStore();
  const a = s.add({ title: 'A', date: '2026-01-01' });
  ok(s.remove(a.id), 'remove returns true');
  ok(!s.remove(a.id), 'remove again returns false');
  eq(s.size, 0, 'store empty after remove');
})();

(() => {
  const s = new C.EventStore();
  const a = s.add({ title: 'Daily', date: '2026-01-01', recurrence: { freq: 'DAILY', count: 5 } });
  s.cancelOccurrence(a.id, '2026-01-03');
  const ds = s.queryRange('2026-01-01', '2026-01-06').map((o) => o.date);
  eq(ds, ['2026-01-01', '2026-01-02', '2026-01-04', '2026-01-05'], 'cancelOccurrence drops that day from the query');
  s.overrideOccurrence(a.id, '2026-01-04', { start: '15:00' });
  const moved = s.queryRange('2026-01-01', '2026-01-06').find((o) => o.originalDate === '2026-01-04');
  eq(moved.start, 900, 'overrideOccurrence changes just that day');
})();

(() => {
  const s = new C.EventStore();
  s.add({ title: 'A', date: '2026-01-10', start: '09:00' });
  s.add({ title: 'B', date: '2026-01-05', start: '08:00', recurrence: { freq: 'DAILY', count: 10 } });
  const q = s.queryRange('2026-01-01', '2026-01-07');
  // B on Jan 5,6 (2 occs) + A is Jan 10 (out of window). => 2
  eq(q.length, 2, 'queryRange returns only occurrences inside the window');
  ok(q[0].startInstant <= q[1].startInstant, 'queryRange results are sorted by start');
})();

(() => {
  const s = new C.EventStore();
  s.add({ title: 'Late', date: '2026-01-01', start: '18:00' });
  s.add({ title: 'Early', date: '2026-01-02', start: '08:00' });
  const n = s.nextUp('2026-01-01', 12 * 60); // after noon on Jan 1
  eq(n.title, 'Late', 'nextUp finds the next future occurrence same day');
  const n2 = s.nextUp('2026-01-01', 20 * 60); // after 20:00 -> next is Early on Jan 2
  eq(n2.title, 'Early', 'nextUp rolls to the next day');
  const empty = new C.EventStore();
  eq(empty.nextUp('2026-01-01'), null, 'nextUp on empty store -> null');
})();

/* ---------------------------------------------------------------- *
 * Serialization round-trip & tolerance
 * ---------------------------------------------------------------- */
section('serialization');

(() => {
  const s = new C.EventStore();
  s.add({ title: 'Standup', date: '2026-01-05', start: '09:00', duration: 30,
    recurrence: { freq: 'WEEKLY', byWeekday: [1, 3, 5], until: '2026-03-01' },
    exdates: ['2026-01-09'], overrides: { '2026-01-12': { start: '10:00', title: 'late standup' } },
    location: 'Room 2', notes: 'bring laptop' });
  s.add({ title: 'Trip', date: '2026-02-10', allDay: true, duration: 3 * 1440, calendar: 'personal' });

  const text = s.serialize();
  const back = C.EventStore.deserialize(text);
  eq(back.serialize(), text, 'serialize -> deserialize -> serialize is byte-identical');
  eq(back.size, 2, 'both events survive the round-trip');
  // A query against the reloaded store matches the original.
  eq(back.queryRange('2026-01-01', '2026-02-01').map((o) => o.date),
     s.queryRange('2026-01-01', '2026-02-01').map((o) => o.date),
     'reloaded store produces the same occurrences');
})();

(() => {
  // Tolerant deserialize: drop a corrupt row, repair a duplicate id, advance nextId.
  const obj = {
    version: 1,
    nextId: 2,
    events: [
      { id: 1, title: 'Good', date: '2026-01-01' },
      { id: 1, title: 'DupId', date: '2026-01-02' },     // duplicate id -> repaired
      { id: 3, title: 'Broken', date: '2026-13-40' },    // invalid date -> dropped
      { title: 'NoId', date: '2026-01-03' },             // missing id -> assigned
    ],
  };
  const s = C.EventStore.fromJSON(obj);
  eq(s.size, 3, 'corrupt row dropped, three good rows kept');
  const ids = s.all().map((r) => r.id);
  eq(new Set(ids).size, 3, 'all surviving ids are unique');
  const fresh = s.add({ title: 'New', date: '2026-01-04' });
  ok(!ids.includes(fresh.id), 'next insert does not collide with any existing id');
})();

eq(C.EventStore.fromJSON(null).size, 0, 'fromJSON(null) -> empty store');
eq(C.EventStore.fromJSON({}).size, 0, 'fromJSON({}) -> empty store');
throws(() => C.EventStore.deserialize('{not json'), 'deserialize rejects invalid JSON');

/* ---------------------------------------------------------------- *
 * Human-readable descriptions
 * ---------------------------------------------------------------- */
section('descriptions');

eq(C.describeRecurrence(null), 'does not repeat', 'null rule description');
eq(C.describeRecurrence({ freq: 'DAILY', interval: 1 }), 'daily', 'daily description');
eq(C.describeRecurrence({ freq: 'DAILY', interval: 3 }), 'every 3 days', 'every-N-days description');
eq(C.describeRecurrence({ freq: 'WEEKLY', interval: 1, byWeekday: [1, 3, 5] }), 'weekly on Mon, Wed, Fri', 'weekly byWeekday description');
eq(C.describeRecurrence({ freq: 'MONTHLY', interval: 1, count: 6 }), 'monthly, 6 times', 'monthly with count');
eq(C.describeRecurrence({ freq: 'YEARLY', interval: 1, until: '2030-01-01' }), 'yearly, until 2030-01-01', 'yearly with until');

eq(C.formatOccurrence(occ('2026-01-01', '09:00', 60, 'Meeting')), '2026-01-01  09:00-10:00  Meeting', 'timed occurrence format');
eq(C.formatOccurrence(C.expandEvent(C.normalizeEvent({ title: 'Holiday', date: '2026-07-04', allDay: true }), '2026-07-01', '2026-08-01')[0]),
   '2026-07-04  all day   Holiday', 'all-day occurrence format');

/* ---------------------------------------------------------------- */
console.log(`\n${'='.repeat(48)}`);
if (failed === 0) {
  console.log(`All ${passed} checks passed.`);
} else {
  console.log(`${passed} passed, ${failed} FAILED.`);
  process.exit(1);
}
