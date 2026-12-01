/*
 * tests.js — checks for the Event Scheduler and Calendar engine.
 * No dependencies. Run: node tests.js
 */
'use strict';
const C = require('./calendar-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) { passed++; } else { failed++; fails.push(msg); }
}
function eq(a, b, msg) {
  const aa = JSON.stringify(a), bb = JSON.stringify(b);
  ok(aa === bb, (msg || 'eq') + '  expected ' + bb + ' got ' + aa);
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  ok(threw, (msg || 'should throw'));
}

// ---------------------------------------------------------------------------
// Date / time arithmetic
// ---------------------------------------------------------------------------
ok(C.isLeap(2024), 'leap 2024');
ok(C.isLeap(2000), 'leap 2000');
ok(!C.isLeap(1900), 'not leap 1900');
ok(!C.isLeap(2023), 'not leap 2023');
eq(C.daysInMonth(2024, 2), 29, 'feb 2024 = 29');
eq(C.daysInMonth(2023, 2), 28, 'feb 2023 = 28');
eq(C.daysInMonth(2026, 1), 31, 'jan = 31');
eq(C.daysInMonth(2026, 4), 30, 'apr = 30');
throws(() => C.daysInMonth(2026, 13), 'bad month throws');

// ordinal anchors
eq(C.toOrdinal({ y: 1970, m: 1, d: 1 }), 0, 'epoch ordinal 0');
eq(C.toOrdinal({ y: 2000, m: 1, d: 1 }), 10957, 'y2k ordinal');
// round trip across a wide span
for (const probe of [{ y: 1900, m: 1, d: 1 }, { y: 1999, m: 12, d: 31 },
  { y: 2024, m: 2, d: 29 }, { y: 2026, m: 12, d: 1 }, { y: 2100, m: 6, d: 15 }]) {
  eq(C.fromOrdinal(C.toOrdinal(probe)), probe, 'round trip ' + JSON.stringify(probe));
}
// a month of consecutive round-trips
for (let d = 1; d <= 28; d++) {
  const date = { y: 2027, m: 2, d };
  eq(C.fromOrdinal(C.toOrdinal(date)), date, 'rt feb ' + d);
}

// weekdays (0=Sun..6=Sat) against known anchors
eq(C.weekdayOf({ y: 1970, m: 1, d: 1 }), 4, 'epoch is Thursday');
eq(C.weekdayOf({ y: 2000, m: 1, d: 1 }), 6, 'y2k is Saturday');
eq(C.weekdayOf({ y: 2020, m: 1, d: 1 }), 3, '2020-01-01 is Wednesday');
eq(C.weekdayOf({ y: 2024, m: 2, d: 29 }), 4, '2024-02-29 is Thursday');
// adding 7 days preserves weekday
for (let k = 0; k < 10; k++) {
  const base = { y: 2026, m: 3, d: 1 };
  eq(C.weekdayOf(C.addDays(base, 7 * k)), C.weekdayOf(base), 'weekday +7k stable ' + k);
}

// parse / format
eq(C.formatDate(C.parseDate('2026-07-04')), '2026-07-04', 'date round trip');
eq(C.parseTime('09:30'), 570, 'parse 09:30');
eq(C.parseTime('00:00'), 0, 'parse midnight');
eq(C.parseTime('23:59'), 1439, 'parse end of day');
eq(C.formatTime(570), '09:30', 'format 570');
eq(C.formatTime(0), '00:00', 'format 0');
eq(C.formatTime(1440), '00:00', 'format wraps 1440');
eq(C.formatTime(-30), '23:30', 'format negative wraps');
throws(() => C.parseDate('2026-13-01'), 'bad month date');
throws(() => C.parseDate('2026-02-30'), 'feb 30 invalid');
throws(() => C.parseDate('07/04/2026'), 'wrong format');
throws(() => C.parseTime('24:00'), 'hour 24 invalid');
throws(() => C.parseTime('10:60'), 'minute 60 invalid');

