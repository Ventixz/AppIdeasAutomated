/*
 * tests.js — checks for the TV Show Tracker engine.
 * No dependencies. Run: node tests.js
 */
'use strict';
const T = require('./tracker-core.js');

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
// Dates — ordinal round-trip and span math (timezone-free)
// ---------------------------------------------------------------------------
eq(T.toOrdinal('1970-01-01'), 0, 'epoch ordinal is 0');
eq(T.fromOrdinal(0), '1970-01-01', 'ordinal 0 -> epoch');
eq(T.toOrdinal('2026-12-03'), T.toOrdinal('2026-12-03'), 'stable');
eq(T.fromOrdinal(T.toOrdinal('2026-12-03')), '2026-12-03', 'date round-trips through ordinal');
eq(T.fromOrdinal(T.toOrdinal('2024-02-29')), '2024-02-29', 'leap day round-trips');
eq(T.addDays('2026-12-31', 1), '2027-01-01', 'addDays crosses year boundary');
eq(T.addDays('2024-02-28', 1), '2024-02-29', 'addDays into leap day');
eq(T.addDays('2023-02-28', 1), '2023-03-01', 'addDays skips non-leap Feb 29');
eq(T.addDays('2026-03-01', -1), '2026-02-28', 'addDays negative');
eq(T.daysBetween('2026-01-01', '2026-01-08'), 7, 'a week is 7 days');
eq(T.daysBetween('2026-03-08', '2026-03-09'), 1, 'DST-season day is still exactly 1');
eq(T.daysBetween('2026-01-10', '2026-01-01'), -9, 'signed span');
// every day for ~5.5 years round-trips and advances by exactly one ordinal
(function () {
  let allGood = true, prev = T.toOrdinal('2024-01-01');
  for (let o = prev + 1; o <= T.toOrdinal('2029-06-30'); o++) {
    const ds = T.fromOrdinal(o);
    if (T.toOrdinal(ds) !== o || o - prev !== 1) { allGood = false; break; }
    prev = o;
  }
  ok(allGood, 'fromOrdinal/toOrdinal are exact inverses across 2000+ days');
})();
eq(T.weekday('1970-01-01'), 'Thu', '1970-01-01 is a Thursday');
eq(T.weekday('2026-12-03'), 'Thu', '2026-12-03 is a Thursday');
throws(() => T.parseDate('2026-13-01'), 'bad month throws');
throws(() => T.parseDate('2026-02-30'), 'bad day throws');
throws(() => T.parseDate('2026-2-3'), 'unpadded throws');

// ---------------------------------------------------------------------------
// Record normalization
// ---------------------------------------------------------------------------
eq(T.normalizeShow({ title: '  Severance ' }).title, 'Severance', 'show title trimmed');
eq(T.normalizeShow({ title: 'X' }).status, 'running', 'default status running');
eq(T.normalizeShow({ title: 'X', status: 'ENDED' }).status, 'ended', 'status lowercased');
throws(() => T.normalizeShow({ title: '' }), 'empty title throws');
throws(() => T.normalizeShow({ title: 'X', status: 'cancelled' }), 'bad status throws');
eq(T.normalizeEpisode({ showId: 1, season: '2', number: '7' }), { showId: 1, season: 2, number: 7, title: '', airDate: '', runtime: 0, watched: false }, 'episode defaults + int coercion');
eq(T.normalizeEpisode({ showId: 1, season: 0, number: 1, title: 'Special' }).season, 0, 'season 0 (specials) allowed');
throws(() => T.normalizeEpisode({ season: 1, number: 1 }), 'episode without showId throws');
throws(() => T.normalizeEpisode({ showId: 1, season: 1, number: 1, airDate: '2026-02-31' }), 'bad airDate throws');
throws(() => T.normalizeEpisode({ showId: 1, season: -1, number: 1 }), 'negative season throws');
eq(T.epCode({ season: 2, number: 7 }), 'S02E07', 'epCode formatting');
eq(T.parseBool('yes'), true, 'parseBool yes');
eq(T.parseBool('0'), false, 'parseBool 0');
eq(T.parseBool(''), false, 'parseBool empty is false');
throws(() => T.parseBool('maybe'), 'parseBool garbage throws');

