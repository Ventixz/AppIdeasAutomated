# Cask — a log-structured key-value store from scratch (build-your-own-x)

**Cask** is a small but faithful re-implementation of the **Bitcask** storage
model (the engine behind Riak) in one dependency-free JavaScript file: an
append-only **log** of CRC-checked records, an in-memory **hash index** that is
**rebuilt by scanning the log on open** (so it is crash-safe and never
persisted), and **compaction** that reclaims the space held by superseded
records and tombstones. This is a project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **Build your own Database**
category.

Most "build your own database" tutorials stop at a `Map` with a save/load
button. Cask goes to the routine's usual bar instead:

- **No dependencies, no `eval`, no `new Function`, no filesystem in the core.**
  The CRC32, the record framing, the index, recovery and compaction are all
  written by hand. The "disk" is modelled as byte segments (`Uint8Array`), so the
  same engine runs in Node and in the browser; the CLI persists those bytes.
- **An honest oracle.** A KV store has no single published answer the way SHA-1
  or JSON do, so the tests run the store **in lock-step against a reference
  `Map`** through a long randomized sequence of puts / overwrites / deletes and
  assert they agree at every step — plus durability and compaction invariants,
  and CRC32 against its published check value (`0xCBF43926`).

## The idea: an append-only log + an in-memory index

Bitcask's whole model is two moving parts:

```
  WRITE   append one record to the end of the log, then update the index
  READ    look the key up in the index → seek to that offset → read the value
  DELETE  append a "tombstone" record, then drop the key from the index
```

Nothing in the log is ever changed in place. An overwrite or a delete is a *new*
record that **supersedes** the old one; the old bytes just become **dead**. Each
record is length-prefixed and CRC-checked:

```
  ┌─ not covered by CRC ─┐
  │ crc32   u32          │  CRC32 of every byte after it
  ├──────────────────────┤
  │ tstamp  f64          │  write time
  │ flags   u8           │  bit0 = tombstone
  │ keySize u32          │
  │ valSize u32          │
  │ key     bytes        │
  │ value   bytes        │
  └──────────────────────┘
```

Because the index (`key → {segment, offset, size}`) is just a derived view of the
log, it does **not** need to be written to disk. On open, Cask **scans the whole
log**, letting the newest record for each key win and tombstones delete — which
is exactly what makes the store crash-safe: whatever durably reached the log is
recovered, and a write that a crash cut off mid-append (a *torn* trailing record)
is dropped cleanly.

## Run it

```bash
node cli.js --demo                 # end-to-end tour: writes, dead space, compaction, recovery
node cli.js init                   # create an empty store (cask.db)
node cli.js put <key> <value>      # write / overwrite a value (one append)
node cli.js get <key>              # read a value   (exit 1 if absent)
node cli.js del <key>              # delete a key    (writes a tombstone)
node cli.js has <key>              # exit 0 if present, 1 if not
node cli.js keys                   # list live keys
node cli.js scan                   # every record in the log (live / dead / tombstone)
node cli.js stats                  # key count, bytes, dead space, load factor
node cli.js compact                # merge: reclaim dead space
#   --file <path>  use a different store file (default ./cask.db)
```

The whole store is one append-only file (the snapshot container); each command
loads it, acts, rebuilds the index by scanning, and writes it back — so the file
*is* the source of truth and the index lives only in memory, exactly like
Bitcask. `node cli.js --demo` shows a key being overwritten and deleted, the
resulting dead space, compaction reclaiming it, and finally recovery rebuilding
the index from the log alone.

Open [`index.html`](./index.html) for the **browser playground**: write and
overwrite keys and watch each one append a record to the log; see live vs dead
vs tombstone records color-coded; read a key and get the newest value; watch the
storage bar fill with dead space as you churn; click **compact** to reclaim it;
and click **crash & reopen** to throw the whole store (and its index) away and
rebuild it from the durable log — proving nothing was lost.

### Library

```js
const { Store } = require('./cask-core.js');

const db = new Store();
db.put('lang', 'js');
db.put('lang', 'rust');       // supersedes "js"; the old record is now dead
db.get('lang');               // → "rust"   (newest write wins)
db.delete('lang');            // writes a tombstone
db.get('lang');               // → undefined

db.put('user:1', 'Ada');
const bytes = db.snapshot();  // the on-"disk" log (no index inside)
const reopened = Store.load(bytes);   // index rebuilt by scanning — crash-safe
reopened.get('user:1');       // → "Ada"

db.compact();                 // reclaim dead space: keep only the newest live record per key
db.stats();                   // { keys, writes, segments, totalBytes, liveBytes, deadBytes, loadFactor }
```

Values may be strings or raw `Uint8Array` (binary-safe, NULs and all —
`getBytes(key)` returns the raw bytes).

## What's modelled

- **CRC32** (IEEE 802.3, reflected, poly `0xEDB88320`) built from a generated
  lookup table — verified against the published `"123456789"` → `0xCBF43926`
  check value — stamped on and checked for every record.
- **Record framing** — a 21-byte header + key + value, encoded/decoded by hand
  with a `DataView`; a tombstone is a flag, not a special value.
- **Append-only log in segments** — writes roll over into a new segment past a
  size threshold (like Bitcask's multiple data files), so multi-file behaviour
  and compaction are real, not simulated.
- **In-memory index (keydir)** — `key → {segment, valueOffset, valueSize,
  timestamp}`; O(1) reads, never persisted.
- **Crash recovery** — `load()` rebuilds the index by scanning the log; newest
  write wins, tombstones delete, a torn trailing write is dropped, and a CRC
  mismatch mid-log is flagged as corruption (strict mode) or skipped (lenient).
- **Compaction / merge** — rewrite the log keeping only the newest live record
  per key, reclaiming all dead bytes and removing tombstones.
- **Accounting** — live / dead / total bytes and a load factor.

## Tests

```bash
node tests.js   # 73 assertions: CRC32 published vectors; record framing round-
                # trips; get/put/has/delete + overwrite semantics; binary + unicode
                # values; a 2000-op differential run against a reference Map;
                # snapshot→load crash recovery; torn-tail drop; CRC corruption
                # detection; compaction reclaiming space + removing tombstones;
                # segment rolling + accounting; iteration helpers.
node e2e.js     # 27 Playwright checks driving the playground in a real browser.
```

The main oracle is the **reference `Map`**: a store that disagrees with an
ordinary map over a long random workload has a bug, and the durability and
compaction invariants pin down everything the map can't express (recovery,
reclaimed space, torn writes, corruption).

---

_Part of [AppIdeasAutomated](https://github.com/Ventixz/AppIdeasAutomated) — an
automated Claude Code routine that builds one project a day._
