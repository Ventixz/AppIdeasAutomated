#!/usr/bin/env node
'use strict';
/*
 * cli.js — create / view / edit / delete calendar events from the terminal.
 *
 * Events live in a JSON "database" file (default ./calendar.json, override with
 * --db FILE). Every command loads it, acts, and saves it back.
 *
 *   node cli.js add --subject "Standup" --date 2026-07-06 --start 09:00 --end 09:15 \
 *       --location "Zoom" --repeat weekly --byday Mon,Wed,Fri --count 12
 *   node cli.js list                       # the stored events (one row per series)
 *   node cli.js day 2026-07-06             # occurrences on a date
 *   node cli.js agenda 2026-07-01 2026-07-31
 *   node cli.js month 2026 7               # month grid with a per-day count
 *   node cli.js conflicts 2026-07-01 2026-07-31
 *   node cli.js edit 3 --subject "Daily Standup" --start 09:30 --end 09:45
 *   node cli.js delete 3                   # delete the whole event
 *   node cli.js skip 3 2026-07-08          # delete ONE occurrence (adds an exception)
 *   node cli.js seed                       # load a small sample calendar
 *
 * Repeat options: --repeat daily|weekly|monthly|yearly  --interval N
 *                 --byday Mon,Tue,...  --count N  OR  --until YYYY-MM-DD
 *                 --all-day
 */

const fs = require('fs');
const path = require('path');
const C = require('./calendar-core.js');

const DAY_CODES = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = true;
      else opts[key] = argv[++i];
    } else opts._.push(a);
  }
  return opts;
}

function dbPath(opts) {
  return path.resolve(opts.db && opts.db !== true ? opts.db : 'calendar.json');
}

function load(opts) {
  const p = dbPath(opts);
  if (!fs.existsSync(p)) return new C.EventStore();
  return C.EventStore.fromJSON(JSON.parse(fs.readFileSync(p, 'utf8')));
}

function save(store, opts) {
  fs.writeFileSync(dbPath(opts), JSON.stringify(store.toJSON(), null, 2) + '\n');
}

function recurrenceFrom(opts) {
  if (!opts.repeat || opts.repeat === true) return null;
  const rec = { freq: String(opts.repeat).toUpperCase() };
  if (opts.interval) rec.interval = +opts.interval;
  if (opts.count) rec.count = +opts.count;
  if (opts.until && opts.until !== true) rec.until = opts.until;
  if (opts.byday && opts.byday !== true) {
    rec.byweekday = String(opts.byday).split(',').map((s) => {
      const code = DAY_CODES[s.trim().toLowerCase().slice(0, 3)];
      if (code === undefined) throw new Error('bad weekday: ' + s);
      return code;
    });
  }
  return rec;
}

function fmtOcc(o) {
  const when = o.allDay ? 'all day' : o.startTime + '–' + o.endTime;
  const loc = o.location ? '  @ ' + o.location : '';
  const tag = (o.recurring ? ' ↻' : '') + (o.override ? ' ✎' : '');
  return '  ' + o.date + '  ' + when.padEnd(13) + '  #' + o.eventId + tag + '  ' + o.subject + loc;
}

function fmtEvent(e) {
  const when = e.allDay ? 'all day' : e.startTime + '–' + e.endTime;
  const rep = e.recurrence ? '  (' + C.describeRecurrence(e.recurrence) + ')' : '';
  const loc = e.location ? '  @ ' + e.location : '';
  const ex = e.exdates.length ? '  [' + e.exdates.length + ' skipped]' : '';
  return '  #' + String(e.id).padEnd(3) + e.date + '  ' + when.padEnd(13) + e.subject + loc + rep + ex;
}