// ---------------------------------------------------------------------------
// Store CRUD + id stability
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const sev = s.addShow({ title: 'Severance', network: 'Apple TV+', status: 'running' });
  eq(sev.id, 1, 'first id is 1');
  const e1 = s.addEpisode({ showId: sev.id, season: 1, number: 1, title: 'Good News', airDate: '2022-02-18', runtime: 59 });
  const e2 = s.addEpisode({ showId: sev.id, season: 1, number: 2, airDate: '2022-02-18' });
  ok(e1.id !== e2.id, 'episode ids distinct');
  throws(() => s.addEpisode({ showId: sev.id, season: 1, number: 1 }), 'duplicate S01E01 throws');
  throws(() => s.addEpisode({ showId: 999, season: 1, number: 1 }), 'episode for missing show throws');
  eq(s.episodesOf(sev.id).length, 2, 'two episodes');
  // update keeps id
  const u = s.updateEpisode(e1.id, { runtime: 60 });
  eq(u.id, e1.id, 'update keeps id');
  eq(s.getEpisode(e1.id).runtime, 60, 'update applied');
  throws(() => s.updateEpisode(e2.id, { season: 1, number: 1 }), 'update into existing (season,number) throws');
  // remove cascades
  eq(s.removeShow(sev.id), true, 'removeShow true');
  eq(s.episodesOf(sev.id).length, 0, 'episodes cascaded on show removal');
  eq(s.getEpisode(e1.id), null, 'episode gone after show removal');
})();

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  s.addShow({ title: 'The Bear' });
  s.addShow({ title: 'Bear Grylls Special' });
  s.addShow({ title: 'Severance' });
  eq(s.searchShows('bear').map(x => x.title), ['Bear Grylls Special', 'The Bear'], 'substring match, sorted');
  eq(s.searchShows('').length, 3, 'empty query returns all');
  eq(s.findShowByTitle('severance').title, 'Severance', 'findByTitle is case-insensitive');
})();

// ---------------------------------------------------------------------------
// TRAP 1 — "next unwatched" follows (season, number), not air date
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const id = s.addShow({ title: 'Out Of Order' }).id;
  // A special (S00E01) aired BETWEEN seasons, with a date later than S01E02.
  s.addEpisode({ showId: id, season: 1, number: 1, airDate: '2020-01-01' });
  s.addEpisode({ showId: id, season: 1, number: 2, airDate: '2020-01-08' });
  // this special's air date is the latest of all, but it orders as S00 (first)
  s.addEpisode({ showId: id, season: 0, number: 1, title: 'Behind the scenes', airDate: '2020-02-01' });
  s.addEpisode({ showId: id, season: 2, number: 1, airDate: '2021-01-01' });
  // Nothing watched: next unwatched is the special S00E01, which sorts first.
  eq(T.epCode(s.nextUnwatched(id)), 'S00E01', 'order is by (season,number): special first');
  s.markWatched(id, 0, 1);
  eq(T.epCode(s.nextUnwatched(id)), 'S01E01', 'then S01E01');
  s.markWatched(id, 1, 1);
  eq(T.epCode(s.nextUnwatched(id)), 'S01E02', 'then S01E02 (NOT S02E01 despite dates)');
  s.markWatched(id, 1, 2);
  eq(T.epCode(s.nextUnwatched(id)), 'S02E01', 'then S02E01');
  s.markWatched(id, 2, 1);
  eq(s.nextUnwatched(id), null, 'all watched -> null');
  // airedBy: don't recommend an episode that hasn't aired yet
  s.markWatched(id, 0, 1, false);
  s.markWatched(id, 1, 1, false); s.markWatched(id, 1, 2, false); s.markWatched(id, 2, 1, false);
  eq(T.epCode(s.nextUnwatched(id, { airedBy: '2020-01-05' })), 'S01E01', 'airedBy hides unreleased S00 special and S01E02');
})();

