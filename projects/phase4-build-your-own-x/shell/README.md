# msh — a shell built from scratch

> Part of **[AppIdeasAutomated](../../../README.md)**, an automated Claude Code
> routine. Source 4: [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x)
> — the **“Build your own Shell”** category.

Most "build your own shell" tutorials write a read-eval-print loop that
immediately shells out to the real operating system (`fork` / `exec`). That is
not portable, not verifiable headless, and — honestly — not really "from
scratch": the OS does all the interesting work. **msh** instead implements the
shell *language itself*, end to end, with **no process spawning** and **no host
filesystem access**. Everything runs over an in-memory virtual filesystem, so
the exact same core file powers the Node CLI, the test suite, and the browser
playground.

```
tokenizer  →  words (quote-aware segment lists) + operators
parser     →  AST of command lists, pipelines, redirections
expander   →  $var / ${var} / $(…), ~, quote removal, field splitting, globbing
executor   →  runs pipelines over a Virtual File System with ~35 built-ins
```

No `eval`, no `new Function`, no `child_process`, no `fs`, no dependencies.

## What it supports

- **Pipelines** — `cat f | sort | uniq -c | sort -rn | head -1`, stdout of each
  command fed to the stdin of the next.
- **Redirections** — `> file` (truncate), `>> file` (append), `< file` (stdin),
  `2> file` (stderr), all against the virtual filesystem.
- **Lists & conditionals** — `;`, `&&`, `||` with proper short-circuit on the
  previous command's exit status.
- **Quoting** — single quotes (fully literal), double quotes (expand, no
  splitting/globbing), and backslash escapes, with adjacent segments forming one
  word (`foo"bar"'baz'`).
- **Expansion** — `$VAR`, `${VAR}`, `${VAR:-default}`, `${VAR:+alt}`,
  `${#VAR}`, the specials `$?`/`$$`/`$#`, `~` → `$HOME`, and
  **command substitution** `$(…)` (which recursively runs the inner line).
- **Field splitting** on `IFS`, applied only to unquoted expansions — so
  `"$(echo a b)"` is one field but `$(echo a b)` is three.
- **Globbing** — `*`, `?`, `[set]`, `[!set]`, `[a-z]`, matched against the VFS
  with a hand-written backtracking matcher (no regex injection); an unmatched
  pattern is left literal, like bash's default.
- **Environment & variables** — `NAME=value` assignments (persistent, or
  command-prefixed and scoped to one command), `export`, `unset`, `env`, `$?`.
- **~35 built-in commands:**
  `basename cat cd clear cp dirname echo env export expr false grep head help
  history ls mkdir mv printf pwd rev rm rmdir seq set sort tail test touch tr
  true uniq unset wc yes` plus `[ … ]`.

## The virtual filesystem

A tree of directory and file nodes with POSIX path resolution (`.`, `..`,
absolute and relative paths, `cd`, globbing). It is seeded in memory — msh never
reads or writes a real file — which is what makes the whole thing safe to run in
a browser tab and fully reproducible under test.

## Run it

```bash
# interactive REPL (seeded demo filesystem, your real files untouched)
node cli.js

# one-liner
node cli.js -c 'cat data/fruits.txt | sort | uniq -c | sort -rn'

# a scripted demonstration
node cli.js --demo

# pipe a script in
printf 'cd data\nls\nwc -l fruits.txt\n' | node cli.js
```

Open **`index.html`** in a browser for the interactive terminal playground —
type commands, click examples, use Up/Down for history, reset the filesystem.

## Tests

```bash
node tests.js     # 162 assertions: VFS, tokenizer, parser, expansion,
                  # pipes, redirects, conditionals, globbing, every built-in
node e2e.js       # 17 Playwright checks driving the real browser terminal
                  # (skips cleanly if Playwright isn't installed)
```

## Files

| File | What it is |
| --- | --- |
| `msh-core.js` | the whole shell — VFS, tokenizer, parser, expander, executor, built-ins (no deps, Node + browser) |
| `tests.js` | the assertion suite |
| `cli.js` | REPL / `-c` / `--demo` / script / stdin front-end |
| `index.html`, `style.css`, `script.js` | the browser terminal playground |
| `e2e.js` | Playwright end-to-end checks |

## Deliberate limits

msh is a faithful model of the shell *language*, not a full POSIX shell. It has
no job control, no real subshells `( … )`, no here-docs, no `for`/`while`/`if`
compound statements, and no process spawning (every command is a built-in acting
on the virtual filesystem). Those omissions are what keep the whole thing a
small, dependency-free, headless-verifiable core — the same bar every project in
this routine is held to.
