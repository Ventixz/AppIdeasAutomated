#!/usr/bin/env node
/*
 * cli.js — a terminal TV show tracker backed by a JSON "database" file.
 *
 * The same engine as the browser UI (tv-core.js). State lives in a JSON file
 * (default ./tv.json, override with --file PATH). All times are the show's own
 * local wall-clock + timezone offset; "now" defaults to the system clock but can
 * be pinned with --now "YYYY-MM-DD HH:MM" (UTC) so reminders are reproducible.
 *
 *   node cli.js seed                                  # write a small sample library
 *   node cli.js add --title "Severance" --channel "Apple TV+" --tz -05:00 \
 *                   --day Fri --time 00:00 --seasons "9 10" --premiere 2022-02-18
 *   node cli.js list [--status watching]              # the library, with progress
 *   node cli.js show <id>                             # one show in detail
 *   node cli.js watched <id> S02E05                   # mark watched up to here
 *   node cli.js next <id>                             # advance one episode
 *   node cli.js upcoming [--days 7] [--now "..."]     # airings in the next N days
 *   node cli.js reminders [--now "..."] [--send]      # due reminders (--send fires them)
 *   node cli.js edit <id> --time 22:00
 *   node cli.js rm <id>
 *   node cli.js export shows.csv                      # export library to CSV
 *   node cli.js import shows.csv                      # import shows from CSV
 */
'use strict';

const fs = require('fs');
const path = require('path');
const TV = require('./tv-core.js');

/* ---- args ---------------------------------------------------------------- */
function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { flags[key] = true; }
      else { flags[key] = next; i++; }
    } else positionals.push(a);
  }
  return { positionals, flags };
}

/* ---- persistence --------------------------------------------------------- */
function dbPath(flags) { return path.resolve(flags.file || 'tv.json'); }
function load(flags) {
  const p = dbPath(flags);
  if (!fs.existsSync(p)) return new TV.TVStore();
  return TV.TVStore.fromJSON(JSON.parse(fs.readFileSync(p, 'utf8')));
}
function save(store, flags) {
  fs.writeFileSync(dbPath(flags), JSON.stringify(store.toJSON(), null, 2) + '\n');
}

/* ---- "now" --------------------------------------------------------------- */
function nowEpochMin(flags) {
  if (flags.now && flags.now !== true) return TV.parseDateTime(flags.now, 0); // treated as UTC
  return Math.floor(Date.now() / 60000);
}

/* ---- rendering ----------------------------------------------------------- */
function epLabel(show) {
  const n = TV.nextUnwatched(show);
  return n ? TV.formatEp(n.season, n.episode) : '—';
}
function bar(pct, width) {
  width = width || 20;
  const filled = Math.round((pct / 100) * width);
  return '[' + '#'.repeat(filled) + '.'.repeat(width - filled) + ']';
}
function schedStr(show) {
  if (!TV.hasSchedule(show)) return 'no schedule';
  return `${TV.WEEKDAY_ABBR[show.airWeekday]} ${TV.formatTime(show.airTime)} ${TV.formatOffset(show.offsetMin)}`;
}

function cmdList(store, flags) {
  let shows = store.shows.slice();
  if (flags.status && flags.status !== true) shows = shows.filter((s) => s.status === flags.status);
  if (!shows.length) { console.log('(no shows — try "node cli.js seed")'); return; }
  const now = nowEpochMin(flags);
  for (const s of shows) {
    const p = TV.progress(s);
    const active = s.status !== 'completed' && s.status !== 'dropped';
    const nextAir = active ? TV.nextAiringFrom(s, now) : null;
    console.log(
      `#${s.id} ${s.title}`.padEnd(32) +
      ` ${s.status.padEnd(9)} ${bar(p.pct)} ${String(p.watched).padStart(3)}/${String(p.total).padEnd(3)}` +
      `  next ${epLabel(s).padEnd(7)}` +
      (nextAir != null ? `  airs ${TV.formatAiring(nextAir, s.offsetMin)}` : '  (no schedule)')
    );
  }
}

function cmdShow(store, flags, id) {
  const s = store.get(id);
  if (!s) { console.error('no show #' + id); process.exit(1); }
  const p = TV.progress(s);
  const now = nowEpochMin(flags);
  console.log(`#${s.id}  ${s.title}`);
  console.log(`  channel     ${s.channel || '—'}`);
  console.log(`  schedule    ${schedStr(s)}`);
  console.log(`  premiere    ${s.premiere ? TV.formatDate(s.premiere.y, s.premiere.m, s.premiere.d) : '—'}`);
  console.log(`  seasons     ${s.episodeCounts.join(' / ')}  (total ${p.total})`);
  console.log(`  progress    ${bar(p.pct)} ${p.watched}/${p.total}  (${p.pct}%)  ${p.caughtUp ? 'caught up' : p.remaining + ' to go'}`);
  console.log(`  next up     ${epLabel(s)}`);
  console.log(`  status      ${s.status}`);
  console.log(`  reminder    ${s.leadMinutes} min before airtime`);
  if (s.note) console.log(`  note        ${s.note}`);
  const nextAir = TV.nextAiringFrom(s, now);
  if (nextAir != null) {
    const abs = TV.episodeAiringAt(s, nextAir);
    const se = abs == null ? null : TV.fromAbsolute(s.episodeCounts, abs);
    console.log(`  next airing ${TV.formatAiring(nextAir, s.offsetMin)}` + (se ? `  (${TV.formatEp(se.season, se.episode)})` : ''));
  }
}