// ---------------------------------------------------------------------------
// markWatchedUpTo + progress
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const id = s.addShow({ title: 'Catch Up' }).id;
  for (let n = 1; n <= 10; n++) s.addEpisode({ showId: id, season: 1, number: n });
  eq(s.progress(id), { total: 10, watched: 0, unwatched: 10, percent: 0 }, 'fresh progress');
  eq(s.markWatchedUpTo(id, 1, 6), 6, 'marked 6 up to S01E06');
  eq(s.progress(id), { total: 10, watched: 6, unwatched: 4, percent: 60 }, 'progress after catch-up');
  eq(T.epCode(s.nextUnwatched(id)), 'S01E07', 'next is S01E07');
  eq(s.progress(99), { total: 0, watched: 0, unwatched: 0, percent: 0 }, 'progress of unknown show');
})();

// ---------------------------------------------------------------------------
// TRAP 2 — schedule window is inclusive and timezone-free
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const a = s.addShow({ title: 'Alpha', network: 'NBC' }).id;
  const b = s.addShow({ title: 'Beta', network: 'HBO' }).id;
  s.addEpisode({ showId: a, season: 1, number: 1, airDate: '2026-12-03' }); // today
  s.addEpisode({ showId: a, season: 1, number: 2, airDate: '2026-12-10' }); // +7 (boundary)
  s.addEpisode({ showId: a, season: 1, number: 3, airDate: '2026-12-11' }); // +8 (outside)
  s.addEpisode({ showId: b, season: 3, number: 9, airDate: '2026-12-05' }); // +2
  s.addEpisode({ showId: b, season: 3, number: 10 });                       // unscheduled
  s.addEpisode({ showId: a, season: 1, number: 0, airDate: '2026-12-01' }); // already aired
  const up = s.upcoming({ asOf: '2026-12-03', days: 7 });
  eq(up.map(e => e.airDate), ['2026-12-03', '2026-12-05', '2026-12-10'], 'inclusive [asOf, asOf+7]; past + unscheduled + +8 excluded');
  eq(up[0].daysUntil, 0, 'airs today -> daysUntil 0');
  eq(up[2].daysUntil, 7, 'boundary day -> daysUntil 7');
  eq(up[0].showTitle, 'Alpha', 'row carries show title');
  eq(up[1].network, 'HBO', 'row carries network');
  // schedule groups by date
  const sched = s.schedule({ asOf: '2026-12-03', days: 7 });
  eq(sched.map(d => d.date), ['2026-12-03', '2026-12-05', '2026-12-10'], 'schedule grouped by date');
  eq(sched[0].weekday, 'Thu', 'weekday attached');
  // single-show filter
  eq(s.upcoming({ asOf: '2026-12-03', days: 30, showId: b }).length, 1, 'showId filter');
  throws(() => s.upcoming({ asOf: 'nope' }), 'bad asOf throws');
})();

// ---------------------------------------------------------------------------
// TRAP 3 — reminders fire exactly once (dedupe) and respect lead/watched
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const a = s.addShow({ title: 'Alpha' }).id;
  const e1 = s.addEpisode({ showId: a, season: 1, number: 1, airDate: '2026-12-04' }); // +1
  const e2 = s.addEpisode({ showId: a, season: 1, number: 2, airDate: '2026-12-05' }); // +2
  const e3 = s.addEpisode({ showId: a, season: 1, number: 3, airDate: '2026-12-10' }); // +7
  s.addEpisode({ showId: a, season: 1, number: 4, airDate: '2026-12-01' });            // past
  // lead 1 day from 2026-12-03: only e1 (+1) is due
  eq(s.dueReminders({ asOf: '2026-12-03', lead: 1 }).map(e => e.id), [e1.id], 'lead=1 catches only tomorrow');
  // dueReminders is a PURE read: calling it didn't record anything
  eq(s.dueReminders({ asOf: '2026-12-03', lead: 1 }).map(e => e.id), [e1.id], 'dueReminders is idempotent read');
  // send them
  eq(s.sendReminders({ asOf: '2026-12-03', lead: 1 }).map(e => e.id), [e1.id], 'sendReminders returns the batch');
  // sending again for the same window returns nothing — reminder already issued
  eq(s.sendReminders({ asOf: '2026-12-03', lead: 1 }), [], 'second send is empty (dedupe)');
  // widen the lead the next day: e2 now due, e1 already reminded so excluded
  eq(s.sendReminders({ asOf: '2026-12-04', lead: 2 }).map(e => e.id), [e2.id], 'widening window only fires the new one');
  // a watched upcoming episode never reminds
  s.markWatchedById(e3.id, true);
  eq(s.dueReminders({ asOf: '2026-12-05', lead: 10 }).map(e => e.id), [], 'watched episode is not reminded');
  s.markWatchedById(e3.id, false);
  eq(s.dueReminders({ asOf: '2026-12-05', lead: 10 }).map(e => e.id), [e3.id], 'unwatching re-enables it');
  // includeSent re-surfaces already-reminded ones
  eq(s.dueReminders({ asOf: '2026-12-03', lead: 2, includeSent: true }).map(e => e.id).sort(), [e1.id, e2.id].sort(), 'includeSent shows reminded');
  // clearReminders resets
  s.clearReminders();
  eq(s.sendReminders({ asOf: '2026-12-03', lead: 1 }).map(e => e.id), [e1.id], 'clearReminders lets e1 fire again');
})();

