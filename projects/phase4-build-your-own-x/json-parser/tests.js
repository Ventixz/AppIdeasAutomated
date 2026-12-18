'use strict';
/*
 * tests.js — unit suite for the from-scratch JSON engine.
 * Dependency-free; run with `node tests.js`.
 *
 * Many assertions are *differential*: they parse/stringify with our engine and
 * compare against the host `JSON` object on the same input, so we know we agree
 * with a reference implementation. (The host JSON is used ONLY inside the tests
 * as an oracle — json-core.js never touches it.)
 */

const J = require('./json-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; fails.push(msg); }
}
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  ok(A === B, `${msg}\n     expected ${B}\n     got      ${A}`);
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch { threw = true; }
  ok(threw, msg);
}

// ────────────────────────────────────────────── 1. scalar parsing ──
(() => {
  eq(J.parse('true'), true, 'parse true');
  eq(J.parse('false'), false, 'parse false');
  eq(J.parse('null'), null, 'parse null');
  eq(J.parse('0'), 0, 'parse 0');
  eq(J.parse('42'), 42, 'parse 42');
  eq(J.parse('-7'), -7, 'parse -7');
  eq(J.parse('3.14'), 3.14, 'parse 3.14');
  eq(J.parse('-0.5'), -0.5, 'parse -0.5');
  eq(J.parse('1e3'), 1000, 'parse 1e3');
  eq(J.parse('2.5E-2'), 0.025, 'parse 2.5E-2');
  eq(J.parse('1.0e+2'), 100, 'parse 1.0e+2');
  eq(J.parse('"hello"'), 'hello', 'parse string');
  eq(J.parse('""'), '', 'parse empty string');
  eq(J.parse('   true   '), true, 'leading/trailing whitespace ignored');
})();

// ────────────────────────────────────────────── 2. string escapes ──
(() => {
  eq(J.parse('"a\\nb"'), 'a\nb', 'escape \\n');
  eq(J.parse('"tab\\there"'), 'tab\there', 'escape \\t');
  eq(J.parse('"quote\\"in"'), 'quote"in', 'escape \\"');
  eq(J.parse('"back\\\\slash"'), 'back\\slash', 'escape \\\\');
  eq(J.parse('"slash\\/"'), 'slash/', 'escape \\/');
  eq(J.parse('"\\b\\f\\r"'), '\b\f\r', 'escapes \\b \\f \\r');
  eq(J.parse('"\\u0041"'), 'A', 'unicode escape \\u0041');
  eq(J.parse('"\\u00e9"'), 'é', 'unicode escape \\u00e9');
  eq(J.parse('"\\uD83D\\uDE00"'), '😀', 'surrogate pair \\uD83D\\uDE00 -> emoji');
  eq(J.parse('"caf\\u00e9 \\u2603"'), 'café ☃', 'mixed unicode escapes');
})();

// ────────────────────────────────────────────── 3. arrays ──
(() => {
  eq(J.parse('[]'), [], 'empty array');
  eq(J.parse('[1,2,3]'), [1, 2, 3], 'number array');
  eq(J.parse('[ 1 , 2 , 3 ]'), [1, 2, 3], 'array with spaces');
  eq(J.parse('[true,false,null]'), [true, false, null], 'mixed scalar array');
  eq(J.parse('[[1],[2,[3]]]'), [[1], [2, [3]]], 'nested arrays');
  eq(J.parse('["a","b"]'), ['a', 'b'], 'string array');
})();

// ────────────────────────────────────────────── 4. objects ──
(() => {
  eq(J.parse('{}'), {}, 'empty object');
  eq(J.parse('{"a":1}'), { a: 1 }, 'single pair');
  eq(J.parse('{ "a" : 1 , "b" : 2 }'), { a: 1, b: 2 }, 'two pairs with spaces');
  eq(J.parse('{"nested":{"x":[1,2]}}'), { nested: { x: [1, 2] } }, 'nested object');
  eq(J.parse('{"a":1,"a":2}'), { a: 2 }, 'duplicate keys: last wins');
  eq(J.parse('{"":"empty key"}'), { '': 'empty key' }, 'empty string key');
})();

// ────────────────────────────────────────────── 5. differential: parse ──
(() => {
  const samples = [
    '{"name":"Ada","age":36,"langs":["Pascal","Ada"],"active":true,"meta":null}',
    '[0,-0,1.5,-2.25,1e10,1e-10,123456789.123]',
    '{"a":{"b":{"c":{"d":[1,2,3,{"e":"deep"}]}}}}',
    '"\\u0041\\u0042\\u0043 and symbols: \\u00a9 \\u2122"',
    '[{"id":1,"tags":[]},{"id":2,"tags":["x","y"]}]',
    '{"unicode":"héllo wörld ☃ 😀","escaped":"line1\\nline2\\ttab"}',
    'true', 'false', 'null', '0', '-123.456e+7',
    '{"mix":[true,null,false,0,"",{}]}',
  ];
  for (const s of samples) {
    eq(J.parse(s), JSON.parse(s), `diff-parse: ${s.slice(0, 40)}`);
  }
})();

