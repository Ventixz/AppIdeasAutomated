# Twig — a content-addressable VCS from scratch (build-your-own-x)

**Twig** is a small but faithful reimplementation of **git's core** in one
dependency-free JavaScript file: a from-scratch **SHA-1**, git's exact **object
framing** (blobs, trees, commits), a staging **index**, **refs/branches**, a
commit **DAG** with merge-base, three-way **merge**, and an LCS line **diff**.
Because the object framing and hash are faithful, **Twig's object ids are real
git object ids** — it reproduces git's famous published hashes bit-for-bit. This
is a project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **Build your own Git**
category.

"Build your own git" is one of the most canonical build-your-own-x entries, and
most tutorials stop at a key→value blob store. Twig goes to the routine's usual
bar instead:

- **No dependencies, no `eval`, no `new Function`.** SHA-1, the object
  encodings, trees, commits, the DAG walk and the diff/merge are all written by
  hand.
- **An objective oracle.** git objects are content-addressed, so the "right
  answer" is a published hash. Twig reproduces the entire **Pro Git "Git
  Objects" chapter** — the empty blob, the `"version 1\n"` / `"version 2\n"` /
  `"new file\n"` blobs, and the two trees they build — plus the universally-known
  **empty-tree** id. The tests assert against those exact 40-hex ids.

## The idea: content addressing

git's whole model is one small idea. Every object is stored under the SHA-1 of a
tiny framing of its bytes:

```
  object bytes = "<type> <byteLength>\0" + <content>
  id (40 hex)  = SHA1(object bytes)
```

Identical content therefore hashes to the same id and is stored once; an id
names an immutable object forever. Three object types build on that:

```
  blob    raw file bytes
  tree    a sorted directory listing:  "<mode> <name>\0" + 20 raw sha bytes, …
  commit  "tree <id>\n parent <id>…\n author …\n committer …\n\n <message>"
```

A **commit** points at one root **tree** (a full snapshot, not a diff) and at its
parent commit(s), so history is a directed acyclic graph of immutable snapshots.
**Branches** are just named pointers to a commit; **HEAD** is a pointer to a
branch.

## It really is git-compatible

```bash
node cli.js hash-object <(printf 'hello\n')   # ce013625030ba8dba906f756967f9e9ca394464a
git  hash-object <(printf 'hello\n')          # ce013625030ba8dba906f756967f9e9ca394464a  ← identical
```

`node cli.js --demo` reproduces the Pro Git object walk-through and checks every
id:

```
  blob ""             e69de29bb2d1d6434b8b29ae775ad8c2e48c5391   ✓
  blob "version 1\n"  83baae61804e65cc73a7201a7252750c76066a30   ✓
  blob "new file\n"   fa49b077972391ad58037050f2a75f74e3671e92   ✓
  tree { test.txt→v1 }               d8329fc1cc938780ffdd9f94e0d364e0ea74f579   ✓
  tree { new.txt, test.txt→v2 }      0155eb4229851634a0f03eb265b69f5a2d56f341   ✓
  empty tree                         4b825dc642cb6eb9a060e54bf8d69288fbee4904   ✓
```

## Run it

```bash
node cli.js --demo                 # reproduce the Pro Git object ids, then a tiny history
node cli.js init                   # create a .twig repo in the cwd
node cli.js add <file...>          # stage files   (node cli.js add .  stages everything)
node cli.js commit -m "msg"        # commit the staged snapshot
node cli.js log                    # show the commit history
node cli.js status                 # staged / modified / untracked
node cli.js cat-file <id>          # inspect any object (blob / tree / commit)
node cli.js ls-tree <rev>          # list a tree's entries
node cli.js branch [name]          # list or create branches
node cli.js checkout <rev>         # switch branches (restores the working tree)
node cli.js diff [revA revB]       # diff two revs, or HEAD ↔ working tree
node cli.js merge <branch>         # fast-forward or three-way merge
```

The CLI stores the whole repo in a single `.twig` JSON file, so it is a thin
bridge from real files to the in-memory engine. Commits take `--author`,
`--email`, `--time` and `--tz` so histories are reproducible.

Open [`index.html`](./index.html) for the **browser playground**: edit files and
watch their blob ids update live, `git add .` / `commit`, create and `checkout`
branches (the working tree is restored), `merge` them (with real conflict
markers when two sides touch the same line), click any object in the store to
`cat-file` it, and watch the commit graph with HEAD highlighted. A panel at the
top shows the published git anchors and a green badge proving Twig still matches
real git.

### Library

```js
const { Repo, hashObject } = require('./twig-core.js');

hashObject('blob', 'hello\n');          // → ce013625030ba8dba906f756967f9e9ca394464a (git-identical)

const r = new Repo();
r.writeFile('a.txt', 'one\n'); r.add('.');
const c1 = r.commit('first', { name: 'Ada', email: 'ada@x', time: 1700000000, tz: '+0000' });
r.checkout('feature', { create: true });
r.writeFile('b.txt', 'two\n'); r.add('.'); r.commit('feat', { name: 'Ada', email: 'ada@x', time: 1700000100, tz: '+0000' });
r.checkout('main');
r.merge('feature');                      // fast-forward; b.txt now in the tree
r.log().length;                          // → 2
```

## What's modelled

- **SHA-1** (FIPS 180-4) over byte arrays — the 512-bit block compression, the
  80-round schedule, and length padding across the block boundary.
- **Object store** — content-addressed, idempotent, with short-id (≥4 hex)
  resolution like `git`'s abbreviations.
- **Trees** — nested from `a/b/c.txt` paths, with git's exact entry **sort rule**
  (a directory sorts as if its name ended in `/`), so tree ids match.
- **Commits & the DAG** — parents, `log` ancestry walk, `ancestors`,
  **merge-base** (lowest common ancestor), fast-forward detection.
- **Refs** — `refs/heads/*` branches and a symbolic (or detached) `HEAD`.
- **Merge** — fast-forward; otherwise a three-way tree merge that combines
  disjoint file changes and falls back to a per-file `diff3`-style content merge,
  emitting `<<<<<<<`/`=======`/`>>>>>>>` markers on true conflicts.
- **Diff** — an LCS line diff (two revs, or HEAD vs the working tree).
- **Status** — HEAD tree ↔ index ↔ working tree (staged / modified / untracked /
  deleted).

## Tests

```bash
node tests.js   # 94 assertions: NIST SHA-1 vectors (incl. the one-/two-block
                # padding boundary), the full Pro Git object chapter reproduced
                # bit-for-bit, tree sort + round-trip, commit encode/decode +
                # determinism, nested tree building, log ancestry, branch/
                # checkout restore, fast-forward + three-way + conflicting merge,
                # merge-base, hand-computed LCS diffs, status, and utf-8.
node e2e.js     # 21 Playwright checks driving the playground in a real browser.
```

A content-addressed VCS has an unusually clean oracle — the ids are **published
hashes** — so the suite anchors on git's own documented values (the empty blob,
the empty tree, the Pro Git blobs and trees), NIST's SHA-1 vectors, and
hand-computed diff/merge/ancestry results.

---

_Part of [AppIdeasAutomated](https://github.com/Ventixz/AppIdeasAutomated) — an
automated Claude Code routine that builds one project a day._
