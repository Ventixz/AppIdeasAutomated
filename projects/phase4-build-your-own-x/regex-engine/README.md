# Regex Engine (build-your-own-x)

A **regular-expression engine written from scratch** in one dependency-free
JavaScript file — a real NFA simulator, not a wrapper around the host
`RegExp`. This is the second project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **Regex Engine** category.

Most "build your own regex" tutorials write a small **backtracking** matcher.
Backtracking is simple but has a famous failure mode: patterns like `(a+)+$`
take *exponential* time on a non-matching string (the "ReDoS" class of bugs that
has taken down production services). This engine takes the other road — the one
`grep` and RE2 take — compiling the pattern to an NFA and simulating **all
threads in lock-step** (Pike's VM). Matching is **linear in the input length**
and never blows up, while still reporting submatches (capture groups).

The trade-off is honest: a true NFA engine can only accept the *regular*
subset, so **backreferences are not supported** (they are provably not regular).
That's the whole point — you give up `\1` and get a hard linear-time guarantee.

## Pipeline

```
pattern string
   │  Parser (recursive descent)   → a regex AST
   │                                 (Alt / Concat / Star / Plus / Quest /
   │                                  Repeat / Group / Class / Anchor / Char)
   ▼
AST
   │  compile()  (Thompson's        → a flat instruction program:
   │              construction)       char · any · class · save · split ·
   │                                  jmp · assert · match
   ▼
program
   │  pikevm()                      → run every thread at once, each carrying
   │                                  its capture slots; split-order encodes
   ▼                                  greedy/lazy & leftmost-first priority
match + submatches
```

`split` is the only source of nondeterminism, and the **order** it enqueues its
two targets is what makes a quantifier greedy or lazy and what makes `a|ab`
prefer `a` — no separate backtracking logic needed.

## Supported syntax

| Feature | Example |
| --- | --- |
| Literals & `.` (any char) | `a.c` |
| Quantifiers (greedy) | `a*`  `a+`  `a?` |
| Quantifiers (lazy) | `a*?`  `a+?`  `a??` |
| Counted repetition | `a{3}`  `a{2,}`  `a{2,4}`  `a{2,4}?` |
| Alternation | `cat|dog|bird` |
| Groups | `(ab)+`  capturing, `(?:ab)+` non-capturing |
| Named groups | `(?<year>\d{4})` or `(?P<year>\d{4})` |
| Character classes | `[a-z]`  `[^0-9]`  `[-a]`  `[]x]` |
| Shorthands | `\d \D \w \W \s \S` (also inside classes) |
| Anchors | `^`  `$`  `\b`  `\B` |
| Escapes | `\.`  `\n \t \r`  `\x41`  `\u0041`  `\\` |
| Flags | `i` ignore-case, `g` global, `m` multiline, `s` dotall |

**Not supported (by design):** backreferences (`\1`), lookahead/lookbehind —
anything that escapes the regular languages and would forfeit the linear-time
guarantee. The parser rejects them with a clear message.

## API

```js
const { Regex } = require('./regex-core.js');

const re = new Regex('(\\w+)@(\\w+\\.\\w+)', 'g');

re.test('me@example.com');                 // true
re.match('ping me@example.com');            // ['me@example.com','me','example.com'] (.index = 5)
re.findAll('a@b.co x@y.io').map(m => m[0]);  // ['a@b.co', 'x@y.io']
re.replace('me@host.io', '$2/$1');           // 'host.io/me'
new Regex(',').split('a,b,c');               // ['a', 'b', 'c']

// named groups
new Regex('(?<y>\\d{4})-(?<m>\\d{2})').match('2026-12').groups;  // { y:'2026', m:'12' }

// function replacer
new Regex('\\d+', 'g').replace('a1b2', (m) => `<${m}>`);          // 'a<1>b<2>'
```

A match result is an array (`m[0]` whole match, `m[1..]` groups) with `.index`,
`.input` and `.groups` — the same shape `RegExp.prototype.exec` returns.
Replacement strings understand `$1`..`$99`, `$&`, `` $` ``, `$'`, `$<name>` and `$$`.

## CLI

A small grep built on the engine:

```bash
node cli.js --demo                          # built-in demonstration
node cli.js '\d+' access.log -o             # print only matched numbers
printf 'apple\nbanana\n' | node cli.js 'an' -n   # grep stdin, with line numbers
node cli.js 'o' --replace '0' <<< 'foo'     # replace → f00
node cli.js '\s+' --split <<< 'a  b c'      # split on whitespace
node cli.js 'ERROR' app.log -c              # count matching lines
```

Flags: `-i` ignore-case, `-m` multiline, `-s` dotall; `-o` only-matches, `-c`
count, `-n` line numbers, `-v` invert, `--replace <r>`, `--split`, `--demo`.

## Browser playground

Open [`index.html`](./index.html) — a live regex tester: type a pattern and
flags, see every match highlighted in the subject text, and read the capture
groups (positional and named) in a table as you type. Toggle `i`/`m`/`s`/`g`
with checkboxes, and load built-in examples — including the `(a+)+$` **ReDoS**
pattern, which renders instantly here. Pure DOM, no bundler; it just loads
`regex-core.js`.

## Files

| File | What it is |
| --- | --- |
| `regex-core.js` | The engine — parser, Thompson-construction compiler, Pike VM, `Regex` class. DOM/IO-free; works in Node and the browser. |
| `cli.js` | Node grep-style CLI (match / only / count / replace / split). |
| `tests.js` | **183-assertion** unit suite, including **differential tests** vs the host `RegExp` and a ReDoS linear-time check. |
| `index.html` / `style.css` / `script.js` | The browser playground. |
| `e2e.js` | Playwright end-to-end check (15 checks) driving the playground in a real browser. |

## Running the checks

```bash
node tests.js   # 183 unit assertions (parser, VM, captures, flags, vs RegExp, ReDoS)
node e2e.js     # 15 end-to-end checks in a real browser (Playwright)
```

`tests.js` is fully dependency-free. `e2e.js` uses Playwright's Chromium and
**skips cleanly** (exit 0) if Playwright isn't installed.

## Why linear time matters

```
/(a+)+$/  against  "aaaa…aaa!"  (no match)
```

A backtracking engine tries every way to split the `a`s between the inner and
outer `+`, which is exponential — 40 `a`s can hang it for seconds, 50 for
minutes. This engine runs the same input in well under a millisecond because the
NFA simulation visits each (position × state) pair at most once. The test suite
asserts it.

---

_Built automatically by the AppIdeasAutomated Claude Code routine — Source 4
(build-your-own-x), Regex Engine category._
