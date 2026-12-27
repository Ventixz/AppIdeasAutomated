'use strict';
/*
 * tests.js — Cask test suite.
 *
 * A key-value store has no single published oracle the way SHA-1 or JSON do, so
 * the suite leans on four anchors:
 *   1. CRC32 against published check values (the "123456789" vector = 0xCBF43926).
 *   2. A reference `Map` run in lock-step through a long randomized sequence of
 *      puts / overwrites / deletes — the store must agree with the model at every
 *      step (differential / model-based testing).
 *   3. Durability invariants: snapshot → load rebuilds the index purely from the
 *      log and recovers byte-identical values; a torn trailing write is dropped;
 *      a flipped byte is caught by CRC.
 *   4. Compaction invariants: every live value survives, dead space is reclaimed,
 *      and no tombstones remain.
 *
 *   node tests.js
 */

const {
  Store, CaskError, crc32, utf8, fromUtf8, encodeRecord, decodeRecordAt, HEADER,
} = require('./cask-core.js');

let passed = 0, failed = 0; const fails = [];
function ok(cond, msg) { if (cond) { passed++; } else { failed++; fails.push(msg); console.log('  ✗ ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg}  (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }
function group(name) { console.log('\n• ' + name); }
function throws(fn, msg) { let t = false; try { fn(); } catch { t = true; } ok(t, msg); }

// fixed clock so records are deterministic across a run
let T = 1_700_000_000_000;
const clock = () => ++T;
const newStore = (opts = {}) => new Store(Object.assign({ clock, maxSegmentBytes: 256 }, opts));

// ── 1. CRC32 against published check values ───────────────────────────────────
group('CRC32 (IEEE 802.3) against published vectors');
eq(crc32(utf8('123456789')), 0xcbf43926, 'the canonical "123456789" check value is 0xCBF43926');
eq(crc32(new Uint8Array(0)), 0x00000000, 'empty input → 0');
eq(crc32(utf8('a')), 0xe8b7be43, '"a" → 0xE8B7BE43');
eq(crc32(utf8('abc')), 0x352441c2, '"abc" → 0x352441C2');
// crc is order-sensitive and avalanches on a single-bit change
ok(crc32(utf8('abc')) !== crc32(utf8('acb')), 'order matters');
{
  const b = utf8('hello world'); const c1 = crc32(b); b[0] ^= 0x01; const c2 = crc32(b);
  ok(c1 !== c2, 'a one-bit flip changes the CRC');
}

// ── 2. record framing round-trips ─────────────────────────────────────────────
group('record framing encode/decode');
{
  const rec = encodeRecord({ key: 'name', value: 'Ada', tstamp: 123 });
  const d = decodeRecordAt(rec, 0);
  eq(d.key, 'name', 'key round-trips');
  eq(fromUtf8(rec.slice(d.valuePos, d.valuePos + d.valueSize)), 'Ada', 'value round-trips');
  eq(d.tstamp, 123, 'timestamp round-trips');
  eq(d.tombstone, false, 'not a tombstone');
  ok(d.crcOk, 'CRC verifies on a freshly-encoded record');
  eq(d.size, HEADER + 4 + 3, 'record size = header + keylen + vallen');
}
{
  const rec = encodeRecord({ key: 'k', value: null, tombstone: true, tstamp: 9 });
  const d = decodeRecordAt(rec, 0);
  ok(d.tombstone, 'tombstone flag decodes');
  eq(d.valueSize, 0, 'a tombstone carries no value');
}
{ // a flipped byte in the body fails CRC
  const rec = encodeRecord({ key: 'k', value: 'v', tstamp: 1 });
  rec[rec.length - 1] ^= 0xff;
  ok(!decodeRecordAt(rec, 0).crcOk, 'corrupting the value breaks the CRC check');
}
throws(() => decodeRecordAt(encodeRecord({ key: 'k', value: 'v', tstamp: 1 }).subarray(0, 5), 0),
  'decoding a truncated header throws');

// ── 3. basic get/put/has/delete semantics ─────────────────────────────────────
group('basic semantics');
{
  const s = newStore();
  eq(s.get('missing'), undefined, 'reading an absent key → undefined');
  eq(s.has('missing'), false, 'has() is false for absent');
  s.put('a', 'apple');
  eq(s.get('a'), 'apple', 'put then get');
  eq(s.has('a'), true, 'has() true after put');
  s.put('a', 'apricot');
  eq(s.get('a'), 'apricot', 'overwrite returns the newest value');
  eq(s.size, 1, 'overwrite does not grow the key count');
  eq(s.delete('a'), true, 'delete of an existing key returns true');
  eq(s.get('a'), undefined, 'deleted key reads back undefined');
  eq(s.has('a'), false, 'has() false after delete');
  eq(s.delete('a'), false, 'delete of an absent key returns false');
  eq(s.size, 0, 'size back to zero');
}
{
  const s = newStore();
  eq(s.get(''), undefined, 'empty-string key never exists');
  throws(() => s.put('', 'x'), 'putting an empty key throws');
  throws(() => s.put('k', 123), 'putting a non-string / non-bytes value throws');
  s.put('empty', '');
  eq(s.get('empty'), '', 'an empty-string value is distinct from absence');
  eq(s.has('empty'), true, 'and the key exists');
}

// ── 4. binary-safe values + utf-8 keys ────────────────────────────────────────
group('binary + unicode');
{
  const s = newStore();
  const bin = Uint8Array.from([0, 1, 2, 255, 128, 0, 10]);
  s.put('blob', bin);
  const out = s.getBytes('blob');
  eq(out.length, bin.length, 'binary value length preserved');
  ok(bin.every((b, i) => b === out[i]), 'binary value bytes preserved exactly (incl. NULs)');
  for (const k of ['café', '日本語', '👍🏽', 'a/b/c']) {
    s.put(k, 'v:' + k);
    eq(s.get(k), 'v:' + k, `unicode key round-trips: ${JSON.stringify(k)}`);
  }
}

// ── 5. differential model test (the main oracle) ─────────────────────────────
group('differential model test vs a reference Map (2000 ops)');
{
  // deterministic PRNG so failures reproduce
  let seed = 0x2f6e2b1;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const keys = Array.from({ length: 40 }, (_, i) => 'k' + i);

  const s = newStore({ maxSegmentBytes: 128 }); // tiny segments → lots of rolling
  const model = new Map();
  let agree = true;
  for (let i = 0; i < 2000 && agree; i++) {
    const k = pick(keys);
    const r = rnd();
    if (r < 0.6) { const v = 'v' + i + '_' + Math.floor(rnd() * 1000); s.put(k, v); model.set(k, v); }
    else if (r < 0.8) { s.delete(k); model.delete(k); }
    else { if (s.get(k) !== (model.has(k) ? model.get(k) : undefined)) agree = false; }
    if (s.size !== model.size) agree = false;
  }
  ok(agree, 'store agreed with the model at every step');
  // full sweep
  let sweepOk = s.size === model.size;
  for (const [k, v] of model) if (s.get(k) !== v) sweepOk = false;
  ok(sweepOk, 'final full sweep: every live key matches the model');

  // and it survives a snapshot/reload (crash recovery) unchanged
  const reloaded = Store.load(s.snapshot());
  let recoverOk = reloaded.size === model.size;
  for (const [k, v] of model) if (reloaded.get(k) !== v) recoverOk = false;
  ok(recoverOk, 'after snapshot→load the index is rebuilt and every value recovered');

  // compaction preserves the model too
  const before = s.totalBytes();
  const m = s.compact();
  ok(s.totalBytes() <= before, 'compaction never grows the log');
  let compactOk = s.size === model.size;
  for (const [k, v] of model) if (s.get(k) !== v) compactOk = false;
  ok(compactOk, 'after compaction every live value still matches the model');
  eq(m.keys, model.size, 'compaction reports the live key count');
}

// ── 6. crash recovery: index is rebuilt from the log, not persisted ───────────
group('crash recovery / durability');
{
  const s = newStore();
  s.put('one', '1'); s.put('two', '2'); s.put('one', 'ONE'); s.delete('two'); s.put('three', '3');
  const snap = s.snapshot();
  const r = Store.load(snap, { clock });
  eq(r.get('one'), 'ONE', 'newest write wins across recovery');
  eq(r.get('two'), undefined, 'a tombstoned key stays deleted after recovery');
  eq(r.get('three'), '3', 'surviving key recovered');
  eq(r.size, 2, 'recovered key count is correct');
  // the snapshot carries NO index — prove it by checking it is pure log bytes:
  // magic "CASK" then segments of framed records only.
  eq(String.fromCharCode(snap[0], snap[1], snap[2], snap[3]), 'CASK', 'snapshot begins with the CASK magic');
}
{ // reopen-and-continue: writes after recovery keep working and keep newest-wins
  const s = newStore();
  s.put('x', 'first');
  const r = Store.load(s.snapshot(), { clock });
  r.put('x', 'second'); r.put('y', 'new');
  eq(r.get('x'), 'second', 'a write after recovery overrides the recovered value');
  eq(r.get('y'), 'new', 'a brand-new key after recovery works');
  const r2 = Store.load(r.snapshot(), { clock });
  eq(r2.get('x'), 'second', 'and that survives a second recovery');
  eq(r2.get('y'), 'new', 'as does the new key');
}

// ── 7. torn trailing write (crash mid-append) ─────────────────────────────────
group('torn trailing write is dropped cleanly');
{
  const s = newStore();
  s.put('safe', 'kept'); s.put('safe2', 'kept2');
  const snap = s.snapshot();
  // Chop the last 3 bytes — as if a crash interrupted the final flush.
  const torn = snap.subarray(0, snap.length - 3);
  const r = Store.load(torn, { strict: true });
  // The two complete records before the active-segment tail survive; the torn
  // record at the end is ignored rather than throwing.
  ok(r.get('safe') === 'kept', 'records before the torn tail are recovered');
  ok(r.size >= 1, 'recovery does not throw on a torn tail');
}

// ── 8. CRC corruption is detected on recovery (strict mode) ───────────────────
group('CRC corruption detection');
{
  const s = newStore();
  s.put('a', 'aaaa'); s.put('b', 'bbbb'); s.put('c', 'cccc');
  const snap = s.snapshot();
  // Flip a byte inside the first record's VALUE (not its length fields), so the
  // record still decodes with valid sizes but fails its CRC.
  // container header 9 + segment header 8 = 17 = record start;
  // record header 21 + key "a" (1) = 22 → first value byte at 17+22 = 39.
  snap[39] ^= 0xff;
  throws(() => Store.load(snap, { strict: true }), 'a mid-log CRC mismatch throws in strict mode');
  // non-strict mode skips the bad record instead of throwing
  let threw = false; try { Store.load(snap, { strict: false }); } catch { threw = true; }
  ok(!threw, 'non-strict recovery skips the corrupt record instead of throwing');
}

// ── 9. compaction reclaims space and removes tombstones ───────────────────────
group('compaction (merge)');
{
  const s = newStore({ maxSegmentBytes: 1024 });
  for (let i = 0; i < 50; i++) s.put('key', 'value-number-' + i); // 50 overwrites of one key
  s.put('other', 'x');
  s.delete('other'); // a tombstone
  const before = s.stats();
  ok(before.deadBytes > 0, 'before compaction there is dead space (stale versions + tombstone)');
  const m = s.compact();
  const after = s.stats();
  eq(s.get('key'), 'value-number-49', 'the single live value survives compaction');
  eq(s.size, 1, 'only one live key remains');
  eq(after.deadBytes, 0, 'after compaction there is no dead space');
  ok(m.reclaimed > 0, 'compaction reports reclaimed bytes');
  ok(after.totalBytes < before.totalBytes, 'the log shrank');
  // no tombstone records remain in the log
  ok(s.scan().every((r) => !r.tombstone), 'no tombstones left in the log after compaction');
}

// ── 10. segment rolling + stats ───────────────────────────────────────────────
group('segment rolling + accounting');
{
  const s = newStore({ maxSegmentBytes: 64 });
  for (let i = 0; i < 20; i++) s.put('k' + i, 'x'.repeat(10));
  ok(s.segmentCount > 1, 'enough writes roll over into multiple segments');
  const st = s.stats();
  eq(st.keys, 20, 'all keys counted');
  eq(st.totalBytes, s.totalBytes(), 'stats.totalBytes matches');
  ok(st.liveBytes <= st.totalBytes, 'live bytes never exceed total');
  // every key still readable across segment boundaries
  let allOk = true; for (let i = 0; i < 20; i++) if (s.get('k' + i) !== 'x'.repeat(10)) allOk = false;
  ok(allOk, 'every key is readable across segment boundaries');
}

// ── 11. iteration helpers ─────────────────────────────────────────────────────
group('iteration');
{
  const s = newStore();
  s.put('a', '1'); s.put('b', '2'); s.put('c', '3'); s.delete('b');
  eq(JSON.stringify(s.keys().sort()), JSON.stringify(['a', 'c']), 'keys() lists only live keys');
  const seen = {}; s.forEach((k, v) => { seen[k] = v; });
  eq(JSON.stringify(seen), JSON.stringify({ a: '1', c: '3' }), 'forEach visits live pairs');
  const ent = Object.fromEntries(s.entries());
  eq(ent.a, '1', 'entries() carries values'); eq(ent.b, undefined, 'entries() omits deleted keys');
}

// ── summary ────────────────────────────────────────────────────────────────
console.log(`\ncask tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
