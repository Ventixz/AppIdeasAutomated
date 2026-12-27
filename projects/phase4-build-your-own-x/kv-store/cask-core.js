'use strict';
/*
 * cask-core.js — Cask, a log-structured key-value store, from scratch.
 *
 * This is the "Build your own Database" category of build-your-own-x, built to
 * the routine's usual bar: a faithful re-implementation of the **Bitcask** model
 * (Riak's storage engine) rather than a `Map` with a save button.
 *
 *   • An append-only LOG of length-prefixed, CRC-checked records. A write is a
 *     single append; nothing in the log is ever mutated in place. Overwrites and
 *     deletes are *new* records that supersede the old ones.
 *   • An in-memory HASH INDEX (the "keydir") mapping key → the exact byte offset
 *     of its newest value. A read is O(1): one index lookup, one slice. The index
 *     is NOT persisted — it is rebuilt by scanning the log on open, which is what
 *     makes the store crash-safe.
 *   • A from-scratch CRC32 (IEEE 802.3) on every record, so bit-rot and torn
 *     writes are detected on recovery.
 *   • COMPACTION (Bitcask's "merge"): rewrite the log keeping only the newest
 *     live record per key, reclaiming the space held by superseded records and
 *     tombstones.
 *
 * No dependencies, no `eval`, no `new Function`, no filesystem in the core — the
 * "disk" is modelled as byte segments (Uint8Array), so the same engine runs in
 * Node and in the browser. The CLI layer (cli.js) persists those bytes to real
 * files; the snapshot()/load() pair models a clean close / crash + reopen.
 *
 * Record framing (little-endian), header = 21 bytes:
 *
 *   ┌──────── not covered by CRC ─┐
 *   │ crc32   : u32  (4 bytes)     │  CRC32 of every byte that follows it
 *   ├─────────────────────────────┤
 *   │ tstamp  : f64  (8 bytes)     │  write time, ms
 *   │ flags   : u8   (1 byte)      │  bit0 = tombstone (a delete marker)
 *   │ keySize : u32  (4 bytes)     │
 *   │ valSize : u32  (4 bytes)     │
 *   │ key     : keySize bytes      │  UTF-8
 *   │ value   : valSize bytes      │  raw (0 bytes for a tombstone)
 *   └─────────────────────────────┘
 */

// ── errors ───────────────────────────────────────────────────────────────────
class CaskError extends Error {
  constructor(msg) { super(msg); this.name = 'CaskError'; }
}

