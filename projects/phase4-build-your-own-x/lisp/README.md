# Sprig — a tiny Lisp (build-your-own-x)

**Sprig** is a small but real **Lisp / Scheme interpreter written from scratch**
in one dependency-free JavaScript file — a hand-written reader, honest cons
cells, a lexically-scoped evaluator with **genuine closures**, **proper tail
calls**, **quasiquote**, and **non-hygienic macros** (`define-macro`). This is a
project of **Source 4** — [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) —
in the automated AppIdeasAutomated routine, built from the **Build your own
Programming Language / Lisp interpreter** category.

Most "build your own Lisp" tutorials stop at an arithmetic reader and a
`switch` of a dozen forms. Sprig goes to the project's usual bar instead:

- **No `eval`, no `new Function`, no dependencies.** The reader reads raw
  characters; the evaluator is a hand-written trampoline.
- **Lists are real cons cells** (`Pair`), so `car`/`cdr`/`cons`, dotted pairs
  (`(a . b)`), improper argument lists, and destructive `set-car!`/`set-cdr!`
  all behave the way Lisp expects.
- **Proper tail calls.** The evaluator is a `while` loop that *reuses its own
  frame* in tail position, so a tail-recursive loop to **a million** — or mutual
  recursion between `even?`/`odd?` — runs in constant JS stack. (A naive
  interpreter overflows around ten thousand frames.)
- **Macros that see unevaluated code.** `define-macro` transforms the source
  forms before evaluation, so you can grow the language from inside it
  (`swap!`, `my-and`, `inc!`, …).

## The pipeline

```
source text
   │  Reader          → tokenizer (remembers line/column) + recursive reader
   │  (tokenize →        turning characters into s-expressions built from real
   │   parseTokens)      cons cells: Pair / Sym / number / string / boolean / ()
   ▼
s-expressions
   │  Evaluator       → a trampolined `while` loop with lexical environments,
   │  (evaluate)         closures, PROPER TAIL CALLS, quasiquote, and macros
   ▼
value
```

Every token carries its source position, so both the reader and the evaluator
raise a `SprigError` with a **precise line and column**.

## The language

**Data:** integers & floats, strings, `#t`/`#f`, symbols (interned, so `eq?`
is identity), the empty list `()` (a shared singleton, and **truthy** — only
`#f` is false), and cons-cell lists including dotted/improper ones.

**Special forms:** `quote` `'` · `quasiquote` `` ` `` / `unquote` `,` /
`unquote-splicing` `,@` · `if` · `cond` (incl. `=>` and `else`) · `case` ·
`and` · `or` · `when` · `unless` · `define` (value **and** `(define (f …) …)`
function shorthand) · `set!` · `lambda` / `λ` (fixed, rest `(a . r)`, and
all-args forms) · `begin` · `let` · `let*` · `letrec` · **named `let`** (a local
recursive loop) · `define-macro`.

**Builtins (~90):**

- arithmetic `+ - * / = < > <= >= modulo remainder quotient abs min max floor
  ceiling round truncate sqrt expt exp log sin cos tan gcd 1+ 1-` and the
  numeric predicates `number? zero? positive? negative? even? odd?`
- pairs & lists `cons car cdr caar cadr caddr cddr set-car! set-cdr! list length
  append reverse list-ref list-tail member memq assoc assq list-copy`
- higher-order `apply map for-each filter remove fold-left fold-right reduce
  count sort`
- predicates & equality `null? pair? list? symbol? string? boolean? procedure?
  not eq? eqv? equal?`
- strings & symbols `string-append string-length substring string-upcase
  string-downcase string->symbol symbol->string string->number number->string
  string=? string<? string-split string->list list->string string-contains?`
- I/O (buffered, so a host can capture it) `display write newline print`
- misc `apply error eval identity void`

Because code is data, `eval` runs lists you build at runtime:
`(eval (cons '* '(2 3 4)))` → `24`.

## Files

| File             | What it is                                                              |
| ---------------- | ----------------------------------------------------------------------- |
| `sprig-core.js`  | The interpreter: reader, cons cells, evaluator, macros, builtins. DOM/IO-free. |
| `tests.js`       | **169-assertion** suite (reader → evaluator → closures → TCO → macros → whole programs). |
| `cli.js`         | Command-line front-end: run files, `-e` one-liners, `--demo`, `--tokens`, `--read`, a REPL. |
| `index.html`     | Self-contained browser playground (editor + live REPL).                 |
| `script.js`      | Playground logic (pure DOM, no bundler).                                |
| `style.css`      | Playground styles.                                                      |
| `e2e.js`         | Playwright end-to-end check (**22 checks**) driving the playground.     |

## Run it

```bash
# unit tests (dependency-free)
node tests.js