// ---------------------------------------------------------------------------
// Duration (including midnight crossing)
// ---------------------------------------------------------------------------
eq(C.durationFromTimes('09:00', '17:00'), 480, '8h day');
eq(C.durationFromTimes('23:00', '01:00'), 120, 'crosses midnight = 120');
eq(C.durationFromTimes('22:00', '06:00'), 480, 'night shift = 8h');
eq(C.durationFromTimes('10:00', '10:00'), 0, 'equal = zero length');
eq(C.durationFromTimes('00:00', '00:00', true), 1440, 'all day = 1440');

// ---------------------------------------------------------------------------
// Store CRUD (the "database")
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  const a = s.create({ subject: 'Standup', date: '2026-07-06', startTime: '09:00', endTime: '09:15', location: 'Zoom' });
  eq(a.id, 1, 'first id is 1');
  eq(a.endTime, '09:15', 'end time preserved');
  eq(a.durationMin, 15, 'duration 15');
  const b = s.create({ subject: 'Lunch', date: '2026-07-06', startTime: '12:00', endTime: '13:00' });
  eq(b.id, 2, 'second id is 2');
  eq(s.size, 2, 'size 2');
  eq(s.get(1).subject, 'Standup', 'get by id');
  eq(s.get(99), null, 'missing id -> null');
  eq(s.all().length, 2, 'all returns 2');

  // update whole event
  const u = s.update(1, { subject: 'Daily Standup', startTime: '09:30', endTime: '09:45' });
  eq(u.subject, 'Daily Standup', 'subject updated');
  eq(u.startTime, '09:30', 'start updated');
  eq(u.durationMin, 15, 'duration recalculated');

  // changing only endTime keeps start, recomputes duration
  const u2 = s.update(1, { endTime: '10:30' });
  eq(u2.startTime, '09:30', 'start kept');
  eq(u2.durationMin, 60, 'duration from new end');

  ok(s.delete(2), 'delete returns true');
  eq(s.size, 1, 'size after delete');
  ok(!s.delete(2), 'delete missing returns false');

  throws(() => s.create({ date: '2026-07-06', startTime: '09:00', endTime: '10:00' }), 'no subject throws');
  throws(() => s.create({ subject: 'x', date: '2026-07-06' }), 'timed needs times');
  throws(() => s.update(999, { subject: 'z' }), 'update missing throws');
}

// all-day event
{
  const s = new C.EventStore();
  const h = s.create({ subject: 'Holiday', date: '2026-12-25', allDay: true });
  eq(h.allDay, true, 'allDay flag');
  eq(h.durationMin, 1440, 'allDay duration');
  const occ = s.occurrencesOn('2026-12-25');
  eq(occ.length, 1, 'allday appears once');
  eq(occ[0].allDay, true, 'occurrence allDay');
}

// ---------------------------------------------------------------------------
// Non-recurring occurrence queries
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  s.create({ subject: 'A', date: '2026-07-06', startTime: '09:00', endTime: '10:00' });
  s.create({ subject: 'B', date: '2026-07-06', startTime: '08:00', endTime: '08:30' });
  s.create({ subject: 'C', date: '2026-07-07', startTime: '09:00', endTime: '10:00' });
  const day = s.occurrencesOn('2026-07-06');
  eq(day.length, 2, 'two on the 6th');
  eq(day.map((o) => o.subject), ['B', 'A'], 'sorted by start time');
  eq(s.occurrencesOn('2026-07-07').length, 1, 'one on the 7th');
  eq(s.occurrencesOn('2026-07-08').length, 0, 'none on the 8th');
  eq(s.occurrencesInRange('2026-07-06', '2026-07-07').length, 3, 'range has 3');
  eq(s.occurrencesInRange('2026-07-10', '2026-07-01').length, 0, 'inverted range empty');
}