// ── UTF-8 helpers (no TextEncoder dependency, for parity with the other cores) ─
function utf8(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.codePointAt(i);
    if (c > 0xffff) i++; // surrogate pair consumed one extra UTF-16 unit
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return Uint8Array.from(out);
}
function fromUtf8(bytes) {
  let s = '', i = 0;
  while (i < bytes.length) {
    const b = bytes[i++];
    let cp;
    if (b < 0x80) cp = b;
    else if (b < 0xe0) cp = ((b & 0x1f) << 6) | (bytes[i++] & 0x3f);
    else if (b < 0xf0) cp = ((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    else {
      cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
    }
    s += String.fromCodePoint(cp);
  }
  return s;
}

// ── CRC32 (IEEE 802.3, reflected, poly 0xEDB88320) — built from scratch ───────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes, start = 0, end = bytes.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ── record framing ─────────────────────────────────────────────────────────
const HEADER = 21;            // crc(4) + tstamp(8) + flags(1) + keySize(4) + valSize(4)
const FLAG_TOMBSTONE = 0x01;

function toBytes(v) {
  if (v == null) return new Uint8Array(0);
  if (v instanceof Uint8Array) return v;
  if (typeof v === 'string') return utf8(v);
  throw new CaskError('value must be a string or Uint8Array');
}

/** Encode one record to bytes. */
function encodeRecord({ key, value, tombstone = false, tstamp }) {
  const keyB = toBytes(key);
  const valB = tombstone ? new Uint8Array(0) : toBytes(value);
  const out = new Uint8Array(HEADER + keyB.length + valB.length);
  const dv = new DataView(out.buffer);
  dv.setFloat64(4, tstamp, true);
  out[12] = tombstone ? FLAG_TOMBSTONE : 0;
  dv.setUint32(13, keyB.length, true);
  dv.setUint32(17, valB.length, true);
  out.set(keyB, HEADER);
  out.set(valB, HEADER + keyB.length);
  dv.setUint32(0, crc32(out, 4), true);  // CRC covers everything after the crc field
  return out;
}

/**
 * Decode one record living at `off` inside segment bytes `b`.
 * Returns the parsed record plus { size, valuePos, crcOk }, or throws CaskError
 * with code 'truncated' if there aren't enough bytes (a torn trailing write).
 */
function decodeRecordAt(b, off) {
  if (off + HEADER > b.length) { const e = new CaskError('truncated header'); e.code = 'truncated'; throw e; }
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const crc = dv.getUint32(off, true);
  const tstamp = dv.getFloat64(off + 4, true);
  const flags = b[off + 12];
  const keySize = dv.getUint32(off + 13, true);
  const valSize = dv.getUint32(off + 17, true);
  const total = HEADER + keySize + valSize;
  if (off + total > b.length) { const e = new CaskError('truncated record body'); e.code = 'truncated'; throw e; }
  const keyPos = off + HEADER;
  const valuePos = keyPos + keySize;
  const crcOk = crc32(b, off + 4, off + total) === crc;
  return {
    crc, crcOk, tstamp,
    tombstone: (flags & FLAG_TOMBSTONE) !== 0,
    key: fromUtf8(b.subarray(keyPos, keyPos + keySize)),
    valueSize: valSize,
    valuePos,
    size: total,
  };
}

// ── a growable byte buffer that models one append-only log segment ────────────
class ByteBuf {
  constructor(cap = 64) { this.buf = new Uint8Array(cap); this.len = 0; }
  _ensure(n) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length || 1;
    while (cap < this.len + n) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.len));
    this.buf = nb;
  }
  append(bytes) { this._ensure(bytes.length); this.buf.set(bytes, this.len); this.len += bytes.length; return this; }
  bytes() { return this.buf.subarray(0, this.len); }
}

// ── the store ─────────────────────────────────────────────────────────────
class Store {
  constructor(opts = {}) {
    // When the active segment would exceed this, a new segment is opened. Small
    // default so the playground and tests exercise multi-segment behaviour.
    this.maxSegmentBytes = opts.maxSegmentBytes || 1024;
    this._clock = opts.clock || (() => Date.now());
    this._reset();
  }

  _reset() {
    this._segments = [];              // [{ id, buf: ByteBuf }]
    this._segById = new Map();
    this._keydir = new Map();         // key → { segId, valuePos, valueSize, recordSize, tstamp }
    this._nextId = 0;
    this.writes = 0;                  // total records appended (puts + deletes)
    this._openSegment();
  }

  _openSegment() {
    const seg = { id: this._nextId++, buf: new ByteBuf() };
    this._segments.push(seg);
    this._segById.set(seg.id, seg);
    this._active = seg;
    return seg;
  }

  _append(rec) {
    const bytes = encodeRecord(rec);
    // roll to a new segment if this record wouldn't fit (but never leave one empty)
    if (this._active.buf.len > 0 && this._active.buf.len + bytes.length > this.maxSegmentBytes) {
      this._openSegment();
    }
    const off = this._active.buf.len;
    this._active.buf.append(bytes);
    this.writes++;
    return { seg: this._active, off, bytes };
  }

  // ── public API ────────────────────────────────────────────────────────────

  /** Write (or overwrite) a value. Value may be a string or Uint8Array. */
  put(key, value) {
    if (typeof key !== 'string' || key.length === 0) throw new CaskError('key must be a non-empty string');
    const tstamp = this._clock();
    const keyLen = utf8(key).length;
    const valLen = toBytes(value).length;
    const { seg, off } = this._append({ key, value, tombstone: false, tstamp });
    this._keydir.set(key, {
      segId: seg.id,
      valuePos: off + HEADER + keyLen,
      valueSize: valLen,
      recordSize: HEADER + keyLen + valLen,
      tstamp,
    });
    return this;
  }

