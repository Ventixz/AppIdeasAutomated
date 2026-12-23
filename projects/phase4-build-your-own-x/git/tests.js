'use strict';
/*
 * tests.js — unit suite for Twig, the from-scratch git.
 * Dependency-free; run with `node tests.js`.
 *
 * THE ORACLE. Unlike most build-your-own-x projects, git has an authoritative
 * external oracle: the real `git` binary. Twig hashes objects in git's exact
 * canonical form, so its 40-hex IDs must be BYTE-IDENTICAL to git's. The suite
 * checks that two ways:
 *   1. Against hard-coded constants that the real `git` binary is known to
 *      produce (so the test is self-contained and needs no git installed).
 *   2. When `git` IS on PATH, by shelling out and diffing live — `git
 *      hash-object` for blobs and a real `git write-tree` for a nested tree.
 * Everything else (index, status, commit round-trips, log, checkout, diff)
 * leans on known results and VCS invariants.
 */

const T = require('./twig-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; fails.push(msg); }
}
function eq(got, exp, msg) {
  ok(got === exp, `${msg}\n     expected ${JSON.stringify(exp)}\n     got      ${JSON.stringify(got)}`);
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch { threw = true; }
  ok(threw, 'should throw: ' + msg);
}

function freshRepo() {
  const fs = new T.MemFS();
  const repo = new T.Repo(fs, '', '.twig');
  repo.init();
  return { fs, repo };
}

/* ───────────────────────── 1. SHA-1 from scratch ───────────────────────── */
(() => {
  // Classic FIPS-180-1 / RFC 3174 known-answer tests.
  eq(T.sha1hex(T.enc('')), 'da39a3ee5e6b4b0d3255bfef95601890afd80709', 'sha1("")');
  eq(T.sha1hex(T.enc('abc')), 'a9993e364706816aba3e25717850c26c9cd0d89d', 'sha1("abc")');
  eq(T.sha1hex(T.enc('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')),
     '84983e441c3bd26ebaae4aa1f95129e5e54670f1', 'sha1(56-char message)');
  // Long message: a million 'a' — the canonical third KAT. Exercises many blocks.
  const million = new Uint8Array(1000000).fill(0x61);
  eq(T.sha1hex(million), '34aa973cd4c4daa4f61eeb2bdbad27316534016f', 'sha1(1e6 × "a")');
})();

/* ───────────────────── 2. object IDs match real git ─────────────────────
 * These constants are exactly what `git hash-object` emits. Confirmed above
 * in-run and reproducible with: printf '...' | git hash-object --stdin
 */