function cmdUpcoming(store, flags) {
  const now = nowEpochMin(flags);
  const days = flags.days && flags.days !== true ? parseInt(flags.days, 10) : 7;
  const rows = store.upcoming(now, days * TV.MINS_PER_DAY);
  if (!rows.length) { console.log(`(no airings in the next ${days} day(s))`); return; }
  console.log(`Upcoming airings (next ${days} day(s)):`);
  for (const r of rows) {
    const inH = Math.floor(r.startsInMin / 60), inM = r.startsInMin % 60;
    console.log(
      `  ${TV.formatAiring(r.airingEpochMin, r.offsetMin)}  ${r.title}` +
      (r.episode ? ` ${r.episode}` : '') + (r.channel ? ` on ${r.channel}` : '') +
      `  (in ${inH}h ${inM}m)`
    );
  }
}

function cmdReminders(store, flags) {
  const now = nowEpochMin(flags);
  const send = !!flags.send;
  const due = send ? store.fireDue(now) : store.dueReminders(now);
  if (!due.length) { console.log('(no reminders due right now)'); return; }
  console.log(send ? 'Sent reminders:' : 'Reminders due now:');
  for (const r of due) console.log('  • ' + TV.TVStore.reminderText(r));
  if (send) { save(store, flags); console.log(`(${due.length} marked as sent)`); }
}

function cmdAdd(store, flags) {
  if (!flags.title || flags.title === true) { console.error('add: --title is required'); process.exit(1); }
  const s = store.add({
    title: flags.title,
    channel: flags.channel === true ? '' : flags.channel,
    offset: flags.tz === true || flags.tz == null ? 0 : flags.tz,
    airWeekday: flags.day === true ? null : flags.day || null,
    airTime: flags.time === true ? null : flags.time || null,
    episodeCounts: (flags.seasons && flags.seasons !== true) ? String(flags.seasons).split(/[\s,|]+/).filter(Boolean).map(Number) : [],
    watched: flags.watched === true ? 0 : flags.watched || 0,
    premiere: flags.premiere === true ? null : flags.premiere || null,
    status: flags.status === true ? 'watching' : flags.status || 'watching',
    leadMinutes: flags.lead === true ? 30 : flags.lead || 30,
    note: flags.note === true ? '' : flags.note || '',
  }, nowEpochMin(flags));
  save(store, flags);
  console.log(`added #${s.id} ${s.title}`);
}

function cmdEdit(store, flags, id) {
  const patch = {};
  if (flags.title != null && flags.title !== true) patch.title = flags.title;
  if (flags.channel != null && flags.channel !== true) patch.channel = flags.channel;
  if (flags.tz != null && flags.tz !== true) patch.offset = flags.tz;
  if (flags.day != null && flags.day !== true) patch.airWeekday = flags.day;
  if (flags.time != null && flags.time !== true) patch.airTime = flags.time;
  if (flags.seasons != null && flags.seasons !== true) patch.episodeCounts = String(flags.seasons).split(/[\s,|]+/).filter(Boolean).map(Number);
  if (flags.watched != null && flags.watched !== true) patch.watched = parseInt(flags.watched, 10);
  if (flags.premiere != null && flags.premiere !== true) patch.premiere = flags.premiere;
  if (flags.status != null && flags.status !== true) patch.status = flags.status;
  if (flags.lead != null && flags.lead !== true) patch.leadMinutes = parseInt(flags.lead, 10);
  if (flags.note != null && flags.note !== true) patch.note = flags.note;
  const s = store.update(id, patch);
  save(store, flags);
  console.log(`updated #${s.id} ${s.title}`);
}

function cmdWatched(store, flags, id, epStr) {
  const se = TV.parseEp(epStr);
  const s = store.markWatchedUpTo(id, se.season, se.episode);
  save(store, flags);
  const next = TV.nextUnwatched(s);
  console.log(`#${s.id} ${s.title}: watched through ${TV.formatEp(se.season, se.episode)}` +
    (next ? `, next up ${TV.formatEp(next.season, next.episode)}` : ', caught up!'));
}

