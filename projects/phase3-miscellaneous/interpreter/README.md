# Build a Simple Interpreter

> Day 181 of the [AppIdeasAutomated](../../../README.md) routine — the first
> entry of the **Miscellaneous (build-your-own)** list in **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning)
> (_"Build a Simple Interpreter"_, Ruslan Spivak's *Let's Build A Simple
> Interpreter* series). Built in the routine's established vanilla-JS /
> Node / Playwright toolchain.

An interpreter is the whole front half of a compiler taken seriously: turn a
stream of characters into a running program, with nothing lost or guessed along
the way. This build is the classic four-stage pipeline for a **Pascal subset**,
written from scratch in one dependency-free file —

```
source text ──▶ Lexer ──▶ tokens ──▶ Parser ──▶ AST ──▶ SemanticAnalyzer ──▶ Interpreter ──▶ output + final memory
```

— and taken a step past the reference tutorial: it isn't just an arithmetic
calculator, it's a small **real language** with typed variables, control flow,
booleans, string handling, and **procedures and functions that recurse**.

The engine lives in [`interpreter-core.js`](./interpreter-core.js). It touches
no `document`, no filesystem, no clock — it's pure text-in / result-out — so the
**exact same code** runs under the tests, the terminal CLI and the browser
playground, with no shims. Loaded in Node it's a CommonJS module; loaded as a
`<script>` it attaches `window.Interp`.

## The language

A deliberately small but honest Pascal subset:

```pascal
PROGRAM primes;
VAR n: INTEGER;

FUNCTION isPrime(k: INTEGER): BOOLEAN;
VAR d: INTEGER; VAR p: BOOLEAN;
BEGIN
  IF k < 2 THEN p := false
  ELSE BEGIN
    p := true; d := 2;
    WHILE (d * d <= k) AND p DO
    BEGIN
      IF (k MOD d) = 0 THEN p := false;
      d := d + 1
    END
  END;
  isPrime := p
END;

BEGIN
  n := 2;
  WHILE n < 30 DO
  BEGIN
    IF isPrime(n) THEN write(n, ' ');
    n := n + 1
  END;
  writeln()
END.
```

- **Program / block / declarations** — `PROGRAM name; … BEGIN … END.`, with
  `VAR` groups and nested `PROCEDURE` / `FUNCTION` declarations.
- **Types** — `INTEGER`, `REAL`, `BOOLEAN`, `STRING`.
- **Statements** — compound (`BEGIN … END`), assignment (`:=`), procedure call,
  `IF … THEN … ELSE`, `WHILE … DO`, and the empty statement.
- **Expressions** — `+ - * /`, integer `DIV` and `MOD`, unary `+ -`, the
  comparisons `= <> < > <= >=`, boolean `AND OR NOT`, parentheses, literals
  (integer, real, `'strings'`, `true`/`false`), variable references and function
  calls — all with correct precedence.
- **Output** — `write` / `writeln`, variadic, so programs produce visible
  results (captured to a buffer, which is what makes the whole thing testable
  headless).

## The things a correct interpreter has to get right

### 1. The lexer earns its keep before you notice it

`:=`, `<>`, `<=`, `>=` are two characters that must be read as one token;
`'it''s'` is a string containing one apostrophe (Pascal doubles the quote to
escape it); `{ … }` and `(* … *)` are comments that vanish; keywords are
**case-insensitive** (`Begin`, `BEGIN` and `begin` are the same) while
identifiers fold to a stable lower-case key. A real literal is a dot **followed
by a digit**, so the trailing `.` that ends a program isn't mistaken for the
start of a fractional number. Every token carries a line and column, and every
lexer error (unterminated string, unterminated comment, stray character) points
at exactly where it went wrong.

### 2. Recursive-descent parsing with precedence that's actually correct

One method per grammar rule, lowest-precedence at the top:
`expr → orExpr → andExpr → notExpr → comparison → additive → term → factor`.
That cascade is what makes `2 + 3 * 4` parse as `2 + (3 * 4)` and
`(1 < 2) AND (2 < 3)` bind the way you'd read it, without a single precedence
table. `factor` handles unary operators, parenthesised sub-expressions, and the
one-token-of-lookahead decision between a bare variable (`x`) and a function
call (`x(...)`). The parser rejects malformed input — missing `PROGRAM`, a
dangling `:=`, a missing final `.`, trailing junk after the program — with a
named `ParserError` and a position.

