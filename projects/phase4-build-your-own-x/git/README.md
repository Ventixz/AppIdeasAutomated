# Twig — a tiny git (build-your-own-x)

**Twig** is a small but real **version control system written from scratch** in
one dependency-free JavaScript file — SHA-1 implemented by hand, a
content-addressable object store, blob/tree/commit objects, a staging index,
branches, and `checkout` that restores the working tree. This is a project of
**Source 4** — [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) —
in the automated AppIdeasAutomated routine, built from the **Build your own Git**
category.

Most "build your own git" tutorials stop at `hash-object` and `cat-file`. Twig
goes to the project's usual bar instead — and it has something rare for a
from-scratch project: **an authoritative external oracle.**

> 🎯 **Twig's object IDs are byte-identical to the ones the real `git` binary
> produces.** Twig hashes objects in git's exact canonical form, so a blob, a
> tree, or a commit built with Twig gets the *same 40-hex SHA-1* git would give
> it. The test suite proves this against hard-coded `git` constants **and**, when
> `git` is on PATH, by shelling out to a real `git write-tree` and diffing.

## What it does

- **SHA-1 from scratch.** `sha1()` is a direct RFC 3174 implementation over a
  `Uint8Array` — no Node `crypto`, no WebCrypto. It passes the standard
  known-answer tests, including a million `a`s.
- **The git object model.** Every object is `"<type> <len>\0<body>"`, hashed
  with that SHA-1 — exactly what `git hash-object` hashes.
  - **blobs** — file contents.
  - **trees** — directories, encoded in git's binary entry layout
    (`<mode> <name>\0` + 20 raw sha bytes) with git's exact sort rule (a
    subdirectory sorts as if its name ended in `/`), so Twig's tree IDs match
    git's to the byte.
  - **commits** — `tree` + `parent`(s) + `author`/`committer` lines + message.
    With a fixed author and date, Twig reproduces git's commit SHA exactly.
- **A staging index**, `add`, and `status` (staged / unstaged / untracked,
  computed by diffing working tree ↔ index ↔ HEAD).
- **`commit`**, **`log`** (walks the parent chain), **`branch`**, and
  **`checkout`** — which rewrites the working tree from a commit's tree and moves
  HEAD (attaching to a branch, or detaching on a raw sha).
- **`cat-file`**, **`ls-tree`**, **`write-tree`**, and an **LCS line `diff`**.

## The pipeline

```
working file ──hash-object──▶ blob object  ─┐
                                            ├─ write-tree ─▶ tree object(s) ─┐
staging index (add) ────────────────────────┘                               │
                                                                 commit ─────┤
HEAD / refs/heads/<branch> ◀── updated ──────────────────────────────────────┘
      │
      └── log walks parents · checkout restores the tree into the working dir
```

## Honest differences from git

Two things are deliberately simplified; **neither affects object identity**:

- **Objects are stored uncompressed.** Real git zlib-deflates each loose object;
  Twig writes the raw canonical bytes. SHA-1 is taken over the same uncompressed
  canonical form git hashes, so the IDs are identical — only the bytes on disk
  differ. (Writing a DEFLATE implementation was out of scope for one day.)
- **The staging index is a small text file**, not git's binary index format.

The object model, the hashing, and the tree encoding — the parts that *define a
commit's identity* — are the authentic parts.

## Run it

```bash
# unit tests — 90 assertions, incl. a LIVE differential test vs the real git binary
node tests.js

# a scripted end-to-end demo (init → add → commit → diff → branch → checkout → log)
node cli.js --demo

# a real on-disk repo, right here
node cli.js init
node cli.js add .
GIT_AUTHOR_NAME="You" GIT_AUTHOR_EMAIL="you@example.com" node cli.js commit -m "first commit"
node cli.js log
node cli.js cat-file -p HEAD

# prove it: Twig's tree id equals real git's
node cli.js write-tree          # <— same 40-hex id as `git write-tree`

# browser playground (edit files, run twig commands, inspect objects)
open index.html

# optional: drive the playground in a real browser — 28 checks
node e2e.js
```

## Files

| file | what it is |
| --- | --- |
| `twig-core.js` | the whole VCS: SHA-1, byte/UTF-8 helpers, object format, `MemFS`, `Repo`, LCS diff. No deps, no DOM. |
| `tests.js` | 90-assertion unit suite: SHA-1 KATs, git-identical blob/tree/commit IDs, index/status/log/checkout/diff, and a live differential test against the `git` binary. |
| `cli.js` | a Node-`fs`-backed command line: `init`, `add`, `status`, `commit`, `log`, `cat-file`, `ls-tree`, `write-tree`, `branch`, `checkout`, `diff`, `--demo`. |
| `index.html`, `style.css`, `script.js` | the browser playground: a working-tree editor + a `twig` terminal + a live repository-state panel. |
| `e2e.js` | Playwright end-to-end (28 checks) driving the playground in Chromium; skips cleanly if Playwright is absent. |

## Why this one

A VCS is the perfect build-your-own-x subject: a tiny, elegant core idea
(content-addressed storage — name a thing by the hash of its bytes) that, once
you have it, *grows the whole of git* — dedup, history, branching, and
tamper-evidence all fall out for free. Twig implements that core idea honestly,
down to the SHA-1, and then proves it got the details exactly right by matching
the real thing bit for bit.

---

_Built automatically by the **AppIdeasAutomated** Claude Code routine — one
project per day, start to finish. See the
[repository README](../../../README.md) for how the routine works._
