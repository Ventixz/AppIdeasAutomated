#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless front-end for Sift, the probabilistic data structures
 * library. Each command exercises one structure end to end and reports the
 * estimate beside the EXACT answer, so you can see the accuracy/memory trade-off
 * directly.
 *
 *   node cli.js --demo                  a guided tour of all five structures
 *   node cli.js bloom   [n] [p]         Bloom filter: n items, target rate p
 *   node cli.js cms     [n] [keys]      Count–Min Sketch over a skewed stream
 *   node cli.js hll     [n] [p]         HyperLogLog: n distinct items, precision p
 *   node cli.js minhash [overlap]       MinHash Jaccard of two 1000-item sets
 *   node cli.js hash    <value> [seed]  show both hashes of a value
 */

const S = require('./sift-core.js');

function bar(frac, width = 28) {
  const n = Math.max(0, Math.min(width, Math.round(frac * width)));
  return '█'.repeat(n) + '░'.repeat(width - n);
}
function pct(x) { return (x * 100).toFixed(2) + '%'; }
function kib(bytes) { return bytes < 1024 ? bytes + ' B' : (bytes / 1024).toFixed(1) + ' KiB'; }

function cmdBloom(n, p) {
  n = n || 10000; p = p || 0.01;
  const b = new S.BloomFilter({ capacity: n, errorRate: p });
  for (let i = 0; i < n; i++) b.add('member-' + i);
  let falseNeg = 0;
  for (let i = 0; i < n; i++) if (!b.has('member-' + i)) falseNeg++;
  const trials = Math.max(20000, n * 2);
  let fp = 0;
  for (let i = 0; i < trials; i++) if (b.has('stranger-' + i)) fp++;
  console.log(`BloomFilter — ${n} items, target false-positive rate ${pct(p)}`);
  console.log(`  geometry        m = ${b.m} bits (${kib(Math.ceil(b.m / 8))}), k = ${b.k} hashes`);
  console.log(`  false negatives ${falseNeg}   ← the guarantee: this is always 0`);
  console.log(`  false positives ${pct(fp / trials)} measured over ${trials} strangers`);
  console.log(`  predicted       ${pct(b.currentFalsePositiveRate())} from the fill (X/m)^k`);
  console.log(`  distinct-count  estimate ${b.estimateCount().toFixed(0)}  (true ${n})`);
  const naive = n * 24; // a Set of ~24-char strings, rough lower bound
  console.log(`  memory          ${kib(Math.ceil(b.m / 8))} vs ≈${kib(naive)} for a plain Set of the keys`);
}