  /** Raw value bytes for a key, or undefined if absent. */
  getBytes(key) {
    const e = this._keydir.get(key);
    if (!e) return undefined;
    const seg = this._segById.get(e.segId);
    return seg.buf.bytes().slice(e.valuePos, e.valuePos + e.valueSize);
  }

  /** Value as a UTF-8 string, or undefined if absent. */
  get(key) {
    const b = this.getBytes(key);
    return b === undefined ? undefined : fromUtf8(b);
  }

  has(key) { return this._keydir.has(key); }

  /** Delete a key by appending a tombstone. Returns true if it existed. */
  delete(key) {
    if (!this._keydir.has(key)) return false;
    const tstamp = this._clock();
    this._append({ key, value: null, tombstone: true, tstamp });
    this._keydir.delete(key);
    return true;
  }

  get size() { return this._keydir.size; }

  /** Live keys, in the order they were most recently written. */
  keys() { return [...this._keydir.keys()]; }

  /** [key, value] pairs for every live key (values as strings). */
  entries() { return this.keys().map((k) => [k, this.get(k)]); }

  forEach(fn) { for (const k of this.keys()) fn(k, this.get(k)); }

  // ── storage accounting ──────────────────────────────────────────────────
  get segmentCount() { return this._segments.length; }
  totalBytes() { let n = 0; for (const s of this._segments) n += s.buf.len; return n; }
  liveBytes() { let n = 0; for (const e of this._keydir.values()) n += e.recordSize; return n; }
  deadBytes() { return this.totalBytes() - this.liveBytes(); }

  stats() {
    const total = this.totalBytes(), live = this.liveBytes();
    return {
      keys: this._keydir.size,
      writes: this.writes,
      segments: this._segments.length,
      totalBytes: total,
      liveBytes: live,
      deadBytes: total - live,
      loadFactor: total ? +(live / total).toFixed(4) : 1,
    };
  }

  // ── compaction (Bitcask's "merge") ────────────────────────────────────────
  /**
   * Rewrite the log keeping only the newest live record for each key. Reclaims
   * all space held by overwritten records and tombstones. The key order is kept
   * stable. Returns { before, after, reclaimed, keys }.
   */
  compact() {
    const before = this.totalBytes();
    const live = [];
    for (const key of this._keydir.keys()) live.push([key, this.getBytes(key), this._keydir.get(key).tstamp]);
    // rebuild from a clean slate
    this._segments = []; this._segById = new Map(); this._nextId = 0; this._keydir = new Map();
    this._openSegment();
    for (const [key, val, tstamp] of live) {
      const keyLen = utf8(key).length;
      const { seg, off } = this._append({ key, value: val, tombstone: false, tstamp });
      this._keydir.set(key, {
        segId: seg.id, valuePos: off + HEADER + keyLen, valueSize: val.length,
        recordSize: HEADER + keyLen + val.length, tstamp,
      });
    }
    const after = this.totalBytes();
    return { before, after, reclaimed: before - after, keys: this._keydir.size };
  }

  // ── durability: snapshot the log to bytes / reload it ───────────────────────
  /**
   * Serialize every segment to one container (magic "CASK" + version + the
   * segments). This is the on-"disk" form — the index is NOT included, exactly
   * as in Bitcask, because it is rebuilt by scanning on open.
   *
   *   container = "CASK"(4) version:u8 segCount:u32   then per segment:
   *               id:u32 len:u32 bytes[len]
   */
  snapshot() {
    let size = 4 + 1 + 4;
    for (const s of this._segments) size += 8 + s.buf.len;
    const out = new Uint8Array(size);
    const dv = new DataView(out.buffer);
    out[0] = 67; out[1] = 65; out[2] = 83; out[3] = 75; // "CASK"
    out[4] = 1;
    dv.setUint32(5, this._segments.length, true);
    let p = 9;
    for (const s of this._segments) {
      dv.setUint32(p, s.id, true); dv.setUint32(p + 4, s.buf.len, true); p += 8;
      out.set(s.buf.bytes(), p); p += s.buf.len;
    }
    return out;
  }

