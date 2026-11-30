/*
 * tests.js — dependency-free checks for the Event Scheduler and Calendar engine.
 * Run with:  node tests.js
 */
'use strict';
const C = require('./calendar-core.js');

let passed = 0, failed = 0;
const failures = [];

function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; failures.push(msg); }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(a === e, msg + '\n    expected ' + e + '\n    actual   ' + a);
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  ok(threw, msg);
}

// ---------------------------------------------------------------------------
// Date math
// ---------------------------------------------------------------------------
(function dateMath() {
  ok(C.isLeap(2024), 'leap: 2024');
  ok(!C.isLeap(2023), 'leap: 2023');
  ok(!C.isLeap(1900), 'leap: 1900 (century non-leap)');
  ok(C.isLeap(2000), 'leap: 2000 (400-divisible leap)');
  eq(C.daysInMonth(2024, 2), 29, 'daysInMonth Feb 2024');
  eq(C.daysInMonth(2023, 2), 28, 'daysInMonth Feb 2023');
  eq(C.daysInMonth(2024, 4), 30, 'daysInMonth Apr');
  eq(C.daysInMonth(2024, 12), 31, 'daysInMonth Dec');

  // ordinal anchor
  eq(C.toOrdinal(1970, 1, 1), 0, '1970-01-01 is ordinal 0');
  eq(C.toOrdinal(1970, 1, 2), 1, '1970-01-02 is ordinal 1');
  eq(C.toOrdinal(1969, 12, 31), -1, '1969-12-31 is ordinal -1');

  // round-trips across tricky dates
  const samples = ['2024-02-29', '2024-03-01', '2023-12-31', '2000-01-01',
    '1999-02-28', '2100-02-28', '2026-11-30', '1900-03-01'];
  for (const s of samples) {
    eq(C.ordinalToDate(C.dateToOrdinal(s)), s, 'ordinal round-trip ' + s);
  }

  // weekday: 2026-11-30 is a Monday
  eq(C.weekday('2026-11-30'), 1, 'weekday 2026-11-30 = Monday');
  eq(C.weekday('1970-01-01'), 4, 'weekday 1970-01-01 = Thursday');
  eq(C.weekday('2024-02-29'), 4, 'weekday 2024-02-29 = Thursday');

  eq(C.addDays('2024-02-28', 1), '2024-02-29', 'addDays into leap day');
  eq(C.addDays('2024-02-28', 2), '2024-03-01', 'addDays over leap day');
  eq(C.addDays('2023-12-31', 1), '2024-01-01', 'addDays over year boundary');
  eq(C.addDays('2024-01-01', -1), '2023-12-31', 'addDays negative');

  // addMonthsStrict skips short months
  eq(C.addMonthsStrict(2024, 1, 31, 1), null, 'Jan 31 + 1 month -> null (no Feb 31)');
  eq(C.addMonthsStrict(2024, 1, 31, 2), { y: 2024, m: 3, d: 31 }, 'Jan 31 + 2 months -> Mar 31');
  eq(C.addMonthsStrict(2024, 3, 15, 10), { y: 2025, m: 1, d: 15 }, 'addMonths wraps year');
  eq(C.addMonthsStrict(2024, 2, 29, 12), null, 'Feb 29 + 12 months -> null (2025 not leap)');
  eq(C.addMonthsStrict(2024, 2, 29, 48), { y: 2028, m: 2, d: 29 }, 'Feb 29 + 48 months -> 2028 leap');

  eq(C.parseTime('09:30'), 570, 'parseTime 09:30');
  eq(C.formatTime(570), '09:30', 'formatTime 570');
  eq(C.formatTime(0), '00:00', 'formatTime 0');
  throws(() => C.parseTime('24:00'), 'parseTime rejects 24:00');
  throws(() => C.parseTime('9:30'), 'parseTime rejects 9:30 (needs 2 digits)');
  throws(() => C.parseDate('2024-13-01'), 'parseDate rejects month 13');
  throws(() => C.parseDate('2023-02-29'), 'parseDate rejects Feb 29 in non-leap');
  throws(() => C.parseDate('2024-04-31'), 'parseDate rejects Apr 31');
})();

