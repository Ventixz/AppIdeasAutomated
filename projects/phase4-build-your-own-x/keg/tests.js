'use strict';
/*
 * tests.js — unit tests for Keg, the from-scratch log-structured KV store.
 *
 * A storage engine has two clean oracles:
 *   1. CRC-32/ISO-HDLC has published test vectors (crc32("") === 0,
 *      crc32("123456789") === 0xCBF43926) — so the integrity layer is checked
 *      against the same constant the zlib/PNG/Ethernet world uses.
 *   2. A key→value store IS a Map. We run thousands of random put/delete ops
 *      against a plain JS Map "model" and assert Keg matches after every op,
 *      after a full recover() from the raw bytes, and after compact(). That is
 *      a model-based property test: any divergence from a Map is a bug.
 *
 *   node tests.js
 */

const K = require('./keg-core.js');
const { Keg, crc32, encodeRecord, decodeRecord, utf8, fromUtf8, HEADER } = K;

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); console.log('  ✗ ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
function group(name) { console.log('• ' + name); }

// ── CRC-32/ISO-HDLC against published vectors ────────────────────────────────
group('CRC-32/ISO-HDLC (published vectors)');
eq(crc32(utf8('')), 0x00000000, 'crc32("") === 0');
eq(crc32(utf8('123456789')) >>> 0, 0xcbf43926, 'crc32("123456789") === 0xCBF43926 (the check value)');
eq(crc32(utf8('a')) >>> 0, 0xe8b7be43, 'crc32("a") === 0xE8B7BE43');
eq(crc32(utf8('The quick brown fox jumps over the lazy dog')) >>> 0, 0x414fa339,
   'crc32("The quick brown fox…") === 0x414FA339');
// Determinism: same input → same checksum.
ok(crc32(utf8('hello world')) === crc32(utf8('hello world')), 'crc32 is deterministic');

// ── Record framing round-trips, and the CRC actually guards the bytes ────────
group('record framing');
{
  const rec = encodeRecord('name', 'Ada Lovelace', { tstamp: 7 });
  const d = decodeRecord(rec, 0);
  ok(d !== null, 'a well-formed record decodes');
  eq(d.key, 'name', 'key round-trips');
  eq(fromUtf8(rec, d.valPos, d.valPos + d.valLen), 'Ada Lovelace', 'value round-trips');
  eq(d.tstamp, 7, 'timestamp round-trips');
  eq(d.tombstone, false, 'a value record is not a tombstone');
  eq(d.recLen, HEADER + utf8('name').length + utf8('Ada Lovelace').length, 'record length is header + key + value');

  // Flip one byte of the value → CRC must reject it (torn/corrupt write).
  const bad = Uint8Array.from(rec); bad[HEADER + 4] ^= 0xff;
  ok(decodeRecord(bad, 0) === null, 'a single flipped value byte fails the CRC');

  // Truncate the tail → decode returns null (not a throw).
  const trunc = rec.subarray(0, rec.length - 1);
  ok(decodeRecord(trunc, 0) === null, 'a truncated record fails to decode');

  const tomb = encodeRecord('name', '', { tstamp: 8, tombstone: true });
  const dt = decodeRecord(tomb, 0);
  ok(dt.tombstone === true && dt.valLen === 0, 'a tombstone decodes with the delete flag and no value');
}

// Multibyte UTF-8 keys and values survive the byte framing.
group('unicode + binary-ish payloads');
{
  const db = new Keg();
  db.put('café', '→ naïve 🚀 日本語');
  eq(db.get('café'), '→ naïve 🚀 日本語', 'multibyte key and value round-trip through the log');
  db.put('', 'empty-key');
  eq(db.get(''), 'empty-key', 'the empty string is a valid key');
  db.put('k', '');
  eq(db.get('k'), '', 'the empty string is a valid value (distinct from "missing")');
  ok(db.has('k') && db.get('missing') === undefined, 'empty value is present; a truly absent key is undefined');
}

// ── Core semantics ───────────────────────────────────────────────────────────
group('core semantics (put / get / last-write-wins / delete)');
{
  const db = new Keg();
  eq(db.get('x'), undefined, 'missing key reads undefined');
  db.put('x', '1'); db.put('y', '2');
  eq(db.get('x'), '1', 'get after put');
  eq(db.get('y'), '2', 'second key is independent');
  db.put('x', '3');
  eq(db.get('x'), '3', 'last write wins (overwrite)');
  eq(db.size(), 2, 'overwrite does not add a new live key');
  ok(db.delete('x') === true, 'delete of a present key returns true');
  eq(db.get('x'), undefined, 'deleted key reads undefined');
  ok(db.delete('x') === false, 'delete of an absent key returns false');
  ok(JSON.stringify(db.keys()) === JSON.stringify(['y']), 'keys() lists only live keys, sorted');
  // A key can be resurrected after deletion.
  db.put('x', 'reborn');
  eq(db.get('x'), 'reborn', 'a deleted key can be written again');
}

// ── Append-only: an overwrite grows the log and leaves the old record behind ─
group('append-only log + dead-byte accounting');
{
  const db = new Keg();
  db.put('k', 'v1');
  const afterOne = db.stats().logBytes;
  db.put('k', 'v2');
  ok(db.stats().logBytes > afterOne, 'overwrite appends (log only grows)');
  ok(db.stats().deadBytes > 0, 'the superseded record is counted as dead');
  eq(db.stats().records, 2, 'the log physically holds both records');
  eq(db.stats().liveKeys, 1, '…but only one key is live');
  const liveCount = db.scan().filter((r) => r.live).length;
  eq(liveCount, 1, 'exactly one scanned record is marked live');
}

// ── Crash recovery: rebuild purely from the log bytes ────────────────────────
group('crash recovery (recover from raw bytes)');
{
  const db = new Keg();
  db.put('a', '1'); db.put('b', '2'); db.put('a', '3'); db.delete('b'); db.put('c', '9');
  const bytes = db.logBytes();
  const re = Keg.recover(bytes);
  eq(re.get('a'), '3', 'recovered store replays last-write-wins');
  eq(re.get('b'), undefined, 'recovered store honours tombstones');
  eq(re.get('c'), '9', 'recovered store has the final key');
  ok(JSON.stringify(re.keys()) === JSON.stringify(db.keys()), 'recovered keydir equals the original');
  // A torn tail (half-written final record) is dropped; earlier data survives.
  const torn = bytes.subarray(0, bytes.length - 3);
  const re2 = Keg.recover(torn);
  eq(re2.get('a'), '3', 'a torn final write is discarded but prior writes survive');
  ok(re2.writes < db.writes, 'recovery stopped before the torn record');
  // A further write after recovery keeps timestamps monotonic.
  re.put('d', 'after');
  ok(re.scan().every((r, i, arr) => i === 0 || r.tstamp >= arr[i - 1].tstamp), 'timestamps stay monotonic after recovery');
}

// ── Compaction preserves every live get and reclaims garbage ─────────────────
group('compaction / merge');
{
  const db = new Keg();
  for (let i = 0; i < 50; i++) db.put('key' + (i % 5), 'val' + i);  // heavy overwrite
  db.delete('key3');
  const before = { keys: db.keys(), reads: db.keys().map((k) => db.get(k)), bytes: db.stats().logBytes };
  ok(db.stats().deadBytes > 0, 'there is garbage to reclaim before compaction');
  const reclaimed = db.compact();
  ok(reclaimed > 0, 'compaction reports reclaimed bytes');
  ok(db.stats().logBytes < before.bytes, 'the compacted log is smaller');
  eq(db.stats().deadBytes, 0, 'no dead bytes remain after compaction');
  eq(db.stats().records, db.size(), 'the compacted log holds exactly one record per live key');
  ok(JSON.stringify(db.keys()) === JSON.stringify(before.keys), 'the live key set is unchanged by compaction');
  ok(JSON.stringify(db.keys().map((k) => db.get(k))) === JSON.stringify(before.reads), 'every live value is identical after compaction');
  // And the compacted log itself recovers correctly.
  const re = Keg.recover(db.logBytes());
  ok(JSON.stringify(re.keys().map((k) => re.get(k))) === JSON.stringify(before.reads), 'the compacted log recovers to the same state');
}

// ── Model-based property test: Keg must behave exactly like a Map ────────────
group('model-based randomised testing (Keg ≡ Map)');
{
  // A tiny deterministic PRNG so failures are reproducible.
  let seed = 0x1234abcd;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const KEYS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];

  const db = new Keg();
  const model = new Map();
  let divergences = 0, recovered = 0;

  const agree = () => {
    // Same live key set.
    const mk = [...model.keys()].sort();
    if (JSON.stringify(db.keys()) !== JSON.stringify(mk)) return false;
    // Same value for every key, and undefined for a never-used key.
    for (const k of KEYS) if (db.get(k) !== (model.has(k) ? model.get(k) : undefined)) return false;
    return true;
  };

  for (let step = 0; step < 4000; step++) {
    const k = pick(KEYS);
    if (rnd() < 0.72) {
      const v = 'v' + Math.floor(rnd() * 1000);
      db.put(k, v); model.set(k, v);
    } else {
      db.delete(k); model.delete(k);
    }
    if (!agree()) { divergences++; break; }

    // Every so often, exercise recover() and compact() and re-check agreement.
    if (step % 500 === 499) {
      const re = Keg.recover(db.logBytes());
      for (const kk of KEYS) if (re.get(kk) !== db.get(kk)) divergences++;
      db.compact();
      if (!agree()) divergences++;
      recovered++;
    }
  }
  eq(divergences, 0, 'Keg never diverged from the Map model across 4000 random ops');
  ok(recovered >= 7, `recover()+compact() were exercised mid-stream (${recovered}×)`);
  ok(agree(), 'final state agrees with the model');
}

// ── Summary ──────────────────────────────────────────────────────────────────
console.log(`\nkeg tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
process.exit(0);