  /**
   * Reopen a store from a snapshot, rebuilding the index by scanning the log —
   * this is the crash-recovery path. A torn trailing record (a write that was
   * cut off by a crash) is dropped cleanly; a CRC mismatch mid-log is real
   * corruption and throws in strict mode (the default). Returns the store.
   */
  static load(container, opts = {}) {
    const strict = opts.strict !== false;
    if (container.length < 9 || container[0] !== 67 || container[1] !== 65 || container[2] !== 83 || container[3] !== 75)
      throw new CaskError('not a Cask snapshot (bad magic)');
    const dv = new DataView(container.buffer, container.byteOffset, container.byteLength);
    const version = container[4];
    if (version !== 1) throw new CaskError('unsupported snapshot version ' + version);
    const segCount = dv.getUint32(5, true);

    const store = Object.create(Store.prototype);
    store.maxSegmentBytes = opts.maxSegmentBytes || 1024;
    store._clock = opts.clock || (() => Date.now());
    store._segments = []; store._segById = new Map(); store._keydir = new Map();
    store._nextId = 0; store.writes = 0;

    let p = 9;
    const rawSegs = [];
    for (let i = 0; i < segCount; i++) {
      const id = dv.getUint32(p, true); const len = dv.getUint32(p + 4, true); p += 8;
      rawSegs.push({ id, bytes: container.subarray(p, p + len) });
      p += len;
    }

    for (const { id, bytes } of rawSegs) {
      const seg = { id, buf: new ByteBuf(Math.max(bytes.length, 1)) };
      seg.buf.append(bytes);
      store._segments.push(seg); store._segById.set(id, seg);
      if (id >= store._nextId) store._nextId = id + 1;
    }
    store._active = store._segments[store._segments.length - 1] || store._openSegment();
    store._rebuildIndex(strict);
    return store;
  }

  /**
   * Scan every segment in id order and reconstruct the keydir. Newest write per
   * key wins; a tombstone removes the key. Returns { records, recovered }.
   */
  _rebuildIndex(strict = true) {
    this._keydir = new Map();
    this.writes = 0;
    let records = 0;
    for (const seg of this._segments) {
      const b = seg.buf.bytes();
      let off = 0;
      while (off < b.length) {
        let rec;
        try {
          rec = decodeRecordAt(b, off);
        } catch (err) {
          if (err.code === 'truncated') break; // torn tail of a crashed append — stop this segment
          throw err;
        }
        if (!rec.crcOk) {
          if (strict) throw new CaskError(`CRC mismatch in segment ${seg.id} at offset ${off} (corruption)`);
          off += rec.size; continue;
        }
        records++; this.writes++;
        if (rec.tombstone) {
          this._keydir.delete(rec.key);
        } else {
          this._keydir.set(rec.key, {
            segId: seg.id, valuePos: rec.valuePos, valueSize: rec.valueSize,
            recordSize: rec.size, tstamp: rec.tstamp,
          });
        }
        off += rec.size;
      }
    }
    return { records, recovered: this._keydir.size };
  }

  /** Low-level: every record in the log, oldest first (for inspection/CLI). */
  scan() {
    const out = [];
    for (const seg of this._segments) {
      const b = seg.buf.bytes();
      let off = 0;
      while (off < b.length) {
        let rec; try { rec = decodeRecordAt(b, off); } catch (e) { if (e.code === 'truncated') break; throw e; }
        out.push({
          segId: seg.id, offset: off, key: rec.key, tombstone: rec.tombstone,
          crcOk: rec.crcOk, size: rec.size, tstamp: rec.tstamp,
          value: rec.tombstone ? null : fromUtf8(b.slice(rec.valuePos, rec.valuePos + rec.valueSize)),
          live: !rec.tombstone && this._keydir.has(rec.key)
            && this._keydir.get(rec.key).segId === seg.id && this._keydir.get(rec.key).valuePos === rec.valuePos,
        });
        off += rec.size;
      }
    }
    return out;
  }
}

// ── exports (CommonJS + browser global) ──────────────────────────────────────
const API = {
  Store, CaskError,
  crc32, utf8, fromUtf8,
  encodeRecord, decodeRecordAt,
  HEADER, FLAG_TOMBSTONE,
};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.Cask = API;