function cmdNext(store, flags, id) {
  const before = store.get(id);
  if (!before) { console.error('no show #' + id); process.exit(1); }
  const s = store.watchNext(id);
  save(store, flags);
  const next = TV.nextUnwatched(s);
  const last = TV.lastWatched(s);
  console.log(`#${s.id} ${s.title}: marked ${last ? TV.formatEp(last.season, last.episode) : '—'} watched` +
    (next ? `, next up ${TV.formatEp(next.season, next.episode)}` : ', caught up!'));
}

function cmdRm(store, flags, id) {
  const s = store.remove(id);
  save(store, flags);
  console.log(`removed #${s.id} ${s.title}`);
}

function cmdExport(store, flags, file) {
  if (!file) { console.error('export: need a target file'); process.exit(1); }
  fs.writeFileSync(path.resolve(file), TV.toCSV(store.shows));
  console.log(`exported ${store.shows.length} show(s) to ${file}`);
}

function cmdImport(store, flags, file) {
  if (!file) { console.error('import: need a source file'); process.exit(1); }
  const { shows, errors } = TV.fromCSV(fs.readFileSync(path.resolve(file), 'utf8'));
  for (const raw of shows) store.add(raw, nowEpochMin(flags));
  save(store, flags);
  console.log(`imported ${shows.length} show(s)` + (errors.length ? `, ${errors.length} row error(s):` : ''));
  for (const e of errors) console.log(`  row ${e.row}: ${e.message}`);
}

function cmdSeed(store, flags) {
  const samples = [
    { title: 'Severance', channel: 'Apple TV+', offset: '-05:00', airWeekday: 'Fri', airTime: '00:00',
      episodeCounts: [9, 10], watched: 9, premiere: '2022-02-18', leadMinutes: 30, note: 'Lumon Industries' },
    { title: 'The Last of Us', channel: 'HBO', offset: '-05:00', airWeekday: 'Sun', airTime: '21:00',
      episodeCounts: [9, 7], watched: 9, premiere: '2023-01-15', leadMinutes: 15, note: '' },
    { title: 'Shogun', channel: 'FX', offset: '-05:00', airWeekday: 'Tue', airTime: '22:00',
      episodeCounts: [10], watched: 10, premiere: '2024-02-27', status: 'completed', note: 'limited series' },
    { title: 'Andor', channel: 'Disney+', offset: '-05:00', airWeekday: 'Wed', airTime: '00:00',
      episodeCounts: [12, 12], watched: 12, premiere: '2022-09-21', leadMinutes: 60, note: '' },
  ];
  for (const s of samples) store.add(s, nowEpochMin(flags));
  save(store, flags);
  console.log(`seeded ${samples.length} shows into ${dbPath(flags)}`);
}

function usage() {
  console.log(`TV Show Tracker — commands:
  seed                                  write a small sample library
  add --title T [--channel C --tz -05:00 --day Fri --time 21:00 --seasons "9 10"
       --watched N --premiere YYYY-MM-DD --lead 30 --status watching --note "..."]
  list [--status watching]              the library with progress + next airing
  show <id>                             one show in detail
  watched <id> <SxxEyy>                 mark watched up to an episode
  next <id>                             advance one episode
  upcoming [--days 7] [--now "UTC"]     airings in the next N days
  reminders [--now "UTC"] [--send]      reminders due now (--send fires + persists)
  edit <id> [--time 22:00 ...]          change fields
  rm <id>                               delete a show
  export <file.csv> / import <file.csv> CSV round-trip
Global: --file PATH (db, default tv.json), --now "YYYY-MM-DD HH:MM" (UTC).`);
}

/* ---- dispatch ------------------------------------------------------------ */
function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const cmd = positionals[0];
  if (!cmd || cmd === 'help' || flags.help) { usage(); return; }
  const store = load(flags);
  const id = () => {
    const n = parseInt(positionals[1], 10);
    if (!Number.isInteger(n)) { console.error('expected a numeric show id'); process.exit(1); }
    return n;
  };
  try {
    switch (cmd) {
      case 'seed': return cmdSeed(store, flags);
      case 'add': return cmdAdd(store, flags);
      case 'list': return cmdList(store, flags);
      case 'show': return cmdShow(store, flags, id());
      case 'watched': return cmdWatched(store, flags, id(), positionals[2]);
      case 'next': return cmdNext(store, flags, id());
      case 'upcoming': return cmdUpcoming(store, flags);
      case 'reminders': return cmdReminders(store, flags);
      case 'edit': return cmdEdit(store, flags, id());
      case 'rm': case 'delete': case 'remove': return cmdRm(store, flags, id());
      case 'export': return cmdExport(store, flags, positionals[1]);
      case 'import': return cmdImport(store, flags, positionals[1]);
      default: console.error('unknown command: ' + cmd); usage(); process.exit(1);
    }
  } catch (e) {
    console.error('error: ' + e.message);
    process.exit(1);
  }
}

main();