function cmdCms(n, keys) {
  n = n || 100000; keys = keys || 1000;
  const cm = new S.CountMinSketch({ epsilon: 0.001, delta: 0.0001 });
  const truth = new Map();
  for (let i = 0; i < n; i++) {
    // Zipf-ish: small ids dominate.
    const id = Math.floor(keys / (1 + (i % keys)));
    const key = 'k' + id;
    cm.add(key);
    truth.set(key, (truth.get(key) || 0) + 1);
  }
  const top = [...truth.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log(`CountMinSketch — ${n} events over ${truth.size} distinct keys`);
  console.log(`  geometry   w = ${cm.w}, d = ${cm.d}  (${kib(cm.w * cm.d * 8)} of counters)`);
  console.log(`  bound      every estimate ≥ truth, overestimate ≤ ${cm.errorBound().toFixed(1)}`);
  console.log('  key         true    est    over');
  let under = 0;
  for (const [k, t] of truth) if (cm.count(k) < t) under++;
  for (const [k, t] of top) {
    const e = cm.count(k);
    console.log(`  ${k.padEnd(10)} ${String(t).padStart(5)} ${String(e).padStart(6)}  ${String(e - t).padStart(5)}`);
  }
  console.log(`  underestimates across all keys: ${under}  ← the guarantee: always 0`);
}

function cmdHll(n, p) {
  n = n || 1000000; p = p || 14;
  const h = new S.HyperLogLog({ precision: p });
  for (let i = 0; i < n; i++) h.add('item#' + i);
  const est = h.count();
  console.log(`HyperLogLog — ${n} distinct items, precision p=${p}`);
  console.log(`  registers   m = ${h.m}  (${kib(h.m)} total, fixed no matter how many items)`);
  console.log(`  true        ${n}`);
  console.log(`  estimate    ${est}`);
  console.log(`  error       ${pct(Math.abs(est - n) / n)} actual   vs  ${pct(h.relativeError())} standard`);
  console.log(`  memory      ${kib(h.m)} vs ≈${kib(n * 12)} to hold ${n} ids in a Set`);
}

function cmdMinhash(overlap) {
  overlap = overlap == null ? 500 : overlap;
  const A = new Set(), B = new Set();
  for (let i = 0; i < 1000; i++) A.add('x' + i);
  for (let i = 1000 - overlap; i < 2000 - overlap; i++) B.add('x' + i);
  const k = 256;
  const ma = new S.MinHash({ hashes: k }).addAll(A);
  const mb = new S.MinHash({ hashes: k }).addAll(B);
  const est = ma.similarity(mb);
  const exact = S.MinHash.jaccardExact(A, B);
  console.log(`MinHash — two 1000-item sets overlapping in ${overlap} items, k=${k} hashes`);
  console.log(`  signature   ${k} × 4 bytes = ${kib(k * 4)} per set (independent of set size)`);
  console.log(`  exact J     ${exact.toFixed(4)}  ${bar(exact)}`);
  console.log(`  estimate    ${est.toFixed(4)}  ${bar(est)}`);
  console.log(`  error       ${pct(Math.abs(est - exact))}  (standard ≈ ${pct(1 / Math.sqrt(k))})`);
}

function cmdHash(value, seed) {
  seed = seed ? parseInt(seed, 10) >>> 0 : 0;
  const bytes = S.toBytes(value);
  console.log(`hashes of ${JSON.stringify(value)} with seed ${seed}`);
  console.log(`  murmur3  0x${(S.murmur3(bytes, seed) >>> 0).toString(16).padStart(8, '0')}`);
  console.log(`  fnv1a    0x${(S.fnv1a(bytes, seed) >>> 0).toString(16).padStart(8, '0')}`);
}

function demo() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log(' Sift — probabilistic data structures, each trading a little');
  console.log(' accuracy for a lot of memory, against a guarantee it never breaks.');
  console.log('════════════════════════════════════════════════════════════════\n');
  console.log('1. BLOOM FILTER — "is it in the set?" — never a false negative\n');
  cmdBloom(10000, 0.01);
  console.log('\n2. COUNT–MIN SKETCH — "how often?" — never underestimates\n');
  cmdCms(100000, 1000);
  console.log('\n3. HYPERLOGLOG — "how many distinct?" — in a fixed 16 KiB\n');
  cmdHll(1000000, 14);
  console.log('\n4. MINHASH — "how similar are two sets?" — in 1 KiB each\n');
  cmdMinhash(500);
  console.log('\nRun `node tests.js` for the full oracle-checked suite.');
}

function main(argv) {
  const args = argv.slice(2);
  const cmd = args[0];
  const num = (i) => (args[i] != null ? Number(args[i]) : undefined);
  switch (cmd) {
    case undefined:
    case '--demo': return demo();
    case 'bloom': return cmdBloom(num(1), num(2));
    case 'cms': return cmdCms(num(1), num(2));
    case 'hll': return cmdHll(num(1), num(2));
    case 'minhash': return cmdMinhash(num(1));
    case 'hash': return cmdHash(args[1] != null ? args[1] : '', args[2]);
    default:
      console.log('unknown command: ' + cmd);
      console.log('try: --demo | bloom | cms | hll | minhash | hash');
      process.exit(2);
  }
}

main(process.argv);
