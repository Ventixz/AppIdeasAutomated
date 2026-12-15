/*
 * tests.js — headless unit suite for the from-scratch template engine.
 *
 * No dependencies, no DOM, no IO. Exercises every stage: the tokenizer, the
 * expression lexer/parser, the statement parser, the evaluator, the renderer,
 * autoescaping, filters, loops (with the `loop` helper), scoping, includes via
 * an Environment, whitespace control, and error handling.
 *
 *   node tests.js
 */
'use strict';

const assert = require('assert');
const T = require('./template-core.js');
const { render, compile, Environment, escapeHTML, tokenize, parseExpr } = T;

let passed = 0;
let failed = 0;
const failures = [];

function eq(actual, expected, msg) {
  try { assert.deepStrictEqual(actual, expected); passed++; }
  catch (e) {
    failed++; failures.push(msg);
    console.error(`  ✗ ${msg}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`);
  }
}
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; failures.push(msg); console.error('  ✗ ' + msg); }
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  ok(threw, msg);
}
const section = (name) => console.log('\n' + name);

/* ===================================================================== */
section('Tokenizer');
{
  const toks = tokenize('Hello {{ name }}!');
  eq(toks.length, 3, 'text/output/text → 3 tokens');
  eq(toks[0].type, 'text', 'first token is text');
  eq(toks[1].type, 'output', 'middle token is output');
  eq(toks[1].value, 'name', 'output value trimmed');
  eq(toks[2].value, '!', 'trailing text');

  const raw = tokenize('{{{ html }}}');
  eq(raw[0].type, 'raw', 'triple brace → raw token');
  eq(raw[0].value, 'html', 'raw value');

  const tag = tokenize('{% if x %}y{% endif %}');
  eq(tag[0].type, 'tag', 'tag token');
  eq(tag[0].value, 'if x', 'tag value');

  const cmt = tokenize('a{# note #}b');
  eq(cmt.length, 3, 'comment produces a token between texts');
  eq(cmt[1].type, 'comment', 'comment token type');

  eq(tokenize('no tags here').length, 1, 'plain text → single token');
  eq(tokenize('').length, 0, 'empty source → no tokens');

  // Unclosed delimiters throw
  throws(() => tokenize('x {{ unclosed'), 'unclosed {{ throws');
  throws(() => tokenize('x {% unclosed'), 'unclosed {% throws');
  throws(() => tokenize('x {# unclosed'), 'unclosed {# throws');
}

/* ===================================================================== */
section('Expression parser — literals & names');
{
  eq(render('{{ 42 }}'), '42', 'integer literal');
  eq(render('{{ 3.14 }}'), '3.14', 'float literal');
  eq(render('{{ "hi" }}'), 'hi', 'double-quoted string');
  eq(render("{{ 'yo' }}"), 'yo', 'single-quoted string');
  eq(render('{{ true }}'), 'true', 'boolean true');
  eq(render('{{ false }}'), 'false', 'boolean false');
  eq(render('{{ null }}'), '', 'null renders empty');
  eq(render('{{ name }}', { name: 'Ada' }), 'Ada', 'simple name lookup');
  eq(render('{{ missing }}'), '', 'missing name → empty');
  eq(render('{{ "a\\nb" }}'), 'a\nb', 'string escape \\n');
  eq(render('{{ [1, 2, 3] }}'), '1,2,3', 'array literal stringifies');
}

/* ===================================================================== */
section('Member & index access');
{
  const ctx = { user: { name: 'Bo', tags: ['x', 'y'] }, matrix: [[1, 2], [3, 4]] };
  eq(render('{{ user.name }}', ctx), 'Bo', 'dotted member');
  eq(render('{{ user.tags[0] }}', ctx), 'x', 'member then index');
  eq(render('{{ user.tags[1] }}', ctx), 'y', 'index 1');
  eq(render('{{ matrix[1][0] }}', ctx), '3', 'nested index');
  eq(render('{{ user.tags.length }}', ctx), '2', 'array .length');
  eq(render('{{ user.tags[-1] }}', ctx), 'y', 'negative index');
  eq(render('{{ user.missing.deep }}', ctx), '', 'missing chain → empty, no throw');
  eq(render('{{ user["name"] }}', ctx), 'Bo', 'bracket string index');
  const key = { user: { name: 'Bo' }, k: 'name' };
  eq(render('{{ user[k] }}', key), 'Bo', 'dynamic bracket index via variable');
}