// ────────────────────────────────────────────── 6. parse errors ──
(() => {
  throws(() => J.parse(''), 'error: empty input');
  throws(() => J.parse('{'), 'error: unterminated object');
  throws(() => J.parse('[1,2'), 'error: unterminated array');
  throws(() => J.parse('{"a":1,}'), 'error: trailing comma in object');
  throws(() => J.parse('[1,2,]'), 'error: trailing comma in array');
  throws(() => J.parse('{a:1}'), 'error: unquoted key');
  throws(() => J.parse("'single'"), 'error: single quotes');
  throws(() => J.parse('tru'), 'error: truncated keyword');
  throws(() => J.parse('01'), 'error: leading zero');
  throws(() => J.parse('1.'), 'error: trailing decimal point');
  throws(() => J.parse('.5'), 'error: bare fraction');
  throws(() => J.parse('1e'), 'error: empty exponent');
  throws(() => J.parse('[1 2]'), 'error: missing comma');
  throws(() => J.parse('{"a" 1}'), 'error: missing colon');
  throws(() => J.parse('"\\x41"'), 'error: invalid escape');
  throws(() => J.parse('"unterminated'), 'error: unterminated string');
  throws(() => J.parse('"\\u12"'), 'error: short unicode escape');
  throws(() => J.parse('123 456'), 'error: trailing tokens');
  throws(() => J.parse('{"a":1} extra'), 'error: trailing after object');
  throws(() => J.parse('"raw\ttab"'), 'error: raw control char in string');
})();

// ────── 7. differential: the host rejects what we reject (and vice versa) ──
(() => {
  const bad = ['', '{', '[1,2', '{"a":1,}', '[1,]', '{a:1}', "'x'", 'tru',
    '01', '1.', '.5', '1e', '[1 2]', 'NaN', 'undefined', '{"a":1}x', '+1', '1.2.3'];
  for (const s of bad) {
    let hostThrew = false, mineThrew = false;
    try { JSON.parse(s); } catch { hostThrew = true; }
    try { J.parse(s); } catch { mineThrew = true; }
    ok(hostThrew === mineThrew, `diff-reject agreement on ${JSON.stringify(s)} (host ${hostThrew}, mine ${mineThrew})`);
  }
})();

// ────────────────────────────────────────────── 8. error positions ──
(() => {
  try { J.parse('{\n  "a": 1,\n  "b": ,\n}'); ok(false, 'should throw on value-less pair'); }
  catch (e) {
    ok(e instanceof J.JSONParseError, 'error is JSONParseError');
    ok(e.line === 3, `error reports line 3 (got ${e.line})`);
    ok(typeof e.col === 'number' && e.col > 0, `error reports a column (got ${e.col})`);
    ok(/\^/.test(e.message), 'error message contains a caret');
  }
  const v = J.validate('{"ok":true}');
  ok(v.valid === true, 'validate() accepts good JSON');
  const bad = J.validate('{"ok":}');
  ok(bad.valid === false && typeof bad.line === 'number', 'validate() returns line for bad JSON');
})();

// ────────────────────────────────────────────── 9. reviver ──
(() => {
  const doubled = J.parse('{"a":1,"b":2}', (k, v) => (typeof v === 'number' ? v * 2 : v));
  eq(doubled, { a: 2, b: 4 }, 'reviver doubles numbers');
  const dropped = J.parse('{"keep":1,"drop":2}', (k, v) => (k === 'drop' ? undefined : v));
  eq(dropped, { keep: 1 }, 'reviver can drop a key via undefined');
  // differential against host reviver
  const txt = '{"a":1,"b":[2,3],"c":"x"}';
  const rev = (k, v) => (typeof v === 'number' ? v + 100 : v);
  eq(J.parse(txt, rev), JSON.parse(txt, rev), 'diff-reviver matches host');
})();