// ---------------------------------------------------------------------------
// Event validation
// ---------------------------------------------------------------------------
(function validation() {
  const e = C.makeEvent({ title: 'Lunch', date: '2026-11-30', time: '12:00' });
  eq(e.durationMin, 60, 'default duration 60');
  eq(e.allDay, false, 'default not all-day');
  ok(typeof e.id === 'string' && e.id.length > 0, 'event gets an id');

  const ad = C.makeEvent({ title: 'Holiday', date: '2026-12-25', allDay: true });
  eq(ad.durationMin, 1440, 'all-day duration is a full day');
  eq(ad.time, null, 'all-day has null time');

  throws(() => C.makeEvent({ date: '2026-01-01' }), 'title required');
  throws(() => C.makeEvent({ title: ' ', date: '2026-01-01' }), 'blank title rejected');
  throws(() => C.makeEvent({ title: 'x', date: 'nope' }), 'bad date rejected');
  throws(() => C.makeEvent({ title: 'x', date: '2026-01-01', durationMin: 0 }), 'duration 0 rejected');
  throws(() => C.makeEvent({ title: 'x', date: '2026-01-01', durationMin: 2000 }), 'duration > 1 day rejected');

  // recurrence normalization
  const r = C.normalizeRecurrence({ freq: 'weekly', byWeekday: [5, 1, 1, 3] });
  eq(r.freq, 'WEEKLY', 'freq upper-cased');
  eq(r.interval, 1, 'default interval');
  eq(r.byWeekday, [1, 3, 5], 'byWeekday deduped + sorted');
  throws(() => C.normalizeRecurrence({ freq: 'HOURLY' }), 'unknown freq rejected');
  throws(() => C.normalizeRecurrence({ freq: 'WEEKLY', interval: 0 }), 'interval 0 rejected');
  throws(() => C.normalizeRecurrence({ freq: 'DAILY', byWeekday: [1] }), 'byWeekday only for WEEKLY');
  throws(() => C.normalizeRecurrence({ freq: 'DAILY', count: 3, until: '2026-01-01' }), 'count+until rejected');
  throws(() => C.normalizeRecurrence({ freq: 'WEEKLY', byWeekday: [7] }), 'weekday 7 rejected');
  eq(C.normalizeRecurrence(null), null, 'null recurrence stays null');
})();

