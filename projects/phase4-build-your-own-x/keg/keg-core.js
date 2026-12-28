'use strict';
/*
 * keg-core.js — Keg, a log-structured key→value store from scratch.
 *
 * Keg is a faithful, dependency-free reimplementation of the Bitcask storage
 * model: every write is *appended* to a single immutable log, and an in-memory
 * hash index (the "keydir") maps each live key to the exact byte offset of its
 * most-recent record. Reads are therefore one index lookup + one slice; writes
 * are a pure append (sequential I/O, the fastest thing a disk does). Deletes
 * append a *tombstone*. Nothing is ever mutated in place, so a crash can only
 * lose the record being appended — never corrupt an old one — and the whole
 * index is rebuilt by replaying the log.
 *
 * This is Source 4 — build-your-own-x — in the AppIdeasAutomated routine, from
 * the "Build your own Database / key-value store" category.
 *
 * Everything here is written by hand with no dependencies, no eval and no
 * new Function:
 *   - CRC-32/ISO-HDLC per-record checksums (the integrity oracle).
 *   - A precise, self-describing on-disk record framing (big-endian).
 *   - The append-only Log, the keydir, last-write-wins semantics, tombstones.
 *   - recover() — rebuild the keydir purely from the log bytes (crash recovery).
 *   - compact() — garbage-collect dead records while preserving every live get.
 *
 * Runs unchanged in Node and the browser: it uses only Uint8Array + DataView.
 *
 *   const { Keg } = require('./keg-core.js');   // Node
 *   const db = new Keg();
 *   db.put('name', 'Ada'); db.get('name');      // 'Ada'
 */

// ── CRC-32/ISO-HDLC (a.k.a. the zlib/PNG/Ethernet CRC) ───────────────────────
// Reflected polynomial 0xEDB88320. Published vectors: crc32("") === 0 and
// crc32("123456789") === 0xCBF43926. Used as the per-record integrity check so
// recover() can reject a torn tail write byte-for-byte.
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

// ── UTF-8 helpers (portable across Node and the browser) ─────────────────────
const _enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const _dec = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

function utf8(str) {
  if (_enc) return _enc.encode(str);
  return Uint8Array.from(Buffer.from(str, 'utf8'));         // Node fallback
}
function fromUtf8(bytes, start = 0, end = bytes.length) {
  const view = bytes.subarray(start, end);
  if (_dec) return _dec.decode(view);
  return Buffer.from(view).toString('utf8');                // Node fallback
}