const USAGE = `Event Scheduler and Calendar — a CLI calendar backed by a JSON store.

  add       --subject S --date YYYY-MM-DD --start HH:MM --end HH:MM [--location L]
            [--all-day] [--repeat daily|weekly|monthly|yearly] [--interval N]
            [--byday Mon,Wed,Fri] [--count N | --until YYYY-MM-DD]
  list                              the stored events (one row per series)
  day    YYYY-MM-DD                 occurrences on a date
  agenda YYYY-MM-DD YYYY-MM-DD      occurrences across a range
  month  YEAR MONTH                 month grid with a per-day occurrence count
  conflicts YYYY-MM-DD YYYY-MM-DD   overlapping occurrences in a range
  edit   ID [--subject ...] [--date ...] [--start ...] [--end ...] [--location ...]
  delete ID                        delete the whole event
  skip   ID YYYY-MM-DD             delete a single occurrence of a series
  seed                             write a small sample calendar
  --db FILE                        use a specific store file (default calendar.json)
`;

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cmd = opts._[0];
  if (!cmd || opts.help) { process.stdout.write(USAGE); return; }

  const store = load(opts);

  switch (cmd) {
    case 'add': {
      const rec = recurrenceFrom(opts);
      const ev = store.create({
        subject: opts.subject, date: opts.date,
        startTime: opts.start, endTime: opts.end,
        location: opts.location === true ? '' : opts.location,
        allDay: !!opts['all-day'],
        recurrence: rec,
      });
      save(store, opts);
      console.log('Added event #' + ev.id + ': ' + ev.subject);
      break;
    }
    case 'list': {
      const all = store.all().sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
      if (!all.length) { console.log('(no events — try `node cli.js seed`)'); break; }
      console.log('Events (' + all.length + '):');
      all.forEach((e) => console.log(fmtEvent(e)));
      break;
    }
    case 'day': {
      const d = opts._[1];
      const occ = store.occurrencesOn(d);
      console.log(d + '  (' + C.WEEKDAY_NAMES[C.weekdayOf(C.parseDate(d))] + ') — ' + occ.length + ' event(s):');
      occ.forEach((o) => console.log(fmtOcc(o)));
      break;
    }
    case 'agenda': {
      const occ = store.occurrencesInRange(opts._[1], opts._[2]);
      console.log('Agenda ' + opts._[1] + ' … ' + opts._[2] + ' — ' + occ.length + ' event(s):');
      occ.forEach((o) => console.log(fmtOcc(o)));
      break;
    }
    case 'month': {
      const y = +opts._[1], m = +opts._[2];
      const grid = C.monthMatrix(y, m, 0);
      const counts = {};
      for (const o of store.occurrencesInRange(grid[0][0].date, grid[5][6].date)) {
        counts[o.date] = (counts[o.date] || 0) + 1;
      }
      console.log('    ' + C.MONTH_NAMES[m - 1] + ' ' + y);
      console.log('  ' + ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].join('  '));
      for (const week of grid) {
        const cells = week.map((c) => {
          const n = counts[c.date] || 0;
          const day = String(c.day).padStart(2, c.inMonth ? ' ' : '.');
          return c.inMonth ? (n ? '\x1b[1m' + day + '\x1b[0m' : day) : '  ';
        });
        const marks = week.map((c) => (c.inMonth && counts[c.date] ? '•' : ' '));
        console.log('  ' + cells.map((x, i) => x + marks[i]).join(' '));
      }
      break;
    }
    case 'conflicts': {
      const pairs = store.conflictsInRange(opts._[1], opts._[2]);
      if (!pairs.length) { console.log('No conflicts in ' + opts._[1] + ' … ' + opts._[2] + '.'); break; }
      console.log(pairs.length + ' conflict(s):');
      pairs.forEach(([a, b]) => {
        console.log('  ✗ ' + a.date + ' ' + a.startTime + '–' + a.endTime + ' "' + a.subject + '"  overlaps  '
          + b.startTime + '–' + b.endTime + ' "' + b.subject + '"');
      });
      break;
    }
    case 'edit': {
      const id = +opts._[1];
      const patch = {};
      if ('subject' in opts) patch.subject = opts.subject;
      if ('date' in opts) patch.date = opts.date;
      if ('start' in opts) patch.startTime = opts.start;
      if ('end' in opts) patch.endTime = opts.end;
      if ('location' in opts) patch.location = opts.location === true ? '' : opts.location;
      const ev = store.update(id, patch);
      save(store, opts);
      console.log('Updated event #' + ev.id + ': ' + ev.subject);
      break;
    }
    case 'delete': {
      const id = +opts._[1];
      const had = store.get(id);
      if (!had) { console.error('No event #' + id); process.exit(1); }
      store.delete(id);
      save(store, opts);
      console.log('Deleted event #' + id + ': ' + had.subject);
      break;
    }
    case 'skip': {
      const id = +opts._[1], date = opts._[2];
      store.deleteOccurrence(id, date);
      save(store, opts);
      console.log('Removed the ' + date + ' occurrence of event #' + id + '.');
      break;
    }
    case 'seed': {
      const s = new C.EventStore();
      s.create({ subject: 'Daily Standup', date: '2026-07-06', startTime: '09:00', endTime: '09:15',
        location: 'Zoom', recurrence: { freq: 'WEEKLY', byweekday: [1, 2, 3, 4, 5], count: 20 } });
      s.create({ subject: 'Lunch with Sam', date: '2026-07-07', startTime: '12:30', endTime: '13:30',
        location: 'Café Nero' });
      s.create({ subject: 'Rent due', date: '2026-07-01', startTime: '00:00', endTime: '23:59',
        allDay: true, recurrence: { freq: 'MONTHLY', count: 12 } });
      s.create({ subject: 'Gym', date: '2026-07-06', startTime: '18:00', endTime: '19:00',
        recurrence: { freq: 'WEEKLY', byweekday: [1, 3, 5], until: '2026-09-30' } });
      s.create({ subject: 'Dentist', date: '2026-07-09', startTime: '09:00', endTime: '09:45',
        location: 'High St Dental' }); // clashes with standup? no — standup ends 09:15, this is 09:00
      save(s, opts);
      console.log('Seeded ' + s.size + ' events into ' + dbPath(opts));
      break;
    }
    default:
      console.error('Unknown command: ' + cmd + '\n');
      process.stdout.write(USAGE);
      process.exit(1);
  }
}

main();