// ---------------------------------------------------------------------------
// Recurrence expansion
// ---------------------------------------------------------------------------
(function recurrence() {
  // Non-recurring single occurrence inside/outside window
  const single = C.makeEvent({ title: 'One', date: '2026-06-15', time: '10:00' });
  eq(C.expandEvent(single, '2026-06-01', '2026-06-30').length, 1, 'single in window');
  eq(C.expandEvent(single, '2026-07-01', '2026-07-31').length, 0, 'single out of window');

  // DAILY every day, 1 week window
  const daily = C.makeEvent({ title: 'Standup', date: '2026-06-01', time: '09:00', recurrence: { freq: 'DAILY' } });
  eq(C.expandEvent(daily, '2026-06-01', '2026-06-07').length, 7, 'daily -> 7 in a week');

  // DAILY interval 2
  const every2 = C.makeEvent({ title: 'Gym', date: '2026-06-01', recurrence: { freq: 'DAILY', interval: 2 } });
  const e2 = C.expandEvent(every2, '2026-06-01', '2026-06-10').map((o) => o.date);
  eq(e2, ['2026-06-01', '2026-06-03', '2026-06-05', '2026-06-07', '2026-06-09'], 'daily interval 2');

  // COUNT counts from the TRUE start, not from the window.
  // Series starts 06-01, count 3 -> only 06-01,06-02,06-03 ever exist.
  const counted = C.makeEvent({ title: 'C', date: '2026-06-01', recurrence: { freq: 'DAILY', count: 3 } });
  eq(C.expandEvent(counted, '2026-06-01', '2026-06-30').map((o) => o.date),
    ['2026-06-01', '2026-06-02', '2026-06-03'], 'count caps total at 3');
  // Window that starts AFTER the series is exhausted yields nothing...
  eq(C.expandEvent(counted, '2026-06-10', '2026-06-30').length, 0, 'count exhausted before window');
  // Window inside the series still only shows the in-window ones, not 3 fresh.
  eq(C.expandEvent(counted, '2026-06-02', '2026-06-30').map((o) => o.date),
    ['2026-06-02', '2026-06-03'], 'count respected across a shifted window');

  // UNTIL inclusive
  const until = C.makeEvent({ title: 'U', date: '2026-06-01', recurrence: { freq: 'DAILY', until: '2026-06-05' } });
  eq(C.expandEvent(until, '2026-06-01', '2026-06-30').map((o) => o.date),
    ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05'], 'until inclusive');

  // EXDATE excluded (but still counts toward COUNT, per iCal)
  const exc = C.makeEvent({ title: 'E', date: '2026-06-01', recurrence: { freq: 'DAILY', count: 4, exdates: ['2026-06-02'] } });
  eq(exc.recurrence.exdates, ['2026-06-02'], 'exdates stored');
  eq(C.expandEvent(exc, '2026-06-01', '2026-06-30').map((o) => o.date),
    ['2026-06-01', '2026-06-03', '2026-06-04'], 'exdate removed, count still consumes it');

  // WEEKLY byWeekday
  // 2026-06-01 is a Monday. Mondays+Wednesdays+Fridays for 2 weeks.
  eq(C.weekday('2026-06-01'), 1, 'sanity: 2026-06-01 is Monday');
  const mwf = C.makeEvent({ title: 'Class', date: '2026-06-01', time: '08:00',
    recurrence: { freq: 'WEEKLY', byWeekday: [1, 3, 5] } });
  eq(C.expandEvent(mwf, '2026-06-01', '2026-06-14').map((o) => o.date),
    ['2026-06-01', '2026-06-03', '2026-06-05', '2026-06-08', '2026-06-10', '2026-06-12'],
    'weekly MWF two weeks');

  // WEEKLY with no byWeekday uses the start's weekday
  const weekly = C.makeEvent({ title: 'W', date: '2026-06-03', recurrence: { freq: 'WEEKLY' } });
  eq(C.expandEvent(weekly, '2026-06-01', '2026-06-30').map((o) => o.date),
    ['2026-06-03', '2026-06-10', '2026-06-17', '2026-06-24'], 'weekly default weekday');

  // WEEKLY interval 2 (every other week)
  const biweekly = C.makeEvent({ title: 'B', date: '2026-06-01', recurrence: { freq: 'WEEKLY', interval: 2 } });
  eq(C.expandEvent(biweekly, '2026-06-01', '2026-07-15').map((o) => o.date),
    ['2026-06-01', '2026-06-15', '2026-06-29', '2026-07-13'], 'biweekly');

  // WEEKLY byWeekday must not emit days before the series start within the first week.
  // 2026-06-03 is a Wednesday; ask for Mon+Wed. Mon 06-01 precedes the start.
  const wedStart = C.makeEvent({ title: 'WS', date: '2026-06-03',
    recurrence: { freq: 'WEEKLY', byWeekday: [1, 3] } });
  eq(C.expandEvent(wedStart, '2026-06-01', '2026-06-10').map((o) => o.date),
    ['2026-06-03', '2026-06-08', '2026-06-10'], 'weekly skips pre-start day in first week');

  // MONTHLY on the 15th
  const m15 = C.makeEvent({ title: 'M', date: '2026-01-15', recurrence: { freq: 'MONTHLY' } });
  eq(C.expandEvent(m15, '2026-01-01', '2026-04-30').map((o) => o.date),
    ['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15'], 'monthly 15th');

  // MONTHLY on the 31st SKIPS months without a 31st (the trap).
  const m31 = C.makeEvent({ title: 'Rent', date: '2026-01-31', recurrence: { freq: 'MONTHLY' } });
  eq(C.expandEvent(m31, '2026-01-01', '2026-07-31').map((o) => o.date),
    ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31'],
    'monthly 31st skips Feb/Apr/Jun (no clamping)');

  // MONTHLY interval 3 (quarterly)
  const q = C.makeEvent({ title: 'Q', date: '2026-01-10', recurrence: { freq: 'MONTHLY', interval: 3 } });
  eq(C.expandEvent(q, '2026-01-01', '2026-12-31').map((o) => o.date),
    ['2026-01-10', '2026-04-10', '2026-07-10', '2026-10-10'], 'quarterly');

  // YEARLY on Feb 29 only lands on leap years (the trap).
  const leapBday = C.makeEvent({ title: 'Bday', date: '2024-02-29', recurrence: { freq: 'YEARLY' } });
  eq(C.expandEvent(leapBday, '2024-01-01', '2032-12-31').map((o) => o.date),
    ['2024-02-29', '2028-02-29', '2032-02-29'], 'yearly Feb 29 only on leap years');

  // YEARLY normal
  const anniv = C.makeEvent({ title: 'Anniv', date: '2020-07-04', recurrence: { freq: 'YEARLY' } });
  eq(C.expandEvent(anniv, '2026-01-01', '2028-12-31').map((o) => o.date),
    ['2026-07-04', '2027-07-04', '2028-07-04'], 'yearly normal, windowed');

  // Occurrence fields
  const occ = C.expandEvent(C.makeEvent({ title: 'T', date: '2026-06-01', time: '09:30', durationMin: 45 }),
    '2026-06-01', '2026-06-01')[0];
  eq(occ.start, C.absMinute('2026-06-01', 570), 'occurrence start minute');
  eq(occ.end - occ.start, 45, 'occurrence duration preserved');
  eq(occ.time, '09:30', 'occurrence time string');
})();

// ---------------------------------------------------------------------------
// Overlap + conflicts
// ---------------------------------------------------------------------------
(function conflicts() {
  function occ(date, time, dur, id, title) {
    const start = C.absMinute(date, C.parseTime(time));
    return { id: id || title, title: title || 'x', date, start, end: start + dur };
  }
  // Touching edges don't overlap (half-open).
  const a = occ('2026-06-01', '09:00', 60, 'a', 'A');
  const b = occ('2026-06-01', '10:00', 60, 'b', 'B'); // starts exactly when A ends
  ok(!C.overlaps(a, b), 'touching edges do not overlap');
  const c = occ('2026-06-01', '09:30', 60, 'c', 'C'); // overlaps A
  ok(C.overlaps(a, c), 'genuine overlap detected');

  // C (09:30-10:30) overlaps both A (09:00-10:00) and B (10:00-11:00).
  const conf = C.findConflicts([a, b, c]);
  eq(conf.length, 2, 'C conflicts with both A and B -> 2 pairs');

  // Same-event occurrences never conflict with each other.
  const self1 = occ('2026-06-01', '09:00', 120, 'same', 'S');
  const self2 = occ('2026-06-01', '09:30', 120, 'same', 'S');
  eq(C.findConflicts([self1, self2]).length, 0, 'same-id occurrences do not conflict');

  // Three overlapping -> three pairs.
  const o1 = occ('2026-06-01', '09:00', 180, '1', 'O1');
  const o2 = occ('2026-06-01', '09:30', 180, '2', 'O2');
  const o3 = occ('2026-06-01', '10:00', 180, '3', 'O3');
  eq(C.findConflicts([o1, o2, o3]).length, 3, 'three mutually overlapping -> 3 pairs');

  // No overlap across different days when short.
  const d1 = occ('2026-06-01', '23:00', 30, 'd1', 'D1');
  const d2 = occ('2026-06-02', '00:00', 30, 'd2', 'D2');
  ok(!C.overlaps(d1, d2), 'adjacent-day short events do not overlap');

  // A late event spilling past midnight DOES overlap next day's early one.
  const late = occ('2026-06-01', '23:30', 60, 'late', 'Late'); // ends 00:30 next day
  const early = occ('2026-06-02', '00:00', 60, 'early', 'Early');
  ok(C.overlaps(late, early), 'past-midnight spill overlaps next morning');
})();

// ---------------------------------------------------------------------------
// Month grid
// ---------------------------------------------------------------------------
(function grid() {
  const g = C.monthGrid(2026, 11, []); // November 2026
  eq(g.weeks.length, 6, 'grid always has 6 weeks');
  eq(g.weeks[0].length, 7, 'each week has 7 days');
  eq(g.monthName, 'November', 'month name');
  // Nov 1 2026 is a Sunday, so the first cell is Nov 1 and it's in-month.
  eq(g.weeks[0][0].date, '2026-11-01', 'first cell is Nov 1 (Sunday start)');
  ok(g.weeks[0][0].inMonth, 'Nov 1 is in-month');
  // Day grid covers 42 consecutive days.
  const flat = [];
  g.weeks.forEach((w) => w.forEach((c) => flat.push(c.date)));
  eq(flat.length, 42, '42 cells');
  for (let i = 1; i < flat.length; i++) {
    ok(C.dateToOrdinal(flat[i]) - C.dateToOrdinal(flat[i - 1]) === 1, 'cells are consecutive at ' + i);
  }

  // Grid with events and a conflict
  const events = [
    C.makeEvent({ title: 'A', date: '2026-11-10', time: '09:00', durationMin: 120 }),
    C.makeEvent({ title: 'B', date: '2026-11-10', time: '10:00', durationMin: 60 }),
    C.makeEvent({ title: 'Solo', date: '2026-11-12', time: '14:00' }),
  ];
  const g2 = C.monthGrid(2026, 11, events);
  let conflictedCell = null, soloCell = null;
  g2.weeks.forEach((w) => w.forEach((c) => {
    if (c.date === '2026-11-10') conflictedCell = c;
    if (c.date === '2026-11-12') soloCell = c;
  }));
  eq(conflictedCell.occurrences.length, 2, 'Nov 10 has two occurrences');
  ok(conflictedCell.conflicted, 'Nov 10 flagged as conflicted');
  eq(soloCell.occurrences.length, 1, 'Nov 12 has one occurrence');
  ok(!soloCell.conflicted, 'Nov 12 not conflicted');

  // Invariant: the first cell is always a Sunday on or before the 1st.
  const feb = C.monthGrid(2026, 2, []);
  eq(feb.weeks[0][0].weekday, 0, 'grid first cell is a Sunday');
  ok(C.dateToOrdinal(feb.weeks[0][0].date) <= C.dateToOrdinal('2026-02-01'),
    'grid first cell is on or before the 1st');
  // A month whose 1st is mid-week leads with out-of-month days.
  // 2026-07-01 is a Wednesday, so the grid starts on the prior Sunday (June).
  const jul = C.monthGrid(2026, 7, []);
  eq(C.weekday('2026-07-01'), 3, 'sanity: 2026-07-01 is Wednesday');
  ok(!jul.weeks[0][0].inMonth, 'July grid leads with out-of-month (June) days');
  eq(jul.weeks[0][3].date, '2026-07-01', 'July 1 sits in the Wednesday column');
  throws(() => C.monthGrid(2026, 13, []), 'month 13 rejected');
})();

// ---------------------------------------------------------------------------
// EventStore + persistence (the "database")
// ---------------------------------------------------------------------------
(function store() {
  const s = new C.EventStore();
  const a = s.add({ title: 'Alpha', date: '2026-11-30', time: '09:00' });
  const b = s.add({ title: 'Beta', date: '2026-12-01', allDay: true });
  eq(s.count(), 2, 'store holds two events');
  eq(s.get(a.id).title, 'Alpha', 'get by id');
  eq(s.all().map((e) => e.title), ['Alpha', 'Beta'], 'all() sorted by date');

  // update
  s.update(a.id, { title: 'Alpha Prime', time: '10:00' });
  eq(s.get(a.id).title, 'Alpha Prime', 'update title');
  eq(s.get(a.id).time, '10:00', 'update time');
  eq(s.get(a.id).createdAt, a.createdAt, 'update preserves createdAt');
  throws(() => s.update('nope', { title: 'x' }), 'update unknown id throws');

  // remove
  ok(s.remove(b.id), 'remove returns true');
  eq(s.count(), 1, 'count after remove');
  ok(!s.remove('nope'), 'remove unknown returns false');

  // JSON round-trip: serialize -> load into a fresh store -> identical bytes.
  s.add({ title: 'Gamma', date: '2026-12-05', recurrence: { freq: 'WEEKLY', byWeekday: [1, 3] } });
  const json1 = s.serialize();
  const s2 = new C.EventStore().loadFromJSON(json1);
  const json2 = s2.serialize();
  eq(json2, json1, 'serialize is a stable round-trip');
  eq(s2.count(), s.count(), 'loaded store has same count');

  // Serializing twice is identical (idempotent / deterministic).
  eq(s.serialize(), s.serialize(), 'serialize is deterministic');

  // Load re-validates: corrupt row is rejected.
  throws(() => new C.EventStore().loadFromJSON('{"events":[{"title":"x","date":"2026-13-01"}]}'),
    'load rejects a bad date row');
  throws(() => new C.EventStore().loadFromJSON('not json'), 'load rejects non-JSON');
  eq(new C.EventStore().loadFromJSON('').count(), 0, 'load empty string -> empty store');

  // Adapter-backed store persists on write and restores on load.
  let backing = null;
  const adapter = { read: () => backing, write: (txt) => { backing = txt; } };
  const live = new C.EventStore(adapter);
  live.load();
  live.add({ title: 'Persisted', date: '2026-11-30', time: '12:00' });
  ok(backing && backing.indexOf('Persisted') !== -1, 'add persisted through adapter');
  const restored = new C.EventStore(adapter);
  restored.load();
  eq(restored.count(), 1, 'restored from adapter on start');
  eq(restored.all()[0].title, 'Persisted', 'restored event intact');

  // Querying through the store
  const qs = new C.EventStore();
  qs.add({ title: 'Daily', date: '2026-06-01', time: '09:00', recurrence: { freq: 'DAILY' } });
  eq(qs.occurrencesBetween('2026-06-01', '2026-06-05').length, 5, 'store occurrencesBetween');
  const mg = qs.monthGrid(2026, 6);
  let june1 = null;
  mg.weeks.forEach((w) => w.forEach((c) => { if (c.date === '2026-06-01') june1 = c; }));
  eq(june1.occurrences.length, 1, 'store monthGrid shows daily event');
})();

// ---------------------------------------------------------------------------
// Agenda rendering
// ---------------------------------------------------------------------------
(function agenda() {
  eq(C.renderAgenda([]), '(no events)', 'empty agenda');
  const s = new C.EventStore();
  s.add({ title: 'Standup', date: '2026-11-30', time: '09:00', durationMin: 30 });
  s.add({ title: 'Lunch', date: '2026-11-30', time: '12:00' });
  const txt = C.renderAgenda(s.occurrencesBetween('2026-11-30', '2026-11-30'));
  ok(txt.indexOf('Standup') !== -1 && txt.indexOf('Lunch') !== -1, 'agenda lists both events');
  ok(txt.indexOf('09:00') < txt.indexOf('12:00'), 'agenda ordered by time');
})();

// ---------------------------------------------------------------------------
console.log('\n' + (failed === 0 ? '✓ ' : '✗ ') + passed + ' passed, ' + failed + ' failed');
if (failed) {
  console.log('\nFailures:');
  failures.forEach((f, i) => console.log('  ' + (i + 1) + '. ' + f));
  process.exit(1);
}
