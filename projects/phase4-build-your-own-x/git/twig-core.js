'use strict';
/*
 * twig-core.js — Twig, a tiny content-addressable version control system
 * written from scratch, with NO dependencies (no Node `crypto`, no `zlib`, no
 * git binary) and no DOM in the core. It is part of Source 4 —
 * build-your-own-x — of the automated AppIdeasAutomated routine, built from the
 * "Build your own Git" category.
 *
 * WHAT MAKES IT REAL
 *   - SHA-1 is implemented here from scratch (see `sha1`), so object IDs are
 *     computed by hand.
 *   - Objects are hashed in git's exact canonical form —  "<type> <len>\0<body>"
 *     — and trees use git's exact binary entry layout and sort order, so the
 *     40-hex object IDs Twig produces are BYTE-IDENTICAL to the ones the real
 *     `git` binary produces for the same content. That gives the test suite a
 *     genuine external oracle (`git hash-object`, `git write-tree`).
 *
 * HONEST DIFFERENCES FROM GIT (documented, not hidden)
 *   - Objects are stored UNCOMPRESSED. Real git zlib-deflates each loose object;
 *     Twig writes the raw canonical bytes. The SHA-1 is taken over the same
 *     uncompressed canonical form git hashes, so IDs match exactly — only the
 *     bytes on disk differ. (Implementing DEFLATE was out of scope for one day.)
 *   - The staging index is a small text file, not git's binary index format.
 *   The object model, the hashing, and the tree encoding — the parts that define
 *   a commit's identity — are the authentic parts.
 *
 * The core talks to a pluggable FileSystem (see MemFS) so the exact same code
 * runs against an in-memory tree in the browser/tests and against Node's `fs`
 * in the CLI.
 */

/* ───────────────────────────── byte helpers ───────────────────────────── */

// UTF-8 encode a JS string to a Uint8Array, without TextEncoder (keep it honest
// and dependency-light; works identically in Node and the browser).
function enc(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff) {
      // high surrogate — combine with the following low surrogate
      const lo = str.charCodeAt(++i);
      c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00);
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f),
               0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return Uint8Array.from(out);
}

// UTF-8 decode a Uint8Array back to a JS string.
function dec(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    if (b < 0x80) { out += String.fromCharCode(b); i += 1; }
    else if (b >= 0xf0) {
      const cp = ((b & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) |
                 ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      const u = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 0x3ff));
      i += 4;
    } else if (b >= 0xe0) {
      out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f));
      i += 3;
    } else {
      out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    }
  }
  return out;
}

function concatBytes(chunks) {
  let n = 0;
  for (const c of chunks) n += c.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

function toHex(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
  return s;
}

function fromHex(hex) {
  if (hex.length % 2) throw new TwigError('bad hex length');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/* ───────────────────────────── SHA-1 (from scratch) ─────────────────────
 * A direct implementation of RFC 3174 / FIPS 180-1 over a Uint8Array. No
 * Node `crypto`, no WebCrypto. Returns the 20-byte digest.
 */

function sha1(bytes) {
  // 32-bit left rotate
  const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;

  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE,
      h3 = 0x10325476, h4 = 0xC3D2E1F0;

  const ml = bytes.length;            // message length in bytes
  // Padded length: message + 0x80 + zeros + 8-byte length, up to a 64-byte block.
  const withOne = ml + 1;
  const total = withOne + ((56 - (withOne % 64) + 64) % 64) + 8;
  const msg = new Uint8Array(total);
  msg.set(bytes, 0);
  msg[ml] = 0x80;
  // 64-bit big-endian bit length (we only need the low 53 bits safely via math)
  const bitLenHi = Math.floor((ml * 8) / 0x100000000);
  const bitLenLo = (ml * 8) >>> 0;
  const dv = (i, v) => {
    msg[i] = (v >>> 24) & 0xff; msg[i + 1] = (v >>> 16) & 0xff;
    msg[i + 2] = (v >>> 8) & 0xff; msg[i + 3] = v & 0xff;
  };
  dv(total - 8, bitLenHi >>> 0);
  dv(total - 4, bitLenLo);

  const w = new Int32Array(80);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (msg[off + i * 4] << 24) | (msg[off + i * 4 + 1] << 16) |
             (msg[off + i * 4 + 2] << 8) | (msg[off + i * 4 + 3]);
    }
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);

    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
      else { f = b ^ c ^ d; k = 0xCA62C1D6; }
      const t = (rotl(a, 5) + f + e + k + (w[i] >>> 0)) >>> 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const put = (i, v) => {
    out[i] = (v >>> 24) & 0xff; out[i + 1] = (v >>> 16) & 0xff;
    out[i + 2] = (v >>> 8) & 0xff; out[i + 3] = v & 0xff;
  };
  put(0, h0); put(4, h1); put(8, h2); put(12, h3); put(16, h4);
  return out;
}

