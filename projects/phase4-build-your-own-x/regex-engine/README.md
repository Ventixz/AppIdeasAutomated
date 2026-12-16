# Regex Engine — built from scratch

> Part of **[AppIdeasAutomated](../../../)**, an automated [Claude Code](https://claude.com/claude-code)
> routine that builds one project a day. Source 4:
> [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) →
> **Build your own Regex Engine**. Built 2026-12-16.

A regular-expression engine implemented end to end in one dependency-free
JavaScript file — **it never calls the host `RegExp` to match.** It tokenizes a
pattern, parses it to an AST, compiles the AST to an NFA by Thompson
construction, and then runs that NFA two completely different ways:

```
pattern ──tokenize──▶ tokens ──parse──▶ AST ──compile──▶ NFA program
                                                  │
                        ┌─────────────────────────┴───────────────────────┐
                        ▼                                                   ▼
             Pike VM (pikeMatch)                              backtracker (backtrack)
   linear-time; keeps a *set* of states alive;      recursive; one path at a time;
   recovers capture groups; no catastrophic         supports backreferences; can
   backtracking — the grep / RE2 approach.          blow up exponentially (ReDoS).
```

## Why two engines? — the whole point of the project

A naive "build your own regex" is one `new Function`/recursion that backtracks.
That is exactly what Perl, Python and JavaScript's own `RegExp` do, and it has a
famous failure mode. The pattern

```
(a+)+$
```

against a long string of `a`s followed by a non-`a` (`"aaaa…aaa!"`) forces a
backtracking engine to try an **exponential** number of ways to split the `a`s
between the two nested `+`s before it can conclude "no match". At ~30 characters
it already runs effectively forever — this is **ReDoS**, and it has taken down
real production services (and will freeze a browser tab if you paste it into the
console: `/(a+)+$/.test("a".repeat(30)+"!")`).

The **Pike VM** doesn't backtrack. It runs the Thompson NFA by keeping *every*
currently-possible state alive at once and advancing them all by one input
character per step, so the work is bounded by `program length × input length` —
**linear, guaranteed**. It still recovers capture groups, by carrying per-thread
"save slots" and ordering threads by priority (which is also how greedy vs lazy
quantifiers are decided). This is the approach behind `grep` and Google's RE2.

The engine's `race()` runs both on the same input with a step budget. On
`(a+)+$` at 30×`a`+`!`:

```
Pike VM (Thompson NFA)       : matched false in ~0.15 ms, ≤ 576 state-steps
Backtracking engine          : exceeded the 1,000,000-step budget — catastrophic
```

## Supported syntax

A faithful subset of JavaScript's `RegExp` (default, code-unit mode):

| | |
|---|---|
| literals, `.` (any but newline) | `\d \D \w \W \s \S` |
| `[abc]` `[a-z]` `[^…]` classes | escapes `\n \t \r \f \v \0 \\ \. …` |
| `a\|b` alternation | `(…)` capture, `(?:…)` non-capturing |
| `*` `+` `?` greedy | `*?` `+?` `??` lazy |
| `{m}` `{m,}` `{m,n}` (+ lazy) | `^` `$` anchors (multiline-aware) |
| `\b` `\B` word boundaries | `\1 … \9` backreferences¹ |

Flags: `i` (ignore case), `s` (dotall), `m` (multiline), `g` (global, for
`matchAll`).

¹ Backreferences make a language non-regular, so they cannot be compiled to an
NFA. A pattern that uses them automatically runs on the backtracking engine; the
Pike VM refuses them.

## How it's verified — an independent oracle

The strongest check in [`tests.js`](./tests.js) is that, for every pattern in
the supported subset, **our Pike VM returns exactly what the host `RegExp`
returns** — same match index, same full match, same capture groups — and the
**backtracking engine agrees too**. A seeded fuzz loop generates **6,000 random
patterns** (alternation, groups, classes, greedy/lazy quantifiers, anchors,
flags) against random strings and fails if any of the three ever disagree; a
second fuzz pits our two engines against each other over 3,000 more. Plus:

- unit tests for the tokenizer, parser, group counting and NFA compilation;
- greedy-vs-lazy, backreference, `matchAll` and `replace` behaviour vs `RegExp`;
- the **catastrophic-backtracking** property: the NFA stays under a few thousand
  state-steps and answers instantly where the backtracker blows its budget, on
  the *same* inputs the NFA still matches correctly;
- a documented-boundary section (see below).

```
node tests.js   →  ✓ ALL PASSED — 145 assertions
node e2e.js     →  ✓ e2e PASSED — 13 checks   (drives the playground in Chromium)
```

### The one honest boundary

Quantifying a sub-expression that can match the **empty string** — e.g.
`(a?)*` — is the single place where production engines legitimately *disagree*
on the captured *value* of the group. JavaScript and Perl leave the group set to
its last empty iteration; RE2 and grep report it unset. Our NFA follows the
RE2-style convention. The overall **match verdict and extent always agree** with
`RegExp` (and the suite pins that); only the sub-capture of an empty-matching
quantified group may differ. The fuzzer therefore generates its patterns from
the well-defined subset (it never quantifies a nullable base), and a dedicated
test documents the boundary explicitly. This is a real lesson of the project,
not a bug — even industrial engines don't agree here.

## Run it

```bash
# match on the command line
node cli.js '\d{4}-\d{2}-\d{2}' 'logged 2026-12-16 at noon'
node cli.js '(\w+)@(\w+)' 'ping me@host' --replace '$2.$1'
node cli.js '\d+' 'a12b345c6' --all

# see the compiled Thompson-NFA program
node cli.js '(a|b)+c' --nfa

# race the two engines — watch backtracking melt down
node cli.js '(a+)+$' 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!' --race

# a guided tour
node cli.js --demo
```

Open [`index.html`](./index.html) for the **playground**: type a pattern and a
test string, watch matches highlight live with their capture groups, inspect the
compiled NFA program instruction by instruction, and drag the slider to race the
Pike VM against the backtracker on `(a+)+$`. A green **✓ line** re-runs the
browser's own `RegExp` on your inputs and confirms this from-scratch engine
agrees — the same oracle the test suite uses.

## Files

| File | What it is |
|---|---|
| [`regex-core.js`](./regex-core.js) | the whole engine: tokenizer, parser, NFA compiler, Pike VM, backtracker — DOM/IO-free |
| [`tests.js`](./tests.js) | 145 assertions incl. the 6,000-pattern fuzz against `RegExp` |
| [`cli.js`](./cli.js) | command-line matcher: match, `--all`, `--replace`, `--nfa`, `--race`, `--demo` |
| [`index.html`](./index.html) · [`script.js`](./script.js) · [`style.css`](./style.css) | the browser playground |
| [`e2e.js`](./e2e.js) | Playwright end-to-end check of the playground |
