'use strict';
/*
 * sift-core.js — a small library of PROBABILISTIC DATA STRUCTURES, built from
 * scratch with no dependencies. Part of the AppIdeasAutomated routine (Source 4:
 * build-your-own-x), "Probabilistic Data Structures".
 *
 * Everything a probabilistic structure trades accuracy for — memory, speed —
 * it trades against a PROVABLE guarantee, and those guarantees are this file's
 * oracle. No randomness leaks in: every structure is seeded and deterministic,
 * so the same inputs always produce the same bits and the same estimate.
 *
 *   BloomFilter          approximate set membership; NO false negatives
 *   CountingBloomFilter  a Bloom filter that also supports delete()
 *   CountMinSketch       approximate frequency; NEVER underestimates
 *   HyperLogLog          approximate distinct-count in tiny, fixed memory
 *   MinHash              approximate Jaccard similarity of two sets
 *
 * DOM/IO-free: runs unchanged in Node (module.exports) and the browser
 * (window.Sift). Pure arithmetic, typed arrays and strings — no eval.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Hashing, from scratch.
//
// Probabilistic structures live or die by their hash functions: the math that
// predicts their error assumes the hashes spread inputs uniformly and
// independently. We implement two real, well-studied 32-bit hashes by hand.
// ─────────────────────────────────────────────────────────────────────────────

// Turn any JS value into a byte array (UTF-8 for strings) so the hashes see a
// stable stream of bytes regardless of the input's type.
function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  let str;
  if (typeof value === 'string') str = value;
  else if (typeof value === 'number') str = '\u0000n' + (Object.is(value, -0) ? '0' : String(value));
  else if (typeof value === 'boolean') str = '\u0000b' + value;
  else if (value === null) str = '\u0000null';
  else if (value === undefined) str = '\u0000undef';
  else str = '\u0000j' + JSON.stringify(value);
  return utf8Bytes(str);
}

function utf8Bytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)); }
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      // surrogate pair → one code point
      const c2 = str.charCodeAt(i + 1);
      const cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      i++;
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)); }
  }
  return Uint8Array.from(out);
}

// FNV-1a, 32-bit. Simple, fast, decent avalanche for short keys.
function fnv1a(bytes, seed) {
  let h = (0x811c9dc5 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    // h *= 16777619, kept in 32 bits without BigInt.
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// MurmurHash3 x86 32-bit. Strong avalanche — the one the estimators rely on.
function murmur3(bytes, seed) {
  let h = seed >>> 0;
  const c1 = 0xcc9e2d51, c2 = 0x1b873593;
  const n = bytes.length;
  const blocks = n - (n % 4);
  for (let i = 0; i < blocks; i += 4) {
    let k = (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0;
    k = Math.imul(k, c1) >>> 0;
    k = ((k << 15) | (k >>> 17)) >>> 0;
    k = Math.imul(k, c2) >>> 0;
    h = (h ^ k) >>> 0;
    h = ((h << 13) | (h >>> 19)) >>> 0;
    h = (Math.imul(h, 5) + 0xe6546b64) >>> 0;
  }
  let k1 = 0;
  const tail = n & 3;
  if (tail === 3) k1 ^= bytes[blocks + 2] << 16;
  if (tail >= 2) k1 ^= bytes[blocks + 1] << 8;
  if (tail >= 1) {
    k1 ^= bytes[blocks];
    k1 = Math.imul(k1 >>> 0, c1) >>> 0;
    k1 = ((k1 << 15) | (k1 >>> 17)) >>> 0;
    k1 = Math.imul(k1, c2) >>> 0;
    h = (h ^ k1) >>> 0;
  }
  h = (h ^ n) >>> 0;
  // fmix32
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

// Public convenience: a seedable 32-bit hash of any value.
function hash32(value, seed = 0) { return murmur3(toBytes(value), seed >>> 0); }

// Kirsch–Mitzenmacher double hashing: derive k indices from just two hashes
//   g_i(x) = (h1 + i*h2) mod m
// which is provably as good as k independent hashes for Bloom-style use. We add
// i*i too (enhanced double hashing) to avoid the rare degenerate cycles.
function indices(bytes, k, m) {
  const h1 = murmur3(bytes, 0x9747b28c);
  let h2 = fnv1a(bytes, 0x1234abcd);
  if (h2 === 0) h2 = 1; // never a zero step
  const idx = new Array(k);
  let a = h1 >>> 0;
  for (let i = 0; i < k; i++) {
    idx[i] = a % m;
    a = (a + h2 + i) >>> 0; // +i: enhanced double hashing
  }
  return idx;
}

// ─────────────────────────────────────────────────────────────────────────────
// BloomFilter — approximate set membership.
//
// A bit array of m bits and k hash functions. add(x) sets k bits; has(x) is
// true only if all k are set. THE GUARANTEE: no false negatives — anything you
// added always reports present. The cost is false positives, at a rate you can
// predict from m, k and the number of items n.
// ─────────────────────────────────────────────────────────────────────────────

class BloomFilter {
  // Construct from capacity + target false-positive rate, which fixes the
  // optimal m and k, or pass {bits, hashes} directly.
  constructor(opts = {}) {
    if (opts.bits != null && opts.hashes != null) {
      this.m = opts.bits | 0;
      this.k = opts.hashes | 0;
    } else {
      const n = Math.max(1, opts.capacity || 1000);
      const p = opts.errorRate || 0.01;
      // m = -n ln p / (ln 2)^2 ; k = (m/n) ln 2 — the standard optima.
      this.m = Math.max(8, Math.ceil(-(n * Math.log(p)) / (Math.LN2 * Math.LN2)));
      this.k = Math.max(1, Math.round((this.m / n) * Math.LN2));
    }
    this.bits = new Uint8Array(this.m); // one byte per bit: simple & portable
    this.added = 0;
  }

  add(value) {
    const idx = indices(toBytes(value), this.k, this.m);
    let wasNew = false;
    for (const i of idx) { if (!this.bits[i]) wasNew = true; this.bits[i] = 1; }
    if (wasNew) this.added++;
    return this;
  }

  has(value) {
    const idx = indices(toBytes(value), this.k, this.m);
    for (const i of idx) if (!this.bits[i]) return false;
    return true;
  }

  // Number of set bits.
  popcount() { let c = 0; for (let i = 0; i < this.m; i++) c += this.bits[i]; return c; }

  // The classic fill-ratio cardinality estimate: n ≈ -(m/k) ln(1 - X/m).
  estimateCount() {
    const X = this.popcount();
    if (X === 0) return 0;
    if (X >= this.m) return Infinity;
    return -(this.m / this.k) * Math.log(1 - X / this.m);
  }

  // Predicted false-positive probability at the current fill: (X/m)^k.
  currentFalsePositiveRate() { return Math.pow(this.popcount() / this.m, this.k); }

  // In-place union with another filter of identical geometry (OR of bit arrays).
  // The result reports present for every member of either input.
  union(other) {
    if (other.m !== this.m || other.k !== this.k) throw new Error('union needs identical m and k');
    for (let i = 0; i < this.m; i++) this.bits[i] |= other.bits[i];
    return this;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CountingBloomFilter — a Bloom filter with delete().
//
// Replace each bit with a small counter. add increments the k counters, delete
// decrements them, and has() checks they are all > 0. This restores deletion at
// the cost of a few bits per slot; it can still false-positive, and only keys
// you actually added should be deleted (deleting a never-added key can create a
// false negative, exactly as the theory says).
// ─────────────────────────────────────────────────────────────────────────────

class CountingBloomFilter {
  constructor(opts = {}) {
    const base = new BloomFilter(opts);
    this.m = base.m; this.k = base.k;
    this.counts = new Uint16Array(this.m);
    this.max = 0xffff;
    this.added = 0;
  }
  add(value) {
    const idx = indices(toBytes(value), this.k, this.m);
    for (const i of idx) if (this.counts[i] < this.max) this.counts[i]++;
    this.added++;
    return this;
  }
  has(value) {
    const idx = indices(toBytes(value), this.k, this.m);
    for (const i of idx) if (this.counts[i] === 0) return false;
    return true;
  }
  delete(value) {
    if (!this.has(value)) return false;
    const idx = indices(toBytes(value), this.k, this.m);
    for (const i of idx) if (this.counts[i] > 0) this.counts[i]--;
    this.added = Math.max(0, this.added - 1);
    return true;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// CountMinSketch — approximate event frequencies in sublinear memory.
//
// A d×w grid of counters and d independent hash rows. add(x, c) adds c to one
// cell per row; count(x) is the MINIMUM of those d cells. Collisions can only
// ADD to a cell, so the minimum is never below the truth: count(x) ≥ true(x),
// ALWAYS. With w = ⌈e/ε⌉ and d = ⌈ln 1/δ⌉ the overestimate is ≤ ε·N with
// probability ≥ 1−δ, where N is the total weight added.
// ─────────────────────────────────────────────────────────────────────────────

class CountMinSketch {
  constructor(opts = {}) {
    if (opts.width != null && opts.depth != null) {
      this.w = opts.width | 0; this.d = opts.depth | 0;
    } else {
      const eps = opts.epsilon || 0.001;   // error as a fraction of total weight
      const delta = opts.delta || 0.001;   // failure probability
      this.w = Math.max(2, Math.ceil(Math.E / eps));
      this.d = Math.max(1, Math.ceil(Math.log(1 / delta)));
    }
    this.rows = [];
    for (let r = 0; r < this.d; r++) this.rows.push(new Float64Array(this.w));
    // A distinct seed per row gives the d "independent" hash functions.
    this.seeds = [];
    for (let r = 0; r < this.d; r++) this.seeds.push((r * 0x9e3779b1 + 0x85ebca6b) >>> 0);
    this.total = 0;
  }
  _cols(bytes) {
    const cols = new Array(this.d);
    for (let r = 0; r < this.d; r++) cols[r] = murmur3(bytes, this.seeds[r]) % this.w;
    return cols;
  }
  add(value, count = 1) {
    const cols = this._cols(toBytes(value));
    for (let r = 0; r < this.d; r++) this.rows[r][cols[r]] += count;
    this.total += count;
    return this;
  }
  count(value) {
    const cols = this._cols(toBytes(value));
    let min = Infinity;
    for (let r = 0; r < this.d; r++) { const v = this.rows[r][cols[r]]; if (v < min) min = v; }
    return min === Infinity ? 0 : min;
  }
  // Guaranteed absolute-error bound on any estimate at the current load.
  errorBound() { return (Math.E / this.w) * this.total; }
}

// ─────────────────────────────────────────────────────────────────────────────
// HyperLogLog — count distinct items in a few kilobytes, forever.
//
// Hash each item; use the first p bits to pick one of m = 2^p registers, and in
// the rest count the position of the leftmost 1-bit. A register keeps the max
// such position it has seen. Rare long runs of leading zeros are a fingerprint
// of how many DISTINCT values passed through, and the harmonic mean of the
// registers turns that into a cardinality estimate with ≈ 1.04/√m relative
// error — independent of how many items you feed it.
// ─────────────────────────────────────────────────────────────────────────────

class HyperLogLog {
  constructor(opts = {}) {
    const p = opts.precision != null ? opts.precision | 0 : 14;
    if (p < 4 || p > 16) throw new Error('precision must be 4..16');
    this.p = p;
    this.m = 1 << p;
    this.registers = new Uint8Array(this.m);
    this.alpha = this.m === 16 ? 0.673 : this.m === 32 ? 0.697 : this.m === 64 ? 0.709
      : 0.7213 / (1 + 1.079 / this.m);
  }
  add(value) {
    const x = murmur3(toBytes(value), 0x5f3759df) >>> 0;
    const idx = x >>> (32 - this.p);            // first p bits = register index
    const w = (x << this.p) >>> 0;              // remaining bits, left-aligned
    // rank = position of leftmost 1 in the (32-p)-bit remainder, +1.
    const rank = w === 0 ? (32 - this.p) + 1 : Math.clz32(w) + 1;
    if (rank > this.registers[idx]) this.registers[idx] = rank;
    return this;
  }
  count() {
    let sum = 0, zeros = 0;
    for (let i = 0; i < this.m; i++) {
      sum += Math.pow(2, -this.registers[i]);
      if (this.registers[i] === 0) zeros++;
    }
    let E = (this.alpha * this.m * this.m) / sum;
    // Small-range correction: linear counting when many registers are empty.
    if (E <= 2.5 * this.m && zeros > 0) E = this.m * Math.log(this.m / zeros);
    // Large-range correction for the 32-bit hash space.
    else if (E > (1 / 30) * 4294967296) E = -4294967296 * Math.log(1 - E / 4294967296);
    return Math.round(E);
  }
  // Standard relative error for this precision.
  relativeError() { return 1.04 / Math.sqrt(this.m); }
  // Union = register-wise max; estimates |A ∪ B| exactly as a single HLL would.
  merge(other) {
    if (other.p !== this.p) throw new Error('merge needs equal precision');
    for (let i = 0; i < this.m; i++) if (other.registers[i] > this.registers[i]) this.registers[i] = other.registers[i];
    return this;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// MinHash — estimate the Jaccard similarity |A∩B|/|A∪B| of two sets.
//
// Keep k hash seeds. A set's signature is, for each seed, the MINIMUM hash over
// its members. For two sets, the probability that a given signature slot
// matches equals their true Jaccard similarity — so the FRACTION of matching
// slots is an unbiased estimate of it, with standard error ≈ 1/√k. Comparing
// signatures costs O(k) no matter how large the sets are.
// ─────────────────────────────────────────────────────────────────────────────

class MinHash {
  constructor(opts = {}) {
    this.k = Math.max(1, opts.hashes || 128);
    this.seeds = [];
    for (let i = 0; i < this.k; i++) this.seeds.push((Math.imul(i + 1, 0x9e3779b1) ^ 0x85ebca6b) >>> 0);
    this.sig = new Uint32Array(this.k).fill(0xffffffff);
  }
  add(value) {
    const bytes = toBytes(value);
    for (let i = 0; i < this.k; i++) {
      const h = murmur3(bytes, this.seeds[i]) >>> 0;
      if (h < this.sig[i]) this.sig[i] = h;
    }
    return this;
  }
  addAll(iterable) { for (const v of iterable) this.add(v); return this; }
  // Estimated Jaccard similarity against another signature (same k, same seeds).
  similarity(other) {
    if (other.k !== this.k) throw new Error('similarity needs equal k');
    let match = 0;
    for (let i = 0; i < this.k; i++) if (this.sig[i] === other.sig[i]) match++;
    return match / this.k;
  }
  static jaccardExact(aSet, bSet) {
    const A = aSet instanceof Set ? aSet : new Set(aSet);
    const B = bSet instanceof Set ? bSet : new Set(bSet);
    let inter = 0;
    for (const x of A) if (B.has(x)) inter++;
    const union = A.size + B.size - inter;
    return union === 0 ? 1 : inter / union;
  }
}

const Sift = {
  BloomFilter, CountingBloomFilter, CountMinSketch, HyperLogLog, MinHash,
  hash32, murmur3, fnv1a, toBytes,
};

if (typeof module !== 'undefined' && module.exports) module.exports = Sift;
if (typeof window !== 'undefined') window.Sift = Sift;
