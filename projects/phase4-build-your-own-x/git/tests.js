'use strict';
/*
 * tests.js — unit tests for Twig, the from-scratch content-addressable VCS.
 *
 * A VCS built on content addressing has an unusually clean oracle: the object
 * ids are SHA-1 hashes of a precisely-specified byte framing, so the "right
 * answer" is published and verifiable. This suite leans on three kinds of
 * anchor:
 *   1. NIST SHA-1 test vectors (the hash engine itself).
 *   2. git's famous published object ids — the empty blob, the empty tree, and
 *      the ENTIRE Pro Git "Git Objects" chapter (blobs "version 1\n" /
 *      "version 2\n" / "new file\n" and the two trees they build). Twig
 *      reproduces every one bit-for-bit.
 *   3. hand-computed expected results for trees, diffs, merges and ancestry.
 *
 *   node tests.js
 */

const T = require('./twig-core.js');
const {
  sha1, utf8, fromUtf8, hashObject, frameObject, parseObject,
  encodeTree, decodeTree, encodeCommit, decodeCommit,
  diffLines, formatDiff, merge3, lcs, Repo, KNOWN,
  MODE_FILE, MODE_TREE,
} = T;

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); console.log('  ✗ ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
function group(name) { console.log('• ' + name); }
const blob = (s) => hashObject('blob', s);

// ── SHA-1 engine against NIST / RFC vectors ──────────────────────────────────
group('SHA-1 (FIPS 180-4 vectors)');
eq(sha1(utf8('')), 'da39a3ee5e6b4b0d3255bfef95601890afd80709', 'SHA1("")');
eq(sha1(utf8('abc')), 'a9993e364706816aba3e25717850c26c9cd0d89d', 'SHA1("abc")');
eq(sha1(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')),
   '84983e441c3bd26ebaae4aa1f95129e5e54670f1', 'SHA1(56-byte msg, spans the 448-bit padding boundary)');
// The 55/56-byte pair straddles the single-block padding boundary (55 is the
// most that fits in one 64-byte block alongside the 0x80 + 8-byte length; 56
// forces a second block) — the classic place a hand-written SHA-1 breaks.
eq(sha1(utf8('a'.repeat(55))), 'c1c8bbdc22796e28c0e15163d20899b65621d65a', 'SHA1(55×"a" — last that fits one block)');
eq(sha1(utf8('a'.repeat(56))), 'c2db330f6083854c99d4b5bfb6e8f29f201be699', 'SHA1(56×"a" — spills into a second block)');
eq(sha1(utf8('The quick brown fox jumps over the lazy dog')),
   '2fd4e1c67a2d28fced849ee1bb76e7391b93eb12', 'SHA1("The quick brown fox...")');
eq(sha1(utf8('The quick brown fox jumps over the lazy cog')),
   'de9f2c7fd25e1b3afad3e85a0bd17d9b100db4b3', 'SHA1("...lazy cog") — avalanche vs "dog"');
ok(sha1(utf8('x')).length === 40, 'a hash is always 40 hex chars');

// ── git object framing: the published anchors ───────────────────────────────
group('object framing — git-identical ids (Pro Git "Git Objects")');
eq(blob(''), KNOWN.EMPTY_BLOB, 'empty blob id');
eq(blob('test content\n'), KNOWN.TEST_CONTENT_BLOB, 'blob "test content\\n" (git book hash-object example)');
eq(blob('version 1\n'), KNOWN.VERSION_1_BLOB, 'blob "version 1\\n"');
eq(blob('version 2\n'), KNOWN.VERSION_2_BLOB, 'blob "version 2\\n"');
eq(blob('new file\n'), KNOWN.NEW_FILE_BLOB, 'blob "new file\\n"');
eq(blob('hello\n'), 'ce013625030ba8dba906f756967f9e9ca394464a', 'blob "hello\\n" (classic git example)');
// framing bytes are exactly "blob <len>\0<content>"
{
  const f = frameObject('blob', 'abc');
  eq(fromUtf8(f.subarray(0, 6)), 'blob 3', 'frame header is "blob 3"');
  eq(f[6], 0, 'a NUL separates header from content');
  eq(fromUtf8(f.subarray(7)), 'abc', 'content follows the NUL');
  const p = parseObject(f);
  eq(p.type, 'blob', 'parseObject recovers the type');
  eq(fromUtf8(p.content), 'abc', 'parseObject recovers the content');
}

// ── trees ────────────────────────────────────────────────────────────────────
group('tree objects — git-identical ids');
eq(hashObject('tree', new Uint8Array(0)), KNOWN.EMPTY_TREE, 'the empty tree id');
{
  const t1 = hashObject('tree', encodeTree([{ mode: MODE_FILE, name: 'test.txt', hash: KNOWN.VERSION_1_BLOB }]));
  eq(t1, KNOWN.TREE_V1, 'tree { 100644 test.txt → "version 1\\n" }');
  const t2 = hashObject('tree', encodeTree([
    { mode: MODE_FILE, name: 'new.txt', hash: KNOWN.NEW_FILE_BLOB },
    { mode: MODE_FILE, name: 'test.txt', hash: KNOWN.VERSION_2_BLOB },
  ]));
  eq(t2, KNOWN.TREE_NEW_TEST, 'tree { new.txt, test.txt → "version 2\\n" }');
  // entry order must not matter — git sorts by name, so the id is order-free.
  const t2b = hashObject('tree', encodeTree([
    { mode: MODE_FILE, name: 'test.txt', hash: KNOWN.VERSION_2_BLOB },
    { mode: MODE_FILE, name: 'new.txt', hash: KNOWN.NEW_FILE_BLOB },
  ]));
  eq(t2b, KNOWN.TREE_NEW_TEST, 'tree id is independent of input entry order (git sorts)');
}
group('tree sort subtlety — a dir sorts as if it ended in "/"');
{
  // "lib" (tree) vs "lib.txt" (file): as files, "lib" < "lib.txt"; but git
  // compares the directory as "lib/", so "lib.txt" (0x2e '.') < "lib/" (0x2f).
  const entries = [
    { mode: MODE_TREE, name: 'lib', hash: KNOWN.EMPTY_TREE },
    { mode: MODE_FILE, name: 'lib.txt', hash: KNOWN.EMPTY_BLOB },
  ];
  const decoded = decodeTree(encodeTree(entries));
  eq(decoded[0].name, 'lib.txt', 'lib.txt sorts before the lib/ subtree');
  eq(decoded[1].name, 'lib', 'the lib/ subtree sorts after');
}
group('tree round-trip');
{
  const entries = [
    { mode: MODE_FILE, name: 'a.txt', hash: blob('a\n') },
    { mode: MODE_FILE, name: 'z.txt', hash: blob('z\n') },
  ];
  const dec = decodeTree(encodeTree(entries));
  eq(dec.length, 2, 'two entries survive the round-trip');
  eq(dec[0].name, 'a.txt', 'first entry name');
  eq(dec[0].hash, blob('a\n'), 'first entry hash preserved exactly');
  eq(dec[0].mode, '100644', 'mode preserved');
}

// ── commits ──────────────────────────────────────────────────────────────────
group('commit encode/decode + determinism');
{
  const author = { name: 'Ada', email: 'ada@x', time: 1700000000, tz: '+0000' };
  const bytes = encodeCommit({ tree: KNOWN.TREE_V1, parents: [], author, message: 'init' });
  const text = fromUtf8(bytes);
  ok(text.startsWith('tree ' + KNOWN.TREE_V1 + '\n'), 'commit starts with its tree line');
  ok(text.includes('author Ada <ada@x> 1700000000 +0000\n'), 'author line is formatted git-style');
  ok(/\n\ninit\n$/.test(text), 'a blank line separates headers from the message');
  const dec = decodeCommit(bytes);
  eq(dec.tree, KNOWN.TREE_V1, 'decoded tree');
  eq(dec.message, 'init\n', 'decoded message (with trailing newline)');
  eq(dec.author.name, 'Ada', 'decoded author name');
  eq(dec.author.time, 1700000000, 'decoded author time');
  // determinism: identical inputs → identical id
  const id1 = hashObject('commit', encodeCommit({ tree: KNOWN.TREE_V1, parents: [], author, message: 'init' }));
  const id2 = hashObject('commit', encodeCommit({ tree: KNOWN.TREE_V1, parents: [], author, message: 'init' }));
  eq(id1, id2, 'identical commit inputs produce identical ids');
  const id3 = hashObject('commit', encodeCommit({ tree: KNOWN.TREE_V1, parents: [], author, message: 'different' }));
  ok(id1 !== id3, 'a different message yields a different commit id');
  const pc = decodeCommit(encodeCommit({ tree: KNOWN.TREE_V1, parents: ['a'.repeat(40), 'b'.repeat(40)], author, message: 'm' }));
  eq(pc.parents.length, 2, 'a merge commit decodes two parents');
}

// ── repo: store, index, trees ─────────────────────────────────────────────────
group('Repo: content-addressed store');
{
  const r = new Repo();
  const id1 = r.writeBlob(utf8('dup\n'));
  const id2 = r.writeBlob(utf8('dup\n'));
  eq(id1, id2, 'identical content stores once (same id)');
  eq(r.objects.size, 1, 'the store holds a single object for duplicate content');
  eq(r.catBlob(id1), 'dup\n', 'catBlob reads it back');
}
group('Repo: add → writeTreeFromIndex (nested paths)');
{
  const r = new Repo();
  r.writeFile('a.txt', 'A\n');
  r.writeFile('src/b.txt', 'B\n');
  r.writeFile('src/util/c.txt', 'C\n');
  r.add('.');
  const root = r.writeTreeFromIndex();
  const top = r.catTree(root);
  const names = top.map((e) => e.name).sort();
  eq(names.join(','), 'a.txt,src', 'root tree has a.txt and the src subtree');
  const srcEntry = top.find((e) => e.name === 'src');
  eq(srcEntry.mode, MODE_TREE, 'src is a subtree (mode 40000)');
  const flat = r.readTreeFlat(root);
  eq(flat.size, 3, 'the tree flattens back to 3 files');
  eq(flat.get('src/util/c.txt'), blob('C\n'), 'the deeply-nested blob id is right');
}
group('Repo: commit + log ancestry');
{
  const r = new Repo();
  const A = { name: 'A', email: 'a', time: 1, tz: '+0000' };
  r.writeFile('f', '1\n'); r.add('.'); const c1 = r.commit('one', A);
  r.writeFile('f', '2\n'); r.add('.'); const c2 = r.commit('two', { ...A, time: 2 });
  eq(r.headCommit(), c2, 'HEAD advances to the new commit');
  eq(r.catCommit(c2).parents[0], c1, 'the second commit points back at the first');
  const log = r.log();
  eq(log.length, 2, 'log walks both commits');
  eq(log[0].id, c2, 'log is newest-first');
  eq(r.currentBranch(), 'main', 'the default branch is main');
}

// ── branches / checkout ────────────────────────────────────────────────────────
group('Repo: branch + checkout restores the tree');
{
  const r = new Repo();
  const A = { name: 'A', email: 'a', time: 1, tz: '+0000' };
  r.writeFile('keep.txt', 'base\n'); r.add('.'); r.commit('base', A);
  r.checkout('feature', { create: true });
  eq(r.currentBranch(), 'feature', 'checkout -b switches to the new branch');
  r.writeFile('only-on-feature.txt', 'x\n'); r.add('.'); r.commit('feat', { ...A, time: 2 });
  ok(r.work.has('only-on-feature.txt'), 'the feature file exists on the feature branch');
  r.checkout('main');
  eq(r.currentBranch(), 'main', 'back on main');
  ok(!r.work.has('only-on-feature.txt'), 'the feature-only file is gone after checkout main');
  ok(r.work.has('keep.txt'), 'the base file is restored on main');
}

// ── merge ─────────────────────────────────────────────────────────────────────
group('Repo: fast-forward merge');
{
  const r = new Repo();
  const A = { name: 'A', email: 'a', time: 1, tz: '+0000' };
  r.writeFile('f', 'base\n'); r.add('.'); const base = r.commit('base', A);
  r.checkout('topic', { create: true });
  r.writeFile('g', 'topic\n'); r.add('.'); const tip = r.commit('topic', { ...A, time: 2 });
  r.checkout('main');
  const res = r.merge('topic', A);
  eq(res.type, 'fast-forward', 'merging an unchanged main fast-forwards');
  eq(r.headCommit(), tip, 'main now points at the topic tip');
  ok(r.work.has('g'), 'the fast-forwarded file is in the working tree');
  void base;
}
group('Repo: merge-base + three-way merge (no conflict)');
{
  const r = new Repo();
  const A = { name: 'A', email: 'a', time: 1, tz: '+0000' };
  r.writeFile('shared', 'line1\nline2\nline3\n'); r.add('.'); const base = r.commit('base', A);
  // main edits line1; feature (from base) edits line3 — disjoint, no conflict.
  r.writeFile('shared', 'LINE1\nline2\nline3\n'); r.add('.'); const mainTip = r.commit('main edit', { ...A, time: 2 });
  r.branch('feature', base); r.checkout('feature');
  r.writeFile('shared', 'line1\nline2\nLINE3\n'); r.add('.'); const featTip = r.commit('feat edit', { ...A, time: 3 });
  eq(r.mergeBase(mainTip, featTip), base, 'merge-base of the two tips is the base commit');
  r.checkout('main');
  const res = r.merge('feature', { ...A, time: 4, message: 'merge' });
  eq(res.type, 'merge', 'divergent branches produce a real merge commit');
  eq(res.conflicts, 0, 'disjoint edits merge without conflict');
  eq(r.catBlob(r.index.get('shared').hash), 'LINE1\nline2\nLINE3\n', 'both edits are present in the merged file');
  eq(r.catCommit(r.headCommit()).parents.length, 2, 'the merge commit has two parents');
}
group('Repo: conflicting merge is reported, not silently merged');
{
  const r = new Repo();
  const A = { name: 'A', email: 'a', time: 1, tz: '+0000' };
  r.writeFile('c', 'original\n'); r.add('.'); const base = r.commit('base', A);
  r.writeFile('c', 'ours\n'); r.add('.'); r.commit('ours', { ...A, time: 2 });
  r.branch('other', base); r.checkout('other');
  r.writeFile('c', 'theirs\n'); r.add('.'); r.commit('theirs', { ...A, time: 3 });
  r.checkout('main');
  const res = r.merge('other', A);
  eq(res.type, 'conflict', 'overlapping edits to the same line conflict');
  ok(res.conflicts >= 1, 'at least one conflict is counted');
  ok(r.work.get('c').includes('<<<<<<< ours') && r.work.get('c').includes('>>>>>>> theirs'),
     'conflict markers are written into the file');
}

// ── diff / LCS ─────────────────────────────────────────────────────────────────
group('LCS line diff — hand-computed');
{
  const d = diffLines('a\nb\nc\n', 'a\nx\nc\n');
  // expect: ' a', '-b', '+x', ' c'
  eq(d.length, 4, 'four ops for a one-line change');
  eq(d[0].op + d[0].line, ' a', 'line a is context');
  eq(d[1].op + d[1].line, '-b', 'b removed');
  eq(d[2].op + d[2].line, '+x', 'x added');
  eq(d[3].op + d[3].line, ' c', 'line c is context');
}
{
  const d = diffLines('1\n2\n3\n', '1\n2\n3\n4\n');
  const adds = d.filter((o) => o.op === '+');
  eq(adds.length, 1, 'appending a line is a single + op');
  eq(adds[0].line, '4', 'the added line is "4"');
  ok(d.filter((o) => o.op === '-').length === 0, 'nothing removed when only appending');
}
{
  const d = diffLines('keep\nold\nkeep2\n', 'keep\nkeep2\n');
  eq(d.filter((o) => o.op === '-').length, 1, 'deleting a middle line is a single - op');
  ok(formatDiff(d).includes('-old'), 'formatDiff shows the removed line');
}
{
  // LCS of disjoint-but-overlapping sequences
  const pairs = lcs(['a', 'b', 'c', 'd'], ['b', 'd', 'e']);
  eq(pairs.length, 2, 'LCS of abcd / bde has length 2 (b, d)');
  eq(pairs.map((p) => ['a', 'b', 'c', 'd'][p.ai]).join(''), 'bd', 'the common subsequence is "bd"');
}
group('Repo: tree-vs-tree diff');
{
  const r = new Repo();
  const A = { name: 'A', email: 'a', time: 1, tz: '+0000' };
  r.writeFile('a.txt', 'one\n'); r.writeFile('gone.txt', 'bye\n'); r.add('.'); const c1 = r.commit('c1', A);
  r.writeFile('a.txt', 'one\ntwo\n'); r.removeFile('gone.txt'); r.rm('gone.txt'); r.writeFile('added.txt', 'hi\n'); r.add('.');
  const c2 = r.commit('c2', { ...A, time: 2 });
  const d = r.diff(c1, c2);
  const byPath = Object.fromEntries(d.map((x) => [x.path, x.status]));
  eq(byPath['a.txt'], 'modified', 'a.txt is modified between commits');
  eq(byPath['added.txt'], 'added', 'added.txt is added');
  eq(byPath['gone.txt'], 'deleted', 'gone.txt is deleted');
}

// ── status ─────────────────────────────────────────────────────────────────────
group('Repo: status (HEAD ↔ index ↔ working tree)');
{
  const r = new Repo();
  const A = { name: 'A', email: 'a', time: 1, tz: '+0000' };
  r.writeFile('tracked', 'v1\n'); r.add('.'); r.commit('init', A);
  r.writeFile('tracked', 'v2\n');          // modified in the working tree, not staged
  r.writeFile('untracked', 'new\n');       // never added
  const s = r.status();
  ok(s.modified.includes('tracked'), 'a changed-but-unstaged file shows as modified');
  ok(s.untracked.includes('untracked'), 'a never-added file shows as untracked');
  r.add('tracked');
  const s2 = r.status();
  ok(s2.staged.some((e) => e.path === 'tracked' && e.kind === 'modified'), 'after add, the change is staged');
  ok(!s2.modified.includes('tracked'), 'and no longer listed as unstaged-modified');
}

// ── utf-8 helpers ────────────────────────────────────────────────────────────
group('utf-8 round-trip (incl. multibyte + emoji)');
for (const s of ['', 'ascii', 'café résumé', '日本語', '👍🏽 ok', 'a\nb\tc']) {
  eq(fromUtf8(utf8(s)), s, `round-trips ${JSON.stringify(s)}`);
}
// a multibyte blob still hashes to the correct framed length
{
  const s = '😀';                 // 4 UTF-8 bytes
  eq(utf8(s).length, 4, 'the emoji is 4 UTF-8 bytes');
  eq(blob(s), hashObject('blob', utf8(s)), 'string and byte blob ids agree for multibyte content');
}

// ── summary ──────────────────────────────────────────────────────────────────
console.log(`\ntwig tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