// pruneReminders drops records for episodes that already aired
(function () {
  const s = new T.TrackerStore();
  const a = s.addShow({ title: 'Alpha' }).id;
  const past = s.addEpisode({ showId: a, season: 1, number: 1, airDate: '2026-11-01' });
  const soon = s.addEpisode({ showId: a, season: 1, number: 2, airDate: '2026-12-20' });
  s.reminded[past.id] = { at: '2026-10-31' };
  s.reminded[soon.id] = { at: '2026-12-19' };
  eq(s.pruneReminders('2026-12-03'), 1, 'one stale reminder pruned');
  ok(s.reminded[past.id] === undefined, 'past reminder gone');
  ok(s.reminded[soon.id] !== undefined, 'future reminder kept');
})();

// ---------------------------------------------------------------------------
// Persistence round-trip (JSON)
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const a = s.addShow({ title: 'Severance', network: 'Apple TV+', status: 'running', genre: 'Thriller' }).id;
  s.addEpisode({ showId: a, season: 1, number: 1, title: 'Good News', airDate: '2022-02-18', runtime: 59, watched: true });
  s.addEpisode({ showId: a, season: 1, number: 2, airDate: '2022-02-18' });
  s.sendReminders({ asOf: '2022-02-17', lead: 1 });
  const json = s.serialize();
  const s2 = new T.TrackerStore(json);
  eq(s2.serialize(), json, 'serialize is stable across reload');
  eq(s2.episodesOf(a).length, 2, 'episodes reloaded');
  eq(s2.getShow(a).genre, 'Thriller', 'show fields reloaded');
  eq(Object.keys(s2.reminded).length, Object.keys(s.reminded).length, 'reminder log reloaded');
  // next id keeps climbing (no collision after reload)
  const n = s2.addShow({ title: 'New' });
  ok(n.id > a, 'ids keep climbing after reload');
})();

// ---------------------------------------------------------------------------
// stats
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const a = s.addShow({ title: 'A', status: 'running' }).id;
  const b = s.addShow({ title: 'B', status: 'ended' }).id;
  s.addEpisode({ showId: a, season: 1, number: 1, runtime: 30, watched: true });
  s.addEpisode({ showId: a, season: 1, number: 2, runtime: 30, watched: false });
  s.addEpisode({ showId: b, season: 1, number: 1, runtime: 45, watched: false });
  eq(s.stats(), { totalShows: 2, totalEpisodes: 3, watched: 1, unwatched: 2, running: 1, unwatchedMinutes: 75 }, 'stats roll-up');
})();

