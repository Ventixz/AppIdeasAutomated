#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless command-line front-end for Twig, the from-scratch VCS.
 *
 * Twig keeps its state in a single JSON file (a ".twig" repo file) in the
 * current directory, so the CLI is a thin, dependency-free bridge from real
 * files to the in-memory Repo in twig-core.js. The object ids it prints are
 * real git ids — you can verify them against `git hash-object`.
 *
 *   node cli.js --demo                        reproduce the Pro Git object walk-through
 *   node cli.js hash-object <file>            print the git blob id of a file
 *   node cli.js init                          create a .twig repo in the cwd
 *   node cli.js add <file...>                 stage files (snapshots their bytes)
 *   node cli.js commit -m "msg"               commit the staged snapshot
 *   node cli.js log                           show the commit history
 *   node cli.js status                        show staged / modified / untracked
 *   node cli.js cat-file <id>                 print an object (blob/tree/commit)
 *   node cli.js ls-tree <commit|tree>         list a tree's entries
 *   node cli.js branch [name]                 list or create branches
 *   node cli.js checkout <branch|id>          switch branches (restores files)
 *   node cli.js diff [revA revB]              diff two revs, or HEAD↔working tree
 *   node cli.js merge <branch>                merge a branch into the current one
 *
 * The --author/--time/--tz flags make commits deterministic.
 */

const fs = require('fs');
const path = require('path');
const { Repo, hashObject, KNOWN } = require('./twig-core.js');