// ────────────────────────────────────────────── 10. stringify scalars ──
(() => {
  eq(J.stringify(true), 'true', 'stringify true');
  eq(J.stringify(null), 'null', 'stringify null');
  eq(J.stringify(42), '42', 'stringify number');
  eq(J.stringify(-3.5), '-3.5', 'stringify negative float');
  eq(J.stringify('hi'), '"hi"', 'stringify string');
  eq(J.stringify('a"b\\c'), '"a\\"b\\\\c"', 'stringify escapes quotes/backslash');
  eq(J.stringify('tab\tnewline\n'), '"tab\\tnewline\\n"', 'stringify escapes control chars');
  eq(J.stringify(Infinity), 'null', 'stringify Infinity -> null');
  eq(J.stringify(NaN), 'null', 'stringify NaN -> null');
  eq(J.stringify(undefined), undefined, 'stringify undefined -> undefined');
  eq(J.stringify(() => {}), undefined, 'stringify function -> undefined');
})();

// ────────────────────────────────────────────── 11. stringify structures ──
(() => {
  eq(J.stringify([1, 2, 3]), '[1,2,3]', 'stringify array');
  eq(J.stringify({ a: 1, b: 2 }), '{"a":1,"b":2}', 'stringify object');
  eq(J.stringify([undefined, () => {}, null]), '[null,null,null]', 'array holes -> null');
  eq(J.stringify({ a: undefined, b: 1, c: () => {} }), '{"b":1}', 'object drops undefined/functions');
  eq(J.stringify([]), '[]', 'empty array');
  eq(J.stringify({}), '{}', 'empty object');
  eq(J.stringify({ a: { b: { c: [1, 2] } } }), '{"a":{"b":{"c":[1,2]}}}', 'nested stringify');
})();

// ────────────────────────────────────────────── 12. stringify pretty ──
(() => {
  eq(J.stringify({ a: 1, b: [2, 3] }, null, 2),
    JSON.stringify({ a: 1, b: [2, 3] }, null, 2), 'pretty 2-space matches host');
  eq(J.stringify([1, [2, [3]]], null, 4),
    JSON.stringify([1, [2, [3]]], null, 4), 'pretty 4-space nested matches host');
  eq(J.stringify({ x: 1 }, null, '\t'),
    JSON.stringify({ x: 1 }, null, '\t'), 'pretty tab indent matches host');
  eq(J.stringify({}, null, 2), '{}', 'pretty empty object stays compact');
  eq(J.stringify([], null, 2), '[]', 'pretty empty array stays compact');
})();

// ────────────────────────────────────────────── 13. replacer ──
(() => {
  const obj = { a: 1, b: 2, c: 3 };
  eq(J.stringify(obj, ['a', 'c']), '{"a":1,"c":3}', 'array replacer allowlist');
  eq(J.stringify(obj, ['a', 'c']), JSON.stringify(obj, ['a', 'c']), 'array replacer matches host');
  const fn = (k, v) => (k === 'b' ? undefined : v);
  eq(J.stringify(obj, fn), JSON.stringify(obj, fn), 'function replacer matches host');
  const upper = (k, v) => (typeof v === 'string' ? v.toUpperCase() : v);
  const src = { name: 'ada', nested: { who: 'grace' } };
  eq(J.stringify(src, upper), JSON.stringify(src, upper), 'function replacer recurses like host');
})();

// ────────────────────────────────────────────── 14. toJSON hook ──
(() => {
  const d = new Date('2026-12-18T00:00:00.000Z');
  eq(J.stringify({ when: d }), JSON.stringify({ when: d }), 'Date.toJSON matches host');
  const custom = { toJSON() { return { kind: 'custom' }; } };
  eq(J.stringify(custom), '{"kind":"custom"}', 'custom toJSON used');
})();

// ────────────────────────────────────────────── 15. cycle detection ──
(() => {
  const a = {}; a.self = a;
  throws(() => J.stringify(a), 'stringify throws on a cycle');
  const arr = []; arr.push(arr);
  throws(() => J.stringify(arr), 'stringify throws on an array cycle');
  // A repeated-but-acyclic reference must NOT be treated as a cycle.
  const shared = { v: 1 };
  eq(J.stringify({ x: shared, y: shared }), '{"x":{"v":1},"y":{"v":1}}', 'shared non-cyclic ref is fine');
})();

// ────────────────────────────────────────────── 16. sortKeys option ──
(() => {
  eq(J.stringify({ b: 1, a: 2, c: 3 }, null, 0, { sortKeys: true }),
    '{"a":2,"b":1,"c":3}', 'sortKeys sorts object keys');
  eq(J.stringify({ z: { y: 1, x: 2 }, a: 3 }, null, 0, { sortKeys: true }),
    '{"a":3,"z":{"x":2,"y":1}}', 'sortKeys sorts recursively');
})();

