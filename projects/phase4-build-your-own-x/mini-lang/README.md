# Mica — a tiny programming language (build-your-own-x)

A **small dynamically-typed programming language written from scratch** in one
dependency-free JavaScript file: a hand-written lexer, a **Pratt
(precedence-climbing) parser**, and a **tree-walking interpreter** with real
lexical closures. This is the fourth project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **Programming Language**
(build-your-own-interpreter) category.

No `eval`, no `new Function`, no dependencies. Every stage — tokenizing the
source, building the AST, and executing it — is implemented by hand. The core
is DOM/IO-free: the only side effect is whatever `print` emits, and `print` is
an injectable hook, so the same `mica-core.js` runs unchanged in Node, the
browser playground, and the test suite.

## Pipeline

```
source text
   │  Lexer          → a stream of positioned tokens
   │                   (numbers, strings, idents, keywords, operators)
   ▼
tokens
   │  Parser         → statements by recursive descent,
   │  (Pratt)          expressions by precedence climbing  →  AST
   ▼
AST
   │  Interpreter    → walk the tree against a chain of lexical
   │  (tree-walking)   environments; closures capture their frame
   ▼
values + whatever `print` wrote
```

Every token carries its source line/column, so a lexer, parser, *or* runtime
error can point a caret at the exact character that went wrong.

## The language

A quick tour (there's a live playground in `index.html`):

```mica
# comments:  # ...   or  // ...   or  /* ... */

let name = "world";               # variables
print("hello, " + name);          # builtins + string concat

fn fib(n) {                       # functions (named decl or `fn(..) {..}` value)
  if (n < 2) return n;
  return fib(n - 1) + fib(n - 2); # recursion
}

fn makeCounter() {                # closures capture their environment
  let n = 0;
  return fn() { n += 1; return n; };
}
let next = makeCounter();
print(next(), next(), next());    # 1 2 3

let xs = [1, 2, 3];               # arrays
push(xs, 4);
xs[0] = 99;                       # index assignment, negative indexing: xs[-1]

for (let i = 0; i < len(xs); i += 1) {   # C-style for, while, break/continue
  if (xs[i] % 2 == 0) continue;
  print(xs[i]);
}
```

**Types:** number (IEEE-754 double), string, bool (`true`/`false`), `nil`,
array, and function.

**Operators** (by precedence, loosest first): `||`, `&&`, `== !=`,
`< > <= >=`, `+ -`, `* / %`, unary `- !`, then postfix call `f(..)` and index
`a[..]`. `&&` / `||` **short-circuit** and return operands (not just booleans);
`+` adds numbers, concatenates if either side is a string, and joins arrays;
`==` is deep-equal on arrays.

**Statements:** `let`, assignment (`=` and `+= -= *= /=`), `if/else`, `while`,
C-style `for`, `{ }` blocks (their own scope), `return`, `break`, `continue`,
and bare expression statements.

**Functions are first-class:** they're values, can be passed and returned, close
over the scope they were defined in (lexical, not dynamic), and recurse. Arity
is checked at the call site.

**Builtins:** `print len push pop str num type floor ceil round abs sqrt min max
upper lower split join slice range clock`.

## Notable design points

- **Pratt parsing.** Binary operators are parsed by binding power
  (`parseBinary(minBp)`), which expresses precedence and associativity in a
  handful of lines instead of one grammar rule per level.
- **Closures are the headline feature.** An `Environment` is a frame with a
  parent pointer; a function value captures the frame it was created in, so a
  counter keeps private mutable state and two counters are independent — proven
  in the tests.
- **Control flow via signals.** `return`/`break`/`continue` are modeled as
  thrown-and-caught signal objects inside the interpreter rather than as values,
  which keeps the evaluator for ordinary expressions clean.
- **Runaway-loop guard.** The interpreter counts steps and aborts with a clear
  error past a (configurable) limit, so `while (true) {}` can't hang a browser
  tab or the test run.
- **Precise errors.** `MicaError.format(source)` renders `message (line L,
  column C)` with the offending source line and a caret underneath.

## Files

| File           | What it is                                                          |
| -------------- | ------------------------------------------------------------------- |
| `mica-core.js` | The whole language: lexer, Pratt parser, interpreter. DOM/IO-free.  |
| `tests.js`     | **128-assertion** unit suite (lexer, parser, interpreter, errors).  |
| `cli.js`       | Run a file, `-e` one-liner, `--demo`, `--tokens`, `--ast`, or REPL. |
| `index.html`   | Self-contained browser playground with runnable examples.           |
| `script.js`    | Playground logic (pure DOM, no bundler).                            |
| `style.css`    | Playground styles.                                                  |
| `e2e.js`       | Playwright end-to-end check (**25 checks**) driving the playground. |

## Run it

```bash
# unit tests (dependency-free)
node tests.js

# run a program, or a one-liner, or the built-in demo
node cli.js program.mica
node cli.js -e 'fn sq(x){ return x*x; } print(sq(9));'
node cli.js --demo

# inspect the pipeline
echo 'let x = 1 + 2 * 3;' | node cli.js --tokens
echo 'let x = 1 + 2 * 3;' | node cli.js --ast

# interactive REPL
node cli.js            # (with a TTY)

# browser playground
open index.html

# end-to-end browser check (skips cleanly if Playwright is absent)
node e2e.js
```

## The core API

```js
const Mica = require('./mica-core.js');

Mica.run('print("hi"); 2 + 2;');        // → { result: 4, output: ['hi'], interpreter }
Mica.run(src, { print: (s) => ... });   // inject your own print sink
Mica.run(src, { maxSteps: 1e6 });       // tighten the runaway-loop guard

Mica.tokenize(src);                      // → token array (each with line/col)
Mica.parse(src);                         // → AST (plain tagged objects)

try { Mica.run(badSrc); }
catch (e) { console.log(e.format(badSrc)); }   // precise, caret-annotated error
```

---

*Part of [AppIdeasAutomated](../../../README.md) — an automated Claude Code
routine that builds one project a day. See the repo README for the full story.*