function toHex(bytes, start = 0, end = bytes.length) {
  let s = '';
  for (let i = start; i < end; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

// ── Record framing ───────────────────────────────────────────────────────────
// Each record is self-describing and fixed-prefix, so a reader needs no schema:
//
//   offset  size  field
//   0       4     crc32    (CRC-32/ISO-HDLC over bytes [4 .. end of record])
//   4       1     flags    (bit0 = tombstone/deletion)
//   5       8     tstamp   (unsigned 64-bit, big-endian — write order / clock)
//   13      4     keyLen   (unsigned 32-bit, big-endian)
//   17      4     valLen   (unsigned 32-bit, big-endian)
//   21      ..    key      (keyLen UTF-8 bytes)
//   ..      ..    value    (valLen UTF-8 bytes; 0 for a tombstone)
//
// The crc deliberately excludes itself and covers *everything else*, so a flaky
// tombstone flag or a truncated value is caught just like a corrupt payload.
const HEADER = 21;
const FLAG_TOMBSTONE = 0x01;

function encodeRecord(key, value, { tstamp = 0, tombstone = false } = {}) {
  const k = utf8(key);
  const v = tombstone ? new Uint8Array(0) : utf8(value);
  const rec = new Uint8Array(HEADER + k.length + v.length);
  const dv = new DataView(rec.buffer);
  dv.setUint8(4, tombstone ? FLAG_TOMBSTONE : 0);
  dv.setBigUint64(5, BigInt(tstamp));
  dv.setUint32(13, k.length);
  dv.setUint32(17, v.length);
  rec.set(k, HEADER);
  rec.set(v, HEADER + k.length);
  const crc = crc32(rec, 4);                    // over flags..value
  dv.setUint32(0, crc);
  return rec;
}

// Parse one record at `pos` in `log`. Returns the parsed record and the offset
// just past it, or null if the bytes are truncated or fail CRC (a torn write).
function decodeRecord(log, pos) {
  if (pos + HEADER > log.length) return null;
  const dv = new DataView(log.buffer, log.byteOffset);
  const flags = dv.getUint8(pos + 4);
  const tstamp = Number(dv.getBigUint64(pos + 5));
  const keyLen = dv.getUint32(pos + 13);
  const valLen = dv.getUint32(pos + 17);
  const end = pos + HEADER + keyLen + valLen;
  if (end > log.length) return null;            // truncated tail
  const storedCrc = dv.getUint32(pos);
  if (crc32(log, pos + 4, end) !== storedCrc) return null;   // corrupt / torn
  const key = fromUtf8(log, pos + HEADER, pos + HEADER + keyLen);
  const tombstone = (flags & FLAG_TOMBSTONE) !== 0;
  return {
    key, tombstone, tstamp,
    valPos: pos + HEADER + keyLen, valLen,
    recPos: pos, recLen: end - pos, end,
  };
}

// ── A growable append-only byte log ──────────────────────────────────────────
// Doubling-capacity Uint8Array; `length` is the logical size (the "file size").
class Log {
  constructor(initial = 64) {
    this.buf = new Uint8Array(initial);
    this.length = 0;
  }
  _ensure(extra) {
    if (this.length + extra <= this.buf.length) return;
    let cap = this.buf.length || 1;
    while (cap < this.length + extra) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }
  append(bytes) {
    this._ensure(bytes.length);
    this.buf.set(bytes, this.length);
    const at = this.length;
    this.length += bytes.length;
    return at;                                  // offset the record was written at
  }
  // The logical bytes of the "file" — what you would persist / recover from.
  bytes() { return this.buf.subarray(0, this.length); }
}

// ── Keg: the key→value store ──────────────────────────────────────────────────
class Keg {
  constructor() {
    this.log = new Log();
    this.keydir = new Map();     // key -> { valPos, valLen, tstamp, recPos, recLen }
    this._clock = 0;             // monotonic logical clock → deterministic tstamps
    this._deadBytes = 0;         // bytes occupied by superseded / tombstoned records
    this.writes = 0;             // total append operations (puts + deletes)
  }

  _tick() { return ++this._clock; }

  put(key, value) {
    if (typeof key !== 'string') throw new TypeError('key must be a string');
    if (typeof value !== 'string') throw new TypeError('value must be a string');
    const tstamp = this._tick();
    const rec = encodeRecord(key, value, { tstamp });
    const prev = this.keydir.get(key);
    if (prev) this._deadBytes += prev.recLen;   // old record is now garbage
    const recPos = this.log.append(rec);
    this.keydir.set(key, {
      valPos: recPos + HEADER + utf8(key).length, valLen: utf8(value).length,
      tstamp, recPos, recLen: rec.length,
    });
    this.writes++;
    return this;
  }

  get(key) {
    const e = this.keydir.get(key);
    if (!e) return undefined;
    return fromUtf8(this.log.buf, e.valPos, e.valPos + e.valLen);
  }

  has(key) { return this.keydir.has(key); }

  delete(key) {
    const prev = this.keydir.get(key);
    if (!prev) return false;                     // nothing to delete
    const tstamp = this._tick();
    const rec = encodeRecord(key, '', { tstamp, tombstone: true });
    this._deadBytes += prev.recLen + rec.length; // old value + the tombstone itself
    this.log.append(rec);
    this.keydir.delete(key);
    this.writes++;
    return true;
  }

  keys() { return [...this.keydir.keys()].sort(); }
  size() { return this.keydir.size; }

  // Every parsed record in the log, in write order — live, superseded and
  // tombstoned alike. Handy for inspection / the playground.
  scan() {
    const out = [];
    let pos = 0;
    while (pos < this.log.length) {
      const r = decodeRecord(this.log.buf, pos);
      if (!r) break;
      const live = !r.tombstone && this.keydir.has(r.key) && this.keydir.get(r.key).recPos === r.recPos;
      out.push({
        key: r.key, tombstone: r.tombstone, tstamp: r.tstamp,
        value: r.tombstone ? null : fromUtf8(this.log.buf, r.valPos, r.valPos + r.valLen),
        recPos: r.recPos, recLen: r.recLen, live,
      });
      pos = r.end;
    }
    return out;
  }

  stats() {
    return {
      liveKeys: this.keydir.size,
      records: this.scan().length,
      logBytes: this.log.length,
      deadBytes: this._deadBytes,
      amplification: this.log.length === 0 ? 1 : +(this.log.length / Math.max(1, this.log.length - this._deadBytes)).toFixed(2),
    };
  }

  // Raw log bytes — exactly what would be written to disk / recovered from.
  logBytes() { return this.log.bytes(); }
  logHex() { return toHex(this.log.buf, 0, this.log.length); }

  // ── Crash recovery: rebuild a Keg's keydir purely from log bytes. ───────────
  // Replays every record in order (last-write-wins; tombstones remove keys) and
  // stops cleanly at the first torn / truncated record — so an interrupted
  // append simply vanishes and the store opens at its last consistent state.
  static recover(logBytes) {
    const db = new Keg();
    db.log.buf = Uint8Array.from(logBytes);
    db.log.length = logBytes.length;
    let pos = 0, maxTs = 0, dead = 0, writes = 0;
    const seen = new Map();       // key -> recLen of the currently-live record
    while (pos < db.log.length) {
      const r = decodeRecord(db.log.buf, pos);
      if (!r) { db.log.length = pos; break; }   // truncate the torn tail
      writes++;
      if (r.tstamp > maxTs) maxTs = r.tstamp;
      const prev = seen.get(r.key);
      if (prev !== undefined) dead += prev;      // the record this one supersedes
      if (r.tombstone) {
        if (prev !== undefined) { dead += r.recLen; seen.delete(r.key); }
        db.keydir.delete(r.key);
      } else {
        seen.set(r.key, r.recLen);
        db.keydir.set(r.key, {
          valPos: r.valPos, valLen: r.valLen, tstamp: r.tstamp,
          recPos: r.recPos, recLen: r.recLen,
        });
      }
      pos = r.end;
    }
    db._clock = maxTs;
    db._deadBytes = dead;
    db.writes = writes;
    return db;
  }

  // ── Compaction / merge: GC dead records, keep every live get() identical. ───
  // Writes a fresh log containing only the latest live record for each key (and
  // no tombstones at all — a key absent from the compacted log is simply gone).
  compact() {
    const live = this.keys().map((k) => {
      const e = this.keydir.get(k);
      return { key: k, value: fromUtf8(this.log.buf, e.valPos, e.valPos + e.valLen), tstamp: e.tstamp };
    });
    const next = new Log();
    const keydir = new Map();
    for (const { key, value, tstamp } of live) {
      const rec = encodeRecord(key, value, { tstamp });
      const recPos = next.append(rec);
      keydir.set(key, {
        valPos: recPos + HEADER + utf8(key).length, valLen: utf8(value).length,
        tstamp, recPos, recLen: rec.length,
      });
    }
    const reclaimed = this._deadBytes;
    this.log = next;
    this.keydir = keydir;
    this._deadBytes = 0;
    return reclaimed;                            // bytes of garbage reclaimed
  }
}

const API = {
  Keg, Log, crc32, encodeRecord, decodeRecord,
  utf8, fromUtf8, toHex, HEADER, FLAG_TOMBSTONE,
};

if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.Keg = API;