// ────────────────────────────────────────────── 17. round-trip ──
(() => {
  const values = [
    { a: 1, b: [2, 3], c: 'héllo', d: null, e: true, f: { g: [false, 0.5] } },
    [1, 'two', [3, [4, [5]]], { six: 6 }],
    { 'weird key': 'with spaces', 'emoji 😀': '☃', escapes: 'a\nb\tc\\d"e' },
    42, 'just a string', true, null, [],
  ];
  for (const v of values) {
    const text = J.stringify(v);
    eq(J.parse(text), JSON.parse(text), `round-trip parse(our-stringify): ${JSON.stringify(v).slice(0, 30)}`);
    eq(text, JSON.stringify(v), `our stringify == host stringify: ${JSON.stringify(v).slice(0, 30)}`);
    eq(J.parse(JSON.stringify(v)), v, `round-trip our-parse(host-stringify): ${JSON.stringify(v).slice(0, 30)}`);
  }
})();

// ────────────────────────────────────────────── 18. minify / format ──
(() => {
  eq(J.minify('{ "a" : 1 , "b" : [ 2 , 3 ] }'), '{"a":1,"b":[2,3]}', 'minify collapses whitespace');
  eq(J.format('{"a":1}', 2), '{\n  "a": 1\n}', 'format pretty-prints');
  eq(J.format('[1,2]'), JSON.stringify([1, 2], null, 2), 'format default 2-space matches host');
})();

// ────────────────────────────────────────────── 19. JSON Pointer (RFC 6901) ──
(() => {
  const doc = J.parse('{"users":[{"name":"Ada"},{"name":"Grace"}],"a/b":1,"m~n":2,"":{"x":9}}');
  eq(J.resolvePointer(doc, ''), doc, 'empty pointer returns whole doc');
  eq(J.resolvePointer(doc, '/users/0/name'), 'Ada', 'pointer into array of objects');
  eq(J.resolvePointer(doc, '/users/1/name'), 'Grace', 'pointer to second element');
  eq(J.resolvePointer(doc, '/a~1b'), 1, '~1 decodes to /');
  eq(J.resolvePointer(doc, '/m~0n'), 2, '~0 decodes to ~');
  eq(J.resolvePointer(doc, '//x'), 9, 'empty-string key segment');
  throws(() => J.resolvePointer(doc, '/users/5'), 'pointer out of range throws');
  throws(() => J.resolvePointer(doc, '/missing'), 'pointer to missing key throws');
  throws(() => J.resolvePointer(doc, 'no-slash'), 'pointer without leading slash throws');
  throws(() => J.resolvePointer(doc, '/users/x'), 'non-numeric array index throws');
})();

// ────────────────────────────────────────────── 20. big differential fuzz ──
(() => {
  // Generate random JSON values, stringify with the host, parse with ours,
  // re-stringify with ours, and require byte-for-byte agreement with the host.
  let seed = 1234567;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  function gen(depth) {
    const r = rand();
    if (depth <= 0 || r < 0.35) {
      const k = rand();
      if (k < 0.2) return null;
      if (k < 0.4) return rand() < 0.5;
      if (k < 0.7) return Math.floor(rand() * 2000) - 1000;
      return 'str' + Math.floor(rand() * 1000) + (rand() < 0.3 ? '\n\t"\\' : '');
    }
    if (r < 0.7) {
      const n = Math.floor(rand() * 4);
      const a = [];
      for (let i = 0; i < n; i++) a.push(gen(depth - 1));
      return a;
    }
    const n = Math.floor(rand() * 4);
    const o = {};
    for (let i = 0; i < n; i++) o['k' + Math.floor(rand() * 100)] = gen(depth - 1);
    return o;
  }
  let agree = 0;
  for (let t = 0; t < 300; t++) {
    const v = gen(4);
    const hostText = JSON.stringify(v);
    const mineParsed = J.parse(hostText);
    const mineText = J.stringify(mineParsed);
    if (mineText === hostText && J.stringify(mineParsed, null, 2) === JSON.stringify(v, null, 2)) agree++;
  }
  ok(agree === 300, `fuzz: 300/300 random values round-trip identically to host (got ${agree})`);
})();

// ────────────────────────────────────────────── 21. whitespace handling ──
(() => {
  eq(J.parse('\n\t  [ 1,\n2,\r3 ]  \n'), [1, 2, 3], 'all four JSON whitespace chars accepted');
  throws(() => J.parse('[1,\u000b2]'), 'vertical tab is NOT valid JSON whitespace');
  throws(() => J.parse('\u00a0true'), 'non-breaking space is not JSON whitespace');
})();

// ──────────────────────────────────────────────────────────── report ──
console.log(`\njson-parser tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('All assertions passed. ✓');
}
