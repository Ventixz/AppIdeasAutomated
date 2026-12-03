#!/usr/bin/env node
/*
 * cli.js — a terminal TV show tracker backed by a JSON "database" file.
 *
 * The same engine as the browser UI (tracker-core.js). State lives in a JSON
 * file (default ./shows.json, override with --file PATH). Dates are YYYY-MM-DD;
 * "now" defaults to the system date but can be pinned with --today for
 * reproducible schedules and reminders.
 *
 *   node cli.js seed                                  # a small sample library
 *   node cli.js add-show "Severance" --network "Apple TV+" --status running
 *   node cli.js add-ep "Severance" 1 1 --date 2022-02-18 --title "Good News" --runtime 59
 *   node cli.js shows                                 # list the library
 *   node cli.js search bear                           # find shows by title
 *   node cli.js episodes "Severance"                  # episodes in order, with progress
 *   node cli.js watch "Severance" 1 1                 # mark S01E01 watched
 *   node cli.js unwatch "Severance" 1 1
 *   node cli.js catchup "Severance" 1 5               # mark everything up to S01E05 watched
 *   node cli.js next "Severance"                      # next unwatched episode
 *   node cli.js upcoming [--days 7] [--today 2026-12-03]
 *   node cli.js reminders [--lead 1] [--today ..]     # what to send (and record it)
 *   node cli.js reminders --dry [--lead 1]            # preview without recording
 *   node cli.js export shows.csv
 *   node cli.js import shows.csv
 *   node cli.js stats
 */
'use strict';

const fs = require('fs');
const path = require('path');
const T = require('./tracker-core.js');

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { flags[key] = true; }
      else { flags[key] = next; i++; }
    } else positional.push(a);
  }
  return { positional, flags };
}

function fileOf(flags) { return path.resolve(flags.file || 'shows.json'); }
function loadStore(flags) {
  const f = fileOf(flags);
  if (fs.existsSync(f)) return new T.TrackerStore(fs.readFileSync(f, 'utf8'));
  return new T.TrackerStore();
}
function saveStore(store, flags) { fs.writeFileSync(fileOf(flags), store.serialize()); }