// ---------------------------------------------------------------------------
// Recurrence: DAILY
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  s.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '08:30',
    recurrence: { freq: 'DAILY', count: 5 } });
  const occ = s.occurrencesInRange('2026-01-01', '2026-12-31');
  eq(occ.length, 5, 'daily count 5');
  eq(occ.map((o) => o.date), ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05'], 'daily dates');
}
{
  const s = new C.EventStore();
  s.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '08:30',
    recurrence: { freq: 'DAILY', until: '2026-01-10' } });
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').length, 10, 'daily until inclusive = 10');
}
{
  const s = new C.EventStore();
  s.create({ subject: 'Every 3 days', date: '2026-01-01', startTime: '08:00', endTime: '09:00',
    recurrence: { freq: 'DAILY', interval: 3, count: 4 } });
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-01', '2026-01-04', '2026-01-07', '2026-01-10'], 'every 3 days');
}

// THE KEY TRAP: COUNT applies to the rule's sequence, not to the window.
{
  const s = new C.EventStore();
  s.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '08:30',
    recurrence: { freq: 'DAILY', count: 3 } });
  // the 3 occurrences are Jan 1,2,3 — a window starting Jan 5 sees NONE
  eq(s.occurrencesInRange('2026-01-05', '2026-01-31').length, 0, 'COUNT is of the sequence, not the window');
  // window clipping on an UNBOUNDED rule
  const s2 = new C.EventStore();
  s2.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '08:30',
    recurrence: { freq: 'DAILY' } });
  eq(s2.occurrencesInRange('2026-03-10', '2026-03-12').length, 3, 'unbounded daily clipped to window');
}

// ---------------------------------------------------------------------------
// Recurrence: WEEKLY
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  // 2026-01-05 is a Monday
  eq(C.weekdayOf({ y: 2026, m: 1, d: 5 }), 1, '2026-01-05 is Monday');
  s.create({ subject: 'Weekly', date: '2026-01-05', startTime: '10:00', endTime: '11:00',
    recurrence: { freq: 'WEEKLY', count: 4 } });
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26'], 'weekly 4 Mondays');
}
{
  const s = new C.EventStore();
  s.create({ subject: 'Biweekly', date: '2026-01-05', startTime: '10:00', endTime: '11:00',
    recurrence: { freq: 'WEEKLY', interval: 2, count: 3 } });
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-05', '2026-01-19', '2026-02-02'], 'biweekly 3');
}
{
  const s = new C.EventStore();
  // Mon/Wed/Fri starting on a Monday
  s.create({ subject: 'MWF', date: '2026-01-05', startTime: '10:00', endTime: '11:00',
    recurrence: { freq: 'WEEKLY', byweekday: [1, 3, 5], count: 6 } });
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-05', '2026-01-07', '2026-01-09', '2026-01-12', '2026-01-14', '2026-01-16'], 'MWF x6');
}
{
  const s = new C.EventStore();
  // byweekday with interval 2: every other week, Tue+Thu
  s.create({ subject: 'TuTh/2', date: '2026-01-06', startTime: '10:00', endTime: '11:00',
    recurrence: { freq: 'WEEKLY', interval: 2, byweekday: [2, 4], count: 4 } });
  // 2026-01-06 is Tuesday; week0: Tue 6, Thu 8; skip week1; week2: Tue 20, Thu 22
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-06', '2026-01-08', '2026-01-20', '2026-01-22'], 'alternating-week Tu/Th');
}

