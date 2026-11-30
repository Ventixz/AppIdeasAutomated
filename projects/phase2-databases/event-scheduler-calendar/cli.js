#!/usr/bin/env node
/*
 * cli.js — command-line Event Scheduler and Calendar.
 *
 * The "database" is a JSON file (default: ./calendar-db.json). Every command
 * loads it on start and writes it back on change, so events are restored each
 * run — the karan/Projects task's core requirement.
 *
 * Usage:
 *   node cli.js add "Dentist" --date 2026-12-03 --time 14:30 --dur 45 --at "Clinic"
 *   node cli.js add "Standup" --date 2026-12-01 --time 09:00 --repeat weekly --by mon,wed,fri
 *   node cli.js add "Rent"   --date 2026-01-31 --repeat monthly --until 2026-12-31
 *   node cli.js add "Holiday" --date 2026-12-25 --all-day
 *   node cli.js list [--from 2026-12-01] [--to 2026-12-31]
 *   node cli.js month [YYYY-MM]
 *   node cli.js agenda [--from ...] [--to ...]
 *   node cli.js conflicts [--from ...] [--to ...]
 *   node cli.js rm <id>
 *   node cli.js clear
 *
 * Global: --db <path> to point at a different database file.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./calendar-core.js');

// ---- argument parsing -------------------------------------------------------
const argv = process.argv.slice(2);
const positionals = [];
const flags = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) {
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) { flags[key] = true; }
    else { flags[key] = next; i++; }
  } else {
    positionals.push(a);
  }
}

const cmd = positionals[0];
const dbPath = path.resolve(flags.db || 'calendar-db.json');

// ---- file-backed persistence adapter ---------------------------------------
const adapter = {
  read() {
    try { return fs.readFileSync(dbPath, 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  },
  write(txt) { fs.writeFileSync(dbPath, txt); },
};

function loadStore() {
  const s = new C.EventStore(adapter);
  s.load(); // restore on start
  return s;
}

// ---- helpers ----------------------------------------------------------------
const WEEKDAY_MAP = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

function buildRecurrence() {
  if (!flags.repeat) return null;
  const freq = String(flags.repeat).toUpperCase();
  const rec = { freq };
  if (flags.every) rec.interval = parseInt(flags.every, 10);
  if (flags.by) {
    rec.byWeekday = String(flags.by).split(',').map((d) => {
      const k = d.trim().toLowerCase().slice(0, 3);
      if (!(k in WEEKDAY_MAP)) throw new Error('unknown weekday: ' + d);
      return WEEKDAY_MAP[k];
    });
  }
  if (flags.count) rec.count = parseInt(flags.count, 10);
  if (flags.until) rec.until = flags.until;
  if (flags.except) rec.exdates = String(flags.except).split(',').map((d) => d.trim());
  return rec;
}

function today() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function fail(msg) { console.error('Error: ' + msg); process.exit(1); }

// ---- commands ---------------------------------------------------------------
function cmdAdd() {
  const title = positionals[1];
  if (!title) fail('add needs a title: node cli.js add "Title" --date YYYY-MM-DD');
  if (!flags.date) fail('add needs --date YYYY-MM-DD');
  const store = loadStore();
  let rec;
  try { rec = buildRecurrence(); } catch (e) { fail(e.message); }
  let ev;
  try {
    ev = store.add({
      title,
      date: flags.date,
      time: flags['all-day'] ? undefined : (flags.time || '09:00'),
      durationMin: flags.dur ? parseInt(flags.dur, 10) : undefined,
      allDay: !!flags['all-day'],
      location: flags.at || '',
      notes: flags.note || '',
      recurrence: rec,
    });
  } catch (e) { fail(e.message); }
  console.log('Added ' + ev.id + ': ' + ev.title + ' on ' + ev.date + (ev.allDay ? ' (all day)' : ' ' + ev.time) +
    (ev.recurrence ? ' [' + ev.recurrence.freq.toLowerCase() + ']' : ''));
  console.log('Saved to ' + dbPath);
}

function cmdList() {
  const store = loadStore();
  const all = store.all();
  if (all.length === 0) { console.log('(no events in ' + dbPath + ')'); return; }
  console.log(all.length + ' event' + (all.length === 1 ? '' : 's') + ' in ' + dbPath + ':\n');
  for (const e of all) {
    const when = e.allDay ? 'all day' : e.time + ' (' + e.durationMin + 'm)';
    const rep = e.recurrence ? '  ↻ ' + e.recurrence.freq.toLowerCase() +
      (e.recurrence.interval > 1 ? '/' + e.recurrence.interval : '') +
      (e.recurrence.until ? ' until ' + e.recurrence.until : '') +
      (e.recurrence.count ? ' x' + e.recurrence.count : '') : '';
    console.log('  ' + e.id);
    console.log('    ' + e.date + '  ' + when + '  ' + e.title + rep + (e.location ? '  @ ' + e.location : ''));
  }
}

function cmdAgenda() {
  const store = loadStore();
  const from = flags.from || today();
  const to = flags.to || C.addDays(from, 30);
  console.log('Agenda ' + from + ' → ' + to + '\n');
  console.log(C.renderAgenda(store.occurrencesBetween(from, to)));
}

function cmdMonth() {
  const store = loadStore();
  let ym = positionals[1] || flags.month;
  let year, month;
  if (ym) {
    const m = /^(\d{4})-(\d{2})$/.exec(ym);
    if (!m) fail('month wants YYYY-MM');
    year = +m[1]; month = +m[2];
  } else {
    const t = today(); year = +t.slice(0, 4); month = +t.slice(5, 7);
  }
  const g = store.monthGrid(year, month);
  console.log('      ' + g.monthName + ' ' + g.year);
  console.log(' Su Mo Tu We Th Fr Sa');
  for (const week of g.weeks) {
    const cells = week.map((c) => {
      let s = String(c.day).padStart(2, ' ');
      if (!c.inMonth) s = ' .';
      return s;
    });
    console.log(' ' + cells.join(' '));
    // annotate days that have events
    const annotated = week.filter((c) => c.inMonth && c.occurrences.length);
    for (const c of annotated) {
      for (const o of c.occurrences) {
        const mark = c.conflicted ? '!' : '·';
        const when = o.allDay ? 'all day' : o.time;
        console.log('   ' + mark + ' ' + c.day + ': ' + when + '  ' + o.title + (o.recurring ? ' ↻' : ''));
      }
    }
  }
  const conflicts = store.conflictsBetween(g.weeks[0][0].date, g.weeks[5][6].date);
  if (conflicts.length) console.log('\n' + conflicts.length + ' conflict(s) this view (marked !).');
}

function cmdConflicts() {
  const store = loadStore();
  const from = flags.from || today();
  const to = flags.to || C.addDays(from, 30);
  const conflicts = store.conflictsBetween(from, to);
  if (conflicts.length === 0) { console.log('No conflicts between ' + from + ' and ' + to + '.'); return; }
  console.log(conflicts.length + ' conflict(s) between ' + from + ' and ' + to + ':\n');
  for (const [a, b] of conflicts) {
    console.log('  ' + a.date + '  ' + (a.time || 'all day') + ' ' + a.title +
      '  ✕  ' + b.title + ' ' + (b.time || 'all day'));
  }
}

function cmdRm() {
  const id = positionals[1];
  if (!id) fail('rm needs an event id');
  const store = loadStore();
  if (store.remove(id)) console.log('Removed ' + id);
  else fail('no event with id ' + id);
}

function cmdClear() {
  const store = loadStore();
  const n = store.count();
  for (const e of store.all()) store.remove(e.id);
  console.log('Cleared ' + n + ' event(s).');
}

function usage() {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 27).join('\n').replace(/^ \*\/?/gm, '').trim());
}

switch (cmd) {
  case 'add': cmdAdd(); break;
  case 'list': cmdList(); break;
  case 'agenda': cmdAgenda(); break;
  case 'month': cmdMonth(); break;
  case 'conflicts': cmdConflicts(); break;
  case 'rm': cmdRm(); break;
  case 'clear': cmdClear(); break;
  case undefined:
  case 'help':
  case '--help':
    usage(); break;
  default:
    console.error('Unknown command: ' + cmd + '\n');
    usage();
    process.exit(1);
}