function today(flags) {
  if (flags.today) { if (!T.isValidDate(flags.today)) die('--today must be YYYY-MM-DD'); return flags.today; }
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function die(msg) { console.error('error: ' + msg); process.exit(1); }

function requireShow(store, title) {
  const s = store.findShowByTitle(title);
  if (!s) die('no show titled "' + title + '" (try: node cli.js shows)');
  return s;
}

function barFor(pct, width) {
  width = width || 20;
  const n = Math.round(pct / 100 * width);
  return '[' + '#'.repeat(n) + '-'.repeat(width - n) + ']';
}

const commands = {
  seed(args, flags) {
    const store = loadStore(flags);
    if (store.shows.length) die('store is not empty; delete ' + fileOf(flags) + ' first');
    const sev = store.addShow({ title: 'Severance', network: 'Apple TV+', status: 'running', genre: 'Thriller' });
    const bear = store.addShow({ title: 'The Bear', network: 'FX', status: 'running', genre: 'Drama' });
    const ted = store.addShow({ title: 'Ted Lasso', network: 'Apple TV+', status: 'ended', genre: 'Comedy' });
    const base = today(flags);
    // a couple of aired episodes plus some upcoming ones relative to "today"
    store.addEpisode({ showId: sev.id, season: 1, number: 1, title: 'Good News About Hell', airDate: T.addDays(base, -30), runtime: 59, watched: true });
    store.addEpisode({ showId: sev.id, season: 2, number: 1, title: 'Hello, Ms. Cobel', airDate: T.addDays(base, -7), runtime: 52, watched: true });
    store.addEpisode({ showId: sev.id, season: 2, number: 2, title: 'Goodbye, Mrs. Selvig', airDate: T.addDays(base, 1), runtime: 50 });
    store.addEpisode({ showId: sev.id, season: 2, number: 3, title: 'Who Is Alive?', airDate: T.addDays(base, 8), runtime: 50 });
    store.addEpisode({ showId: bear.id, season: 3, number: 9, title: 'Apologies', airDate: T.addDays(base, 2), runtime: 38 });
    store.addEpisode({ showId: bear.id, season: 3, number: 10, title: 'Forever', airDate: T.addDays(base, 2), runtime: 41 });
    store.addEpisode({ showId: ted.id, season: 3, number: 12, title: 'So Long, Farewell', airDate: T.addDays(base, -200), runtime: 75 });
    saveStore(store, flags);
    console.log('Seeded ' + store.shows.length + ' shows, ' + store.episodes.length + ' episodes into ' + fileOf(flags));
  },

  'add-show'(args, flags) {
    const title = args[0]; if (!title) die('usage: add-show "Title" [--network N] [--status running|ended|upcoming] [--genre G]');
    const store = loadStore(flags);
    if (store.findShowByTitle(title)) die('a show titled "' + title + '" already exists');
    const s = store.addShow({ title, network: flags.network, status: flags.status, genre: flags.genre });
    saveStore(store, flags);
    console.log('Added show #' + s.id + ': ' + s.title + (s.network ? ' (' + s.network + ')' : ''));
  },

  'add-ep'(args, flags) {
    const [title, season, number] = args;
    if (!title || season == null || number == null) die('usage: add-ep "Title" <season> <number> [--date YYYY-MM-DD] [--title T] [--runtime M]');
    const store = loadStore(flags);
    const show = requireShow(store, title);
    let ep;
    try {
      ep = store.addEpisode({ showId: show.id, season, number, title: flags.title, airDate: flags.date, runtime: flags.runtime });
    } catch (e) { die(e.message); }
    saveStore(store, flags);
    console.log('Added ' + T.epCode(ep) + ' to ' + show.title + (ep.airDate ? ' (airs ' + ep.airDate + ')' : ' (unscheduled)'));
  },

  shows(args, flags) {
    const store = loadStore(flags);
    if (!store.shows.length) return console.log('(no shows — try: node cli.js seed)');
    for (const s of store.searchShows('')) {
      const p = store.progress(s.id);
      console.log(
        s.title + '  ' + barFor(p.percent) + ' ' + p.watched + '/' + p.total +
        '  [' + s.status + (s.network ? ', ' + s.network : '') + ']');
    }
  },

  search(args, flags) {
    const store = loadStore(flags);
    const rows = store.searchShows(args.join(' '));
    if (!rows.length) return console.log('(no matches)');
    for (const s of rows) console.log('#' + s.id + '  ' + s.title + (s.network ? ' — ' + s.network : ''));
  },

  episodes(args, flags) {
    const store = loadStore(flags);
    const show = requireShow(store, args[0]);
    const eps = store.episodesOf(show.id);
    const p = store.progress(show.id);
    console.log(show.title + '  ' + barFor(p.percent) + ' ' + p.watched + '/' + p.total + ' watched\n');
    for (const e of eps) {
      console.log('  ' + (e.watched ? '✓' : ' ') + ' ' + T.epCode(e) + '  ' +
        (e.airDate || 'TBA').padEnd(10) + '  ' + (e.title || ''));
    }
    const nx = store.nextUnwatched(show.id);
    if (nx) console.log('\n  next up: ' + T.epCode(nx) + (nx.title ? ' — ' + nx.title : ''));
  },

  watch(args, flags) { setWatch(args, flags, true); },
  unwatch(args, flags) { setWatch(args, flags, false); },

  catchup(args, flags) {
    const [title, season, number] = args;
    if (!title || season == null || number == null) die('usage: catchup "Title" <season> <number>');
    const store = loadStore(flags);
    const show = requireShow(store, title);
    let n;
    try { n = store.markWatchedUpTo(show.id, season, number, !flags.undo); } catch (e) { die(e.message); }
    saveStore(store, flags);
    console.log((flags.undo ? 'Un-marked ' : 'Marked ') + n + ' episode(s) up to S' +
      String(season).padStart(2, '0') + 'E' + String(number).padStart(2, '0'));
  },

  next(args, flags) {
    const store = loadStore(flags);
    const show = requireShow(store, args[0]);
    const nx = store.nextUnwatched(show.id, flags.aired ? { airedBy: today(flags) } : undefined);
    if (!nx) return console.log('All caught up on ' + show.title + '!');
    console.log('Next up on ' + show.title + ': ' + T.epCode(nx) +
      (nx.title ? ' — ' + nx.title : '') + (nx.airDate ? '  (aired ' + nx.airDate + ')' : ''));
  },

  upcoming(args, flags) {
    const store = loadStore(flags);
    const asOf = today(flags);
    const days = flags.days != null ? +flags.days : 7;
    const sched = store.schedule({ asOf, days });
    if (!sched.length) return console.log('Nothing airing in the next ' + days + ' days (from ' + asOf + ').');
    console.log('Airing in the next ' + days + ' days (from ' + asOf + '):\n');
    for (const day of sched) {
      console.log(day.weekday + ' ' + day.date + ':');
      for (const e of day.episodes) {
        const when = e.daysUntil === 0 ? 'today' : 'in ' + e.daysUntil + 'd';
        console.log('  ' + e.showTitle + '  ' + T.epCode(e) + (e.title ? ' — ' + e.title : '') +
          '  (' + when + (e.network ? ', ' + e.network : '') + ')');
      }
    }
  },

  reminders(args, flags) {
    const store = loadStore(flags);
    const asOf = today(flags);
    const lead = flags.lead != null ? +flags.lead : 1;
    const due = flags.dry
      ? store.dueReminders({ asOf, lead })
      : store.sendReminders({ asOf, lead });
    if (!flags.dry) saveStore(store, flags);
    if (!due.length) return console.log('No reminders due (as of ' + asOf + ', lead ' + lead + 'd).');
    console.log((flags.dry ? 'Would send' : 'Sending') + ' ' + due.length + ' reminder(s):\n');
    for (const e of due) {
      const when = e.daysUntil === 0 ? 'TODAY' : 'in ' + e.daysUntil + ' day(s)';
      console.log('  📺  ' + e.showTitle + ' ' + T.epCode(e) + (e.title ? ' — ' + e.title : '') +
        ' airs ' + e.airDate + ' (' + when + ')' + (e.network ? ' on ' + e.network : ''));
    }
    if (flags.dry) console.log('\n(dry run — nothing recorded; run without --dry to issue them)');
    else console.log('\nRecorded; these will not fire again.');
  },

  export(args, flags) {
    const store = loadStore(flags);
    const out = args[0]; if (!out) die('usage: export <file.csv>');
    fs.writeFileSync(path.resolve(out), store.exportCSV());
    console.log('Exported ' + store.shows.length + ' shows / ' + store.episodes.length + ' episodes to ' + out);
  },

  import(args, flags) {
    const store = loadStore(flags);
    const inp = args[0]; if (!inp) die('usage: import <file.csv>');
    const res = store.importCSV(fs.readFileSync(path.resolve(inp), 'utf8'));
    saveStore(store, flags);
    console.log('Imported: ' + res.showsAdded + ' shows seen, ' + res.episodesAdded + ' new episodes.');
    if (res.errors.length) {
      console.log(res.errors.length + ' row(s) skipped:');
      for (const e of res.errors) console.log('  line ' + e.line + ': ' + e.message);
    }
  },

  stats(args, flags) {
    const store = loadStore(flags);
    const s = store.stats();
    const h = Math.floor(s.unwatchedMinutes / 60), m = s.unwatchedMinutes % 60;
    console.log('Shows:     ' + s.totalShows + ' (' + s.running + ' running)');
    console.log('Episodes:  ' + s.totalEpisodes + ' (' + s.watched + ' watched, ' + s.unwatched + ' to go)');
    console.log('Backlog:   ' + h + 'h ' + m + 'm of unwatched runtime');
  },

  help() { printHelp(); },
};

function setWatch(args, flags, value) {
  const [title, season, number] = args;
  if (!title || season == null || number == null) die('usage: ' + (value ? 'watch' : 'unwatch') + ' "Title" <season> <number>');
  const store = loadStore(flags);
  const show = requireShow(store, title);
  let e;
  try { e = store.markWatched(show.id, season, number, value); } catch (err) { die(err.message); }
  saveStore(store, flags);
  console.log((value ? 'Watched ' : 'Un-watched ') + show.title + ' ' + T.epCode(e) + (e.title ? ' — ' + e.title : ''));
}

function printHelp() {
  console.log(`TV Show Tracker — terminal

  node cli.js seed
  node cli.js add-show "Title" [--network N] [--status running|ended|upcoming] [--genre G]
  node cli.js add-ep "Title" <season> <number> [--date YYYY-MM-DD] [--title T] [--runtime M]
  node cli.js shows
  node cli.js search <query>
  node cli.js episodes "Title"
  node cli.js watch|unwatch "Title" <season> <number>
  node cli.js catchup "Title" <season> <number> [--undo]
  node cli.js next "Title" [--aired]
  node cli.js upcoming [--days 7] [--today YYYY-MM-DD]
  node cli.js reminders [--lead 1] [--dry] [--today YYYY-MM-DD]
  node cli.js export <file.csv>
  node cli.js import <file.csv>
  node cli.js stats

Global: --file PATH  (JSON store, default ./shows.json)   --today YYYY-MM-DD  (pin "now")`);
}

function main() {
  const argv = process.argv.slice(2);
  const { positional, flags } = parseArgs(argv);
  const cmd = positional.shift();
  if (!cmd || cmd === 'help' || flags.help) return printHelp();
  const fn = commands[cmd];
  if (!fn) { console.error('unknown command: ' + cmd + '\n'); return printHelp(); }
  fn(positional, flags);
}

main();
