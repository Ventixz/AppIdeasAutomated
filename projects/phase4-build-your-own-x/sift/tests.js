'use strict';
/*
 * tests.js — unit tests for Sift, the from-scratch probabilistic data
 * structures library.
 *
 * A probabilistic structure is only worth trusting because of the GUARANTEE it
 * never breaks, so every case below is anchored to an objective oracle, not to
 * Sift's own behaviour:
 *
 *   - the hashes are checked against MurmurHash3's PUBLISHED test vectors;
 *   - Bloom filters are checked to have ZERO false negatives and a measured
 *     false-positive rate that tracks the textbook (X/m)^k;
 *   - Count–Min counts are checked to NEVER fall below the exact truth, and to
 *     stay within the proven ε·N error bound;
 *   - HyperLogLog and MinHash estimates are checked against the EXACT answer
 *     computed with a plain Set, inside their stated error margins.
 *
 * Every input is deterministic, so these bounds hold on every run.
 *
 *   node tests.js
 */

const S = require('./sift-core.js');
const { BloomFilter, CountingBloomFilter, CountMinSketch, HyperLogLog, MinHash, murmur3, fnv1a, hash32, toBytes } = S;

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); console.log('  ✗ ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol, `${msg} (expected ${b} ± ${tol}, got ${a})`); }
function group(name) { console.log('• ' + name); }
const hexstr = (v) => '0x' + (v >>> 0).toString(16);

// ── 1. HASHING — against MurmurHash3's published test vectors ─────────────────
group('hashing — MurmurHash3 x86_32 against published vectors');
eq(hexstr(murmur3(toBytes(''), 0)), '0x0', 'murmur3("", 0) = 0');
eq(hexstr(murmur3(toBytes(''), 1)), '0x514e28b7', 'murmur3("", 1)');
eq(hexstr(murmur3(toBytes(''), 0xffffffff)), '0x81f16f39', 'murmur3("", 0xffffffff)');
eq(hexstr(murmur3(toBytes('test'), 0)), '0xba6bd213', 'murmur3("test", 0)');
eq(hexstr(murmur3(toBytes('aaaa'), 0x9747b28c)), '0x5a97808a', 'murmur3("aaaa", seed)');
eq(hexstr(murmur3(toBytes('The quick brown fox jumps over the lazy dog'), 0)), '0x2e4ff723', 'murmur3(fox, 0)');
ok(murmur3(toBytes('a'), 0) !== murmur3(toBytes('b'), 0), 'distinct inputs → distinct hashes (typically)');
eq(hash32('hello', 7), hash32('hello', 7), 'hash32 is deterministic for a fixed seed');
ok(hash32('hello', 7) !== hash32('hello', 8), 'the seed actually changes the hash');

group('hashing — FNV-1a and byte handling');
eq(fnv1a(toBytes(''), 0) >>> 0, 0x811c9dc5, 'fnv1a of empty = the FNV offset basis');
ok(fnv1a(toBytes('abc'), 0) !== fnv1a(toBytes('acb'), 0), 'fnv1a is order-sensitive');
// UTF-8: a multibyte character hashes the same whether typed or built from code points.
eq(murmur3(toBytes('héllo'), 3), murmur3(toBytes('h\u00e9llo'), 3), 'UTF-8 encoding is consistent');
// Typed values are distinguished from their string form.
ok(murmur3(toBytes(42), 0) !== murmur3(toBytes('42'), 0), 'number 42 and string "42" hash differently');

// ── 2. BLOOM FILTER — the no-false-negative guarantee ─────────────────────────
group('BloomFilter — sizing and the core guarantee');
{
  const b = new BloomFilter({ capacity: 1000, errorRate: 0.01 });
  // m = ceil(-n ln p / (ln2)^2), k = round((m/n) ln2) — hand-checkable optima.
  const m = Math.ceil(-(1000 * Math.log(0.01)) / (Math.LN2 * Math.LN2));
  const k = Math.round((m / 1000) * Math.LN2);
  eq(b.m, m, 'm is the textbook optimum for (n=1000, p=0.01)');
  eq(b.k, k, 'k is the textbook optimum for (n=1000, p=0.01)');
  eq(k, 7, 'which works out to 7 hashes at p=0.01');
}
{
  const b = new BloomFilter({ bits: 1000, hashes: 4 });
  eq(b.has('x'), false, 'an empty filter reports nothing present');
  b.add('x');
  eq(b.has('x'), true, 'an added item is present');
  eq(b.has('y'), false, 'an unrelated item is (here) absent');
  b.add('x');
  eq(b.added, 1, 'adding the same item twice counts as one');
}

group('BloomFilter — ZERO false negatives over 5000 items');
{
  const b = new BloomFilter({ capacity: 5000, errorRate: 0.01 });
  for (let i = 0; i < 5000; i++) b.add('member-' + i);
  let falseNeg = 0;
  for (let i = 0; i < 5000; i++) if (!b.has('member-' + i)) falseNeg++;
  eq(falseNeg, 0, 'every one of 5000 inserted items reports present (guaranteed)');
}

group('BloomFilter — measured false-positive rate tracks the theory');
{
  const b = new BloomFilter({ capacity: 5000, errorRate: 0.01 });
  for (let i = 0; i < 5000; i++) b.add('member-' + i);
  const trials = 50000;
  let fp = 0;
  for (let i = 0; i < trials; i++) if (b.has('stranger-' + i)) fp++;
  const measured = fp / trials;
  const theory = b.currentFalsePositiveRate(); // (X/m)^k at the real fill
  ok(measured <= 0.02, `measured FP ${measured.toFixed(4)} stays near the 1% target`);
  near(measured, theory, 0.01, `measured FP ${measured.toFixed(4)} matches theory ${theory.toFixed(4)}`);
}

group('BloomFilter — cardinality estimate and union');
{
  const b = new BloomFilter({ capacity: 5000, errorRate: 0.01 });
  for (let i = 0; i < 3000; i++) b.add('e' + i);
  const est = b.estimateCount();
  near(est, 3000, 150, `fill-ratio count estimate ${est.toFixed(0)} ≈ 3000 (±5%)`);

  const a = new BloomFilter({ bits: 2000, hashes: 5 });
  const c = new BloomFilter({ bits: 2000, hashes: 5 });
  a.add('alpha'); a.add('shared');
  c.add('gamma'); c.add('shared');
  a.union(c);
  ok(a.has('alpha') && a.has('gamma') && a.has('shared'), 'union reports every member of either filter');
  let threw = false;
  try { a.union(new BloomFilter({ bits: 999, hashes: 5 })); } catch { threw = true; }
  ok(threw, 'union of mismatched geometry is rejected');
}

// ── 3. COUNTING BLOOM FILTER — membership with delete ─────────────────────────
group('CountingBloomFilter — add, has, delete');
{
  const cb = new CountingBloomFilter({ capacity: 1000, errorRate: 0.01 });
  cb.add('apple'); cb.add('banana'); cb.add('apple');
  ok(cb.has('apple') && cb.has('banana'), 'added items are present');
  eq(cb.has('cherry'), false, 'an unadded item is absent');
  eq(cb.delete('apple'), true, 'deleting a present item succeeds');
  ok(cb.has('apple'), 'apple added twice, deleted once → still present');
  eq(cb.delete('apple'), true, 'deleting the second copy succeeds');
  eq(cb.has('apple'), false, 'after both deletes apple is gone (no residue)');
  eq(cb.delete('cherry'), false, 'deleting an absent item is a no-op returning false');
  ok(cb.has('banana'), 'unrelated members are untouched by deletes');
}

// ── 4. COUNT–MIN SKETCH — never underestimates ────────────────────────────────
group('CountMinSketch — sizing and the never-underestimate guarantee');
{
  const cm = new CountMinSketch({ epsilon: 0.001, delta: 0.001 });
  eq(cm.w, Math.ceil(Math.E / 0.001), 'width w = ceil(e/ε)');
  eq(cm.d, Math.ceil(Math.log(1 / 0.001)), 'depth d = ceil(ln 1/δ)');
}
{
  const cm = new CountMinSketch({ epsilon: 0.001, delta: 0.001 });
  const truth = new Map();
  // A skewed stream: some keys very frequent, most rare.
  for (let i = 0; i < 50000; i++) {
    const key = 'k' + (i % 800);
    cm.add(key);
    truth.set(key, (truth.get(key) || 0) + 1);
  }
  cm.add('heavy', 10000); truth.set('heavy', (truth.get('heavy') || 0) + 10000);

  let underCount = 0, maxOver = 0;
  for (const [key, trueCount] of truth) {
    const est = cm.count(key);
    if (est < trueCount) underCount++;
    maxOver = Math.max(maxOver, est - trueCount);
  }
  eq(underCount, 0, 'no estimate ever falls below the exact count (hard guarantee)');
  const bound = cm.errorBound(); // ε·N ≈ (e/w)·total
  ok(maxOver <= bound, `worst overestimate ${maxOver} is within the proven bound ${bound.toFixed(1)}`);
  eq(cm.count('never-seen'), 0, 'an item never added estimates 0');
  eq(cm.total, 50000 + 10000, 'total weight is tracked exactly');
}
{
  // Weighted adds accumulate; the heavy hitter is found exactly here.
  const cm = new CountMinSketch({ width: 2000, depth: 5 });
  cm.add('x', 7); cm.add('x', 3);
  ok(cm.count('x') >= 10, 'weighted adds accumulate (≥ true 10)');
}

// ── 5. HYPERLOGLOG — distinct count in fixed memory ───────────────────────────
group('HyperLogLog — precision, estimate accuracy and merge');
{
  let threw = false; try { new HyperLogLog({ precision: 3 }); } catch { threw = true; }
  ok(threw, 'precision below 4 is rejected');
  const h = new HyperLogLog({ precision: 14 });
  eq(h.m, 16384, 'precision 14 → 2^14 = 16384 registers');
  near(h.relativeError(), 0.0081, 0.0005, 'standard error ≈ 1.04/√m ≈ 0.81% at p=14');
  eq(h.count(), 0, 'an empty HLL estimates 0 distinct items');
}
{
  const h = new HyperLogLog({ precision: 14 });
  const N = 100000;
  for (let i = 0; i < N; i++) h.add('user#' + i);
  const est = h.count();
  const relErr = Math.abs(est - N) / N;
  ok(relErr < 0.03, `100k distinct → estimate ${est} within 3% (got ${(relErr * 100).toFixed(2)}%)`);

  // Duplicates must not change the estimate — it counts DISTINCT items.
  const before = h.count();
  for (let i = 0; i < 30000; i++) h.add('user#' + (i % 1000));
  eq(h.count(), before, 're-adding existing items leaves the distinct-count estimate unchanged');
}
{
  // Small cardinalities lean on linear counting and should be very close.
  const h = new HyperLogLog({ precision: 14 });
  for (let i = 0; i < 500; i++) h.add('s' + i);
  near(h.count(), 500, 25, 'small cardinality (500) is estimated within ±5% via linear counting');
}
{
  // Merge = union. A and B overlap in the middle; the merge sees |A ∪ B|.
  const a = new HyperLogLog({ precision: 14 });
  const b = new HyperLogLog({ precision: 14 });
  for (let i = 0; i < 60000; i++) a.add('v' + i);
  for (let i = 40000; i < 100000; i++) b.add('v' + i);
  a.merge(b); // union is v0..v99999 → 100000 distinct
  const relErr = Math.abs(a.count() - 100000) / 100000;
  ok(relErr < 0.03, `merged HLL estimates the union size (100k) within 3% (got ${(relErr * 100).toFixed(2)}%)`);
  let threw = false;
  try { a.merge(new HyperLogLog({ precision: 12 })); } catch { threw = true; }
  ok(threw, 'merging different precisions is rejected');
}

// ── 6. MINHASH — Jaccard similarity against the exact answer ──────────────────
group('MinHash — estimates Jaccard similarity');
{
  const k = 256;
  const A = new Set(), B = new Set();
  for (let i = 0; i < 1000; i++) A.add('x' + i);
  for (let i = 500; i < 1500; i++) B.add('x' + i); // |∩|=500, |∪|=1500 → J=1/3
  const ma = new MinHash({ hashes: k }).addAll(A);
  const mb = new MinHash({ hashes: k }).addAll(B);
  const exact = MinHash.jaccardExact(A, B);
  near(exact, 1 / 3, 1e-9, 'the exact Jaccard is 1/3 by construction');
  const est = ma.similarity(mb);
  near(est, exact, 0.08, `MinHash estimate ${est.toFixed(3)} ≈ exact ${exact.toFixed(3)} (within ~1/√k)`);
}
{
  // Identical sets → similarity 1; disjoint sets → similarity 0.
  const same1 = new MinHash({ hashes: 64 }).addAll(['a', 'b', 'c', 'd']);
  const same2 = new MinHash({ hashes: 64 }).addAll(['d', 'c', 'b', 'a']);
  eq(same1.similarity(same2), 1, 'identical sets estimate similarity exactly 1');
  const l = new MinHash({ hashes: 256 }).addAll(['p', 'q', 'r']);
  const r = new MinHash({ hashes: 256 }).addAll(['x', 'y', 'z']);
  near(l.similarity(r), 0, 0.03, 'disjoint sets estimate similarity ≈ 0');
}

// ── summary ───────────────────────────────────────────────────────────────────
console.log(`\n${failed === 0 ? '✓ all' : '✗'} ${passed} passed, ${failed} failed`);
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
