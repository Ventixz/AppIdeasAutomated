#!/usr/bin/env node
/*
 * cli.js — a command-line front end for the Event Scheduler and Calendar.
 *
 * The "database" is a JSON file (default: ./calendar.db.json) that the same
 * EventStore serializes and deserializes. Every command reads it, does its work,
 * and (for mutations) writes it back.
 *
 *   node cli.js add "Team standup" --date 2026-01-05 --time 09:00 --dur 30 \
 *                  --repeat weekly --byday mon,wed,fri --until 2026-03-01
 *   node cli.js add "Dentist" --date 2026-02-12 --time 14:30 --dur 45
 *   node cli.js list                       # upcoming occurrences (next 30 days)
 *   node cli.js list --from 2026-02-01 --to 2026-03-01
 *   node cli.js month 2026 2               # ASCII month calendar
 *   node cli.js agenda 2026-02-12          # one day's schedule
 *   node cli.js conflicts --from 2026-01-01 --to 2026-02-01
 *   node cli.js next                        # the next thing coming up
 *   node cli.js rm 3                        # delete event #3
 *   node cli.js cancel 1 2026-01-14         # cancel one occurrence of a series
 *   node cli.js show                        # dump every stored event
 *
 * --db <path> points at a different database file. --demo uses a built-in
 * sample calendar in memory (no file written).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const C = require('./scheduler-core.js');

const argv = process.argv.slice(2);

function parseFlags(args) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) { flags[key] = true; }
      else { flags[key] = next; i++; }
    } else positional.push(a);
  }
  return { flags, positional };
}

const { flags, positional } = parseFlags(argv);
const cmd = positional[0];
const DB_PATH = path.resolve(flags.db || 'calendar.db.json');

function loadStore() {
  if (flags.demo) return demoStore();
  if (!fs.existsSync(DB_PATH)) return new C.EventStore();
  try { return C.EventStore.deserialize(fs.readFileSync(DB_PATH, 'utf8')); }
  catch (e) { fail(`could not read database at ${DB_PATH}: ${e.message}`); }
}

function saveStore(store) {
  if (flags.demo) { console.log('(--demo: not writing to disk)'); return; }
  fs.writeFileSync(DB_PATH, store.serialize());
}

function demoStore() {
  const s = new C.EventStore();
  s.add({ title: 'Team standup', date: '2026-02-02', start: '09:00', duration: 30, calendar: 'work',
    recurrence: { freq: 'WEEKLY', byWeekday: [1, 2, 3, 4, 5], until: '2026-03-31' }, location: 'Room 2' });
  s.add({ title: 'Payday', date: '2026-01-31', allDay: true, calendar: 'personal', recurrence: { freq: 'MONTHLY' } });
  s.add({ title: 'Dentist', date: '2026-02-12', start: '14:30', duration: 45, calendar: 'personal', location: 'Dr. Lee' });
  s.add({ title: 'Conference', date: '2026-02-18', allDay: true, duration: 3 * 1440, calendar: 'work' });
  s.add({ title: 'Gym', date: '2026-02-02', start: '18:00', duration: 60, calendar: 'personal', recurrence: { freq: 'WEEKLY', byWeekday: [1, 3] } });
  return s;
}

function fail(msg) { console.error('error: ' + msg); process.exit(1); }

function today() {
  const d = new Date();
  return C.fmtDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

const BYDAY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

function buildRecurrence() {
  if (!flags.repeat) return null;
  const freq = String(flags.repeat).toUpperCase();
  const rule = { freq };
  if (flags.interval) rule.interval = parseInt(flags.interval, 10);
  if (flags.byday) rule.byWeekday = String(flags.byday).split(',').map((d) => {
    const k = d.trim().toLowerCase().slice(0, 3);
    if (!(k in BYDAY)) fail(`unknown weekday: ${d}`);
    return BYDAY[k];
  });
  if (flags.count) rule.count = parseInt(flags.count, 10);
  if (flags.until) rule.until = String(flags.until);
  return rule;
}

/* ------------------------------- commands ------------------------------- */