function sha1hex(bytes) { return toHex(sha1(bytes)); }

/* ───────────────────────────── git object format ────────────────────────
 * canonical object = "<type> <len>\0" + body, hashed with SHA-1. This is
 * exactly what `git hash-object` hashes, so IDs match the real git binary.
 */

function objectEncode(type, body) {
  return concatBytes([enc(`${type} ${body.length}\0`), body]);
}
function objectId(type, body) {
  return sha1hex(objectEncode(type, body));
}
function objectDecode(raw) {
  let i = 0;
  while (i < raw.length && raw[i] !== 0x20) i++;         // space
  const type = dec(raw.subarray(0, i));
  let j = ++i;
  while (j < raw.length && raw[j] !== 0x00) j++;         // NUL
  const size = parseInt(dec(raw.subarray(i, j)), 10);
  const body = raw.subarray(j + 1);
  if (body.length !== size) throw new TwigError(`object size mismatch: header ${size}, body ${body.length}`);
  return { type, body };
}

class TwigError extends Error {
  constructor(msg) { super(msg); this.name = 'TwigError'; }
}

/* ───────────────────────────── in-memory FileSystem ─────────────────────
 * A tiny POSIX-ish FS used by the browser playground and the tests. The CLI
 * supplies a Node-fs-backed adapter with the same shape. Paths use '/'.
 */