const argv = process.argv.slice(2);
const cmd = argv[0];
function flag(name) { return argv.includes(name); }
function opt(name, def) { const i = argv.indexOf(name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; }
const positionals = argv.slice(1).filter((a, i, arr) => !a.startsWith('-') && !(i > 0 && arr[i - 1].startsWith('-') && ['-m', '--author', '--email', '--time', '--tz'].includes(arr[i - 1])));

const REPO_FILE = path.join(process.cwd(), '.twig');

// ── persistence: serialize the Repo to/from a JSON file ──────────────────────
function saveRepo(repo) {
  const objects = {};
  for (const [id, o] of repo.objects) objects[id] = { type: o.type, content: Array.from(o.content) };
  const data = {
    objects,
    index: [...repo.index],
    work: [...repo.work],
    refs: [...repo.refs],
    head: repo.head,
    config: repo.config,
  };
  fs.writeFileSync(REPO_FILE, JSON.stringify(data));
}
function loadRepo() {
  if (!fs.existsSync(REPO_FILE)) die('not a twig repository (no .twig here) — run `node cli.js init`');
  const data = JSON.parse(fs.readFileSync(REPO_FILE, 'utf8'));
  const repo = new Repo();
  repo.objects = new Map(Object.entries(data.objects).map(([id, o]) => [id, { type: o.type, content: Uint8Array.from(o.content) }]));
  repo.index = new Map(data.index);
  repo.work = new Map(data.work);
  repo.refs = new Map(data.refs);
  repo.head = data.head;
  repo.config = data.config;
  syncWorkFromDisk(repo);
  return repo;
}

/** Make the repo's in-memory working tree reflect the real files on disk, so
 *  `status`/`diff`/`add .` compare against what's actually there. */
function syncWorkFromDisk(repo) {
  repo.work = new Map();
  for (const f of walkFiles(process.cwd())) {
    try { repo.work.set(f, fs.readFileSync(path.join(process.cwd(), f), 'utf8')); } catch { /* ignore */ }
  }
}
function die(msg) { console.error('twig: ' + msg); process.exit(1); }

function commitOpts() {
  const o = {};
  if (opt('--author')) o.name = opt('--author');
  if (opt('--email')) o.email = opt('--email');
  if (opt('--time')) o.time = parseInt(opt('--time'), 10);
  if (opt('--tz')) o.tz = opt('--tz');
  return o;
}
const short = (id) => (id ? id.slice(0, 7) : '(none)');

// ─────────────────────────────────────────────────────────────────────────────

function main() {
  if (!cmd || cmd === '--help' || cmd === '-h') return usage();

  if (cmd === '--demo') return demo();

  if (cmd === 'hash-object') {
    const file = positionals[0];
    if (!file) die('hash-object needs a file');
    console.log(hashObject('blob', fs.readFileSync(file)));
    return;
  }

  if (cmd === 'init') {
    if (fs.existsSync(REPO_FILE)) die('a .twig repo already exists here');
    saveRepo(new Repo());
    console.log('Initialized empty Twig repository (.twig)');
    return;
  }

  const repo = loadRepo();

  switch (cmd) {
    case 'add': {
      if (positionals.length === 0) die('add needs file paths (or ".")');
      for (const p of positionals) {
        if (p === '.') {
          // snapshot every regular file under cwd (excluding .twig)
          for (const f of walkFiles(process.cwd())) {
            repo.writeFile(f, fs.readFileSync(path.join(process.cwd(), f), 'utf8'));
          }
          repo.add('.');
        } else {
          repo.writeFile(p, fs.readFileSync(p, 'utf8'));
          repo.add(p);
        }
      }
      saveRepo(repo);
      console.log(`staged ${positionals.length === 1 && positionals[0] === '.' ? repo.index.size : positionals.length} path(s)`);
      break;
    }
    case 'commit': {
      const m = opt('-m') || opt('--message');
      if (!m) die('commit needs -m "message"');
      if (repo.index.size === 0 && !repo.headCommit()) die('nothing to commit (index is empty)');
      const id = repo.commit(m, commitOpts());
      saveRepo(repo);
      console.log(`[${repo.currentBranch() || 'detached'} ${short(id)}] ${m}`);
      break;
    }
    case 'log': {
      const commits = repo.log();
      if (commits.length === 0) { console.log('no commits yet'); break; }
      for (const c of commits) {
        console.log(`commit ${c.id}`);
        console.log(`Author: ${c.author.name} <${c.author.email}>`);
        console.log(`Date:   ${c.author.time} ${c.author.tz}`);
        if (c.parents.length > 1) console.log(`Merge:  ${c.parents.map(short).join(' ')}`);
        console.log('\n    ' + c.message.trim().replace(/\n/g, '\n    ') + '\n');
      }
      break;
    }
    case 'status': {
      const s = repo.status();
      console.log(`On branch ${s.branch || '(detached)'}`);
      if (!s.head) console.log('No commits yet');
      if (s.staged.length) { console.log('\nChanges to be committed:'); for (const e of s.staged) console.log(`  ${e.kind.padEnd(9)} ${e.path}`); }
      if (s.modified.length) { console.log('\nChanges not staged for commit:'); for (const p of s.modified) console.log(`  modified  ${p}`); }
      if (s.deleted.length) { console.log('\nDeleted (unstaged):'); for (const p of s.deleted) console.log(`  deleted   ${p}`); }
      if (s.untracked.length) { console.log('\nUntracked files:'); for (const p of s.untracked) console.log(`  ${p}`); }
      if (!s.staged.length && !s.modified.length && !s.untracked.length && !s.deleted.length) console.log('nothing to commit, working tree clean');
      break;
    }
    case 'cat-file': {
      const id = positionals[0];
      if (!id) die('cat-file needs an object id');
      const full = repo.expand(id);
      const o = repo.read(full);
      if (o.type === 'tree') { for (const e of repo.catTree(full)) console.log(`${e.mode} ${e.mode === '40000' ? 'tree' : 'blob'} ${e.hash}\t${e.name}`); }
      else if (o.type === 'commit') { const c = repo.catCommit(full); console.log(`tree ${c.tree}`); for (const p of c.parents) console.log(`parent ${p}`); console.log(`author ${c.author.name} <${c.author.email}> ${c.author.time} ${c.author.tz}`); console.log('\n' + c.message); }
      else process.stdout.write(repo.catBlob(full));
      break;
    }
    case 'ls-tree': {
      const id = repo.resolve(positionals[0] || 'HEAD');
      const tree = repo.read(repo.expand(id)).type === 'commit' ? repo.catCommit(id).tree : id;
      for (const e of repo.catTree(tree)) console.log(`${e.mode} ${e.mode === '40000' ? 'tree' : 'blob'} ${e.hash}\t${e.name}`);
      break;
    }
    case 'branch': {
      if (positionals[0]) { repo.branch(positionals[0]); saveRepo(repo); console.log(`created branch ${positionals[0]}`); }
      else { const cur = repo.currentBranch(); for (const b of repo.branches()) console.log((b === cur ? '* ' : '  ') + b); }
      break;
    }
    case 'checkout': {
      const name = positionals[0];
      if (!name) die('checkout needs a branch or id');
      const create = flag('-b');
      const id = repo.checkout(name, { create });
      // write files to disk
      for (const [p, content] of repo.work) {
        const full = path.join(process.cwd(), p);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content);
      }
      saveRepo(repo);
      console.log(`Switched to ${create ? 'a new branch ' : ''}'${name}' (${short(id)})`);
      break;
    }
    case 'diff': {
      const diffs = positionals.length >= 2 ? repo.diff(positionals[0], positionals[1]) : repo.diffWork();
      if (diffs.length === 0) { console.log('(no differences)'); break; }
      for (const d of diffs) {
        console.log(`--- a/${d.path}\n+++ b/${d.path}  (${d.status})`);
        for (const op of d.ops) if (op.op !== ' ') console.log(op.op + op.line);
      }
      break;
    }
    case 'merge': {
      const other = positionals[0];
      if (!other) die('merge needs a branch');
      const res = repo.merge(other, commitOpts());
      saveRepo(repo);
      if (res.type === 'conflict') { console.log(`merge produced ${res.conflicts} conflict(s); resolve and commit`); process.exitCode = 1; }
      else console.log(`merge: ${res.type}${res.commit ? ' → ' + short(res.commit) : ''}`);
      break;
    }
    default: die(`unknown command '${cmd}' (try --help)`);
  }
}