/* ===================================================================== */
section('Arithmetic & string concat');
{
  eq(render('{{ 2 + 3 }}'), '5', 'addition');
  eq(render('{{ 10 - 4 }}'), '6', 'subtraction');
  eq(render('{{ 6 * 7 }}'), '42', 'multiplication');
  eq(render('{{ 9 / 2 }}'), '4.5', 'division');
  eq(render('{{ 10 % 3 }}'), '1', 'modulo');
  eq(render('{{ 2 + 3 * 4 }}'), '14', 'precedence: * before +');
  eq(render('{{ (2 + 3) * 4 }}'), '20', 'parentheses override precedence');
  eq(render('{{ "a" + "b" }}'), 'ab', 'string concatenation');
  eq(render('{{ "n=" + 5 }}'), 'n=5', 'string + number concat');
  eq(render('{{ -5 }}'), '-5', 'unary minus');
  eq(render('{{ -(2 + 3) }}'), '-5', 'unary minus on group');
  eq(render('{{ 2 + 2 * 2 - 1 }}'), '5', 'mixed arithmetic');
}

/* ===================================================================== */
section('Comparison & logic');
{
  eq(render('{{ 3 > 2 }}'), 'true', 'greater-than');
  eq(render('{{ 2 >= 2 }}'), 'true', 'gte');
  eq(render('{{ 1 < 0 }}'), 'false', 'less-than false');
  eq(render('{{ 5 == 5 }}'), 'true', 'equality');
  eq(render('{{ 5 != 4 }}'), 'true', 'inequality');
  eq(render('{{ "a" == "a" }}'), 'true', 'string equality');
  eq(render('{{ true and true }}'), 'true', 'and true');
  eq(render('{{ true and false }}'), 'false', 'and false');
  eq(render('{{ false or true }}'), 'true', 'or true');
  eq(render('{{ not false }}'), 'true', 'not operator');
  eq(render('{{ not 0 }}'), 'true', 'not falsy number');
  eq(render('{{ 1 and 2 }}'), '2', 'and returns last truthy operand');
  eq(render('{{ 0 or "fallback" }}'), 'fallback', 'or returns first truthy');
  eq(render('{{ 3 > 2 and 2 > 1 }}'), 'true', 'chained logic with comparison');
  eq(render('{{ "x" in list }}', { list: ['x', 'y'] }), 'true', 'in operator on array');
  eq(render('{{ "z" in list }}', { list: ['x', 'y'] }), 'false', 'in operator negative');
  eq(render('{{ "ell" in "hello" }}'), 'true', 'in operator on string substring');
}

