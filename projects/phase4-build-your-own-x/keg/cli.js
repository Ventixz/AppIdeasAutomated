#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless command-line front-end for Keg, the log-structured
 * key→value store.
 *
 * Keg's whole persistence model is "the log IS the database", so this CLI keeps
 * a single file — `keg.log` in the current directory — holding the raw record
 * bytes. Every command rebuilds the in-memory keydir with Keg.recover(), which
 * means each invocation genuinely exercises crash recovery from disk. Writes
 * append; the file only grows until you `compact`.
 *
 *   node cli.js init                 create an empty keg.log in the cwd
 *   node cli.js put <key> <value>    append a key→value record
 *   node cli.js get <key>            print the current value of a key
 *   node cli.js del <key>            append a tombstone (delete)
 *   node cli.js keys                 list all live keys (sorted)
 *   node cli.js dump                 show every record in the log (live/dead)
 *   node cli.js stats                log size, live keys, dead bytes, amplification
 *   node cli.js compact              garbage-collect dead records in place
 *   node cli.js demo                 a self-contained guided walkthrough
 *
 *   --file <path>    use a different log file (default: ./keg.log)
 */

const fs = require('fs');
const path = require('path');
const { Keg } = require('./keg-core.js');

function parseArgs(argv) {
  const args = [];
  let file = 'keg.log';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file') { file = argv[++i]; continue; }
    args.push(argv[i]);
  }
  return { cmd: args[0], rest: args.slice(1), file };
}

function load(file) {
  if (!fs.existsSync(file)) return new Keg();
  return Keg.recover(fs.readFileSync(file));
}
function save(file, db) { fs.writeFileSync(file, Buffer.from(db.logBytes())); }

function human(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

function main() {
  const { cmd, rest, file } = parseArgs(process.argv.slice(2));

  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(require('fs').readFileSync(__filename, 'utf8').split('\n').slice(2, 25).map((l) => l.replace(/^ \*? ?/, '')).join('\n'));
    return;
  }

  if (cmd === 'demo') return demo();

  if (cmd === 'init') {
    save(file, new Keg());
    console.log(`initialised empty log at ${path.resolve(file)}`);
    return;
  }

  const db = load(file);

  switch (cmd) {
    case 'put': {
      const [key, ...vp] = rest;
      if (key === undefined || vp.length === 0) { console.error('usage: put <key> <value>'); process.exit(2); }
      db.put(key, vp.join(' '));
      save(file, db);
      console.log(`put ${JSON.stringify(key)} → ${JSON.stringify(vp.join(' '))}`);
      break;
    }
    case 'get': {
      const v = db.get(rest[0]);
      if (v === undefined) { console.error(`(no key ${JSON.stringify(rest[0])})`); process.exit(1); }
      console.log(v);
      break;
    }
    case 'del': {
      const okd = db.delete(rest[0]);
      save(file, db);
      console.log(okd ? `deleted ${JSON.stringify(rest[0])}` : `(no key ${JSON.stringify(rest[0])})`);
      break;
    }
    case 'keys': {
      const ks = db.keys();
      console.log(ks.length ? ks.join('\n') : '(empty)');
      break;
    }
    case 'dump': {
      const recs = db.scan();
      if (!recs.length) { console.log('(empty log)'); break; }
      for (const r of recs) {
        const mark = r.tombstone ? '✗ DEL ' : (r.live ? '● LIVE' : '· dead');
        const body = r.tombstone ? '' : ` = ${JSON.stringify(r.value)}`;
        console.log(`${mark}  @${String(r.recPos).padStart(5)}  t${String(r.tstamp).padStart(3)}  ${JSON.stringify(r.key)}${body}`);
      }
      break;
    }
    case 'stats': {
      const s = db.stats();
      console.log(`log file      ${path.resolve(file)}`);
      console.log(`live keys     ${s.liveKeys}`);
      console.log(`records       ${s.records}  (incl. superseded + tombstones)`);
      console.log(`log size      ${human(s.logBytes)}`);
      console.log(`dead bytes    ${human(s.deadBytes)}`);
      console.log(`write amplif. ${s.amplification}×  (log size ÷ live bytes)`);
      break;
    }
    case 'compact': {
      const before = db.stats().logBytes;
      const reclaimed = db.compact();
      save(file, db);
      console.log(`compacted: ${human(before)} → ${human(db.stats().logBytes)} (reclaimed ${human(reclaimed)})`);
      break;
    }
    default:
      console.error(`unknown command: ${cmd} (try "help")`);
      process.exit(2);
  }
}

// A self-contained walkthrough — no files touched, prints each step.
function demo() {
  const db = new Keg();
  const show = (label) => console.log(`  log=${String(db.stats().logBytes).padStart(4)}B  dead=${String(db.stats().deadBytes).padStart(4)}B  keys=${JSON.stringify(db.keys())}   ${label}`);
  console.log('Keg — a log-structured key→value store (Bitcask model)\n');
  console.log('1) Append three writes. Every put is a pure append; reads are one index hop.');
  db.put('lang', 'JavaScript'); db.put('year', '1995'); db.put('author', 'Brendan Eich');
  show('after 3 puts');
  console.log(`   get("author") → ${JSON.stringify(db.get('author'))}\n`);

  console.log('2) Overwrite a key. The old record stays in the log as garbage (dead bytes grow).');
  db.put('year', '1996'); db.put('year', '1997');
  show('after 2 overwrites of "year"');
  console.log(`   get("year") → ${JSON.stringify(db.get('year'))}   (last write wins)\n`);

  console.log('3) Delete a key. A tombstone is appended; the key vanishes from the keydir.');
  db.delete('lang');
  show('after delete("lang")');
  console.log(`   get("lang") → ${db.get('lang')}\n`);

  console.log('4) Crash & recover: rebuild the keydir purely from the raw log bytes.');
  const re = Keg.recover(db.logBytes());
  console.log(`   recovered keys = ${JSON.stringify(re.keys())}`);
  console.log(`   recovered get("year") = ${JSON.stringify(re.get('year'))}, get("lang") = ${re.get('lang')}`);
  console.log(`   ✓ recovery matches live state: ${JSON.stringify(re.keys()) === JSON.stringify(db.keys())}\n`);

  console.log('5) Compact: rewrite the log with only live records (tombstones + garbage gone).');
  const before = db.stats().logBytes;
  const reclaimed = db.compact();
  console.log(`   ${before}B → ${db.stats().logBytes}B  (reclaimed ${reclaimed}B, dead now ${db.stats().deadBytes}B)`);
  console.log(`   values preserved: year=${JSON.stringify(db.get('year'))}, author=${JSON.stringify(db.get('author'))}`);
}

main();