### 3. A semantic pass that catches what the parser can't

A grammar can't know whether a name was ever declared. So a
`SemanticAnalyzer` walks the tree first, building **scoped symbol tables**
(one per program / procedure / function) and rejecting: a variable used but
never declared, a name declared twice in one scope, a call to something that
isn't callable, a procedure called as a function or vice-versa, and a call with
the **wrong number of arguments**. It resolves each call to its symbol and
hangs it on the node, so the interpreter never has to search for it again. A
function's own name is bound inside its body as an assignable return slot (how
Pascal returns a value) *and* stays callable from within — which is exactly what
lets a function recurse.

### 4. Tagged runtime values, so types stay honest

Every value carries its type: `{t:'INTEGER', v:…}`, `REAL`, `BOOLEAN`,
`STRING`. That one decision makes the semantics clean: `/` always yields a
`REAL` while `DIV`/`MOD` demand two `INTEGER`s; `int + real` widens to real;
assigning an integer into a `REAL` variable widens it, while a non-integral real
into an `INTEGER` slot is a **runtime error** rather than a silent truncation;
`writeln` formats a real with a decimal point (`3.0`, not `3`) so you can see the
type in the output; booleans print `TRUE`/`FALSE`. `AND`/`OR`
**short-circuit** — `false AND (1 DIV 0 = 0)` is `false`, never a crash.

### 5. A call stack with activation records — recursion that works

Calling a procedure or function pushes an **activation record** (its own local
memory); returning pops it. Variable lookup checks the current record and falls
through to the global record — a defined **two-level scoping model** that is
exactly enough for recursion. `fact(6)` is 720, `fib(15)` is 610, `gcd(48,36)`
is 12, and each recursive call gets its own `n` on the stack without stepping on
its caller's. (True closures over an *enclosing-but-not-global* procedure scope
are intentionally out of scope and documented as such.) A **step limit** turns
a runaway `WHILE true` or infinite recursion into a clean `RuntimeError` instead
of a hung process.

## Try it

**Open the playground:** open [`index.html`](./index.html) in a browser (no
server needed — it's all static). Edit a program (or pick an example), hit
**Run** (or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd>), and watch the
**Output**, the final **Globals**, the parsed **AST** and the **Token** stream
update together. A broken program shows a typed, located error instead of
failing silently.

**Run the terminal front end (headless, no browser):**

```bash
node cli.js                     # run the bundled demos
node cli.js demo factorial      # one demo: factorial | fizzbuzz | primes | gcd
node cli.js run myprog.pas      # parse, check and run a program file
node cli.js tokens myprog.pas   # print the token stream
node cli.js ast myprog.pas      # print the abstract syntax tree
node cli.js repl                # interactive REPL
```

**Run the checks:**

```bash
node tests.js        # unit + fuzz suite (no deps) — ~2,600 assertions
node cli.js --smoke  # assert the demo programs' output
node e2e.js          # Playwright end-to-end test of the browser playground
```

## Using the library

```js
const Interp = require('./interpreter-core.js');

const src = `
  PROGRAM demo;
  VAR r: INTEGER;
  FUNCTION fact(n: INTEGER): INTEGER;
  BEGIN IF n <= 1 THEN fact := 1 ELSE fact := n * fact(n - 1) END;
  BEGIN r := fact(6); writeln('6! = ', r) END.`;

const result = Interp.run(src);
result.output;        // "6! = 720"
result.globals;       // { r: "720" }

// inspect the pipeline
Interp.tokenize(src); // → [Token, …]
Interp.parse(src);    // → AST (Program node)
Interp.analyze(src);  // → the same AST, after semantic checks (throws on error)
```

Errors are all instances of `Interp.InterpError` with a `.kind` of `'Lexer'`,
`'Parser'`, `'Semantic'` or `'Runtime'`, plus `.line` / `.column` where known.

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla
JavaScript, no build step and no runtime dependencies (Playwright is needed just
for the optional end-to-end check).

Why this project and not the subsection's listed fourth JS entry (a realtime
serverless GraphQL API on AWS)? That one needs a live AWS account and a cloud
deployment, so it can't be built and verified headless inside a single run to
this routine's bar (vanilla, dependency-free, fully tested in-run) — the same
reason the framework subsections were stepped past. So the routine continues
with the first entry of the source's other "build-your-own" list (Python >
Miscellaneous), reimplemented here in the routine's vanilla-JS toolchain.