// ---------------------------------------------------------------------------
// TRAP 4 — CSV round-trips losslessly (RFC-4180), incl. nasty titles
// ---------------------------------------------------------------------------
(function () {
  const s = new T.TrackerStore();
  const a = s.addShow({ title: 'BoJack Horseman, "the later seasons"', network: 'Netflix', status: 'ended' }).id;
  s.addEpisode({ showId: a, season: 1, number: 1, title: 'Line one\nLine two', airDate: '2014-08-22', runtime: 25, watched: true });
  s.addEpisode({ showId: a, season: 1, number: 2, title: 'Comma, and "quote"', airDate: '2014-08-22', runtime: 25 });
  const b = s.addShow({ title: 'No Episodes Yet', network: 'FX', status: 'upcoming' }).id; // show with zero episodes

  const csv = s.exportCSV();
  ok(csv.split('\r\n')[0] === T.CSV_COLUMNS.join(','), 'header row present');

  const s2 = new T.TrackerStore();
  const res = s2.importCSV(csv);
  eq(res.errors, [], 'no import errors');
  // compare normalized content (ids will differ)
  function snapshot(store) {
    const shows = store.shows.map(x => ({ title: x.title, network: x.network, status: x.status }))
      .sort((p, q) => p.title.localeCompare(q.title));
    const byId = new Map(store.shows.map(x => [x.id, x.title]));
    const eps = store.episodes.map(e => ({
      show: byId.get(e.showId), season: e.season, number: e.number, title: e.title,
      airDate: e.airDate, runtime: e.runtime, watched: e.watched,
    })).sort((p, q) => p.show.localeCompare(q.show) || p.season - q.season || p.number - q.number);
    return { shows, eps };
  }
  eq(snapshot(s2), snapshot(s), 'import(export(x)) reconstructs the whole library losslessly');
  // the zero-episode show survived
  ok(s2.findShowByTitle('No Episodes Yet') !== null, 'zero-episode show round-trips');
  ok(s2.episodesOf(s2.findShowByTitle('No Episodes Yet').id).length === 0, '...with no episodes');
  // the comma/quote/newline title came back intact
  const bojack = s2.findShowByTitle('BoJack Horseman, "the later seasons"');
  ok(bojack !== null, 'title with comma + quotes round-trips');
  const nasty = s2.episodesOf(bojack.id).find(e => e.number === 1);
  eq(nasty.title, 'Line one\nLine two', 'embedded newline in title round-trips');
})();

// CSV: aliased + reordered header, blank-line tolerance, per-row errors
(function () {
  const csv = [
    'series,channel,status,season,ep,title,date,length,seen',
    'The Wire,HBO,ended,1,1,The Target,2002-06-02,60,yes',
    '',
    'The Wire,HBO,ended,1,2,The Detail,2002-06-09,60,no',
    'The Wire,HBO,ended,bad,x,Broken Row,2002-06-16,60,no',
  ].join('\n'); // LF line endings
  const s = new T.TrackerStore();
  const res = s.importCSV(csv);
  eq(res.episodesAdded, 2, 'two good episodes imported (aliased header, LF, blank line)');
  eq(res.errors.length, 1, 'one bad row reported, not fatal');
  ok(res.errors[0].line === 5, 'error points at the right source line');
  const wire = s.findShowByTitle('The Wire');
  eq(s.episodesOf(wire.id).map(e => e.title), ['The Target', 'The Detail'], 'both good rows landed');
})();

// CSV grid edge cases directly
(function () {
  eq(T.parseCSVGrid('a,b\r\nc,d'), [['a', 'b'], ['c', 'd']], 'CRLF grid');
  eq(T.parseCSVGrid('a,b\nc,d\n'), [['a', 'b'], ['c', 'd']], 'trailing LF makes no empty row');
  eq(T.parseCSVGrid('"x,y","a""b"'), [['x,y', 'a"b']], 'quoted comma + doubled quote');
  eq(T.parseCSVGrid('"multi\nline",z'), [['multi\nline', 'z']], 'embedded newline in field');
  eq(T.csvEscapeField('plain'), 'plain', 'no escaping when not needed');
  eq(T.csvEscapeField('a,b'), '"a,b"', 'comma forces quotes');
  eq(T.csvEscapeField('he said "hi"'), '"he said ""hi"""', 'quotes doubled');
})();

// ---------------------------------------------------------------------------
console.log(passed + ' passed, ' + failed + ' failed');
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  ✗ ' + f); process.exit(1); }