function cmdAdd() {
  const title = positional.slice(1).join(' ') || flags.title;
  if (!title) fail('add needs a title: node cli.js add "My event" --date 2026-01-01');
  const store = loadStore();
  const ev = {
    title,
    date: flags.date || today(),
    allDay: !!flags.allday,
    location: flags.at || '',
    notes: flags.notes || '',
    calendar: flags.cal || 'default',
  };
  if (!flags.allday) {
    if (flags.time) ev.start = String(flags.time);
    ev.duration = flags.dur ? parseInt(flags.dur, 10) : 60;
  } else if (flags.days) {
    ev.duration = parseInt(flags.days, 10) * 1440;
  }
  const rule = buildRecurrence();
  if (rule) ev.recurrence = rule;
  let row;
  try { row = store.add(ev); } catch (e) { fail(e.message); }
  saveStore(store);
  console.log(`added #${row.id}: ${row.title} on ${row.date}` +
    (row.allDay ? ' (all day)' : ` at ${C.fmtTime(row.start)}`) +
    (row.recurrence ? ` — ${C.describeRecurrence(row.recurrence)}` : ''));
}

function cmdList() {
  const store = loadStore();
  const from = flags.from || today();
  const to = flags.to || C.addDays(from, parseInt(flags.days || '30', 10));
  const occs = store.queryRange(from, to);
  if (!occs.length) { console.log(`no events between ${from} and ${to}.`); return; }
  console.log(`Events ${from} … ${to}:\n`);
  let lastDate = null;
  for (const o of occs) {
    if (o.date !== lastDate) { console.log(`  ${o.date}  (${C.WEEKDAY_FULL[C.dayOfWeek(...Object.values(C.parseDate(o.date)))]})`); lastDate = o.date; }
    const when = o.allDay ? 'all day' : `${C.fmtTime(o.start)}-${C.fmtTime(o.start + o.duration)}`;
    const flag = o.isRecurring ? '↻' : ' ';
    console.log(`    ${flag} ${when.padEnd(13)} ${o.title}${o.location ? '  @ ' + o.location : ''}  [${o.calendar}]`);
  }
}

function cmdAgenda() {
  const day = positional[1] || today();
  C.parseDate(day);
  const store = loadStore();
  const occs = store.queryRange(day, C.addDays(day, 1));
  const p = C.parseDate(day);
  console.log(`${C.WEEKDAY_FULL[C.dayOfWeek(p.y, p.m, p.d)]}, ${C.MONTH_NAMES[p.m - 1]} ${p.d}, ${p.y}`);
  if (!occs.length) { console.log('  (nothing scheduled)'); return; }
  for (const o of occs) console.log('  ' + C.formatOccurrence(o) + (o.location ? '  @ ' + o.location : ''));
}

function cmdMonth() {
  const y = parseInt(positional[1] || today().slice(0, 4), 10);
  const m = parseInt(positional[2] || today().slice(5, 7), 10);
  const store = loadStore();
  const gridStart = C.addDays(C.fmtDate(y, m, 1), -7);
  const gridEnd = C.addDays(C.fmtDate(y, m, 1), 45);
  const occs = store.queryRange(gridStart, gridEnd);
  const first = parseInt(flags.monday ? 1 : 0, 10);
  const cells = C.monthGrid(y, m, occs, first);
  const td = today();

  console.log(`\n      ${C.MONTH_NAMES[m - 1]} ${y}`);
  const heads = C.weekdayHeaders(first).map((h) => h.padStart(4)).join('');
  console.log(heads);
  for (let r = 0; r < 6; r++) {
    let line = '';
    let marks = '';
    for (let c = 0; c < 7; c++) {
      const cell = cells[r * 7 + c];
      const n = cell.inMonth ? String(cell.d) : '·' + cell.d;
      const isToday = cell.date === td;
      line += (isToday ? ('[' + cell.d + ']') : n).padStart(4);
      marks += (cell.occurrences.length ? ('  ' + Math.min(cell.occurrences.length, 9) + ' ') : '    ');
    }
    console.log(line);
    if (cells.slice(r * 7, r * 7 + 7).some((c) => c.occurrences.length)) console.log(marks);
  }
  console.log('\n(numbers under a day = events that day; · = adjacent month; [n] = today)');
}