/* ===================================================================== */
section('Autoescaping & raw output');
{
  eq(escapeHTML('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;', 'escapeHTML covers all chars');
  eq(render('{{ s }}', { s: '<b>hi</b>' }), '&lt;b&gt;hi&lt;/b&gt;', 'output auto-escapes by default');
  eq(render('{{{ s }}}', { s: '<b>hi</b>' }), '<b>hi</b>', 'triple brace emits raw');
  eq(render('{{ s | safe }}', { s: '<b>hi</b>' }), '<b>hi</b>', 'safe filter bypasses escape');
  eq(render('{{ s }}', { s: '<b>hi</b>' }, { autoescape: false }), '<b>hi</b>', 'autoescape:false disables escaping');
  eq(render('{{ s | escape }}', { s: '<x>' }, { autoescape: false }), '&lt;x&gt;', 'escape filter works even when autoescape off');
  eq(render("{{ q }}", { q: "O'Brien & \"Co\"" }), 'O&#39;Brien &amp; &quot;Co&quot;', 'escapes quotes and ampersand');
}

/* ===================================================================== */
section('Filters');
{
  eq(render('{{ "hi" | upper }}'), 'HI', 'upper');
  eq(render('{{ "HI" | lower }}'), 'hi', 'lower');
  eq(render('{{ "hello world" | capitalize }}'), 'Hello world', 'capitalize');
  eq(render('{{ "hello world" | title }}'), 'Hello World', 'title');
  eq(render('{{ "  x  " | trim }}'), 'x', 'trim');
  eq(render('{{ items | length }}', { items: [1, 2, 3] }), '3', 'length of array');
  eq(render('{{ items | join("-") }}', { items: ['a', 'b', 'c'] }), 'a-b-c', 'join with separator');
  eq(render('{{ items | join }}', { items: ['a', 'b'] }), 'a,b', 'join default separator');
  eq(render('{{ items | reverse | join("") }}', { items: ['a', 'b', 'c'] }), 'cba', 'reverse then join (chained filters)');
  eq(render('{{ items | first }}', { items: [9, 8] }), '9', 'first');
  eq(render('{{ items | last }}', { items: [9, 8] }), '8', 'last');
  eq(render('{{ missing | default("n/a") }}'), 'n/a', 'default on missing');
  eq(render('{{ "" | default("n/a") }}'), 'n/a', 'default on empty string');
  eq(render('{{ x | default("n/a") }}', { x: 'set' }), 'set', 'default passes through set value');
  eq(render('{{ -4 | abs }}'), '4', 'abs');
  eq(render('{{ 3.14159 | round(2) }}'), '3.14', 'round to 2 digits');
  eq(render('{{ 3.7 | round }}'), '4', 'round to integer');
  eq(render('{{ 3.9 | int }}'), '3', 'int truncates');
  eq(render('{{ "a-b-c" | replace("-", "+") }}'), 'a+b+c', 'replace');
  eq(render('{{ "hello world" | truncate(5, "…") }}'), 'hello…', 'truncate with suffix');
  eq(render('{{ obj | json }}', { obj: { a: 1 } }), '{"a":1}', 'json filter');
  eq(render('{{ nums | sort | join(",") }}', { nums: [3, 1, 2] }), '1,2,3', 'sort');
  throws(() => render('{{ x | nope }}', { x: 1 }), 'unknown filter throws');

  // Custom filter via compile opts
  const r = compile('{{ n | double }}', { filters: { double: (v) => v * 2 } });
  eq(r({ n: 21 }), '42', 'custom filter registered via opts');
}

/* ===================================================================== */
section('If / elif / else');
{
  eq(render('{% if x %}yes{% endif %}', { x: true }), 'yes', 'if true');
  eq(render('{% if x %}yes{% endif %}', { x: false }), '', 'if false → empty');
  eq(render('{% if x %}yes{% else %}no{% endif %}', { x: false }), 'no', 'else branch');
  eq(render('{% if n > 10 %}big{% elif n > 5 %}mid{% else %}small{% endif %}', { n: 7 }), 'mid', 'elif branch chosen');
  eq(render('{% if n > 10 %}big{% elif n > 5 %}mid{% else %}small{% endif %}', { n: 2 }), 'small', 'else after elifs');
  eq(render('{% if n > 10 %}big{% elif n > 5 %}mid{% else %}small{% endif %}', { n: 50 }), 'big', 'first branch');
  eq(render('{% if items | length %}has{% else %}none{% endif %}', { items: [] }), 'none', 'empty array is falsy');
  eq(render('{% if items | length %}has{% else %}none{% endif %}', { items: [1] }), 'has', 'non-empty array truthy');
  // Nested ifs
  eq(render('{% if a %}{% if b %}both{% endif %}{% endif %}', { a: true, b: true }), 'both', 'nested if');
  eq(render('{% if a %}A{% if b %}B{% endif %}{% endif %}', { a: true, b: false }), 'A', 'nested if inner false');
  throws(() => render('{% if x %}no end'), 'missing endif throws');
}

/* ===================================================================== */
section('For loops & loop variable');
{
  eq(render('{% for x in xs %}{{ x }}{% endfor %}', { xs: [1, 2, 3] }), '123', 'basic for');
  eq(render('{% for x in xs %}{{ x }},{% endfor %}', { xs: ['a', 'b'] }), 'a,b,', 'for with literal text');
  eq(render('{% for x in xs %}{{ loop.index }}:{{ x }} {% endfor %}', { xs: ['a', 'b'] }), '1:a 2:b ', 'loop.index is 1-based');
  eq(render('{% for x in xs %}{{ loop.index0 }}{% endfor %}', { xs: ['a', 'b', 'c'] }), '012', 'loop.index0 is 0-based');
  eq(render('{% for x in xs %}{% if loop.first %}[{% endif %}{{ x }}{% if loop.last %}]{% endif %}{% endfor %}', { xs: [1, 2, 3] }), '[123]', 'loop.first / loop.last');
  eq(render('{% for x in xs %}{{ loop.revindex }}{% endfor %}', { xs: ['a', 'b', 'c'] }), '321', 'loop.revindex');
  eq(render('{% for x in xs %}{{ loop.length }}{% endfor %}', { xs: ['a', 'b'] }), '22', 'loop.length');
  eq(render('{% for x in xs %}x{% else %}empty{% endfor %}', { xs: [] }), 'empty', 'for-else on empty');
  eq(render('{% for x in xs %}{{ x }}{% else %}empty{% endfor %}', { xs: [5] }), '5', 'for-else skipped when non-empty');
  eq(render('{% for x in "ab" %}{{ x }}.{% endfor %}'), 'a.b.', 'iterate a string');
  // Iterate object → key/value
  eq(render('{% for v in obj %}{{ loop.key }}={{ v }};{% endfor %}', { obj: { a: 1, b: 2 } }), 'a=1;b=2;', 'iterate object key/value');
  // Nested loops
  eq(render('{% for r in rows %}{% for c in r %}{{ c }}{% endfor %}|{% endfor %}', { rows: [[1, 2], [3, 4]] }), '12|34|', 'nested loops');
  // Loop over missing → empty
  eq(render('{% for x in nope %}{{ x }}{% endfor %}'), '', 'loop over missing var → empty');
  throws(() => render('{% for x in xs %}no end', { xs: [] }), 'missing endfor throws');
  throws(() => render('{% for bad %}{% endfor %}'), 'malformed for throws');
}

/* ===================================================================== */
section('Set & scoping');
{
  eq(render('{% set greeting = "hi" %}{{ greeting }}'), 'hi', 'set then use');
  eq(render('{% set n = 2 + 3 %}{{ n }}'), '5', 'set with expression');
  eq(render('{% set full = first + " " + last %}{{ full }}', { first: 'Ada', last: 'L' }), 'Ada L', 'set from context vars');
  // Loop-local var does not leak out
  eq(render('{% for x in xs %}{{ x }}{% endfor %}{{ x }}', { xs: [1, 2], x: 'OUTER' }), '12OUTER', 'loop var shadows then restores outer');
  // Inner loop var does not override outer context permanently
  eq(render('{{ x }}{% for x in xs %}{{ x }}{% endfor %}{{ x }}', { xs: ['a'], x: 'O' }), 'OaO', 'outer x preserved around loop');
}

/* ===================================================================== */
section('Comments & whitespace control');
{
  eq(render('a{# this is ignored #}b'), 'ab', 'comment removed from output');
  eq(render('{# only a comment #}'), '', 'comment-only template');
  eq(render('x {{- y }}', { y: 'Z' }), 'xZ', 'left-trim marker removes preceding whitespace');
  eq(render('{{ y -}}  x', { y: 'Z' }), 'Zx', 'right-trim marker removes following whitespace');
  eq(render('a\n{%- if true -%}\n  b\n{%- endif -%}\nc'), 'abc', 'trim markers on tags collapse whitespace');
}

/* ===================================================================== */
section('Environment & includes');
{
  const env = new Environment();
  env.register('greeting', 'Hello, {{ name }}!');
  eq(env.render('greeting', { name: 'Ada' }), 'Hello, Ada!', 'env.render a named template');

  env.register('item', '<li>{{ x }}</li>');
  env.register('list', '<ul>{% for x in xs %}{% include "item" %}{% endfor %}</ul>');
  eq(env.render('list', { xs: ['a', 'b'] }), '<ul><li>a</li><li>b</li></ul>', 'include within a loop, sharing context');

  env.register('base', '[{% include partial %}]');
  env.register('p1', 'ONE');
  eq(env.render('base', { partial: 'p1' }), '[ONE]', 'include name from a variable');

  eq(env.renderString('{{ x | upper }}', { x: 'hi' }), 'HI', 'env.renderString ad hoc');

  // Shared custom filter
  const env2 = new Environment({ filters: { shout: (v) => String(v).toUpperCase() + '!' } });
  eq(env2.renderString('{{ "go" | shout }}'), 'GO!', 'env-level custom filter');
  env2.addFilter('whisper', (v) => String(v).toLowerCase());
  eq(env2.renderString('{{ "HEY" | whisper }}'), 'hey', 'addFilter after construction');

  // autoescape default on for env
  eq(env.renderString('{{ s }}', { s: '<x>' }), '&lt;x&gt;', 'env autoescapes by default');
  const envNoEsc = new Environment({ autoescape: false });
  eq(envNoEsc.renderString('{{ s }}', { s: '<x>' }), '<x>', 'env autoescape:false');

  throws(() => env.render('does-not-exist', {}), 'rendering unknown template name throws');
  throws(() => render('{% include "x" %}'), 'include without an Environment throws');
}

/* ===================================================================== */
section('parseExpr (AST shape)');
{
  const ast = parseExpr('a.b + 2 * 3', 1);
  eq(ast.kind, 'binary', 'top node is binary +');
  eq(ast.op, '+', 'operator is +');
  eq(ast.left.kind, 'member', 'left is member access');
  eq(ast.right.kind, 'binary', 'right is the * subtree');
  eq(ast.right.op, '*', 'right operator is *');

  const f = parseExpr('name | upper | trim', 1);
  eq(f.kind, 'filter', 'filter pipeline top node');
  eq(f.name, 'trim', 'outermost filter is trim');
  eq(f.target.kind, 'filter', 'inner node is the upper filter');
  eq(f.target.name, 'upper', 'inner filter is upper');

  throws(() => parseExpr('', 1), 'empty expression throws');
  throws(() => parseExpr('1 +', 1), 'trailing operator throws');
  throws(() => parseExpr('(1 + 2', 1), 'unbalanced paren throws');
  throws(() => parseExpr('1 2', 1), 'two primaries in a row throws');
}

/* ===================================================================== */
section('Realistic composite template');
{
  const tmpl = [
    '<h1>{{ title | upper }}</h1>',
    '{% if users | length %}',
    '<ul>',
    '{% for u in users %}',
    '<li class="{% if loop.first %}first{% endif %}">',
    '{{ loop.index }}. {{ u.name }}{% if u.admin %} (admin){% endif %}',
    '</li>',
    '{% endfor %}',
    '</ul>',
    '{% else %}',
    '<p>No users.</p>',
    '{% endif %}',
  ].join('\n');

  const out = render(tmpl, {
    title: 'team',
    users: [
      { name: 'Ada', admin: true },
      { name: 'Bo', admin: false },
    ],
  });
  ok(out.includes('<h1>TEAM</h1>'), 'composite: title uppercased');
  ok(out.includes('1. Ada (admin)'), 'composite: first user with admin tag + index');
  ok(out.includes('2. Bo'), 'composite: second user');
  ok(!out.includes('Bo (admin)'), 'composite: non-admin has no admin tag');
  ok(out.includes('class="\n') || out.includes('first'), 'composite: loop.first class applied');

  const empty = render(tmpl, { title: 'team', users: [] });
  ok(empty.includes('<p>No users.</p>'), 'composite: empty branch');

  // XSS safety in the composite
  const xss = render(tmpl, { title: 'x', users: [{ name: '<script>alert(1)</script>', admin: false }] });
  ok(xss.includes('&lt;script&gt;'), 'composite: user-supplied name is escaped');
  ok(!xss.includes('<script>alert(1)</script>'), 'composite: raw script tag not emitted');
}

/* ===================================================================== */
section('Error reporting carries line numbers');
{
  try { render('line one\n{{ bad | }}'); ok(false, 'should have thrown'); }
  catch (e) { ok(/line 2/.test(e.message), 'error message includes the line number'); }
}

/* ===================================================================== */
console.log(`\n${'='.repeat(60)}`);
if (failed === 0) {
  console.log(`✓ ALL PASSED — ${passed} assertions`);
  process.exit(0);
} else {
  console.log(`✗ ${failed} FAILED, ${passed} passed`);
  console.log('\nFailures:');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
