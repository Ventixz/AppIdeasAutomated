'use strict';
/*
 * twig-core.js — Twig, a content-addressable version-control system built from
 * scratch (a mini-git). No dependencies, no `eval`, no `new Function`.
 *
 * The heart of git is a tiny idea: a content-addressable object store. Every
 * piece of content — a file (blob), a directory snapshot (tree), a revision
 * (commit) — is stored under the SHA-1 of its bytes, so identical content is
 * stored once and a hash names an immutable object forever. Twig implements
 * that store faithfully enough that its hashes equal real git's:
 *
 *   object bytes = "<type> <byteLength>\0" + <content>
 *   id           = SHA1(object bytes)   (hex, 40 chars)
 *
 * Because of that framing, Twig reproduces git's famous published hashes:
 *   - the empty blob      → e69de29bb2d1d6434b8b29ae775ad8c2e48c5391
 *   - the empty tree      → 4b825dc642cb6eb9a060e54bf8d69288fbee4904
 *   - blob "test content\n" → d670460b4b4aece5915caf5c68d12f560a9fe3e4
 *
 * To stay pure and headless-testable, Twig keeps the working directory, the
 * index and the object store in memory (plain maps) instead of touching disk;
 * the CLI bridges that to real files. Everything else — SHA-1, the object
 * encodings, trees, commits, refs, the DAG walk, merge-base and a line diff —
 * is written by hand below.
 */

// ─────────────────────────────────────────────────────────────────────────────
// SHA-1  (FIPS 180-4), implemented from scratch over byte arrays.
// ─────────────────────────────────────────────────────────────────────────────

// 32-bit left rotate.
function rotl(x, n) { return ((x << n) | (x >>> (32 - n))) >>> 0; }

/**
 * SHA-1 of a Uint8Array (or Array of bytes). Returns a 40-char lowercase hex
 * string. Processes the message in 512-bit (64-byte) blocks with the standard
 * 80-round compression and length padding.
 */
function sha1(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = Uint8Array.from(bytes);
  const ml = bytes.length;                 // message length in bytes
  const bitLen = ml * 8;

  // Padded length: message + 0x80 + zeros + 8-byte big-endian bit length,
  // rounded up to a multiple of 64.
  const withOne = ml + 1;
  const total = withOne + ((56 - (withOne % 64) + 64) % 64) + 8;
  const msg = new Uint8Array(total);
  msg.set(bytes, 0);
  msg[ml] = 0x80;
  // 64-bit big-endian length in the final 8 bytes. bitLen fits in 53 bits
  // (JS safe integer), which is plenty for our in-memory objects, so the top
  // 3 bytes are always zero and we write the low 5.
  msg[total - 1] = bitLen & 0xff;
  msg[total - 2] = (bitLen >>> 8) & 0xff;
  msg[total - 3] = (bitLen >>> 16) & 0xff;
  msg[total - 4] = (bitLen >>> 24) & 0xff;
  msg[total - 5] = Math.floor(bitLen / 0x100000000) & 0xff;

  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE,
      h3 = 0x10325476, h4 = 0xC3D2E1F0;

  const w = new Int32Array(80);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (msg[off + i * 4] << 24) | (msg[off + i * 4 + 1] << 16) |
             (msg[off + i * 4 + 2] << 8) | (msg[off + i * 4 + 3]);
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20)      { f = (b & c) | (~b & d);          k = 0x5A827999; }
      else if (i < 40) { f = b ^ c ^ d;                   k = 0x6ED9EBA1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
      else             { f = b ^ c ^ d;                   k = 0xCA62C1D6; }
      const t = (rotl(a, 5) + f + e + k + (w[i] >>> 0)) >>> 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

// ─────────────────────────────────────────────────────────────────────────────
// Byte / hex / utf-8 helpers (no TextEncoder dependency, so this runs the same
// in Node and the browser).
// ─────────────────────────────────────────────────────────────────────────────

/** UTF-8 encode a JS string to a Uint8Array. */
function utf8(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f)); }
    else if (c >= 0xd800 && c <= 0xdbff) {           // surrogate pair
      const c2 = str.charCodeAt(++i);
      c = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f),
               0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f)); }
  }
  return Uint8Array.from(out);
}