function cmdConflicts() {
  const store = loadStore();
  const from = flags.from || today();
  const to = flags.to || C.addDays(from, 30);
  const conflicts = store.conflictsInRange(from, to);
  if (!conflicts.length) { console.log(`no conflicts between ${from} and ${to}.`); return; }
  console.log(`${conflicts.length} conflict(s) between ${from} and ${to}:\n`);
  for (const [a, b] of conflicts) {
    console.log('  CLASH on ' + a.date + ':');
    console.log('    ' + C.formatOccurrence(a));
    console.log('    ' + C.formatOccurrence(b));
    console.log('');
  }
}

function cmdNext() {
  const store = loadStore();
  const now = new Date();
  const n = store.nextUp(today(), now.getHours() * 60 + now.getMinutes());
  if (!n) { console.log('nothing coming up.'); return; }
  console.log('Next up: ' + C.formatOccurrence(n) + (n.location ? '  @ ' + n.location : ''));
}

function cmdShow() {
  const store = loadStore();
  const rows = store.all();
  if (!rows.length) { console.log('(no events stored)'); return; }
  for (const r of rows) {
    console.log(`#${r.id}  ${r.title}  [${r.calendar}]`);
    console.log(`     starts ${r.date}` + (r.allDay ? ' (all day)' : ` ${C.fmtTime(r.start)} for ${r.duration}m`));
    console.log(`     repeats: ${C.describeRecurrence(r.recurrence)}`);
    if (r.exdates) console.log(`     skipped: ${r.exdates.join(', ')}`);
    if (r.overrides) console.log(`     overrides: ${Object.keys(r.overrides).join(', ')}`);
  }
}

function cmdRm() {
  const id = parseInt(positional[1], 10);
  if (!id) fail('rm needs an event id');
  const store = loadStore();
  if (store.remove(id)) { saveStore(store); console.log(`removed #${id}`); }
  else fail(`no event #${id}`);
}

function cmdCancel() {
  const id = parseInt(positional[1], 10);
  const date = positional[2];
  if (!id || !date) fail('usage: cancel <id> <YYYY-MM-DD>');
  const store = loadStore();
  try { store.cancelOccurrence(id, date); } catch (e) { fail(e.message); }
  saveStore(store);
  console.log(`cancelled the ${date} occurrence of #${id}`);
}

function usage() {
  console.log(`Event Scheduler and Calendar — CLI

Commands:
  add <title> --date YYYY-MM-DD [--time HH:MM] [--dur MIN] [--allday [--days N]]
              [--repeat daily|weekly|monthly|yearly] [--interval N]
              [--byday mon,wed,fri] [--count N | --until YYYY-MM-DD]
              [--at LOCATION] [--cal NAME] [--notes TEXT]
  list        [--from DATE] [--to DATE] [--days N]      upcoming occurrences
  agenda      [DATE]                                     one day's schedule
  month       [YEAR MONTH] [--monday]                    ASCII month calendar
  conflicts   [--from DATE] [--to DATE]                  overlapping bookings
  next                                                   the next thing coming up
  show                                                   dump stored events
  rm <id>                                                delete an event
  cancel <id> <DATE>                                     cancel one occurrence

Global:  --db <path>  (database file, default ./calendar.db.json)
         --demo       (use a built-in sample calendar, nothing written)`);
}

const commands = {
  add: cmdAdd, list: cmdList, agenda: cmdAgenda, month: cmdMonth,
  conflicts: cmdConflicts, next: cmdNext, show: cmdShow, rm: cmdRm, cancel: cmdCancel,
};

if (!cmd || flags.help || cmd === 'help') { usage(); process.exit(0); }
if (!commands[cmd]) { console.error(`unknown command: ${cmd}\n`); usage(); process.exit(1); }
commands[cmd]();
