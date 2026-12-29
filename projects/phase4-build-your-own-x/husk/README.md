# Husk — a POSIX-style shell from scratch (build-your-own-x)

**Husk** turns a line of text into a program and runs it — the same five stages
a real Bourne-family shell walks, hand-written in one dependency-free JavaScript
file: a **lexer** (POSIX quoting, operators, comments, line continuations), a
recursive-descent **parser** (pipelines, `&&`/`||`, `;`, redirections,
assignments), **expansion** (`$VAR`, `${VAR}`, `$?`, tilde, IFS field splitting,
pathname globbing), an in-memory **virtual filesystem**, and an **interpreter**
that wires pipes stdout→stdin and short-circuits on the exit status. This is a
project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **"Build your own Shell"**
category.

Most "write a shell" tutorials stop at `fork`/`exec` of a single word. Husk goes
to the routine's usual bar instead:

- **No dependencies, no `eval`, no `new Function`.** The lexer, the grammar, the
  expansion rules, the VFS and every builtin are written by hand, and the core
  runs unchanged in Node and the browser (pure strings and `Map`s).
- **An objective oracle: POSIX itself.** Quoting, expansion, field splitting,
  pipeline semantics and exit status are all precisely specified, so every test
  is anchored to a **hand-computed** expected token list, parse tree, or exact
  program output — never to Husk's own behaviour. `echo '$HOME'` prints `$HOME`;
  unquoted `$x` splits where `"$x"` does not; `false || echo hi` runs the RHS;
  an unknown command exits `127`. The suite checks all of it against the shell
  you already know.

## The pipeline: text → tokens → AST → expansion → result

A shell is a little compiler + interpreter. Husk runs the whole chain:

```
  echo "a  b" | rev
        │
   1. LEXER      → [word echo] [word dq:"a  b"] [op |] [word rev]
   2. PARSER     → pipeline( command(echo "a  b"), command(rev) )
   3. EXPANSION  → argv ["echo","a  b"]   (quotes kept it one word)
   4. INTERPRET  → run echo → "a  b\n" → feed as stdin to rev → "b  a\n"
```

### 1. The lexer and POSIX quoting

A word is a list of **fragments**, each tagged with its quoting **mode** — and
that tag is what makes `echo $x` and `echo "$x"` behave differently later:

| mode | source | expand vars? | field-split? | glob? |
|------|--------|:---:|:---:|:---:|
| `bare` | unquoted text | yes | yes | yes |
| `dq` | `"double"` quotes | yes | no | no |
| `sq` | `'single'` quotes | no | no | no |

The lexer also recognises the operators `|  &&  ||  ;  >  >>  <` (longest-match,
so `>>` beats `>`), treats an unescaped newline as a command separator, drops
`\`-newline line continuations, and skips `#` comments that begin a token.

### 2. The parser (recursive descent, correct precedence)

```
  list     := andor ( ';' andor )*
  andor    := pipeline ( ('&&' | '||') pipeline )*     # looser than |
  pipeline := command ( '|' command )*                 # tighter than && ||
  command  := (assignment | redirection | WORD)+
```

So `a && b | c` parses as `a && (b | c)` — the pipeline binds tighter than the
and-or list, exactly as POSIX requires. Leading `NAME=value` words become
**assignments**; a `NAME=value` that follows the command word stays an ordinary
argument.

### 3. Expansion (the subtle part)

Each fragment expands into a stream of character descriptors carrying two flags:
`split` (this char came from an **unquoted** parameter expansion, so IFS may
split on it) and `glob` (this char is a **bare literal** `*` or `?`). Then:

- **Field splitting** breaks the stream only at `split`-eligible IFS runs — so
  `x="a b"; echo $x` yields two words but `echo "$x"` yields one.
- **Pathname expansion** turns a field containing active glob metacharacters
  into the sorted list of matching VFS names (no match → the literal pattern
  survives, the POSIX default). Quoted or expanded `*` never globs.
- **Tilde** at the head of a word becomes `$HOME`; `$?` becomes the last exit
  status; quote characters are removed.

### 4. The interpreter

Builtins run against an in-memory **VFS** (directories + files), so Husk is
fully deterministic and touches no real disk. A pipeline runs each command in
turn, handing one command's stdout to the next as stdin; `<` reads a VFS file
into stdin and `>`/`>>` capture stdout into one; `&&`/`||`/`;` sequence on the
exit status `$?`; and `FOO=bar cmd` sets `FOO` for that command only, while a
bare `FOO=bar` persists in the shell.

## Builtins

`echo` · `printf` · `pwd` · `cd` · `ls` · `cat` · `export` · `unset` · `env` ·
`set` · `mkdir` · `rm` · `touch` · `wc` · `grep` · `head` · `tail` · `rev` ·
`sort` · `uniq` · `seq` · `tr` · `test` / `[` · `true` · `false` · `exit` ·
`help` — enough to run real one-liners like
`cat fruits.txt | sort | uniq -c` or `seq 1 20 | grep 1 | wc -l`.

## Files

| File | What it is |
|------|------------|
| `husk-core.js` | The whole shell: lexer, parser, expansion, VFS, interpreter, builtins. DOM/IO-free, exports CommonJS **and** `window.Husk`. |
| `tests.js` | 80 assertions, each anchored to a hand-computed POSIX oracle (tokens, AST, expansion, execution, a golden end-to-end transcript). |
| `cli.js` | A headless front-end: an interactive REPL, `-c '<cmd>'`, run a script file, `--tokens` / `--ast` inspectors, and a `--demo` walkthrough. |
| `index.html` + `script.js` + `style.css` | A browser playground: an interactive terminal, live token + AST inspectors, the VFS tree, the environment, and the POSIX behaviour oracle badge. |
| `e2e.js` | 16 Playwright checks driving the playground in a real browser. |

## Run it

```bash
# The playground
open index.html            # or: python3 -m http.server

# The CLI
node cli.js -c 'seq 1 5 | rev'           # one-liner
node cli.js                              # interactive REPL (seeded demo FS)
node cli.js --demo                       # guided walkthrough
node cli.js --tokens 'echo "a b" | rev'  # inspect the token stream
node cli.js --ast 'a && b | c'           # inspect the parse tree

# The checks
node tests.js              # 80 unit assertions (hand-computed oracles)
node e2e.js                # 16 browser checks (skips cleanly without Playwright)
```

## What it is and isn't

Husk faithfully implements the **core** of a POSIX shell's front half and a
synchronous, string-passing execution model over a virtual filesystem — which is
exactly what makes it headless, deterministic and testable against a precise
oracle. It deliberately leaves out the parts that need a real OS or a much larger
grammar: job control and real processes, command substitution `$(...)`, here-
documents, subshells `( )`, arithmetic `$(( ))`, `if`/`for`/`while` compound
commands, and file descriptor juggling beyond `< > >>`. The pieces it does build
— lexing, parsing, expansion and interpretation — are the ones the
build-your-own-x "Shell" category is really about.

---

*Automated build — part of the AppIdeasAutomated routine (Source 4:
build-your-own-x). Built to the routine's bar: no dependencies, no `eval`, an
objective oracle, a headless CLI, a browser playground and a real-browser e2e.*