function walkFiles(dir, base = dir) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (name === '.twig' || name === '.git' || name === 'node_modules') continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full, base));
    else out.push(path.relative(base, full));
  }
  return out;
}

function usage() {
  console.log(`twig — a content-addressable VCS from scratch

  node cli.js --demo
  node cli.js hash-object <file>
  node cli.js init | add <f...> | commit -m msg | log | status
  node cli.js cat-file <id> | ls-tree <rev> | branch [name] | checkout <rev>
  node cli.js diff [revA revB] | merge <branch>

Commit flags: --author NAME --email E --time SECS --tz +0000 (for determinism)`);
}

// ── --demo: reproduce the Pro Git "Git Objects" chapter, then a real history ──
function demo() {
  const b = (c) => hashObject('blob', c);
  console.log('Pro Git "Git Objects" — Twig reproduces the exact object ids:\n');
  console.log(`  blob ""             ${hashObject('blob', '')}   ${ok(hashObject('blob', '') === KNOWN.EMPTY_BLOB)}`);
  console.log(`  blob "version 1\\n"  ${b('version 1\n')}   ${ok(b('version 1\n') === KNOWN.VERSION_1_BLOB)}`);
  console.log(`  blob "version 2\\n"  ${b('version 2\n')}   ${ok(b('version 2\n') === KNOWN.VERSION_2_BLOB)}`);
  console.log(`  blob "new file\\n"   ${b('new file\n')}   ${ok(b('new file\n') === KNOWN.NEW_FILE_BLOB)}`);

  const repo = new Repo();
  repo.writeFile('test.txt', 'version 1\n');
  repo.add('test.txt');
  const t1 = repo.writeTreeFromIndex();
  console.log(`\n  tree { test.txt→v1 }               ${t1}   ${ok(t1 === KNOWN.TREE_V1)}`);

  repo.writeFile('test.txt', 'version 2\n');
  repo.writeFile('new.txt', 'new file\n');
  repo.add('.');
  const t2 = repo.writeTreeFromIndex();
  console.log(`  tree { new.txt, test.txt→v2 }      ${t2}   ${ok(t2 === KNOWN.TREE_NEW_TEST)}`);
  console.log(`  empty tree                         ${hashObject('tree', new Uint8Array(0))}   ${ok(hashObject('tree', new Uint8Array(0)) === KNOWN.EMPTY_TREE)}`);

  console.log('\nNow a tiny real history (deterministic author/time):\n');
  const r = new Repo();
  r.writeFile('readme.md', '# hello\n'); r.add('.');
  const c1 = r.commit('init', { name: 'Ada', email: 'ada@x', time: 1700000000, tz: '+0000' });
  r.writeFile('readme.md', '# hello\nworld\n'); r.add('.');
  const c2 = r.commit('add a line', { name: 'Ada', email: 'ada@x', time: 1700000100, tz: '+0000' });
  r.branch('feature', c1); r.checkout('feature');
  r.writeFile('feature.txt', 'cool\n'); r.add('.');
  const c3 = r.commit('feature work', { name: 'Ada', email: 'ada@x', time: 1700000200, tz: '+0000' });
  r.checkout('main');
  const res = r.merge('feature', { name: 'Ada', email: 'ada@x', time: 1700000300, tz: '+0000', message: 'merge feature' });
  console.log(`  main:    ${short(c1)} → ${short(c2)}`);
  console.log(`  feature: ${short(c1)} → ${short(c3)}`);
  console.log(`  merge:   ${res.type} → ${short(res.commit)}  (merge-base ${short(r.mergeBase(c2, c3))})`);
  console.log(`  files after merge: ${[...r.work.keys()].sort().join(', ')}`);
  console.log(`  log length: ${r.log().length} commits`);
}
function ok(b) { return b ? '✓' : '✗ MISMATCH'; }

main();
