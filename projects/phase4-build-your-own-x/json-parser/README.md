# JSON Engine (build-your-own-x)

A **JSON parser and serializer written from scratch** in one dependency-free
JavaScript file — a real lexer + recursive-descent parser and a hand-written
serializer, not a wrapper around the host `JSON`. This is the third project of
**Source 4** — [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) —
in the automated AppIdeasAutomated routine, built from the **JSON Parser**
category.

The whole point is that `json-core.js` **never calls `JSON.parse` or
`JSON.stringify`** (and no `eval` / `new Function`). It reads the raw characters,
tokenizes them, walks the [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259)
grammar by hand, and reimplements the serializer algorithm — `toJSON()` hooks,
the function/allowlist `replacer`, numeric or string indentation, cycle
detection, and all. The host `JSON` object appears in exactly one place in this
project: inside `tests.js`, as a *reference oracle* the from-scratch engine is
checked against.

One deliberate improvement over the host: **parse errors are precise.** Instead
of a terse "Unexpected token in JSON", you get the 1-based line and column and a
caret pointing at the offending character.

## Pipeline

```
JSON text
   │  Lexer            → a stream of positioned tokens
   │                     { } [ ] : ,  string  number  true  false  null  eof
   ▼
tokens
   │  Parser           → recursive descent over the value grammar,
   │  (recursive        producing ordinary JavaScript values
   │   descent)          (object / array / string / number / boolean / null)
   ▼
JS value
   │  stringify()      → hand-written serializer back to JSON text
   ▼
JSON text
```

The lexer carries each token's source position, so both it and the parser can
raise a `JSONParseError` that knows exactly where it is.

## What it supports

**Parsing** — the full RFC 8259 grammar:

- Objects and arrays, arbitrarily nested
- Strings with all escapes: `\" \\ \/ \b \f \n \r \t` and `\uXXXX` (including
  surrogate pairs like `\uD83D\uDE00` → 😀)
- The complete number grammar: `-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?`
- `true` / `false` / `null`
- Strict rejection of the things JSON forbids: trailing commas, leading zeros
  (`01`), bare fractions (`.5`), unquoted keys, single quotes, `NaN`/`Infinity`,
  comments, raw control characters in strings, and trailing garbage after the
  value
- The standard `reviver` second argument (same walk order as the spec)
- Only the four JSON whitespace characters (space, tab, LF, CR) — a vertical tab
  or non-breaking space is correctly rejected

**Serializing** — `stringify(value, replacer?, space?, { sortKeys? })`:

- `toJSON()` hooks (so `Date` serializes the way the host does)
- The `replacer` as either a function or an allowlist array of keys
- `space` as a number (clamped to 10) or a string, for pretty-printing
- `undefined` / functions / symbols vanish in objects and become `null` in
  arrays, exactly like the host
- Non-finite numbers (`NaN`, `Infinity`) serialize to `null`
- **Cycle detection** → throws `TypeError` on circular structures (but a
  repeated *acyclic* reference is fine)
- A `sortKeys` option for **canonical** output (recursively sorted keys)

**Bonus — [RFC 6901](https://www.rfc-editor.org/rfc/rfc6901) JSON Pointer:**
`resolvePointer(doc, "/users/0/name")` walks a parsed document, with `~1` → `/`
and `~0` → `~` token decoding and proper out-of-range / missing-key errors.

## Files

| File            | What it is                                                             |
| --------------- | ---------------------------------------------------------------------- |
| `json-core.js`  | The engine: lexer, parser, serializer, JSON Pointer. DOM/IO-free.      |
| `tests.js`      | **170-assertion** suite, incl. differential tests vs the host `JSON`.  |
| `cli.js`        | A `jq`-lite: format / minify / sort / validate / pointer-query.        |
| `index.html`    | Self-contained browser playground.                                     |
| `script.js`     | Playground logic (pure DOM, no bundler).                               |
| `style.css`     | Playground styles.                                                     |
| `e2e.js`        | Playwright end-to-end check (**18 checks**) driving the playground.    |

## Run it

```bash
# unit tests (dependency-free)
node tests.js

# CLI — reads a file or stdin
node cli.js --demo
echo '{ "b":2, "a":1 }' | node cli.js --sort
echo '{"x":[10,20,30]}' | node cli.js --get /x/1
cat data.json | node cli.js --minify
echo '{"a":}' | node cli.js --validate     # precise error, non-zero exit

# browser playground
open index.html        # (or just double-click it)

# end-to-end browser check (skips cleanly if Playwright is absent)
node e2e.js
```

## The core API

```js
const J = require('./json-core.js');

J.parse('{"a":[1,2,3]}');                 // → { a: [1, 2, 3] }
J.parse(text, (k, v) => ...);             // with a reviver

J.stringify({ a: 1, b: 2 });              // → '{"a":1,"b":2}'
J.stringify(value, null, 2);              // pretty, 2-space indent
J.stringify(value, ['a', 'c']);           // allowlist replacer
J.stringify(value, null, 0, { sortKeys: true });  // canonical

J.validate('{"ok":true}');                // → { valid: true }
J.minify(text);                           // compact
J.format(text, 2);                        // pretty

J.resolvePointer(doc, '/users/0/name');   // RFC 6901 lookup
```

## Why the error messages are better

The host engine gives you:

```
SyntaxError: Unexpected token } in JSON at position 20
```

This engine gives you:

```
Unexpected "}" (line 4, column 1)
}
^
```

Because every token remembers where it came from, the error can quote the line
and point a caret at the exact column.

## Design notes

- **Linear, single-pass lexing.** The lexer never backtracks; it decides each
  token from one character of lookahead (plus a fixed-length read for keywords
  and `\u` escapes).
- **Recursive descent = the grammar, directly.** `parseValue`, `parseObject`
  and `parseArray` mirror the three productions of the JSON grammar one-to-one,
  which is what makes the parser short and obviously correct.
- **Duplicate keys: last wins.** `{"a":1,"a":2}` parses to `{a: 2}`, matching
  the host.
- **The serializer is the spec algorithm.** The `str(holder, key)` helper and
  the `toJSON` → `replacer` → type-switch order follow ECMA-262's
  `SerializeJSONProperty` so that, for every finite value, our output is
  byte-for-byte identical to `JSON.stringify` — verified by a 300-case fuzz test.

---

*Part of [AppIdeasAutomated](../../../README.md) — an automated Claude Code
routine that builds one project a day. See the repo README for the full story.*
