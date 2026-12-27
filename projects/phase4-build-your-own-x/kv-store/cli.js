#!/usr/bin/env node
'use strict';
/*
 * cli.js — a thin command-line bridge from real files to the Cask engine.
 *
 * The whole store is one append-only file (the snapshot container). Each command
 * loads it, performs the operation, rebuilds the index by scanning (crash-safe),
 * and writes the file back. This is exactly how Bitcask works: the data file is
 * the source of truth, the index lives only in memory.
 *
 *   node cli.js --demo                 # end-to-end tour of the engine
 *   node cli.js init                   # create an empty store (cask.db)
 *   node cli.js put <key> <value>      # write / overwrite a value
 *   node cli.js get <key>              # read a value (exit 1 if absent)
 *   node cli.js del <key>              # delete a key (tombstone)
 *   node cli.js has <key>              # exit 0 if present, 1 if not
 *   node cli.js keys                   # list live keys
 *   node cli.js scan                   # every record in the log (live/dead)
 *   node cli.js stats                  # key count, bytes, dead space, load factor
 *   node cli.js compact                # merge: reclaim dead space
 *
 *   --file <path>   use a different store file (default ./cask.db)
 */

const fs = require('fs');
const path = require('path');
const { Store } = require('./cask-core.js');

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file') out.file = argv[++i];
    else if (a === '--demo') out.demo = true;
    else if (a === '--json') out.json = true;
    else out._.push(a);
  }
  return out;
}

function loadStore(file) {
  if (fs.existsSync(file)) {
    const bytes = new Uint8Array(fs.readFileSync(file));
    return Store.load(bytes, { strict: true });
  }
  return new Store();
}
function saveStore(file, store) {
  fs.writeFileSync(file, Buffer.from(store.snapshot()));
}

function demo() {
  const b = (s) => '\x1b[1m' + s + '\x1b[0m';
  console.log(b('Cask — a log-structured key-value store (Bitcask model)\n'));
  const s = new Store({ maxSegmentBytes: 128 });
  console.log('Writing a few keys (each is one append to the log):');
  for (const [k, v] of [['user:1', 'Ada'], ['user:2', 'Linus'], ['lang', 'js']]) {
    s.put(k, v); console.log(`  put ${k} = ${v}`);
  }
  console.log('\nOverwrite and delete (old records become dead, not erased):');
  s.put('lang', 'rust'); console.log('  put lang = rust   (supersedes "js")');
  s.delete('user:2'); console.log('  del user:2        (writes a tombstone)');

  console.log('\nReads go through the in-memory index — newest write wins:');
  for (const k of ['user:1', 'user:2', 'lang']) console.log(`  get ${k} -> ${JSON.stringify(s.get(k))}`);

  console.log('\nThe raw log (dead = superseded or tombstoned):');
  for (const r of s.scan())
    console.log(`  seg${r.segId}@${String(r.offset).padStart(3)}  ${r.tombstone ? '␡ tombstone' : (r.live ? '● live' : '· dead ')}  ${r.key}${r.value != null ? ' = ' + r.value : ''}`);

  const before = s.stats();
  console.log(`\nStats before compaction: ${before.keys} keys, ${before.totalBytes} bytes, ` +
    `${before.deadBytes} dead (${Math.round((1 - before.loadFactor) * 100)}% wasted).`);

  const m = s.compact();
  const after = s.stats();
  console.log(`Compaction reclaimed ${m.reclaimed} bytes → ${after.totalBytes} bytes, ${after.deadBytes} dead.`);

  console.log('\nRecovering from the log alone (snapshot → reload, index discarded):');
  const r = Store.load(s.snapshot());
  console.log(`  rebuilt index: ${r.keys().sort().join(', ')}  (lang=${r.get('lang')}, user:2=${JSON.stringify(r.get('user:2'))})`);
  console.log('\n' + b('Every value recovered from the durable log — no index was persisted.'));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.demo) return demo();

  const cmd = args._[0];
  const file = path.resolve(args.file || 'cask.db');

  if (!cmd) {
    console.log('usage: node cli.js <init|put|get|del|has|keys|scan|stats|compact> [...]  (--demo for a tour)');
    process.exit(2);
  }

  switch (cmd) {
    case 'init': {
      saveStore(file, new Store());
      console.log('initialized empty store at ' + file);
      break;
    }
    case 'put': {
      const [, key, ...rest] = args._;
      if (key === undefined || rest.length === 0) { console.error('usage: put <key> <value>'); process.exit(2); }
      const s = loadStore(file); s.put(key, rest.join(' ')); saveStore(file, s);
      console.log(`put ${key}`);
      break;
    }
    case 'get': {
      const key = args._[1];
      const s = loadStore(file); const v = s.get(key);
      if (v === undefined) { console.error('(not found)'); process.exit(1); }
      process.stdout.write(v + '\n');
      break;
    }
    case 'has': {
      const key = args._[1];
      const s = loadStore(file); process.exit(s.has(key) ? 0 : 1);
      break;
    }
    case 'del': {
      const key = args._[1];
      const s = loadStore(file); const existed = s.delete(key); saveStore(file, s);
      console.log(existed ? `deleted ${key}` : `(${key} not found)`);
      if (!existed) process.exit(1);
      break;
    }
    case 'keys': {
      const s = loadStore(file); for (const k of s.keys()) console.log(k);
      break;
    }
    case 'scan': {
      const s = loadStore(file);
      for (const r of s.scan())
        console.log(`seg${r.segId}@${String(r.offset).padStart(4)}  ${r.crcOk ? 'ok ' : 'BAD'}  ` +
          `${r.tombstone ? 'tombstone' : (r.live ? 'live' : 'dead')}  ${r.key}${r.value != null ? ' = ' + r.value : ''}`);
      break;
    }
    case 'stats': {
      const s = loadStore(file);
      const st = s.stats();
      if (args.json) console.log(JSON.stringify(st, null, 2));
      else console.log(`keys=${st.keys} writes=${st.writes} segments=${st.segments} ` +
        `total=${st.totalBytes}B live=${st.liveBytes}B dead=${st.deadBytes}B load=${(st.loadFactor * 100).toFixed(1)}%`);
      break;
    }
    case 'compact': {
      const s = loadStore(file); const m = s.compact(); saveStore(file, s);
      console.log(`compacted: ${m.before}B → ${m.after}B (reclaimed ${m.reclaimed}B), ${m.keys} live keys`);
      break;
    }
    default:
      console.error('unknown command: ' + cmd);
      process.exit(2);
  }
}

main();