/** UTF-8 decode a Uint8Array back to a JS string. */
function fromUtf8(bytes) {
  let out = '', i = 0;
  while (i < bytes.length) {
    const c = bytes[i++];
    if (c < 0x80) out += String.fromCharCode(c);
    else if (c < 0xe0) out += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else if (c < 0xf0) out += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else {
      let cp = ((c & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

/** Concatenate Uint8Arrays. */
function concatBytes(arrs) {
  let n = 0;
  for (const a of arrs) n += a.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

/** 40-char hex → 20-byte Uint8Array. */
function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}
/** Uint8Array → hex. */
function bytesToHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

// ─────────────────────────────────────────────────────────────────────────────
// Git object framing.  id = SHA1("<type> <len>\0" + content)
// ─────────────────────────────────────────────────────────────────────────────

/** Build the full "loose object" bytes:  "<type> <len>\0" + content. */
function frameObject(type, content) {
  if (!(content instanceof Uint8Array)) content = utf8(String(content));
  const hb = utf8(`${type} ${content.length}`);   // header, without the NUL
  const framed = new Uint8Array(hb.length + 1 + content.length);
  framed.set(hb, 0);
  framed[hb.length] = 0;                            // the NUL separator
  framed.set(content, hb.length + 1);
  return framed;
}

/** The object id (SHA-1 hex) of content stored under `type`. */
function hashObject(type, content) {
  return sha1(frameObject(type, content));
}

/** Split framed object bytes back into { type, content }. */
function parseObject(framed) {
  let i = 0;
  while (framed[i] !== 0x20) i++;             // space after type
  const type = fromUtf8(framed.subarray(0, i));
  let j = i + 1;
  while (framed[j] !== 0) j++;                // NUL after length
  const len = parseInt(fromUtf8(framed.subarray(i + 1, j)), 10);
  const content = framed.subarray(j + 1, j + 1 + len);
  return { type, content };
}

// ── Tree encoding ────────────────────────────────────────────────────────────
// A tree is a sorted list of entries. Each entry:  "<mode> <name>\0" + 20 raw
// sha bytes. Git sorts entries by name, but with the subtlety that a tree
// (directory) entry sorts as if its name had a trailing "/". Modes: 100644
// (file), 100755 (executable), 120000 (symlink), 40000 (subtree).

const MODE_FILE = '100644';
const MODE_EXEC = '100755';
const MODE_TREE = '40000';

/** Sort key matching git: directories compare as if they end in "/". */
function treeSortKey(e) { return e.mode === MODE_TREE ? e.name + '/' : e.name; }

/** Serialize tree entries [{mode,name,hash}] to object content bytes. */
function encodeTree(entries) {
  const sorted = entries.slice().sort((a, b) => {
    const ka = treeSortKey(a), kb = treeSortKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  const parts = [];
  for (const e of sorted) {
    parts.push(utf8(`${e.mode} ${e.name}`));
    parts.push(Uint8Array.of(0));
    parts.push(hexToBytes(e.hash));
  }
  return concatBytes(parts);
}

/** Parse tree object content back to [{mode,name,hash}]. */
function decodeTree(content) {
  const entries = [];
  let i = 0;
  while (i < content.length) {
    let sp = i;
    while (content[sp] !== 0x20) sp++;
    const mode = fromUtf8(content.subarray(i, sp));
    let nul = sp + 1;
    while (content[nul] !== 0) nul++;
    const name = fromUtf8(content.subarray(sp + 1, nul));
    const hash = bytesToHex(content.subarray(nul + 1, nul + 21));
    entries.push({ mode, name, hash });
    i = nul + 21;
  }
  return entries;
}

// ── Commit encoding ──────────────────────────────────────────────────────────

function fmtPerson(p) {
  // "Name <email> <unix-seconds> <±HHMM>"
  return `${p.name} <${p.email}> ${p.time} ${p.tz}`;
}

/** Serialize a commit object to content bytes. */
function encodeCommit({ tree, parents = [], author, committer, message }) {
  let s = `tree ${tree}\n`;
  for (const p of parents) s += `parent ${p}\n`;
  s += `author ${fmtPerson(author)}\n`;
  s += `committer ${fmtPerson(committer || author)}\n`;
  s += `\n${message}`;
  if (!s.endsWith('\n')) s += '\n';
  return utf8(s);
}

/** Parse a commit object's content. */
function decodeCommit(content) {
  const text = fromUtf8(content);
  const nl = text.indexOf('\n\n');
  const head = text.slice(0, nl);
  const message = text.slice(nl + 2);
  const out = { parents: [], message };
  for (const line of head.split('\n')) {
    const sp = line.indexOf(' ');
    const key = line.slice(0, sp), val = line.slice(sp + 1);
    if (key === 'tree') out.tree = val;
    else if (key === 'parent') out.parents.push(val);
    else if (key === 'author') out.author = parsePerson(val);
    else if (key === 'committer') out.committer = parsePerson(val);
  }
  return out;
}

function parsePerson(s) {
  const m = s.match(/^(.*) <([^>]*)> (\d+) ([+-]\d{4})$/);
  if (!m) return { name: s, email: '', time: 0, tz: '+0000' };
  return { name: m[1], email: m[2], time: parseInt(m[3], 10), tz: m[4] };
}

// ─────────────────────────────────────────────────────────────────────────────
// LCS-based line diff (the tiny "build your own diff" inside git).
// ─────────────────────────────────────────────────────────────────────────────

/** Longest-common-subsequence of two arrays → list of {ai,bi} matched pairs. */
function lcs(a, b) {
  const n = a.length, m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push({ ai: i, bi: j }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

function splitLines(s) {
  if (s === '') return [];
  const lines = s.split('\n');
  if (lines[lines.length - 1] === '') lines.pop(); // trailing newline
  return lines;
}

/**
 * Line diff of two strings → an array of ops: {op:' '|'-'|'+', line}.
 * '-' = removed from a, '+' = added in b, ' ' = common context.
 */
function diffLines(aStr, bStr) {
  const a = splitLines(aStr), b = splitLines(bStr);
  const pairs = lcs(a, b);
  const ops = [];
  let i = 0, j = 0;
  for (const { ai, bi } of pairs) {
    while (i < ai) ops.push({ op: '-', line: a[i++] });
    while (j < bi) ops.push({ op: '+', line: b[j++] });
    ops.push({ op: ' ', line: a[ai] }); i++; j++;
  }
  while (i < a.length) ops.push({ op: '-', line: a[i++] });
  while (j < b.length) ops.push({ op: '+', line: b[j++] });
  return ops;
}

/** Render a diff op list as a unified-ish text block. */
function formatDiff(ops) {
  return ops.map((o) => o.op + (o.op === ' ' ? ' ' : '') + o.line).join('\n');
}

/**
 * A three-way line merge (the core of `git merge`). Given base/ours/theirs
 * strings, produce { text, conflicts }. Non-overlapping changes from both sides
 * are combined; overlapping ones become conflict markers.
 */
function merge3(base, ours, theirs) {
  const o = diffLines(base, ours);   // base → ours
  const t = diffLines(base, theirs); // base → theirs
  // Walk both diffs in lockstep over the base lines, collecting hunks.
  const baseLines = splitLines(base);
  // Build, per base line index, what each side maps it to.
  function sideOps(ops) {
    // Returns { context: [{baseIdx, outLines}], tail } — simplified: a list
    // keyed by base index with inserted-before lines and whether kept.
    const res = { before: new Map(), kept: new Set(), tail: [] };
    let bi = 0;
    let pending = [];
    for (const op of ops) {
      if (op.op === '+') pending.push(op.line);
      else if (op.op === ' ') { res.before.set(bi, pending); res.kept.add(bi); pending = []; bi++; }
      else /* '-' */ { res.before.set(bi, pending); pending = []; bi++; }
    }
    res.tail = pending;
    return res;
  }
  const O = sideOps(o), T = sideOps(t);
  const out = [];
  let conflicts = 0;
  function joinBefore(i) {
    const a = O.before.get(i) || [], b = T.before.get(i) || [];
    if (a.length === 0 && b.length === 0) return;
    if (sameArr(a, b)) { out.push(...a); return; }
    if (a.length === 0) { out.push(...b); return; }
    if (b.length === 0) { out.push(...a); return; }
    // both inserted different content → conflict
    conflicts++;
    out.push('<<<<<<< ours', ...a, '=======', ...b, '>>>>>>> theirs');
  }
  for (let i = 0; i < baseLines.length; i++) {
    joinBefore(i);
    const keptO = O.kept.has(i), keptT = T.kept.has(i);
    if (keptO && keptT) out.push(baseLines[i]);
    else if (keptO !== keptT) { /* one side deleted it → take the deletion */ }
    else { /* both deleted → gone */ }
  }
  // trailing inserts after the last base line
  {
    const a = O.tail, b = T.tail;
    if (sameArr(a, b)) out.push(...a);
    else if (a.length === 0) out.push(...b);
    else if (b.length === 0) out.push(...a);
    else { conflicts++; out.push('<<<<<<< ours', ...a, '=======', ...b, '>>>>>>> theirs'); }
  }
  return { text: out.length ? out.join('\n') + '\n' : '', conflicts };
}

function sameArr(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// The repository: object store + index + refs + working tree, all in memory.
// ─────────────────────────────────────────────────────────────────────────────

class Repo {
  constructor() {
    this.objects = new Map();          // id(hex) → { type, content:Uint8Array }
    this.index = new Map();            // path → { hash, mode }  (staging area)
    this.work = new Map();             // path → string          (working tree)
    this.refs = new Map();             // "refs/heads/x" → commit id
    this.head = 'ref: refs/heads/main';// symbolic ref or a raw id (detached)
    // Default identity; override per-commit for determinism.
    this.config = {
      name: 'Twig User', email: 'twig@example.com',
      time: 1700000000, tz: '+0000',
    };
  }

  // ── object store ──────────────────────────────────────────────────────────

  /** Store content under `type`, return its id. Idempotent (content-addressed). */
  store(type, content) {
    if (!(content instanceof Uint8Array)) content = utf8(String(content));
    const id = hashObject(type, content);
    if (!this.objects.has(id)) this.objects.set(id, { type, content });
    return id;
  }
  has(id) { return this.objects.has(id); }
  read(id) {
    const o = this.objects.get(this.expand(id));
    if (!o) throw new Error(`object not found: ${id}`);
    return o;
  }
  /** Resolve an unambiguous short id (≥4 hex chars) to a full id. */
  expand(id) {
    if (this.objects.has(id)) return id;
    if (id.length >= 4 && id.length < 40) {
      const m = [...this.objects.keys()].filter((k) => k.startsWith(id));
      if (m.length === 1) return m[0];
      if (m.length > 1) throw new Error(`ambiguous object id: ${id}`);
    }
    return id;
  }

  writeBlob(content) { return this.store('blob', content); }
  writeTree(entries) { return this.store('tree', encodeTree(entries)); }
  writeCommit(c)     { return this.store('commit', encodeCommit(c)); }

  catBlob(id)   { return fromUtf8(this.read(id).content); }
  catTree(id)   { return decodeTree(this.read(id).content); }
  catCommit(id) { return decodeCommit(this.read(id).content); }

  // ── working tree + index ────────────────────────────────────────────────────

  /** Set a working-tree file's content (does not stage it). */
  writeFile(path, content) { this.work.set(path, content); return this; }
  removeFile(path) { this.work.delete(path); return this; }

  /** Stage a working-tree path (git add). "." stages everything. */
  add(path) {
    const paths = path === '.' ? [...this.work.keys()] : [path];
    for (const p of paths) {
      if (!this.work.has(p)) throw new Error(`pathspec '${p}' did not match any file`);
      const hash = this.writeBlob(utf8(this.work.get(p)));
      this.index.set(p, { hash, mode: MODE_FILE });
    }
    // Staging a deleted file removes it from the index.
    if (path !== '.' && !this.work.has(path)) this.index.delete(path);
    return this;
  }

  /** Unstage everything (reset the index to the working set is NOT done here). */
  rm(path) { this.index.delete(path); this.work.delete(path); return this; }

  /**
   * Build a (possibly nested) tree from the index and return the root tree id.
   * Paths with "/" become nested subtrees, exactly like git.
   */
  writeTreeFromIndex() {
    const root = {};                      // nested dir map
    for (const [p, { hash, mode }] of this.index) {
      const parts = p.split('/');
      let node = root;
      for (let i = 0; i < parts.length - 1; i++) {
        node.dirs = node.dirs || {};
        node.dirs[parts[i]] = node.dirs[parts[i]] || {};
        node = node.dirs[parts[i]];
      }
      node.files = node.files || {};
      node.files[parts[parts.length - 1]] = { hash, mode };
    }
    const build = (node) => {
      const entries = [];
      if (node.files) for (const [name, f] of Object.entries(node.files))
        entries.push({ mode: f.mode, name, hash: f.hash });
      if (node.dirs) for (const [name, d] of Object.entries(node.dirs))
        entries.push({ mode: MODE_TREE, name, hash: build(d) });
      return this.writeTree(entries);
    };
    return build(root);
  }

  /** Flatten a tree id into a Map(path → blob id), recursing subtrees. */
  readTreeFlat(treeId, prefix = '') {
    const out = new Map();
    for (const e of this.catTree(treeId)) {
      const p = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.mode === MODE_TREE) for (const [k, v] of this.readTreeFlat(e.hash, p)) out.set(k, v);
      else out.set(p, e.hash);
    }
    return out;
  }

  // ── refs / HEAD ──────────────────────────────────────────────────────────────

  headRef() { return this.head.startsWith('ref: ') ? this.head.slice(5) : null; }
  /** The commit id HEAD points at, or null on an unborn branch. */
  headCommit() {
    const r = this.headRef();
    if (r) return this.refs.get(r) || null;
    return this.head || null;              // detached: head is a raw id
  }
  currentBranch() {
    const r = this.headRef();
    return r ? r.replace('refs/heads/', '') : null;  // null when detached
  }
  branches() { return [...this.refs.keys()].filter((r) => r.startsWith('refs/heads/')).map((r) => r.replace('refs/heads/', '')); }

  setHeadCommit(id) {
    const r = this.headRef();
    if (r) this.refs.set(r, id);
    else this.head = id;
  }

  /** Resolve a revision name (branch, HEAD, or object id) to a commit id. */
  resolve(rev) {
    if (rev === 'HEAD') return this.headCommit();
    if (this.refs.has('refs/heads/' + rev)) return this.refs.get('refs/heads/' + rev);
    if (this.refs.has(rev)) return this.refs.get(rev);
    const id = this.expand(rev);
    if (this.objects.has(id)) return id;
    throw new Error(`unknown revision: ${rev}`);
  }

  // ── commit / log ─────────────────────────────────────────────────────────────

  /** Record the index as a new commit. Returns the commit id. */
  commit(message, opts = {}) {
    const tree = this.writeTreeFromIndex();
    const parent = this.headCommit();
    const parents = opts.parents || (parent ? [parent] : []);
    const person = {
      name: opts.name || this.config.name,
      email: opts.email || this.config.email,
      time: opts.time != null ? opts.time : this.config.time,
      tz: opts.tz || this.config.tz,
    };
    const id = this.writeCommit({ tree, parents, author: person, committer: person, message });
    this.setHeadCommit(id);
    return id;
  }

  /** Walk the first-parent... actually full ancestry in topo-ish order from a tip. */
  log(rev = 'HEAD') {
    const start = rev === 'HEAD' ? this.headCommit() : this.resolve(rev);
    const out = [];
    const seen = new Set();
    const stack = start ? [start] : [];
    // Simple reverse-chronological-ish walk by following parents breadth-first,
    // but preserving a stable order along the first-parent spine first.
    const order = [];
    (function walk(repo, id) {
      if (!id || seen.has(id)) return;
      seen.add(id);
      order.push(id);
      const c = repo.catCommit(id);
      for (const p of c.parents) walk(repo, p);
    })(this, start);
    for (const id of order) out.push({ id, ...this.catCommit(id) });
    void stack;
    return out;
  }

  // ── ancestry / merge-base ─────────────────────────────────────────────────────

  /** All ancestor commit ids of `id` (inclusive). */
  ancestors(id) {
    const set = new Set();
    const stack = [id];
    while (stack.length) {
      const c = stack.pop();
      if (!c || set.has(c)) continue;
      set.add(c);
      for (const p of this.catCommit(c).parents) stack.push(p);
    }
    return set;
  }

  /** Lowest common ancestor of two commits (a merge base), or null. */
  mergeBase(a, b) {
    const ancA = this.ancestors(a);
    // BFS from b, first ancestor also in ancA is a merge base.
    const visited = new Set();
    const queue = [b];
    while (queue.length) {
      const c = queue.shift();
      if (!c || visited.has(c)) continue;
      visited.add(c);
      if (ancA.has(c)) return c;
      for (const p of this.catCommit(c).parents) queue.push(p);
    }
    return null;
  }

  isAncestor(anc, desc) { return this.ancestors(desc).has(anc); }

  // ── branches / checkout ────────────────────────────────────────────────────────

  branch(name, at) {
    if (this.refs.has('refs/heads/' + name)) throw new Error(`branch '${name}' already exists`);
    const id = at ? this.resolve(at) : this.headCommit();
    if (!id) throw new Error('cannot create a branch with no commits yet');
    this.refs.set('refs/heads/' + name, id);
    return id;
  }

  /** Switch HEAD to a branch (or detach onto a commit) and load its tree into
   *  the index + working tree. */
  checkout(name, { create = false } = {}) {
    if (create) this.branch(name);
    let commitId;
    if (this.refs.has('refs/heads/' + name)) { this.head = 'ref: refs/heads/' + name; commitId = this.refs.get('refs/heads/' + name); }
    else { commitId = this.resolve(name); this.head = commitId; } // detached
    // Materialize the commit's tree into index + working tree.
    this.index.clear();
    this.work.clear();
    if (commitId) {
      const { tree } = this.catCommit(commitId);
      for (const [p, hash] of this.readTreeFlat(tree)) {
        this.index.set(p, { hash, mode: MODE_FILE });
        this.work.set(p, this.catBlob(hash));
      }
    }
    return commitId;
  }

  // ── status ────────────────────────────────────────────────────────────────────

  /** Compare HEAD tree ↔ index ↔ working tree. */
  status() {
    const headCommit = this.headCommit();
    const headTree = headCommit ? this.readTreeFlat(this.catCommit(headCommit).tree) : new Map();
    const staged = [], modified = [], untracked = [], deleted = [];
    // staged: index differs from HEAD
    for (const [p, { hash }] of this.index) {
      if (!headTree.has(p)) staged.push({ path: p, kind: 'new' });
      else if (headTree.get(p) !== hash) staged.push({ path: p, kind: 'modified' });
    }
    for (const [p] of headTree) if (!this.index.has(p)) staged.push({ path: p, kind: 'deleted' });
    // working tree vs index
    for (const [p, content] of this.work) {
      if (!this.index.has(p)) { untracked.push(p); continue; }
      if (hashObject('blob', utf8(content)) !== this.index.get(p).hash) modified.push(p);
    }
    for (const [p] of this.index) if (!this.work.has(p)) deleted.push(p);
    return { branch: this.currentBranch(), staged, modified, untracked, deleted, head: headCommit };
  }

  // ── merge ──────────────────────────────────────────────────────────────────────

  /**
   * Merge another branch/commit into HEAD. Fast-forwards when possible;
   * otherwise performs a three-way tree merge and commits (or reports
   * conflicts without committing). Returns a result descriptor.
   */
  merge(otherRev, opts = {}) {
    const ours = this.headCommit();
    const theirs = this.resolve(otherRev);
    if (!ours) { this.setHeadCommit(theirs); this.checkout(this.currentBranch() || theirs); return { type: 'unborn', commit: theirs }; }
    if (ours === theirs) return { type: 'up-to-date', commit: ours };
    if (this.isAncestor(ours, theirs)) {           // fast-forward
      this.setHeadCommit(theirs);
      this._materialize(theirs);
      return { type: 'fast-forward', commit: theirs };
    }
    if (this.isAncestor(theirs, ours)) return { type: 'up-to-date', commit: ours };

    const base = this.mergeBase(ours, theirs);
    const baseTree = base ? this.readTreeFlat(this.catCommit(base).tree) : new Map();
    const ourTree  = this.readTreeFlat(this.catCommit(ours).tree);
    const theirTree = this.readTreeFlat(this.catCommit(theirs).tree);
    const allPaths = new Set([...baseTree.keys(), ...ourTree.keys(), ...theirTree.keys()]);
    const merged = new Map();
    let conflicts = 0;
    for (const p of allPaths) {
      const bo = baseTree.get(p), oo = ourTree.get(p), to = theirTree.get(p);
      if (oo === to) { if (oo) merged.set(p, oo); continue; }           // same (incl. both deleted)
      if (oo === bo) { if (to) merged.set(p, to); continue; }           // only theirs changed
      if (to === bo) { if (oo) merged.set(p, oo); continue; }           // only ours changed
      // both changed differently → three-way content merge
      const baseC = bo ? this.catBlob(bo) : '';
      const ourC  = oo ? this.catBlob(oo) : '';
      const theirC = to ? this.catBlob(to) : '';
      const m = merge3(baseC, ourC, theirC);
      conflicts += m.conflicts;
      merged.set(p, this.writeBlob(utf8(m.text)));
    }
    // Load merged content into index + work.
    this.index.clear(); this.work.clear();
    for (const [p, hash] of merged) { this.index.set(p, { hash, mode: MODE_FILE }); this.work.set(p, this.catBlob(hash)); }
    if (conflicts > 0 && !opts.commitOnConflict) return { type: 'conflict', conflicts, paths: [...merged.keys()] };
    const message = opts.message || `Merge commit ${theirs.slice(0, 7)}`;
    const id = this.commit(message, { parents: [ours, theirs], ...opts });
    return { type: 'merge', commit: id, conflicts };
  }

  _materialize(commitId) {
    this.index.clear(); this.work.clear();
    const { tree } = this.catCommit(commitId);
    for (const [p, hash] of this.readTreeFlat(tree)) { this.index.set(p, { hash, mode: MODE_FILE }); this.work.set(p, this.catBlob(hash)); }
  }

  // ── diff ─────────────────────────────────────────────────────────────────────

  /** Diff two revisions' trees → [{path, status, ops}] per changed file. */
  diff(revA, revB) {
    const ta = this.readTreeFlat(this.catCommit(this.resolve(revA)).tree);
    const tb = this.readTreeFlat(this.catCommit(this.resolve(revB)).tree);
    return this._treeDiff(ta, tb);
  }

  /** Diff HEAD's tree against the working tree. */
  diffWork() {
    const headCommit = this.headCommit();
    const ta = headCommit ? this.readTreeFlat(this.catCommit(headCommit).tree) : new Map();
    const tb = new Map();
    for (const [p, c] of this.work) tb.set(p, hashObject('blob', utf8(c)));
    // Build a content resolver that prefers the working tree for side B.
    return this._treeDiff(ta, tb, (id, path, side) => side === 'b' ? this.work.get(path) : this.catBlob(id));
  }

  _treeDiff(ta, tb, resolve) {
    resolve = resolve || ((id) => this.catBlob(id));
    const paths = new Set([...ta.keys(), ...tb.keys()]);
    const out = [];
    for (const p of [...paths].sort()) {
      const a = ta.get(p), b = tb.get(p);
      if (a === b) continue;
      const status = !a ? 'added' : !b ? 'deleted' : 'modified';
      const aC = a ? resolve(a, p, 'a') : '';
      const bC = b ? resolve(b, p, 'b') : '';
      out.push({ path: p, status, ops: diffLines(aC, bC) });
    }
    return out;
  }
}

// Published git anchors — Twig reproduces these exactly (see tests + README).
const KNOWN = {
  EMPTY_BLOB: 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
  EMPTY_TREE: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  TEST_CONTENT_BLOB: 'd670460b4b4aece5915caf5c68d12f560a9fe3e4', // blob "test content\n"
  // The entire Pro Git "Git Objects" walk-through, reproduced bit-for-bit:
  VERSION_1_BLOB: '83baae61804e65cc73a7201a7252750c76066a30', // blob "version 1\n"
  VERSION_2_BLOB: '1f7a7a472abf3dd9643fd615f6da379c4acb3e3a', // blob "version 2\n"
  NEW_FILE_BLOB:  'fa49b077972391ad58037050f2a75f74e3671e92', // blob "new file\n"
  TREE_V1:        'd8329fc1cc938780ffdd9f94e0d364e0ea74f579', // tree{ test.txt→v1 }
  TREE_NEW_TEST:  '0155eb4229851634a0f03eb265b69f5a2d56f341', // tree{ new.txt, test.txt→v2 }
};

const api = {
  sha1, utf8, fromUtf8, concatBytes, hexToBytes, bytesToHex,
  frameObject, hashObject, parseObject,
  encodeTree, decodeTree, encodeCommit, decodeCommit,
  MODE_FILE, MODE_EXEC, MODE_TREE,
  lcs, diffLines, formatDiff, merge3, splitLines,
  Repo, KNOWN,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.Twig = api;