// ---------------------------------------------------------------------------
// Recurrence: MONTHLY (day-of-month, skips short months)
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  s.create({ subject: 'Rent', date: '2026-01-01', startTime: '09:00', endTime: '09:30',
    recurrence: { freq: 'MONTHLY', count: 3 } });
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-01', '2026-02-01', '2026-03-01'], 'monthly on the 1st');
}
{
  const s = new C.EventStore();
  // the 31st exists only in Jan, Mar, May, Jul, Aug, Oct, Dec
  s.create({ subject: '31st', date: '2026-01-31', startTime: '09:00', endTime: '09:30',
    recurrence: { freq: 'MONTHLY', until: '2026-12-31' } });
  eq(s.occurrencesInRange('2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31', '2026-08-31', '2026-10-31', '2026-12-31'],
    'monthly 31st skips short months (not rolled to the 1st)');
}
{
  const s = new C.EventStore();
  s.create({ subject: 'Q', date: '2026-01-15', startTime: '09:00', endTime: '10:00',
    recurrence: { freq: 'MONTHLY', interval: 3, count: 4 } });
  eq(s.occurrencesInRange('2026-01-01', '2027-12-31').map((o) => o.date),
    ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15'], 'quarterly');
}

// ---------------------------------------------------------------------------
// Recurrence: YEARLY (incl. Feb 29 skip)
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  s.create({ subject: 'Birthday', date: '2026-03-14', startTime: '00:00', endTime: '23:59',
    recurrence: { freq: 'YEARLY', count: 3 } });
  eq(s.occurrencesInRange('2026-01-01', '2030-12-31').map((o) => o.date),
    ['2026-03-14', '2027-03-14', '2028-03-14'], 'yearly 3');
}
{
  const s = new C.EventStore();
  s.create({ subject: 'Leap day', date: '2024-02-29', allDay: true,
    recurrence: { freq: 'YEARLY', until: '2032-12-31' } });
  eq(s.occurrencesInRange('2024-01-01', '2032-12-31').map((o) => o.date),
    ['2024-02-29', '2028-02-29', '2032-02-29'], 'yearly Feb 29 only in leap years');
}

// ---------------------------------------------------------------------------
// EXDATE + overrides, and single-occurrence editing
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  const e = s.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '08:30',
    recurrence: { freq: 'DAILY', count: 5 } });
  s.deleteOccurrence(e.id, '2026-01-03');
  const occ = s.occurrencesInRange('2026-01-01', '2026-12-31');
  eq(occ.length, 4, 'one occurrence deleted');
  ok(!occ.some((o) => o.date === '2026-01-03'), 'Jan 3 is gone');
  // the master rule is untouched
  const stored = s.get(e.id);
  ok(stored.recurrence && stored.recurrence.freq === 'DAILY', 'series rule intact after single delete');
  eq(stored.exdates, ['2026-01-03'], 'exdate recorded');
}
{
  const s = new C.EventStore();
  const e = s.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '09:00',
    recurrence: { freq: 'DAILY', count: 3 } });
  s.updateOccurrence(e.id, '2026-01-02', { subject: 'Special', startTime: '14:00', endTime: '15:00' });
  const occ = s.occurrencesInRange('2026-01-01', '2026-12-31');
  eq(occ.length, 3, 'still three occurrences after override');
  const second = occ.find((o) => o.date === '2026-01-02');
  eq(second.subject, 'Special', 'override subject');
  eq(second.startTime, '14:00', 'override time');
  ok(second.override, 'flagged as override');
  // others unchanged
  eq(occ.find((o) => o.date === '2026-01-01').subject, 'Daily', 'other occurrence untouched');
  // master intact
  eq(s.get(e.id).subject, 'Daily', 'master subject intact');
}
{
  // deleting an occurrence then nothing else; deleting occurrence of a NON-recurring
  // event removes the event entirely
  const s = new C.EventStore();
  const e = s.create({ subject: 'One off', date: '2026-05-01', startTime: '09:00', endTime: '10:00' });
  ok(s.deleteOccurrence(e.id, '2026-05-01'), 'delete the single occurrence');
  eq(s.size, 0, 'non-recurring event removed by occurrence delete');
}

// COUNT counts generated instances before EXDATE removal (documented behaviour)
{
  const s = new C.EventStore();
  const e = s.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '08:30',
    recurrence: { freq: 'DAILY', count: 5 } });
  s.deleteOccurrence(e.id, '2026-01-02');
  // still ends at Jan 5 (count of the sequence), just missing Jan 2 -> 4 visible
  const occ = s.occurrencesInRange('2026-01-01', '2026-12-31');
  eq(occ.map((o) => o.date), ['2026-01-01', '2026-01-03', '2026-01-04', '2026-01-05'], 'exdate removes, does not extend');
}