function normPath(p) {
  const parts = [];
  for (const seg of String(p).split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}
function dirOf(p) { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); }
function baseOf(p) { const i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
function joinPath(a, b) { a = normPath(a); b = normPath(b); return a ? (b ? a + '/' + b : a) : b; }

class MemFS {
  constructor() {
    this.files = new Map();   // path -> Uint8Array
    this.dirs = new Set(['']);
  }
  _asBytes(data) { return typeof data === 'string' ? enc(data) : data; }
  exists(p) { p = normPath(p); return this.files.has(p) || this.dirs.has(p); }
  isFile(p) { return this.files.has(normPath(p)); }
  isDir(p) { return this.dirs.has(normPath(p)); }
  mkdirp(p) {
    p = normPath(p);
    const parts = p.split('/').filter(Boolean);
    let cur = '';
    for (const s of parts) { cur = cur ? cur + '/' + s : s; this.dirs.add(cur); }
  }
  writeFile(p, data) {
    p = normPath(p);
    this.mkdirp(dirOf(p));
    this.files.set(p, this._asBytes(data));
  }
  readFile(p) {
    p = normPath(p);
    if (!this.files.has(p)) throw new TwigError(`no such file: ${p}`);
    return this.files.get(p);
  }
  readText(p) { return dec(this.readFile(p)); }
  rm(p) {
    p = normPath(p);
    this.files.delete(p);
  }
  readdir(p) {
    p = normPath(p);
    const out = new Set();
    const prefix = p ? p + '/' : '';
    for (const f of this.files.keys()) {
      if (f.startsWith(prefix) && f !== p) {
        const rest = f.slice(prefix.length);
        out.add(rest.split('/')[0]);
      }
    }
    for (const d of this.dirs) {
      if (d && d.startsWith(prefix) && d !== p) {
        const rest = d.slice(prefix.length);
        out.add(rest.split('/')[0]);
      }
    }
    return [...out].sort();
  }
  // Recursively list every file path under `p` (relative to `p`).
  walk(p, skipName) {
    p = normPath(p);
    const out = [];
    const prefix = p ? p + '/' : '';
    for (const f of this.files.keys()) {
      if (p === '' || f === p || f.startsWith(prefix)) {
        const rel = p ? f.slice(prefix.length) : f;
        if (rel === '') continue;
        if (skipName && rel.split('/')[0] === skipName) continue;
        out.push(rel);
      }
    }
    return out.sort();
  }
}

/* ───────────────────────────── the repository ───────────────────────────── */

const FILE_MODE = '100644';
const EXEC_MODE = '100755';
const TREE_MODE = '40000';

// git sorts tree entries by name, treating a subtree's name as if it had a
// trailing '/'. Replicate that exactly so our tree IDs match git's.
function treeSortKey(name, isTree) { return isTree ? name + '/' : name; }

class Repo {
  constructor(fs, root = '', gitdir = '.twig') {
    this.fs = fs;
    this.root = normPath(root);
    this.gitdir = gitdir;
  }
  _g(p) { return joinPath(joinPath(this.root, this.gitdir), p); }
  _w(p) { return joinPath(this.root, p); }

  initialized() { return this.fs.exists(this._g('HEAD')); }

  init() {
    if (this.initialized()) return false;
    this.fs.mkdirp(this._g('objects'));
    this.fs.mkdirp(this._g('refs/heads'));
    this.fs.writeFile(this._g('HEAD'), 'ref: refs/heads/main\n');
    return true;
  }
  _requireInit() { if (!this.initialized()) throw new TwigError('not a twig repository (run init)'); }

  /* ---- object store ---- */
  _objPath(sha) { return this._g(`objects/${sha.slice(0, 2)}/${sha.slice(2)}`); }
  hasObject(sha) { return this.fs.exists(this._objPath(sha)); }

  writeObject(type, body) {
    const sha = objectId(type, body);
    const p = this._objPath(sha);
    if (!this.fs.exists(p)) this.fs.writeFile(p, objectEncode(type, body)); // stored uncompressed
    return sha;
  }
  readObject(sha) {
    if (!this.hasObject(sha)) throw new TwigError(`object not found: ${sha}`);
    return objectDecode(this.fs.readFile(this._objPath(sha)));
  }

  // hash a blob; write it to the store unless {write:false}
  hashBlob(data, write = true) {
    const body = typeof data === 'string' ? enc(data) : data;
    return write ? this.writeObject('blob', body) : objectId('blob', body);
  }

  /* ---- refs & HEAD ---- */
  readHEAD() {
    const t = this.fs.readText(this._g('HEAD')).trim();
    if (t.startsWith('ref:')) return { type: 'ref', ref: t.slice(4).trim() };
    return { type: 'sha', sha: t };
  }
  readRef(ref) {
    const p = this._g(ref);
    if (!this.fs.exists(p)) return null;
    return this.fs.readText(p).trim();
  }
  updateRef(ref, sha) { this.fs.writeFile(this._g(ref), sha + '\n'); }

  currentBranch() {
    const h = this.readHEAD();
    if (h.type === 'ref' && h.ref.startsWith('refs/heads/')) return h.ref.slice('refs/heads/'.length);
    return null; // detached
  }
  resolveHEAD() {
    const h = this.readHEAD();
    return h.type === 'ref' ? this.readRef(h.ref) : h.sha;
  }
  // Resolve a name (branch, HEAD, or full/short sha) to a commit sha.
  resolve(name) {
    if (!name || name === 'HEAD') return this.resolveHEAD();
    const asBranch = this.readRef('refs/heads/' + name);
    if (asBranch) return asBranch;
    if (/^[0-9a-f]{40}$/.test(name)) return name;
    if (/^[0-9a-f]{4,39}$/.test(name)) { // short sha prefix
      // scan objects dir
      const dir = this._g('objects/' + name.slice(0, 2));
      if (this.fs.exists(dir)) {
        for (const f of this.fs.readdir(dir)) {
          const full = name.slice(0, 2) + f;
          if (full.startsWith(name)) return full;
        }
      }
    }
    return null;
  }

  listBranches() {
    const dir = this._g('refs/heads');
    if (!this.fs.exists(dir)) return [];
    return this.fs.readdir(dir).sort();
  }
  branch(name, sha) {
    if (this.readRef('refs/heads/' + name)) throw new TwigError(`branch already exists: ${name}`);
    const target = sha || this.resolveHEAD();
    if (!target) throw new TwigError('cannot create a branch with no commits yet');
    this.updateRef('refs/heads/' + name, target);
  }

  /* ---- staging index (simple text format: "<mode> <sha> <path>") ---- */
  readIndex() {
    const m = new Map();
    const p = this._g('index');
    if (!this.fs.exists(p)) return m;
    for (const line of this.fs.readText(p).split('\n')) {
      if (!line) continue;
      const sp = line.indexOf(' ');
      const sp2 = line.indexOf(' ', sp + 1);
      const mode = line.slice(0, sp);
      const sha = line.slice(sp + 1, sp2);
      const path = line.slice(sp2 + 1);
      m.set(path, { mode, sha });
    }
    return m;
  }
  writeIndex(map) {
    const lines = [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([path, e]) => `${e.mode} ${e.sha} ${path}`);
    this.fs.writeFile(this._g('index'), lines.join('\n') + (lines.length ? '\n' : ''));
  }

  // list all working-tree files (paths relative to root), excluding the gitdir
  workingFiles() { return this.fs.walk(this.root, this.gitdir); }

  /* ---- add ---- */
  add(pathspec) {
    this._requireInit();
    const index = this.readIndex();
    let targets;
    if (pathspec === '.' || pathspec === undefined || pathspec === '') {
      targets = this.workingFiles();
    } else {
      const norm = normPath(pathspec);
      if (this.fs.isDir(this._w(norm))) {
        targets = this.fs.walk(this._w(norm), null).map((r) => joinPath(norm, r));
      } else if (this.fs.isFile(this._w(norm))) {
        targets = [norm];
      } else {
        throw new TwigError(`pathspec did not match any file: ${pathspec}`);
      }
    }
    let n = 0;
    for (const path of targets) {
      const data = this.fs.readFile(this._w(path));
      const sha = this.writeObject('blob', data);
      index.set(path, { mode: FILE_MODE, sha });
      n++;
    }
    this.writeIndex(index);
    return { staged: n, files: targets };
  }

  unstage(path) {
    const index = this.readIndex();
    const had = index.delete(normPath(path));
    this.writeIndex(index);
    return had;
  }

  /* ---- trees ---- */
  // Build nested tree objects from a flat index map; returns root tree sha.
  writeTreeFromIndex(index) {
    // nested structure: {files: Map<name,{mode,sha}>, dirs: Map<name, node>}
    const root = { files: new Map(), dirs: new Map() };
    for (const [path, e] of index) {
      const parts = path.split('/');
      let node = root;
      for (let i = 0; i < parts.length - 1; i++) {
        const d = parts[i];
        if (!node.dirs.has(d)) node.dirs.set(d, { files: new Map(), dirs: new Map() });
        node = node.dirs.get(d);
      }
      node.files.set(parts[parts.length - 1], e);
    }
    const build = (node) => {
      const entries = [];
      for (const [name, e] of node.files) entries.push({ name, mode: e.mode, sha: e.sha, isTree: false });
      for (const [name, sub] of node.dirs) entries.push({ name, mode: TREE_MODE, sha: build(sub), isTree: true });
      entries.sort((a, b) => {
        const ka = treeSortKey(a.name, a.isTree), kb = treeSortKey(b.name, b.isTree);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
      const chunks = [];
      for (const e of entries) chunks.push(enc(`${e.mode} ${e.name}\0`), fromHex(e.sha));
      return this.writeObject('tree', concatBytes(chunks));
    };
    return build(root);
  }
  writeTree() { this._requireInit(); return this.writeTreeFromIndex(this.readIndex()); }

  readTree(sha) {
    const { type, body } = this.readObject(sha);
    if (type !== 'tree') throw new TwigError(`not a tree: ${sha} (${type})`);
    const entries = [];
    let i = 0;
    while (i < body.length) {
      let s = i;
      while (body[i] !== 0x20) i++;
      const mode = dec(body.subarray(s, i)); i++;
      s = i;
      while (body[i] !== 0x00) i++;
      const name = dec(body.subarray(s, i)); i++;
      const sha2 = toHex(body.subarray(i, i + 20)); i += 20;
      entries.push({ mode, name, sha: sha2, type: mode === TREE_MODE ? 'tree' : 'blob' });
    }
    return entries;
  }
  // Flatten a tree to Map<path,{mode,sha}> of blobs.
  treeToFlat(sha, prefix = '') {
    const out = new Map();
    for (const e of this.readTree(sha)) {
      const path = prefix ? prefix + '/' + e.name : e.name;
      if (e.type === 'tree') for (const [k, v] of this.treeToFlat(e.sha, path)) out.set(k, v);
      else out.set(path, { mode: e.mode, sha: e.sha });
    }
    return out;
  }

  /* ---- commit ---- */
  _formatPerson(p, when) {
    const name = p && p.name ? p.name : 'Twig User';
    const email = p && p.email ? p.email : 'twig@example.com';
    const ts = when && when.ts != null ? when.ts : Math.floor(Date.now() / 1000);
    const tz = when && when.tz != null ? when.tz : '+0000';
    return `${name} <${email}> ${ts} ${tz}`;
  }
  commit(message, opts = {}) {
    this._requireInit();
    const treeSha = this.writeTree();
    const parent = this.resolveHEAD();
    const when = opts.date || {};
    const author = this._formatPerson(opts.author, when);
    const committer = this._formatPerson(opts.committer || opts.author, when);
    const lines = [`tree ${treeSha}`];
    if (parent) lines.push(`parent ${parent}`);
    lines.push(`author ${author}`);
    lines.push(`committer ${committer}`);
    lines.push('');
    lines.push(message.replace(/\n*$/, '') + '\n');
    const body = enc(lines.join('\n'));
    const sha = this.writeObject('commit', body);
    const h = this.readHEAD();
    if (h.type === 'ref') this.updateRef(h.ref, sha);
    else this.fs.writeFile(this._g('HEAD'), sha + '\n');
    return sha;
  }
  readCommit(sha) {
    const { type, body } = this.readObject(sha);
    if (type !== 'commit') throw new TwigError(`not a commit: ${sha} (${type})`);
    const text = dec(body);
    const nl = text.indexOf('\n\n');
    const header = text.slice(0, nl);
    const message = text.slice(nl + 2).replace(/\n$/, '');
    const out = { tree: null, parents: [], author: null, committer: null, message, sha };
    for (const line of header.split('\n')) {
      const sp = line.indexOf(' ');
      const k = line.slice(0, sp), v = line.slice(sp + 1);
      if (k === 'tree') out.tree = v;
      else if (k === 'parent') out.parents.push(v);
      else if (k === 'author') out.author = v;
      else if (k === 'committer') out.committer = v;
    }
    return out;
  }
  log(start) {
    const first = start ? this.resolve(start) : this.resolveHEAD();
    const out = [];
    let sha = first;
    const seen = new Set();
    while (sha && !seen.has(sha)) {
      seen.add(sha);
      const c = this.readCommit(sha);
      out.push(c);
      sha = c.parents[0] || null;
    }
    return out;
  }

  /* ---- status ---- */
  status() {
    this._requireInit();
    const index = this.readIndex();
    const headSha = this.resolveHEAD();
    const headTree = headSha ? this.treeToFlat(this.readCommit(headSha).tree) : new Map();

    // working tree blob shas (not written)
    const work = new Map();
    for (const path of this.workingFiles()) {
      work.set(path, this.hashBlob(this.fs.readFile(this._w(path)), false));
    }

    const staged = { added: [], modified: [], deleted: [] };
    for (const [p, e] of index) {
      if (!headTree.has(p)) staged.added.push(p);
      else if (headTree.get(p).sha !== e.sha) staged.modified.push(p);
    }
    for (const p of headTree.keys()) if (!index.has(p)) staged.deleted.push(p);

    const unstaged = { modified: [], deleted: [] };
    const untracked = [];
    for (const [p, sha] of work) {
      if (!index.has(p)) untracked.push(p);
      else if (index.get(p).sha !== sha) unstaged.modified.push(p);
    }
    for (const p of index.keys()) if (!work.has(p)) unstaged.deleted.push(p);

    const sort = (o) => { for (const k in o) o[k].sort(); return o; };
    return {
      branch: this.currentBranch(),
      detached: this.currentBranch() === null,
      head: headSha,
      staged: sort(staged),
      unstaged: sort(unstaged),
      untracked: untracked.sort(),
      clean: staged.added.length + staged.modified.length + staged.deleted.length +
             unstaged.modified.length + unstaged.deleted.length + untracked.length === 0,
    };
  }

  /* ---- checkout ---- */
  checkout(target) {
    this._requireInit();
    const commitSha = this.resolve(target);
    if (!commitSha) throw new TwigError(`cannot resolve: ${target}`);
    const newTree = this.treeToFlat(this.readCommit(commitSha).tree);
    const oldIndex = this.readIndex();
    // remove tracked files that are not in the target tree
    for (const p of oldIndex.keys()) if (!newTree.has(p)) this.fs.rm(this._w(p));
    // write every file from the target tree
    const newIndex = new Map();
    for (const [p, e] of newTree) {
      const { body } = this.readObject(e.sha);
      this.fs.writeFile(this._w(p), body);
      newIndex.set(p, { mode: e.mode, sha: e.sha });
    }
    this.writeIndex(newIndex);
    // move HEAD: a branch name attaches HEAD to it; anything else detaches
    if (this.readRef('refs/heads/' + target)) this.fs.writeFile(this._g('HEAD'), `ref: refs/heads/${target}\n`);
    else this.fs.writeFile(this._g('HEAD'), commitSha + '\n');
    return { commit: commitSha, files: [...newTree.keys()] };
  }

  /* ---- cat-file / ls-tree ---- */
  catFile(sha) {
    const full = this.resolve(sha) && /^[0-9a-f]{40}$/.test(this.resolve(sha)) ? this.resolve(sha) : sha;
    const { type, body } = this.readObject(full);
    return { type, size: body.length, body };
  }
}

/* ───────────────────────────── line diff (LCS) ──────────────────────────
 * A small Myers-free LCS diff for displaying changes. Returns an array of
 * { tag: ' '|'-'|'+', line } rows (git-ish, order-stable).
 */
function diffLines(a, b) {
  const A = a.length ? a.split('\n') : [];
  const B = b.length ? b.split('\n') : [];
  if (a.endsWith('\n')) A.pop();
  if (b.endsWith('\n')) B.pop();
  const n = A.length, m = B.length;
  // LCS table
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ tag: ' ', line: A[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ tag: '-', line: A[i] }); i++; }
    else { out.push({ tag: '+', line: B[j] }); j++; }
  }
  while (i < n) out.push({ tag: '-', line: A[i++] });
  while (j < m) out.push({ tag: '+', line: B[j++] });
  return out;
}
function formatDiff(rows) {
  return rows.map((r) => r.tag + r.line).join('\n');
}

/* ───────────────────────────── exports ───────────────────────────── */

const EXPORTS = {
  // byte + hash primitives
  enc, dec, concatBytes, toHex, fromHex, bytesEqual, sha1, sha1hex,
  // object format
  objectEncode, objectId, objectDecode,
  // fs + repo
  MemFS, Repo, TwigError,
  // path helpers
  normPath, joinPath, dirOf, baseOf,
  // diff
  diffLines, formatDiff,
  // constants
  FILE_MODE, EXEC_MODE, TREE_MODE,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;      // Node / CommonJS
} else if (typeof window !== 'undefined') {
  window.Twig = EXPORTS;         // browser global
}
