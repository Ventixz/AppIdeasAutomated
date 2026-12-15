# Template Engine (build-your-own-x)

A **logic-ful template engine**, written from scratch in one dependency-free
JavaScript file. This is the first project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **Template Engine** category
(the pure-JavaScript entries: _"JavaScript template engine in just 20 lines"_ and
_"Understanding JavaScript Micro-Templating"_).

The classic "20 lines" version works by stitching the template into a string of
JavaScript and handing it to `new Function` — which means the template can run
arbitrary host code. This project goes the other way: it ships **its own small,
safe expression language and statement grammar**, so a template is parsed and
interpreted, never `eval`-ed. A template can read its context and nothing else.

## Pipeline

```
source string
   │  tokenize()        → flat list of Text / Output / Raw / Tag / Comment tokens
   ▼
token list
   │  parse()           → a template AST (nested if / for / blocks),
   │                       each Output/If/For carrying a parsed EXPRESSION AST
   ▼
template AST
   │  render(ast, ctx)  → walk the tree against a scope chain → string
   ▼
output string
```

Expressions get their own **Pratt (precedence-climbing) parser** and a
tree-walking evaluator — literals, dotted/indexed member access, arithmetic,
comparison, boolean logic, the `in` operator, array literals, and a `|` filter
pipeline.

## Syntax

| Feature | Example |
| --- | --- |
| Escaped interpolation | `{{ user.name }}` |
| Raw (unescaped) | `{{{ html }}}` or `{{ html \| safe }}` |
| Filters (chainable) | `{{ name \| upper \| trim }}` |
| Conditionals | `{% if n > 10 %}…{% elif n > 5 %}…{% else %}…{% endif %}` |
| Loops | `{% for x in xs %}…{% else %}empty{% endfor %}` |
| Loop helper | `{{ loop.index }}`, `.index0`, `.first`, `.last`, `.revindex`, `.length`, `.even`, `.odd` |
| Assignment | `{% set total = a + b %}` |
| Partials | `{% include "row" %}` (needs an `Environment`) |
| Comments | `{# ignored #}` |
| Whitespace control | `{%- … -%}`, `{{- … -}}` |

**Autoescaping is on by default** — every `{{ }}` HTML-escapes its value, so
user data can't inject markup. `{{{ }}}`, the `safe` filter, or
`autoescape: false` opt out explicitly.

### Built-in filters

`upper`, `lower`, `capitalize`, `title`, `trim`, `length`, `reverse`, `first`,
`last`, `join(sep)`, `default(x)`, `abs`, `round(d)`, `int`, `replace(a,b)`,
`truncate(n,suffix)`, `escape`/`e`, `safe`, `json`, `sort`. Register your own
with `addFilter` or the `filters` option.

## API

```js
const { render, compile, Environment } = require('./template-core.js');

// One-shot
render('Hi {{ name | capitalize }}!', { name: 'ada' });   // "Hi Ada!"

// Precompile once, render many times
const row = compile('<li>{{ x }}</li>');
row({ x: 'a' });

// Named templates + includes + shared filters
const env = new Environment({ autoescape: true });
env.register('item', '<li>{{ x }}</li>');
env.register('list', '<ul>{% for x in xs %}{% include "item" %}{% endfor %}</ul>');
env.render('list', { xs: ['a', 'b'] });   // "<ul><li>a</li><li>b</li></ul>"
env.addFilter('shout', (v) => String(v).toUpperCase() + '!');
```

## CLI

```bash
# Built-in demo
node cli.js --demo

# Render a template file with a JSON context
node cli.js page.html --data data.json

# Inline template with ad-hoc values
node cli.js --string 'Hi {{ name | capitalize }}, {{ count }} msgs' --set name=ada --set count=3

# Context from stdin
echo '{"name":"Bo"}' | node cli.js --string '{{ name }}' --data -

# Partials
node cli.js page.html --data d.json --include partials/row.html
```

Flags: `--data <file|->`, `--set k=v` (repeatable), `--include <file>`
(repeatable), `--no-escape`, `--demo`, `--help`.

## Browser playground

Open [`index.html`](./index.html) — a live editor with a template pane, a JSON
context pane, the rendered source, and a sandboxed preview iframe. It re-renders
as you type and ships four examples (user list, filters, logic/loops,
autoescaping). Pure DOM, no bundler, no dependencies; it just loads
`template-core.js`.

## Files

| File | What it is |
| --- | --- |
| `template-core.js` | The engine — tokenizer, expression Pratt parser, statement parser, evaluator, renderer, filters, `Environment`. DOM/IO-free. |
| `cli.js` | Node CLI renderer (files, stdin, `--set`, partials). |
| `tests.js` | **164-assertion** unit suite across every stage. |
| `index.html` / `style.css` / `script.js` | The browser playground. |
| `e2e.js` | Playwright end-to-end check driving the playground in a real browser. |

## Running the checks

```bash
node tests.js   # 164 unit assertions — engine, parser, evaluator, filters, loops, includes
node e2e.js     # 12 end-to-end checks in a real browser (Playwright)
```

Both are dependency-free except `e2e.js`, which uses Playwright's Chromium (it
skips cleanly if Playwright isn't installed).

---

_Built automatically by the AppIdeasAutomated Claude Code routine — Source 4
(build-your-own-x), Template Engine category._