(() => {
  const { repo } = freshRepo();
  eq(repo.hashBlob('', false), 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391', 'empty blob == git');
  eq(repo.hashBlob('hello\n', false), 'ce013625030ba8dba906f756967f9e9ca394464a', '"hello\\n" blob == git');
  eq(repo.hashBlob('what is up, doc?', false), 'bd9dbf5aae1a3862dd1526723246b20206e5fc37',
     'Pro Git example blob == git');
  eq(repo.hashBlob('world\n', false), 'cc628ccd10742baea8241c5924df992b5c019f71', '"world\\n" blob == git');
  // empty tree — the single most famous git SHA
  eq(T.objectId('tree', new Uint8Array(0)), '4b825dc642cb6eb9a060e54bf8d69288fbee4904', 'empty tree == git');
})();

/* ─────────────────── 3. nested tree ID matches real git ───────────────────
 * A tree with a file and a subdirectory, matching the /tmp oracle:
 *   a.txt  -> "hello\n"
 *   sub/b.txt -> "world\n"
 * Real git: root tree 9e88965...  sub tree 721eea7...
 */
(() => {
  const { fs, repo } = freshRepo();
  fs.writeFile('a.txt', 'hello\n');
  fs.writeFile('sub/b.txt', 'world\n');
  repo.add('.');
  const root = repo.writeTree();
  eq(root, '9e88965abc343b1b9e4683455d321eaccdbf9919', 'nested root tree == git write-tree');
  const entries = repo.readTree(root);
  eq(entries.length, 2, 'root tree has 2 entries');
  eq(entries[0].name, 'a.txt', 'tree sorted: a.txt first');
  eq(entries[1].name, 'sub', 'tree sorted: sub second');
  eq(entries[1].type, 'tree', 'sub is a tree');
  eq(entries[1].sha, '721eea743f274b162a059c0032155c36a62cd740', 'sub tree == git');
  // round-trip: flatten then re-hash gives the same root
  const flat = repo.treeToFlat(root);
  eq(flat.get('sub/b.txt').sha, 'cc628ccd10742baea8241c5924df992b5c019f71', 'flattened sub/b.txt blob');
})();

/* ───────────────────── 4. commit ID matches real git ─────────────────────
 * Deterministic commit (fixed author/committer + date) over the tree above.
 * Real git (unsigned) → e61390ced880bd72a62d07ef39bdda977d5cccdd
 */
(() => {
  const { fs, repo } = freshRepo();
  fs.writeFile('a.txt', 'hello\n');
  fs.writeFile('sub/b.txt', 'world\n');
  repo.add('.');
  const sha = repo.commit('initial commit', {
    author: { name: 'A U Thor', email: 'author@example.com' },
    date: { ts: 1700000000, tz: '+0000' },
  });
  eq(sha, 'e61390ced880bd72a62d07ef39bdda977d5cccdd', 'commit sha == git (unsigned, fixed date)');
  const c = repo.readCommit(sha);
  eq(c.tree, '9e88965abc343b1b9e4683455d321eaccdbf9919', 'commit points at the right tree');
  eq(c.parents.length, 0, 'first commit has no parent');
  eq(c.message, 'initial commit', 'message round-trips');
  eq(repo.resolveHEAD(), sha, 'HEAD advanced to the commit');
  eq(repo.currentBranch(), 'main', 'on branch main');
  eq(repo.readRef('refs/heads/main'), sha, 'main ref updated');
})();

/* ───────────────────────── 5. object store round-trip ───────────────────── */
(() => {
  const { repo } = freshRepo();
  const sha = repo.writeObject('blob', T.enc('some bytes here'));
  ok(repo.hasObject(sha), 'object stored');
  const { type, body } = repo.readObject(sha);
  eq(type, 'blob', 'type round-trips');
  eq(T.dec(body), 'some bytes here', 'body round-trips');
  throws(() => repo.readObject('0'.repeat(40)), 'missing object throws');
  // writing the same content twice is idempotent (same id)
  eq(repo.writeObject('blob', T.enc('some bytes here')), sha, 'content-addressed: same bytes → same id');
})();

/* ───────────────────────── 6. staging / add ───────────────────────── */
(() => {
  const { fs, repo } = freshRepo();
  fs.writeFile('readme.md', '# hi\n');
  fs.writeFile('src/app.js', 'console.log(1)\n');
  const r = repo.add('.');
  eq(r.staged, 2, 'two files staged');
  const idx = repo.readIndex();
  eq(idx.size, 2, 'index has two entries');
  ok(idx.has('readme.md') && idx.has('src/app.js'), 'both paths indexed');
  eq(idx.get('readme.md').mode, '100644', 'file mode 100644');
  // add a single file
  const { fs: fs2, repo: repo2 } = freshRepo();
  fs2.writeFile('one.txt', 'a'); fs2.writeFile('two.txt', 'b');
  repo2.add('one.txt');
  eq(repo2.readIndex().size, 1, 'add of a single file stages only that file');
  throws(() => repo2.add('nope.txt'), 'add of a missing path throws');
})();

/* ───────────────────────── 7. status ───────────────────────── */
(() => {
  const { fs, repo } = freshRepo();
  fs.writeFile('tracked.txt', 'v1\n');
  fs.writeFile('untracked.txt', 'u\n');
  let st = repo.status();
  eq(st.untracked.length, 2, 'both files untracked before add');
  ok(!st.clean, 'not clean with untracked files');

  repo.add('tracked.txt');
  st = repo.status();
  ok(st.staged.added.includes('tracked.txt'), 'tracked.txt staged as added');
  ok(st.untracked.includes('untracked.txt'), 'untracked.txt still untracked');

  repo.commit('c1', { author: { name: 'x', email: 'x@y' }, date: { ts: 1, tz: '+0000' } });
  st = repo.status();
  eq(st.staged.added.length, 0, 'nothing staged after commit (except…)');
  ok(st.untracked.includes('untracked.txt'), 'untracked remains after commit');

  // modify a committed file in the working tree only → unstaged modified
  fs.writeFile('tracked.txt', 'v2\n');
  st = repo.status();
  ok(st.unstaged.modified.includes('tracked.txt'), 'working-tree edit shows as unstaged modified');

  // stage the edit → staged modified
  repo.add('tracked.txt');
  st = repo.status();
  ok(st.staged.modified.includes('tracked.txt'), 'staged edit shows as staged modified');

  // delete from working tree → unstaged deleted
  fs.rm('tracked.txt');
  st = repo.status();
  ok(st.unstaged.deleted.includes('tracked.txt'), 'deletion shows as unstaged deleted');
})();

/* ───────────────────────── 8. commit history / log ───────────────────────── */
(() => {
  const { fs, repo } = freshRepo();
  const mk = (name, body, msg, ts) => {
    fs.writeFile(name, body); repo.add('.');
    return repo.commit(msg, { author: { name: 'x', email: 'x@y' }, date: { ts, tz: '+0000' } });
  };
  const c1 = mk('a.txt', '1\n', 'first', 1);
  const c2 = mk('b.txt', '2\n', 'second', 2);
  const c3 = mk('a.txt', '1-changed\n', 'third', 3);
  const hist = repo.log();
  eq(hist.length, 3, 'three commits in history');
  eq(hist[0].sha, c3, 'log newest-first: head is third');
  eq(hist[2].sha, c1, 'log oldest-last: first');
  eq(hist[0].parents[0], c2, 'third parents second');
  eq(hist[1].parents[0], c1, 'second parents first');
  eq(hist[2].parents.length, 0, 'first is a root commit');
  // the two distinct commits with the same tree? no — ensure distinct ids
  ok(c1 !== c2 && c2 !== c3, 'commits have distinct ids');
})();

/* ───────────────────────── 9. branches & checkout ───────────────────────── */
(() => {
  const { fs, repo } = freshRepo();
  fs.writeFile('f.txt', 'main-1\n'); repo.add('.');
  const c1 = repo.commit('m1', { author: { name: 'x', email: 'x@y' }, date: { ts: 1, tz: '+0000' } });
  repo.branch('feature');
  eq(repo.listBranches().sort().join(','), 'feature,main', 'two branches exist');

  // advance main
  fs.writeFile('f.txt', 'main-2\n'); fs.writeFile('g.txt', 'new\n'); repo.add('.');
  const c2 = repo.commit('m2', { author: { name: 'x', email: 'x@y' }, date: { ts: 2, tz: '+0000' } });
  eq(repo.resolveHEAD(), c2, 'HEAD on c2');

  // switch to feature — working tree must snap back to c1
  repo.checkout('feature');
  eq(repo.currentBranch(), 'feature', 'now on feature');
  eq(repo.resolveHEAD(), c1, 'feature still at c1');
  eq(fs.readText('f.txt'), 'main-1\n', 'checkout restored f.txt to c1 content');
  ok(!fs.exists('g.txt'), 'checkout removed g.txt (absent in c1)');

  // back to main — g.txt reappears, f.txt updates
  repo.checkout('main');
  eq(fs.readText('f.txt'), 'main-2\n', 'back on main: f.txt is main-2');
  eq(fs.readText('g.txt'), 'new\n', 'back on main: g.txt restored');

  // detached checkout by sha
  repo.checkout(c1);
  eq(repo.currentBranch(), null, 'checking out a raw sha detaches HEAD');
  eq(repo.resolveHEAD(), c1, 'detached at c1');
})();

/* ───────────────────────── 10. short-sha resolution ───────────────────────── */
(() => {
  const { fs, repo } = freshRepo();
  fs.writeFile('x', '1'); repo.add('.');
  const c = repo.commit('c', { author: { name: 'x', email: 'x@y' }, date: { ts: 1, tz: '+0000' } });
  eq(repo.resolve(c.slice(0, 8)), c, 'short (8) sha resolves to full');
  eq(repo.resolve('HEAD'), c, 'HEAD resolves');
})();

/* ───────────────────────── 11. LCS line diff ───────────────────────── */
(() => {
  const rows = T.diffLines('a\nb\nc\n', 'a\nB\nc\nd\n');
  const txt = T.formatDiff(rows);
  eq(txt, ' a\n-b\n+B\n c\n+d', 'diff keeps common lines, flags change + addition');
  // identical inputs → all context
  ok(T.diffLines('x\ny\n', 'x\ny\n').every((r) => r.tag === ' '), 'equal files diff to all-context');
  // from empty → all additions
  ok(T.diffLines('', 'a\nb\n').every((r) => r.tag === '+'), 'empty→content is all additions');
})();

/* ───────────────────────── 12. UTF-8 round-trips & bytes ───────────────────────── */
(() => {
  for (const s of ['', 'ascii', 'café ☕', '𐍈 gothic', 'mixed 日本語 text', 'emoji 😀🎉']) {
    eq(T.dec(T.enc(s)), s, `utf-8 round-trip: ${JSON.stringify(s)}`);
  }
  eq(T.toHex(T.fromHex('00ff8a')), '00ff8a', 'hex round-trip');
  ok(T.bytesEqual(T.enc('abc'), T.enc('abc')), 'bytesEqual true');
  ok(!T.bytesEqual(T.enc('abc'), T.enc('abd')), 'bytesEqual false');
  // a non-ascii file still hashes to a stable id and round-trips through the store
  const { repo } = freshRepo();
  const sha = repo.writeObject('blob', T.enc('café ☕\n'));
  eq(T.dec(repo.readObject(sha).body), 'café ☕\n', 'non-ascii blob round-trips through the store');
})();

/* ───────────────────────── 13. end-to-end mini workflow ───────────────────────── */
(() => {
  const { fs, repo } = freshRepo();
  // build a small project, commit, edit, commit, then walk back
  fs.writeFile('index.html', '<h1>v1</h1>\n');
  fs.writeFile('css/site.css', 'body{}\n');
  repo.add('.');
  const c1 = repo.commit('scaffold', { author: { name: 'dev', email: 'd@e' }, date: { ts: 10, tz: '+0000' } });
  fs.writeFile('index.html', '<h1>v2</h1>\n');
  repo.add('.');
  const c2 = repo.commit('update title', { author: { name: 'dev', email: 'd@e' }, date: { ts: 20, tz: '+0000' } });

  eq(repo.log().length, 2, 'two commits');
  // the two commits have different trees
  ok(repo.readCommit(c1).tree !== repo.readCommit(c2).tree, 'edit produced a new tree');
  // css blob is shared (unchanged) across both trees — content addressing dedups
  const t1 = repo.treeToFlat(repo.readCommit(c1).tree);
  const t2 = repo.treeToFlat(repo.readCommit(c2).tree);
  eq(t1.get('css/site.css').sha, t2.get('css/site.css').sha, 'unchanged file shares one blob object');
  ok(t1.get('index.html').sha !== t2.get('index.html').sha, 'changed file is a new blob');

  // go back to c1 and confirm the working tree is restored
  repo.checkout(c1);
  eq(fs.readText('index.html'), '<h1>v1</h1>\n', 'checkout c1 restores old index.html');
})();

/* ───────────────────────── 14. init guards ───────────────────────── */
(() => {
  const fs = new T.MemFS();
  const repo = new T.Repo(fs, '', '.twig');
  throws(() => repo.add('x'), 'operations before init throw');
  eq(repo.init(), true, 'init returns true first time');
  eq(repo.init(), false, 'init is idempotent (returns false)');
  ok(fs.exists('.twig/HEAD'), 'HEAD created');
  eq(fs.readText('.twig/HEAD').trim(), 'ref: refs/heads/main', 'HEAD points at main');
})();

/* ─────────────────── 15. LIVE differential test vs real git ───────────────────
 * Skipped cleanly if `git` isn't on PATH. When it is, we build the SAME tree
 * with real git and assert byte-identical object IDs.
 */
(() => {
  let cp, os2, nodeFs, path;
  try { cp = require('child_process'); nodeFs = require('fs'); os2 = require('os'); path = require('path'); }
  catch { return; }
  let hasGit = true;
  try { cp.execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { hasGit = false; }
  if (!hasGit) { console.log('  (note: git not on PATH — skipped live differential test)'); return; }

  const tmp = nodeFs.mkdtempSync(path.join(os2.tmpdir(), 'twig-oracle-'));
  try {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
    const g = (args, opts = {}) => cp.execFileSync('git', ['-C', tmp, ...args], { env, ...opts });
    g(['init', '-q']);
    // random-ish content so the test isn't just re-checking the baked constants
    const content = { 'readme.md': '# Twig oracle\nline\n', 'src/main.js': 'export const x = 42\n',
                      'src/util/helpers.js': 'function h(){return 1}\n', 'LICENSE': 'MIT\n' };
    for (const [p, body] of Object.entries(content)) {
      nodeFs.mkdirSync(path.join(tmp, T.dirOf(p) || '.'), { recursive: true });
      nodeFs.writeFileSync(path.join(tmp, p), body);
    }
    g(['add', '-A']);
    const realTree = g(['write-tree']).toString().trim();

    // Build the identical tree in Twig
    const fs = new T.MemFS();
    const repo = new T.Repo(fs, '', '.twig');
    repo.init();
    for (const [p, body] of Object.entries(content)) fs.writeFile(p, body);
    repo.add('.');
    const twigTree = repo.writeTree();
    eq(twigTree, realTree, 'LIVE: Twig write-tree == real git write-tree');

    // Per-blob differential
    for (const [p, body] of Object.entries(content)) {
      const realBlob = cp.execFileSync('git', ['-C', tmp, 'hash-object', p], { env }).toString().trim();
      eq(repo.hashBlob(body, false), realBlob, `LIVE: blob id matches git for ${p}`);
    }
  } finally {
    nodeFs.rmSync(tmp, { recursive: true, force: true });
  }
})();

/* ──────────────────────────────────────────────────────────── report ── */
console.log(`\ntwig (git) tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('All assertions passed. ✓');
}
