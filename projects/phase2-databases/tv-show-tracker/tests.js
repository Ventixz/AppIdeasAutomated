/*
 * tests.js — checks for the TV Show Tracker engine.
 * No dependencies. Run: node tests.js
 */
'use strict';
const T = require('./tv-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); } }
function eq(a, b, msg) {
  const aa = JSON.stringify(a), bb = JSON.stringify(b);
  ok(aa === bb, (msg || 'eq') + '  expected ' + bb + ' got ' + aa);
}
function throws(fn, msg) {
  let threw = false; try { fn(); } catch (e) { threw = true; }
  ok(threw, (msg || 'should throw'));
}

// ---------------------------------------------------------------------------
// Calendar: civil <-> epoch day (Hinnant), independent of host timezone
// ---------------------------------------------------------------------------
eq(T.toEpochDay(1970, 1, 1), 0, 'epoch day 0 = 1970-01-01');
eq(T.toEpochDay(1970, 1, 2), 1, '1970-01-02 = 1');
eq(T.toEpochDay(1969, 12, 31), -1, '1969-12-31 = -1');
eq(T.toEpochDay(2000, 1, 1), 10957, '2000-01-01 = 10957');
eq(T.toEpochDay(2000, 3, 1), 11017, '2000-03-01 (leap) = 11017');
eq(T.toEpochDay(2026, 1, 8), 20461, '2026-01-08');
// round trip for a range of dates
(function () {
  let allRoundTrip = true, allWeekdaySane = true;
  for (let n = -3000; n <= 30000; n += 37) {
    const c = T.fromEpochDay(n);
    if (T.toEpochDay(c.y, c.m, c.d) !== n) allRoundTrip = false;
    const wd = T.weekdayFromEpochDay(n);
    if (wd < 0 || wd > 6) allWeekdaySane = false;
  }
  ok(allRoundTrip, 'fromEpochDay/toEpochDay round-trip');
  ok(allWeekdaySane, 'weekday always in 0..6');
})();
eq(T.weekdayFromEpochDay(0), 4, '1970-01-01 is Thursday (4)');
eq(T.weekdayFromEpochDay(T.toEpochDay(2026, 1, 8)), 4, '2026-01-08 is a Thursday');
eq(T.weekdayFromEpochDay(T.toEpochDay(2026, 1, 11)), 0, '2026-01-11 is a Sunday');
eq(T.weekdayFromEpochDay(-1), 3, '1969-12-31 is Wednesday (3)');

// isLeap / daysInMonth
ok(T.isLeap(2000) && !T.isLeap(1900) && T.isLeap(2024) && !T.isLeap(2026), 'leap years');
eq(T.daysInMonth(2024, 2), 29, 'Feb 2024 = 29');
eq(T.daysInMonth(2026, 2), 28, 'Feb 2026 = 28');
eq(T.daysInMonth(2026, 4), 30, 'Apr = 30');
throws(() => T.daysInMonth(2026, 13), 'bad month throws');

// ---------------------------------------------------------------------------
// Parsing: dates, times, offsets, weekdays
// ---------------------------------------------------------------------------
eq(T.parseDate('2026-01-08'), { y: 2026, m: 1, d: 8 }, 'parseDate');
throws(() => T.parseDate('2026-02-30'), 'invalid calendar date throws');
throws(() => T.parseDate('2026-13-01'), 'bad month throws');
throws(() => T.parseDate('not a date'), 'garbage date throws');
eq(T.formatDate(2026, 1, 8), '2026-01-08', 'formatDate pads');

eq(T.parseTime('21:00'), 1260, '21:00 -> 1260');
eq(T.parseTime('00:00'), 0, 'midnight -> 0');
eq(T.parseTime('9:05'), 545, '9:05 -> 545');
eq(T.parseTime('23:59'), 1439, 'end of day');
throws(() => T.parseTime('24:00'), '24:00 out of range');
throws(() => T.parseTime('12:60'), 'minute out of range');
eq(T.formatTime(1260), '21:00', 'formatTime');
eq(T.formatTime(545), '09:05', 'formatTime pads');
eq(T.formatTime(T.parseTime('07:30')), '07:30', 'time round-trip');

eq(T.parseOffset('-05:00'), -300, 'EST offset');
eq(T.parseOffset('+02:00'), 120, '+2h');
eq(T.parseOffset('-0500'), -300, 'compact offset');
eq(T.parseOffset('UTC'), 0, 'UTC = 0');
eq(T.parseOffset('Z'), 0, 'Z = 0');
eq(T.parseOffset(330), 330, 'numeric offset passes through');
eq(T.formatOffset(-300), '-05:00', 'formatOffset');
eq(T.formatOffset(330), '+05:30', 'formatOffset India');
eq(T.formatOffset(0), '+00:00', 'formatOffset UTC');
throws(() => T.parseOffset('nonsense'), 'bad offset throws');

eq(T.parseWeekday('Thursday'), 4, 'full weekday name');
eq(T.parseWeekday('thu'), 4, 'weekday abbr, case-insensitive');
eq(T.parseWeekday('Sun'), 0, 'Sunday = 0');
eq(T.parseWeekday(6), 6, 'numeric weekday');
eq(T.parseWeekday('0'), 0, 'numeric string weekday');
throws(() => T.parseWeekday('Funday'), 'bad weekday throws');

// ---------------------------------------------------------------------------
// Local wall-clock <-> epoch minutes (the timezone trap)
// ---------------------------------------------------------------------------
// 2026-01-08 21:00 EST (UTC-5) == 2026-01-09 02:00 UTC
(function () {
  const em = T.localToEpochMin(2026, 1, 8, T.parseTime('21:00'), -300);
  const utc = T.epochMinToLocal(em, 0);
  eq({ y: utc.y, m: utc.m, d: utc.d, hh: utc.hh, mm: utc.mm }, { y: 2026, m: 1, d: 9, hh: 2, mm: 0 }, '9pm EST = 2am UTC next day');
  // and it reads back correctly in its own offset
  const local = T.epochMinToLocal(em, -300);
  eq({ y: local.y, m: local.m, d: local.d, min: local.minOfDay, wd: local.weekday }, { y: 2026, m: 1, d: 8, min: 1260, wd: 4 }, 'reads back as Thu 21:00 local');
})();
// A positive offset crossing back a day: 2026-01-01 01:00 at +05:30 == 2025-12-31 19:30 UTC
(function () {
  const em = T.localToEpochMin(2026, 1, 1, T.parseTime('01:00'), 330);
  const utc = T.epochMinToLocal(em, 0);
  eq({ y: utc.y, m: utc.m, d: utc.d, hh: utc.hh, mm: utc.mm }, { y: 2025, m: 12, d: 31, hh: 19, mm: 30 }, '1am +05:30 = prev-day 19:30 UTC');
})();
eq(T.parseDateTime('2026-01-08 21:00', -300), T.localToEpochMin(2026, 1, 8, 1260, -300), 'parseDateTime matches localToEpochMin');
eq(T.formatAiring(T.localToEpochMin(2026, 1, 8, 1260, -300), -300), 'Thu 2026-01-08 21:00 (-05:00)', 'formatAiring');

// ---------------------------------------------------------------------------
// Episode math across IRREGULAR seasons
// ---------------------------------------------------------------------------
const COUNTS = [10, 13, 12, 7]; // 4 seasons, total 42, deliberately different lengths
eq(T.totalEpisodes(COUNTS), 42, 'total episodes');
eq(T.toAbsolute(COUNTS, 1, 1), 1, 'S01E01 -> 1');
eq(T.toAbsolute(COUNTS, 1, 10), 10, 'S01E10 -> 10 (season finale)');
eq(T.toAbsolute(COUNTS, 2, 1), 11, 'S02E01 -> 11 (rollover)');
eq(T.toAbsolute(COUNTS, 2, 13), 23, 'S02E13 -> 23');
eq(T.toAbsolute(COUNTS, 3, 1), 24, 'S03E01 -> 24');
eq(T.toAbsolute(COUNTS, 4, 7), 42, 'series finale -> 42');
throws(() => T.toAbsolute(COUNTS, 1, 11), 'episode beyond season length throws');
throws(() => T.toAbsolute(COUNTS, 5, 1), 'season beyond run throws');
throws(() => T.toAbsolute(COUNTS, 0, 1), 'season 0 throws');

eq(T.fromAbsolute(COUNTS, 1), { season: 1, episode: 1 }, '1 -> S01E01');
eq(T.fromAbsolute(COUNTS, 10), { season: 1, episode: 10 }, '10 -> S01E10');
eq(T.fromAbsolute(COUNTS, 11), { season: 2, episode: 1 }, '11 -> S02E01 (rollover)');
eq(T.fromAbsolute(COUNTS, 23), { season: 2, episode: 13 }, '23 -> S02E13');
eq(T.fromAbsolute(COUNTS, 24), { season: 3, episode: 1 }, '24 -> S03E01');
eq(T.fromAbsolute(COUNTS, 42), { season: 4, episode: 7 }, '42 -> finale');
throws(() => T.fromAbsolute(COUNTS, 0), 'abs 0 throws');
throws(() => T.fromAbsolute(COUNTS, 43), 'abs beyond total throws');
// round-trip every episode
(function () {
  let allRoundTrip = true;
  for (let a = 1; a <= 42; a++) {
    const se = T.fromAbsolute(COUNTS, a);
    if (T.toAbsolute(COUNTS, se.season, se.episode) !== a) allRoundTrip = false;
  }
  ok(allRoundTrip, 'absolute<->(season,episode) round-trips for all 42');
})();

eq(T.nextEpisode(COUNTS, 1, 10), { season: 2, episode: 1 }, 'next after season finale crosses to S02E01');
eq(T.nextEpisode(COUNTS, 2, 13), { season: 3, episode: 1 }, 'next after S02E13 is S03E01');
eq(T.nextEpisode(COUNTS, 4, 7), null, 'next after series finale is null');
eq(T.prevEpisode(COUNTS, 2, 1), { season: 1, episode: 10 }, 'prev before S02E01 is S01E10');
eq(T.prevEpisode(COUNTS, 1, 1), null, 'prev before premiere is null');

eq(T.formatEp(1, 5), 'S01E05', 'formatEp pads');
eq(T.formatEp(12, 3), 'S12E03', 'formatEp two-digit season');
eq(T.parseEp('S01E05'), { season: 1, episode: 5 }, 'parseEp SxxEyy');
eq(T.parseEp('S1E5'), { season: 1, episode: 5 }, 'parseEp short');
eq(T.parseEp('2x13'), { season: 2, episode: 13 }, 'parseEp NxMM');
throws(() => T.parseEp('E5'), 'parseEp needs season');

// A single-season show and a zero-length (unaired) season
eq(T.fromAbsolute([8], 8), { season: 1, episode: 8 }, 'single season');
eq(T.toAbsolute([10, 0, 5], 3, 1), 11, 'empty middle season skipped correctly (S3E1 = 11)');
eq(T.fromAbsolute([10, 0, 5], 11), { season: 3, episode: 1 }, 'abs lands past an empty season');

// ---------------------------------------------------------------------------
// normalizeShow — validation, defaults, clamping, status honesty
// ---------------------------------------------------------------------------
(function () {
  const s = T.normalizeShow({ title: 'Severance', channel: 'Apple TV+', offset: '-05:00',
    airWeekday: 'Fri', airTime: '00:00', episodeCounts: [9, 10], watched: 9, premiere: '2022-02-18' });
  eq(s.offsetMin, -300, 'offset parsed');
  eq(s.airWeekday, 5, 'weekday parsed');
  eq(s.airTime, 0, 'airTime parsed');
  eq(s.episodeCounts, [9, 10], 'counts kept');
  eq(s.watched, 9, 'watched kept');
  eq(s.leadMinutes, 30, 'default lead 30');
  eq(s.status, 'watching', 'default status');
})();
throws(() => T.normalizeShow({ title: '' }), 'empty title throws');
throws(() => T.normalizeShow({ title: 'X', episodeCounts: [-1] }), 'negative count throws');
throws(() => T.normalizeShow({ title: 'X', status: 'binging' }), 'bad status throws');
eq(T.normalizeShow({ title: 'X', episodeCounts: [5], watched: 99 }).watched, 5, 'watched clamps to total');
eq(T.normalizeShow({ title: 'X', episodeCounts: [5], watched: 5 }).status, 'completed', 'fully-watched auto-completes');
eq(T.normalizeShow({ title: 'X', episodeCounts: [5], watched: 5, status: 'watching' }).status, 'completed', 'watching+full -> completed');
eq(T.normalizeShow({ title: 'X', episodeCounts: [5], watched: 5, status: 'dropped' }).status, 'dropped', 'explicit non-watching status preserved');

// ---------------------------------------------------------------------------
// Watched / next-unwatched / progress
// ---------------------------------------------------------------------------
(function () {
  const s = T.normalizeShow({ title: 'A', episodeCounts: COUNTS, watched: 10 });
  eq(T.nextUnwatched(s), { season: 2, episode: 1 }, 'next-unwatched crosses season boundary');
  eq(T.lastWatched(s), { season: 1, episode: 10 }, 'last-watched is S01E10');
  eq(T.progress(s), { watched: 10, total: 42, remaining: 32, pct: 23.8, caughtUp: false }, 'progress with one-decimal pct');
  const done = T.normalizeShow({ title: 'A', episodeCounts: COUNTS, watched: 42 });
  eq(T.nextUnwatched(done), null, 'caught up -> no next');
  eq(T.progress(done).caughtUp, true, 'caughtUp flag');
  const fresh = T.normalizeShow({ title: 'A', episodeCounts: COUNTS, watched: 0 });
  eq(T.nextUnwatched(fresh), { season: 1, episode: 1 }, 'fresh show -> S01E01 next');
  eq(T.lastWatched(fresh), null, 'fresh show -> nothing watched');
})();

// ---------------------------------------------------------------------------
// Airings: next airing from "now", weekly expansion, episode mapping
// ---------------------------------------------------------------------------
(function () {
  // Airs Thursdays 21:00 EST, premiered 2026-01-01? No — pick a Thursday premiere.
  const s = T.normalizeShow({ title: 'Weekly', channel: 'HBO', offset: '-05:00',
    airWeekday: 'Thu', airTime: '21:00', episodeCounts: [6], premiere: '2026-01-08' });
  const prem = T.premiereEpochMin(s);
  eq(T.epochMinToLocal(prem, -300).weekday, 4, 'premiere lands on its Thursday');

  // now = Monday 2026-01-05 12:00 EST -> next airing is Thu 2026-01-08 21:00 EST
  const nowMon = T.localToEpochMin(2026, 1, 5, T.parseTime('12:00'), -300);
  const a1 = T.nextAiringFrom(s, nowMon);
  eq(T.formatAiring(a1, -300), 'Thu 2026-01-08 21:00 (-05:00)', 'next airing from a Monday');

  // now exactly AT the airing -> that same airing (>= now)
  eq(T.nextAiringFrom(s, a1), a1, 'airing exactly at now counts');
  // now one minute after airtime -> next week
  eq(T.nextAiringFrom(s, a1 + 1), a1 + T.MINS_PER_WEEK, 'one minute late rolls to next week');
  // now same weekday but before airtime -> today
  const thuMorning = T.localToEpochMin(2026, 1, 8, T.parseTime('08:00'), -300);
  eq(T.nextAiringFrom(s, thuMorning), a1, 'Thursday morning still catches Thursday night');

  // airings over four weeks (Mon start -> Thu 08/15/22/29)
  const list = T.airingsBetween(s, nowMon, nowMon + 4 * T.MINS_PER_WEEK);
  eq(list.length, 4, 'four airings across ~4 weeks (inclusive)');
  eq(list[1] - list[0], T.MINS_PER_WEEK, 'airings are one week apart');

  // episode mapping: premiere airing is E1, next is E2, ...
  eq(T.episodeAiringAt(s, prem), 1, 'premiere airs episode 1');
  eq(T.episodeAiringAt(s, prem + T.MINS_PER_WEEK), 2, 'a week later airs episode 2');
  eq(T.episodeAiringAt(s, prem + 5 * T.MINS_PER_WEEK), 6, 'last airing is episode 6');
  eq(T.episodeAiringAt(s, prem + 6 * T.MINS_PER_WEEK), null, 'past the finale -> no episode');
  eq(T.episodeAiringAt(s, prem - T.MINS_PER_WEEK), null, 'before premiere -> no episode');
  eq(T.episodeAiringAt(s, prem + 100), null, 'off the weekly grid -> no episode');
})();
// A show with no schedule has no airings
(function () {
  const s = T.normalizeShow({ title: 'Movie-ish', episodeCounts: [1] });
  eq(T.nextAiringFrom(s, 0), null, 'no schedule -> no next airing');
  eq(T.airingsBetween(s, 0, 1e9), [], 'no schedule -> no airings');
  eq(T.premiereEpochMin(s), null, 'no schedule -> no premiere epoch');
})();

// ---------------------------------------------------------------------------
// TVStore — CRUD, id stability, watched helpers
// ---------------------------------------------------------------------------
(function () {
  const st = new T.TVStore();
  const a = st.add({ title: 'Alpha', episodeCounts: [10, 13], watched: 0 });
  const b = st.add({ title: 'Beta', episodeCounts: [8] });
  eq(a.id, 1, 'first id = 1');
  eq(b.id, 2, 'second id = 2');
  st.remove(a.id);
  const c = st.add({ title: 'Gamma', episodeCounts: [5] });
  eq(c.id, 3, 'ids never reused after delete (max+1)');
  throws(() => st.remove(999), 'remove missing throws');
  eq(st.get(999), null, 'get missing -> null');

  // update re-normalizes
  const u = st.update(b.id, { watched: 8 });
  eq(u.status, 'completed', 'update to fully-watched auto-completes');
  eq(u.id, b.id, 'id preserved across update');
  throws(() => st.update(b.id, { episodeCounts: [-3] }), 'invalid update throws');

  // markWatchedUpTo and watchNext
  const d = st.add({ title: 'Delta', episodeCounts: [10, 13], watched: 0 });
  st.markWatchedUpTo(d.id, 1, 10);
  eq(st.get(d.id).watched, 10, 'markWatchedUpTo S01E10 -> 10');
  eq(T.nextUnwatched(st.get(d.id)), { season: 2, episode: 1 }, 'next after is S02E01');
  st.watchNext(d.id);
  eq(st.get(d.id).watched, 11, 'watchNext advances by one');
  st.setWatchedCount(d.id, 23);
  eq(st.get(d.id).status, 'completed', 'setWatchedCount to total completes');
  st.watchNext(d.id);
  eq(st.get(d.id).watched, 23, 'watchNext at finale is a no-op');
})();

// JSON round-trip preserves everything incl. fired log
(function () {
  const st = new T.TVStore();
  st.add({ title: 'Round', channel: 'NBC', offset: '-05:00', airWeekday: 'Thu', airTime: '21:00',
    episodeCounts: [9, 10], watched: 5, premiere: '2026-01-08', leadMinutes: 45, note: 'he said, "hi"' });
  st.fire('1@12345', 999);
  const json = JSON.stringify(st.toJSON());
  const st2 = T.TVStore.fromJSON(JSON.parse(json));
  eq(st2.shows.length, 1, 'shows survive round-trip');
  eq(st2.shows[0].leadMinutes, 45, 'lead survives');
  eq(st2.shows[0].note, 'he said, "hi"', 'note with quotes survives JSON');
  eq(st2.fired['1@12345'], 999, 'fired log survives round-trip');
  eq(st2.shows[0].id, 1, 'id survives');
})();

// ---------------------------------------------------------------------------
// Reminders — the "about to start" window, dedup, channel/episode text
// ---------------------------------------------------------------------------
(function () {
  const st = new T.TVStore();
  const s = st.add({ title: 'Reminder Me', channel: 'HBO', offset: '-05:00', airWeekday: 'Thu',
    airTime: '21:00', episodeCounts: [6], watched: 0, premiere: '2026-01-08', leadMinutes: 30 });
  const airing = T.nextAiringFrom(s, T.localToEpochMin(2026, 1, 5, 0, -300));

  // 31 min before: not yet due
  eq(st.dueReminders(airing - 31).length, 0, '31 min before -> not due (lead is 30)');
  // exactly 30 min before: due
  const due30 = st.dueReminders(airing - 30);
  eq(due30.length, 1, 'exactly at lead edge -> due');
  eq(due30[0].channel, 'HBO', 'reminder names the channel');
  eq(due30[0].episode, 'S01E01', 'reminder names the episode');
  eq(due30[0].startsInMin, 30, 'startsInMin is the lead');
  // 1 min before: still due
  eq(st.dueReminders(airing - 1).length, 1, '1 min before -> due');
  // exactly at airing: no longer "about to start"
  eq(st.dueReminders(airing).length, 0, 'at airtime -> not "about to start"');
  // after airing: not due
  eq(st.dueReminders(airing + 10).length, 0, 'after start -> not due');

  // reminder text mentions title, episode, channel
  const txt = T.TVStore.reminderText(due30[0]);
  ok(/Reminder Me/.test(txt) && /S01E01/.test(txt) && /HBO/.test(txt) && /in 30 min/.test(txt), 'reminder text has all parts');

  // dedup: fireDue sends once, a second check sends nothing
  const sent = st.fireDue(airing - 20);
  eq(sent.length, 1, 'fireDue sends the due reminder');
  eq(st.dueReminders(airing - 15).length, 0, 'already fired -> not due again (idempotent)');
  // but next week is a fresh airing and fires again
  eq(st.dueReminders(airing + T.MINS_PER_WEEK - 20).length, 1, 'next week is a new reminder');
})();
// Completed/dropped shows never remind; a no-schedule show never reminds
(function () {
  const st = new T.TVStore();
  st.add({ title: 'Done', channel: 'X', offset: 0, airWeekday: 'Thu', airTime: '21:00', episodeCounts: [2], watched: 2 });
  st.add({ title: 'NoSched', channel: 'Y', episodeCounts: [3] });
  const airing = T.localToEpochMin(2026, 1, 8, 1260, 0);
  eq(st.dueReminders(airing - 10).length, 0, 'completed + no-schedule shows produce no reminders');
})();

// upcoming() across shows, soonest first, with episode labels
(function () {
  const st = new T.TVStore();
  st.add({ title: 'Early', channel: 'A', offset: 0, airWeekday: 'Mon', airTime: '20:00', episodeCounts: [4], premiere: '2026-01-05' }); // Mon
  st.add({ title: 'Later', channel: 'B', offset: 0, airWeekday: 'Fri', airTime: '20:00', episodeCounts: [4], premiere: '2026-01-09' }); // Fri
  const now = T.localToEpochMin(2026, 1, 4, 0, 0); // Sunday
  const up = st.upcoming(now, 8 * T.MINS_PER_DAY);
  ok(up.length >= 2, 'upcoming finds both shows');
  ok(up[0].airingEpochMin <= up[1].airingEpochMin, 'upcoming sorted soonest-first');
  eq(up[0].title, 'Early', 'Monday show comes before Friday show');
  eq(up[0].episode, 'S01E01', 'upcoming carries episode label');
})();

// ---------------------------------------------------------------------------
// CSV round-trip (RFC-4180)
// ---------------------------------------------------------------------------
eq(T.csvEscapeField('plain'), 'plain', 'plain field unquoted');
eq(T.csvEscapeField('a,b'), '"a,b"', 'comma quoted');
eq(T.csvEscapeField('a"b'), '"a""b"', 'quote doubled');
eq(T.csvEscapeField('a\nb'), '"a\nb"', 'newline quoted');
eq(T.csvEscapeField(null), '', 'null -> empty');

(function () {
  const st = new T.TVStore();
  st.add({ title: 'The Wire', channel: 'HBO', offset: '-05:00', airWeekday: 'Sun', airTime: '21:00',
    episodeCounts: [13, 12, 12, 13, 10], watched: 25, premiere: '2002-06-02', leadMinutes: 60,
    note: 'gritty, "Baltimore", drama' });
  st.add({ title: 'Show, With Comma', channel: 'Net\nwork', offset: '+09:00', airWeekday: 'Wed',
    airTime: '00:30', episodeCounts: [8], watched: 0, note: 'line1\nline2' });

  const csv = T.toCSV(st.shows);
  const { shows, errors } = T.fromCSV(csv);
  eq(errors.length, 0, 'clean CSV has no errors');
  eq(shows.length, 2, 'both shows parsed back');
  // deep compare the normalized fields that survive CSV
  const a = shows[0];
  eq(a.title, 'The Wire', 'title round-trips');
  eq(a.channel, 'HBO', 'channel round-trips');
  eq(a.offsetMin, -300, 'offset round-trips');
  eq(a.airWeekday, 0, 'weekday round-trips');
  eq(a.airTime, 1260, 'airTime round-trips');
  eq(a.episodeCounts, [13, 12, 12, 13, 10], 'episode counts round-trip');
  eq(a.watched, 25, 'watched round-trips');
  eq(a.premiere, { y: 2002, m: 6, d: 2 }, 'premiere round-trips');
  eq(a.leadMinutes, 60, 'lead round-trips');
  eq(a.note, 'gritty, "Baltimore", drama', 'note with comma+quotes round-trips');
  const b = shows[1];
  eq(b.channel, 'Net\nwork', 'channel with newline round-trips');
  eq(b.note, 'line1\nline2', 'note with embedded newline round-trips');
  eq(b.offsetMin, 540, '+09:00 round-trips');
})();

// fromCSV: aliased/reordered header, per-row errors, blank lines
(function () {
  const csv = [
    'name,network,timezone,day,time,seasons,seen,status',
    'Good Show,AMC,-05:00,Mon,22:00,10|8,5,watching',
    '',                                           // blank line ignored
    'Bad Show,AMC,-05:00,Mon,22:00,notanumber,0,watching', // bad counts -> row error
    'No Title,AMC,-05:00,Mon,22:00,5,0,watching', // wait: has title "No Title"
  ].join('\n');
  const { shows, errors } = T.fromCSV(csv);
  eq(shows.length, 2, 'two valid rows via aliased header');
  eq(shows[0].title, 'Good Show', 'alias name->title');
  eq(shows[0].channel, 'AMC', 'alias network->channel');
  eq(shows[0].episodeCounts, [10, 8], 'alias seasons->episodeCounts, pipe-split');
  eq(errors.length, 1, 'one row error for bad counts');
  eq(errors[0].row, 4, 'error reports the right 1-based line');
})();
// parseCSVGrid edge cases
eq(T.parseCSVGrid('a,b\r\nc,d\r\n'), [['a', 'b'], ['c', 'd']], 'CRLF grid');
eq(T.parseCSVGrid('a,b\nc,d'), [['a', 'b'], ['c', 'd']], 'LF grid, no trailing newline');
eq(T.parseCSVGrid('"x,y",z'), [['x,y', 'z']], 'quoted comma');
eq(T.parseCSVGrid('"he said ""hi"""'), [['he said "hi"']], 'doubled quotes');
eq(T.parseCSVGrid('"line1\nline2",b'), [['line1\nline2', 'b']], 'embedded newline in quotes');

// ---------------------------------------------------------------------------
console.log(passed + ' passed, ' + failed + ' failed.');
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
