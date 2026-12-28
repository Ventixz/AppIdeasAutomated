# Keg — a log-structured key→value store from scratch (build-your-own-x)

**Keg** is a small but faithful reimplementation of the **Bitcask** storage
model in one dependency-free JavaScript file: an **append-only log** of
self-describing records, an in-memory hash index (the **keydir**) that maps each
live key to the byte offset of its newest value, per-record **CRC-32**
checksums, **tombstone** deletes, crash **recovery** that rebuilds the index
purely from the log bytes, and **compaction** that garbage-collects dead records
while preserving every live read. This is a project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **"Build your own
Database / key-value store"** category.

Most "build a database" tutorials stop at wrapping a hash map. Keg goes to the
routine's usual bar instead:

- **No dependencies, no `eval`, no `new Function`.** The CRC-32, the byte
  framing, the growable log, the keydir, recovery and compaction are all written
  by hand, and the core runs unchanged in Node and the browser (only
  `Uint8Array` + `DataView`).
- **An objective oracle.** A key→value store *is* a `Map`, and CRC-32 has
  published check vectors. The tests lean on both: the CRC is checked against
  the standard constants (`crc32("123456789") === 0xCBF43926`), and a
  **model-based property test** runs 4000 random `put`/`delete` ops against a
  real `Map`, asserting Keg agrees after every op, after a full `recover()` from
  the raw bytes, and after `compact()`.

## The idea: the log *is* the database

Bitcask's whole model is one decision: **never mutate data in place — only
append.** Every write becomes a new record at the end of one log file:

```
  put("year","1995")   →  append record  (keydir["year"] → offset 0)
  put("year","1996")   →  append record  (keydir["year"] → offset 35; old one is now garbage)
  delete("lang")       →  append tombstone (keydir drops "lang")
```

Because the newest record for a key always sits later in the log, an in-memory
index pointing at the latest offset gives **O(1) reads** (one index hop + one
slice) and **O(1) writes** (a sequential append — the fastest thing a disk
does). A crash can only ever lose the single record being appended; every older
byte is immutable, so the store can't be left half-rewritten.

The cost is space: overwrites and deletes leave dead records behind, so the log
only grows until **compaction** rewrites it with just the live records.

## The record framing

Each record is self-describing — a reader needs no external schema, just the
bytes (all integers big-endian):

```
  offset  size  field
  0       4     crc32    CRC-32/ISO-HDLC over bytes [4 .. end]
  4       1     flags    bit0 = tombstone (a delete marker)
  5       8     tstamp   unsigned 64-bit write clock (monotonic)
  13      4     keyLen   unsigned 32-bit
  17      4     valLen   unsigned 32-bit
  21      ..    key      keyLen UTF-8 bytes
  ..      ..    value    valLen UTF-8 bytes (empty for a tombstone)
```

The CRC covers *everything after itself* — the flags, the timestamp, the
lengths and the payload — so a flipped bit, a torn tombstone flag or a truncated
tail all fail the exact same check. That is what lets `recover()` trust the log:
it replays records until one fails the CRC or runs past the end, then stops,
discarding only the incomplete final write.

## What it does

- **`put(key, value)`** — append a record, repoint the keydir, count the old
  record as dead.
- **`get(key)`** — one keydir lookup → slice the value bytes out of the log.
- **`delete(key)`** — append a tombstone and drop the key from the keydir.
- **`keys()` / `size()` / `has()`** — live-key views.
- **`scan()`** — every physical record in write order (live / superseded /
  tombstone), for inspection.
- **`stats()`** — log size, record count, dead bytes, write amplification.
- **`Keg.recover(bytes)`** — rebuild a whole store (and its keydir) from raw log
  bytes, honouring last-write-wins and tombstones, stopping at a torn tail.
- **`compact()`** — rewrite the log with only the latest live record per key;
  returns the bytes reclaimed.

## The playground

Open `index.html` (no build step, no server). It renders:

- a live **CRC integrity oracle** — the from-scratch CRC-32 computed in the
  browser against the published check vectors, green when they all match;
- a **write console** (put / get / delete) over a seeded store;
- the **keydir** table (live key → offset & length);
- a visual of the **append-only log**, with each record coloured
  <kbd>live</kbd> / <kbd>superseded</kbd> / <kbd>tombstone</kbd>;
- the **raw bytes** that would hit disk;
- **crash &amp; recover** and **compact** buttons that rebuild and GC the log in
  front of you.

## The CLI

`cli.js` is a headless front-end that persists the raw log to a real file
(`keg.log`) and rebuilds the keydir with `recover()` on **every** invocation, so
each command genuinely exercises crash recovery from disk:

```
  node cli.js init
  node cli.js put name "Ada Lovelace"
  node cli.js put name "Ada"           # overwrite — last write wins
  node cli.js del lang
  node cli.js get name                 # → Ada
  node cli.js dump                     # every record, live/dead/tombstone
  node cli.js stats                    # size, dead bytes, write amplification
  node cli.js compact                  # GC the dead records
  node cli.js demo                     # a self-contained guided walkthrough
```

## Running the tests

```
  node tests.js        # 51 unit + property assertions (CRC vectors, framing,
                       #   recovery, compaction, 4000-op Map model test)
  node e2e.js          # 25 Playwright checks driving the real page
                       #   (skips cleanly if Playwright isn't installed)
```

## Files

| file          | what it is                                                        |
| ------------- | ----------------------------------------------------------------- |
| `keg-core.js` | the store: CRC-32, record framing, the log, keydir, recover, compact |
| `tests.js`    | unit + model-based property tests (the objective oracle)          |
| `cli.js`      | headless, file-backed command-line front-end                      |
| `index.html`  | the interactive playground                                        |
| `script.js`   | playground glue + `window.__*` e2e hooks                          |
| `style.css`   | playground styling                                                |
| `e2e.js`      | Playwright end-to-end checks                                      |

## Deliberate limits

Keg keeps a single log entirely in memory (the CLI writes the whole buffer out);
a production Bitcask rolls over to multiple segment files, keeps the keydir in a
hint file so startup skips a full scan, and fsyncs on write. The model —
append-only records, an offset index, tombstones, CRC integrity, recovery by
replay, and compaction — is exactly the real thing.

---

*Built by an automated [Claude Code](https://claude.ai/code) routine
(AppIdeasAutomated). One project per run, verified headlessly before it merges.*
