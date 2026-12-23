#!/usr/bin/env node
'use strict';
/*
 * cli.js — a command-line front-end for Twig, the from-scratch git.
 * It wires the dependency-free core to Node's `fs` through a small adapter,
 * so the same Repo code that runs in the browser drives a real on-disk repo.
 *
 *   node cli.js init                      initialise a .twig repo here
 *   node cli.js hash-object [-w] <file>   print a blob's git-identical id (-w writes it)
 *   node cli.js add <path | .>            stage a file / directory / everything
 *   node cli.js status                    show staged / unstaged / untracked
 *   node cli.js commit -m "msg"           record a commit (honours GIT_AUTHOR_* env)
 *   node cli.js log                       show history, newest first
 *   node cli.js cat-file [-t|-s|-p] <sha> inspect an object (type/size/pretty)
 *   node cli.js ls-tree <tree|HEAD>       list a tree's entries
 *   node cli.js write-tree                write the index out as a tree, print its id
 *   node cli.js branch [name]             list branches, or create one
 *   node cli.js checkout <branch|sha>     move HEAD and restore the working tree
 *   node cli.js diff [path]               LCS diff of working tree vs HEAD
 *   node cli.js --demo                    run a scripted end-to-end demo in a temp dir
 *
 * Exit status is non-zero on error, with a short message.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const T = require('./twig-core.js');

/* A Node-fs adapter with the same surface the core expects from MemFS. */
class NodeFS {
  constructor(root) { this.rootAbs = path.resolve(root); }
  _abs(p) { return path.join(this.rootAbs, p); }
  exists(p) { return fs.existsSync(this._abs(p)); }
  isFile(p) { try { return fs.statSync(this._abs(p)).isFile(); } catch { return false; } }
  isDir(p) { try { return fs.statSync(this._abs(p)).isDirectory(); } catch { return false; } }
  mkdirp(p) { fs.mkdirSync(this._abs(p), { recursive: true }); }
  writeFile(p, data) {
    this.mkdirp(T.dirOf(p));
    fs.writeFileSync(this._abs(p), typeof data === 'string' ? Buffer.from(T.enc(data)) : Buffer.from(data));
  }
  readFile(p) { return new Uint8Array(fs.readFileSync(this._abs(p))); }
  readText(p) { return T.dec(this.readFile(p)); }
  rm(p) { try { fs.rmSync(this._abs(p)); } catch {} }
  readdir(p) { try { return fs.readdirSync(this._abs(p)).sort(); } catch { return []; } }
  walk(p, skipName) {
    const base = this._abs(p);
    const out = [];
    const rec = (absDir, rel) => {
      let entries;
      try { entries = fs.readdirSync(absDir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (skipName && e.name === skipName && rel === '') continue;
        const childRel = rel ? rel + '/' + e.name : e.name;
        if (e.isDirectory()) rec(path.join(absDir, e.name), childRel);
        else if (e.isFile()) out.push(childRel);
      }
    };
    rec(base, '');
    return out.sort();
  }
}

function openRepo(mustInit = true) {
  const repo = new T.Repo(new NodeFS(process.cwd()), '', '.twig');
  if (mustInit && !repo.initialized()) die('not a twig repository (run: node cli.js init)');
  return repo;
}
function die(msg) { process.stderr.write('twig: ' + msg + '\n'); process.exit(1); }

function personFromEnv() {
  const e = process.env;
  const author = { name: e.GIT_AUTHOR_NAME || e.USER || 'Twig User',
                   email: e.GIT_AUTHOR_EMAIL || 'twig@example.com' };
  let date;
  if (e.GIT_AUTHOR_DATE) {
    const m = /^(\d+)\s+([+-]\d{4})$/.exec(e.GIT_AUTHOR_DATE.trim());
    if (m) date = { ts: parseInt(m[1], 10), tz: m[2] };
  }
  return { author, date };
}

/* ───────────────────────── command table ───────────────────────── */

const argv = process.argv.slice(2);
const cmd = argv[0];
const rest = argv.slice(1);

function cmdLog() {
  const repo = openRepo();
  const hist = repo.log();
  if (!hist.length) { console.log('(no commits yet)'); return; }
  for (const c of hist) {
    console.log(`\x1b[33mcommit ${c.sha}\x1b[0m`);
    console.log(`Author: ${c.author}`);
    console.log(`\n    ${c.message.split('\n').join('\n    ')}\n`);
  }
}

function prettyObject(repo, sha, flag) {
  const full = repo.resolve(sha) || sha;
  const { type, body } = repo.readObject(full);
  if (flag === '-t') { console.log(type); return; }
  if (flag === '-s') { console.log(body.length); return; }
  // -p (pretty) is the default
  if (type === 'tree') {
    for (const e of repo.readTree(full)) {
      const m = e.mode === T.TREE_MODE ? '040000' : e.mode;
      console.log(`${m} ${e.type} ${e.sha}\t${e.name}`);
    }
  } else {
    process.stdout.write(T.dec(body));
  }
}

function runDemo() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'twig-demo-'));
  const prevCwd = process.cwd();
  process.chdir(tmp);
  const say = (s) => console.log('\x1b[36m$ ' + s + '\x1b[0m');
  try {
    const repo = new T.Repo(new NodeFS(tmp), '', '.twig');
    say('twig init'); repo.init();
    console.log('  initialised empty Twig repository in ' + path.join(tmp, '.twig'));

    fs.writeFileSync('app.js', 'console.log("v1")\n');
    fs.mkdirSync('lib', { recursive: true });
    fs.writeFileSync('lib/util.js', 'export const n = 1\n');
    say('twig add .'); const a = repo.add('.');
    console.log('  staged ' + a.staged + ' files');

    say('twig status');
    printStatus(repo.status());

    const author = { name: 'A U Thor', email: 'author@example.com' };
    say('twig commit -m "first commit"');
    const c1 = repo.commit('first commit', { author, date: { ts: 1700000000, tz: '+0000' } });
    console.log('  [main ' + c1.slice(0, 7) + '] first commit');

    fs.writeFileSync('app.js', 'console.log("v2 — changed")\n');
    say('twig diff app.js');
    printDiff(repo, 'app.js');

    say('twig add . && twig commit -m "update app"');
    repo.add('.');
    const c2 = repo.commit('update app', { author, date: { ts: 1700000100, tz: '+0000' } });
    console.log('  [main ' + c2.slice(0, 7) + '] update app');

    say('twig branch experiment && twig checkout experiment');
    repo.branch('experiment'); repo.checkout('experiment');
    fs.writeFileSync('app.js', 'console.log("experimental")\n');
    repo.add('.');
    repo.commit('experiment work', { author, date: { ts: 1700000200, tz: '+0000' } });

    say('twig checkout main   # working tree snaps back');
    repo.checkout('main');
    console.log('  app.js is now: ' + fs.readFileSync('app.js', 'utf8').trim());

    say('twig log');
    for (const c of repo.log()) console.log('  ' + c.sha.slice(0, 7) + '  ' + c.message);

    console.log('\nEvery object id above is byte-identical to what real git would produce.');
  } finally {
    process.chdir(prevCwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function printStatus(st) {
  if (st.detached) console.log('  HEAD detached at ' + (st.head ? st.head.slice(0, 7) : '(none)'));
  else console.log('  On branch ' + st.branch);
  const show = (label, list) => { if (list.length) { console.log('  ' + label); for (const f of list) console.log('    ' + f); } };
  show('Changes staged for commit:', [
    ...st.staged.added.map((f) => 'new file:   ' + f),
    ...st.staged.modified.map((f) => 'modified:   ' + f),
    ...st.staged.deleted.map((f) => 'deleted:    ' + f),
  ]);
  show('Changes not staged for commit:', [
    ...st.unstaged.modified.map((f) => 'modified:   ' + f),
    ...st.unstaged.deleted.map((f) => 'deleted:    ' + f),
  ]);
  show('Untracked files:', st.untracked);
  if (st.clean) console.log('  nothing to commit, working tree clean');
}

function printDiff(repo, pathArg) {
  const headSha = repo.resolveHEAD();
  const headTree = headSha ? repo.treeToFlat(repo.readCommit(headSha).tree) : new Map();
  const files = pathArg ? [T.normPath(pathArg)] : repo.workingFiles();
  let any = false;
  for (const p of files) {
    const old = headTree.has(p) ? T.dec(repo.readObject(headTree.get(p).sha).body) : '';
    const cur = repo.fs.exists(p) ? repo.fs.readText(p) : '';
    if (old === cur) continue;
    any = true;
    console.log('--- a/' + p);
    console.log('+++ b/' + p);
    for (const row of T.diffLines(old, cur)) {
      const color = row.tag === '+' ? '\x1b[32m' : row.tag === '-' ? '\x1b[31m' : '';
      console.log(color + row.tag + row.line + (color ? '\x1b[0m' : ''));
    }
  }
  if (!any) console.log('  (no changes)');
}

try {
  switch (cmd) {
    case 'init': {
      const repo = openRepo(false);
      console.log(repo.init() ? 'initialised empty Twig repository in ' + path.join(process.cwd(), '.twig')
                              : 'already a twig repository');
      break;
    }
    case 'hash-object': {
      const write = rest.includes('-w');
      const file = rest.filter((a) => a !== '-w')[0];
      if (!file) die('hash-object: need a file');
      const repo = openRepo(false);
      const data = new Uint8Array(fs.readFileSync(path.resolve(file)));
      console.log(repo.hashBlob(data, write && repo.initialized()));
      break;
    }
    case 'add': {
      const repo = openRepo();
      const r = repo.add(rest[0] || '.');
      console.log('staged ' + r.staged + ' file(s)');
      break;
    }
    case 'status': printStatus(openRepo().status()); break;
    case 'commit': {
      const i = rest.indexOf('-m');
      if (i < 0 || !rest[i + 1]) die('commit: use -m "message"');
      const repo = openRepo();
      const { author, date } = personFromEnv();
      const sha = repo.commit(rest[i + 1], { author, date });
      console.log('[' + (repo.currentBranch() || 'detached') + ' ' + sha.slice(0, 7) + '] ' + rest[i + 1]);
      break;
    }
    case 'log': cmdLog(); break;
    case 'write-tree': console.log(openRepo().writeTree()); break;
    case 'cat-file': {
      const flag = rest.find((a) => a.startsWith('-')) || '-p';
      const sha = rest.find((a) => !a.startsWith('-'));
      if (!sha) die('cat-file: need an object id');
      prettyObject(openRepo(), sha, flag);
      break;
    }
    case 'ls-tree': {
      const repo = openRepo();
      const sha = repo.resolve(rest[0]) ? repo.readCommit(repo.resolve(rest[0])).tree : rest[0];
      prettyObject(repo, sha, '-p');
      break;
    }
    case 'branch': {
      const repo = openRepo();
      if (rest[0]) { repo.branch(rest[0]); console.log('created branch ' + rest[0]); }
      else {
        const cur = repo.currentBranch();
        for (const b of repo.listBranches()) console.log((b === cur ? '* ' : '  ') + b);
      }
      break;
    }
    case 'checkout': {
      if (!rest[0]) die('checkout: need a branch or sha');
      const repo = openRepo();
      const r = repo.checkout(rest[0]);
      console.log('switched to ' + rest[0] + ' (' + r.commit.slice(0, 7) + ')');
      break;
    }
    case 'diff': printDiff(openRepo(), rest[0]); break;
    case '--demo': runDemo(); break;
    case '-h': case '--help': case undefined:
      process.stdout.write(fs.readFileSync(__filename, 'utf8').split('*/')[0].split('/*')[1]);
      break;
    default: die('unknown command: ' + cmd + ' (try --help)');
  }
} catch (e) {
  if (e instanceof T.TwigError) die(e.message);
  throw e;
}