// ---------------------------------------------------------------------------
// Conflict detection
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  s.create({ subject: 'A', date: '2026-07-06', startTime: '10:00', endTime: '11:00' });
  s.create({ subject: 'B', date: '2026-07-06', startTime: '11:00', endTime: '12:00' });
  eq(s.conflictsInRange('2026-07-06', '2026-07-06').length, 0, 'touching intervals do not conflict');
}
{
  const s = new C.EventStore();
  s.create({ subject: 'A', date: '2026-07-06', startTime: '10:00', endTime: '11:00' });
  s.create({ subject: 'B', date: '2026-07-06', startTime: '10:30', endTime: '11:30' });
  const c = s.conflictsInRange('2026-07-06', '2026-07-06');
  eq(c.length, 1, 'overlapping -> one conflict');
  eq(c[0].map((o) => o.subject).sort(), ['A', 'B'], 'conflict names A & B');
}
{
  const s = new C.EventStore();
  s.create({ subject: 'A', date: '2026-07-06', startTime: '09:00', endTime: '12:00' });
  s.create({ subject: 'B', date: '2026-07-06', startTime: '10:00', endTime: '10:30' });
  s.create({ subject: 'C', date: '2026-07-06', startTime: '11:00', endTime: '11:15' });
  // A overlaps both B and C; B and C do not overlap each other
  eq(s.conflictsInRange('2026-07-06', '2026-07-06').length, 2, 'two conflict pairs');
}
{
  // midnight-crossing conflict compared on absolute timestamps, not time of day
  const s = new C.EventStore();
  s.create({ subject: 'Late', date: '2026-07-06', startTime: '23:00', endTime: '01:00' }); // ends next day 01:00
  s.create({ subject: 'Early', date: '2026-07-07', startTime: '00:30', endTime: '01:30' });
  eq(s.conflictsInRange('2026-07-06', '2026-07-07').length, 1, 'midnight-crossing overlap detected');
  // a same-time-of-day pair on different days must NOT conflict
  const s2 = new C.EventStore();
  s2.create({ subject: 'X', date: '2026-07-06', startTime: '10:00', endTime: '11:00' });
  s2.create({ subject: 'Y', date: '2026-07-07', startTime: '10:00', endTime: '11:00' });
  eq(s2.conflictsInRange('2026-07-06', '2026-07-07').length, 0, 'same time, different days -> no conflict');
}
{
  // conflicts between recurrence occurrences
  const s = new C.EventStore();
  s.create({ subject: 'Daily 10', date: '2026-01-01', startTime: '10:00', endTime: '11:00',
    recurrence: { freq: 'DAILY', count: 10 } });
  s.create({ subject: 'One day clash', date: '2026-01-05', startTime: '10:30', endTime: '11:30' });
  const c = s.conflictsInRange('2026-01-01', '2026-01-31');
  eq(c.length, 1, 'single recurrence occurrence clashes');
  eq(c[0].some((o) => o.date === '2026-01-05'), true, 'clash is on Jan 5');
}

// ---------------------------------------------------------------------------
// endTime rendering across midnight
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  const e = s.create({ subject: 'Night', date: '2026-07-06', startTime: '23:00', endTime: '01:00' });
  eq(e.endTime, '01:00', 'stored endTime wraps to 01:00');
  eq(e.durationMin, 120, 'night duration 120');
  const occ = s.occurrencesOn('2026-07-06')[0];
  eq(occ.endTime, '01:00', 'occurrence endTime');
  eq(occ.endTs - occ.startTs, 120, 'occurrence span 120');
}