# the CLI
node cli.js --demo
node cli.js -e "(fold-left + 0 (map (lambda (x) (* x x)) (list 1 2 3 4 5)))"   # 55
node cli.js --tokens "(+ 1 'a)"
node cli.js --read "'(1 2 . 3)"
node cli.js --repl                 # interactive
echo "(print (* 6 7))" | node cli.js

# browser playground
open index.html        # (or just double-click it)

# end-to-end browser check (skips cleanly if Playwright is absent)
node e2e.js
```

## A taste of Sprig

```scheme
; closures keep private, independent state
(define (make-counter)
  (let ((n 0))
    (lambda () (set! n (+ n 1)) n)))
(define c (make-counter))
(c) (c) (c)                         ; => 3

; a quicksort written in the language itself
(define (quicksort lst)
  (if (or (null? lst) (null? (cdr lst)))
      lst
      (let ((pivot (car lst)) (rest (cdr lst)))
        (append (quicksort (filter (lambda (x) (<  x pivot)) rest))
                (list pivot)
                (quicksort (filter (lambda (x) (>= x pivot)) rest))))))
(quicksort '(3 1 4 1 5 9 2 6))      ; => (1 1 2 3 4 5 6 9)

; a macro that sees unevaluated code
(define-macro (swap! a b)
  `(let ((tmp ,a)) (set! ,a ,b) (set! ,b tmp)))
(define x 1) (define y 2) (swap! x y)   ; x=2 y=1

; proper tail calls: a million iterations in constant stack
(define (count-up i limit) (if (= i limit) i (count-up (+ i 1) limit)))
(count-up 0 1000000)                ; => 1000000  (no stack overflow)
```

## How it's verified

A Lisp has no host oracle to diff against (unlike the JSON parser), so — like
the physics engine — the suite leans on **known results and language
invariants**:

- classic programs with computable answers: `factorial`, `fib`, Ackermann,
  FizzBuzz, quicksort, sum-of-squares;
- **closures** that keep provably-independent state (two counters interleave to
  `(1 2 3 1 4)`);
- **proper tail calls** proved by counting to 1,000,000, a tail sum to 100,000,
  mutual `even?`/`odd?` to 200,000, and a tail call *through* `cond` — all of
  which would overflow a naive interpreter;
- **macros** that expand to the right code and short-circuit correctly
  (`my-and` never evaluates its third clause);
- **quasiquote** templating with unquote, splicing, dotted tails and nested
  quasiquotes;
- **homoiconicity**: `eval` of lists assembled at runtime.

## Design notes

- **The trampoline is the tail-call optimiser.** `evaluate` never recurses for a
  form in tail position — the branch of an `if`, the last form of a body, a
  plain call. It reassigns `expr`/`env` and loops. Only genuinely nested work (a
  condition, an argument, a non-tail body form) recurses.
- **Symbols are interned**, so identity *is* equality and `eq?` is a pointer
  compare — which is exactly what `case`, `memq` and `assq` rely on.
- **`let`/`let*`/`letrec`/named-`let` desugar at eval time** into environment
  construction plus a tail `begin`, so even a named-`let` loop is a proper tail
  call.
- **Macros are classic (non-hygienic).** The transformer is an ordinary Sprig
  procedure that receives the *unevaluated* argument forms and returns new code;
  the evaluator then loops on the expansion (so a macro that expands to a tail
  call stays a tail call).

---

*Part of [AppIdeasAutomated](../../../README.md) — an automated Claude Code
routine that builds one project a day. See the repo README for the full story.*