// ---------------------------------------------------------------------------
// Persistence round-trip
// ---------------------------------------------------------------------------
{
  const s = new C.EventStore();
  const e = s.create({ subject: 'Daily', date: '2026-01-01', startTime: '08:00', endTime: '09:00',
    location: 'HQ', recurrence: { freq: 'WEEKLY', byweekday: [1, 3], count: 6 } });
  s.deleteOccurrence(e.id, '2026-01-07');
  s.updateOccurrence(e.id, '2026-01-05', { subject: 'Kickoff' });
  s.create({ subject: 'Solo', date: '2026-02-01', startTime: '12:00', endTime: '13:00' });

  const json = JSON.parse(JSON.stringify(s.toJSON()));
  const s2 = C.EventStore.fromJSON(json);
  eq(s2.size, s.size, 'size preserved');
  eq(s2.toJSON(), s.toJSON(), 'full JSON round trip equal');
  // occurrences match after reload (exdate + override survive) — check BEFORE adding more
  eq(s2.occurrencesInRange('2026-01-01', '2026-03-31').length,
     s.occurrencesInRange('2026-01-01', '2026-03-31').length, 'occurrences stable after reload');
  // next id continues
  const added = s2.create({ subject: 'After load', date: '2026-03-01', startTime: '09:00', endTime: '10:00' });
  eq(added.id, 3, 'nextId preserved across reload');
}

// ---------------------------------------------------------------------------
// Month matrix view
// ---------------------------------------------------------------------------
{
  const grid = C.monthMatrix(2026, 2, 0); // Feb 2026, week starts Sunday
  eq(grid.length, 6, '6 rows');
  eq(grid[0].length, 7, '7 cols');
  // 2026-02-01 is a Sunday -> no lead days when weekStart=0
  eq(C.weekdayOf({ y: 2026, m: 2, d: 1 }), 0, 'Feb 1 2026 is Sunday');
  eq(grid[0][0].date, '2026-02-01', 'grid starts on Feb 1');
  eq(grid[0][0].inMonth, true, 'first cell in month');
  // Feb 2026 has 28 days; find last in-month cell
  const inMonth = grid.flat().filter((c) => c.inMonth);
  eq(inMonth.length, 28, 'Feb 2026 has 28 in-month cells');
  eq(inMonth[inMonth.length - 1].date, '2026-02-28', 'last in-month cell');
}
{
  const grid = C.monthMatrix(2026, 3, 1); // March 2026, week starts Monday
  // 2026-03-01 is a Sunday -> with Monday start there are 6 lead days
  eq(grid[0][0].inMonth, false, 'lead day not in month');
  eq(grid[0][6].date, '2026-03-01', 'March 1 lands in last col (Sun) with Monday start');
}

// ---------------------------------------------------------------------------
// describeRecurrence
// ---------------------------------------------------------------------------
eq(C.describeRecurrence(null), 'does not repeat', 'no recurrence text');
eq(C.describeRecurrence(C.normalizeRecurrence({ freq: 'DAILY' })), 'every day', 'daily text');
eq(C.describeRecurrence(C.normalizeRecurrence({ freq: 'WEEKLY', interval: 2 })), 'every 2 weeks', 'biweekly text');
eq(C.describeRecurrence(C.normalizeRecurrence({ freq: 'WEEKLY', byweekday: [1, 3, 5], count: 10 })),
  'every week on Mon, Wed, Fri, 10 times', 'MWF text');
eq(C.describeRecurrence(C.normalizeRecurrence({ freq: 'MONTHLY', until: '2026-12-31' })),
  'every month, until 2026-12-31', 'monthly until text');

// ---------------------------------------------------------------------------
// recurrence validation
// ---------------------------------------------------------------------------
throws(() => C.normalizeRecurrence({ freq: 'HOURLY' }), 'bad freq throws');
throws(() => C.normalizeRecurrence({ freq: 'DAILY', interval: 0 }), 'interval 0 throws');
throws(() => C.normalizeRecurrence({ freq: 'DAILY', count: 3, until: '2026-01-01' }), 'count+until throws');
throws(() => C.normalizeRecurrence({ freq: 'WEEKLY', byweekday: [7] }), 'weekday 7 throws');
eq(C.normalizeRecurrence({ freq: 'daily' }).freq, 'DAILY', 'freq upper-cased');
eq(C.normalizeRecurrence({ freq: 'WEEKLY', byweekday: [3, 1, 1, 5] }).byweekday, [1, 3, 5], 'byweekday deduped+sorted');

// ---------------------------------------------------------------------------
console.log(passed + ' passed, ' + failed + ' failed.');
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
