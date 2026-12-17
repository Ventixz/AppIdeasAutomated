'use strict';
/*
 * tests.js — unit suite for the from-scratch regex engine.
 * Dependency-free; run with `node tests.js`.
 *
 * Every assertion compares our engine against the expected result, and a large
 * block cross-checks against the host JavaScript RegExp so we know we agree
 * with a reference implementation on the same inputs.
 */

const { Regex, Parser, compile, pikevm } = require('./regex-core.js');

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

// ─────────────────────────────────────────── 1. literals & basic matching ──
(() => {
  const r = new Regex('abc');
  ok(r.test('abc'), 'literal: exact');
  ok(r.test('xxabcyy'), 'literal: substring');
  ok(!r.test('abx'), 'literal: no match');
  eq(r.match('zzabc').index, 2, 'literal: index');
  eq(r.match('abc')[0], 'abc', 'literal: whole');
  ok(!r.test(''), 'literal: empty string');
})();

// ──────────────────────────────────────────────────── 2. metacharacters ──
(() => {
  ok(new Regex('a.c').test('axc'), 'dot: any char');
  ok(new Regex('a.c').test('a c'), 'dot: space');
  ok(!new Regex('a.c').test('a\nc'), 'dot: not newline by default');
  ok(new Regex('a.c', 's').test('a\nc'), 'dotall: matches newline');
  eq(new Regex('.').match('x')[0], 'x', 'dot: single');
})();

// ──────────────────────────────────────────────────────── 3. quantifiers ──
(() => {
  eq(new Regex('a*').match('aaa')[0], 'aaa', 'star: greedy');
  eq(new Regex('a*').match('')[0], '', 'star: zero');
  eq(new Regex('a+').match('aaa')[0], 'aaa', 'plus: greedy');
  ok(!new Regex('a+').test(''), 'plus: needs one');
  eq(new Regex('a?b').match('b')[0], 'b', 'quest: optional absent');
  eq(new Regex('a?b').match('ab')[0], 'ab', 'quest: optional present');
  eq(new Regex('a*?').match('aaa')[0], '', 'lazy star: minimal');
  eq(new Regex('a+?').match('aaa')[0], 'a', 'lazy plus: one');
  eq(new Regex('<.+>').match('<a><b>')[0], '<a><b>', 'greedy .+');
  eq(new Regex('<.+?>').match('<a><b>')[0], '<a>', 'lazy .+?');
})();

// ───────────────────────────────────────────── 4. counted repetition {m,n} ──
(() => {
  eq(new Regex('a{3}').match('aaaa')[0], 'aaa', 'exactly 3');
  ok(!new Regex('a{3}').test('aa'), 'exactly 3: too few');
  eq(new Regex('a{2,}').match('aaaaa')[0], 'aaaaa', 'at least 2');
  ok(!new Regex('a{2,}').test('a'), 'at least 2: too few');
  eq(new Regex('a{2,4}').match('aaaaaa')[0], 'aaaa', 'between 2 and 4 greedy');
  eq(new Regex('a{2,4}?').match('aaaaaa')[0], 'aa', 'between 2 and 4 lazy');
  eq(new Regex('a{0,2}').match('')[0], '', '{0,2} zero ok');
  // '{' that isn't a counter is a literal
  eq(new Regex('a{').match('a{')[0], 'a{', 'literal brace');
  eq(new Regex('a{x}').match('a{x}')[0], 'a{x}', 'literal brace content');
})();

// ───────────────────────────────────────────────────────── 5. alternation ──
(() => {
  const r = new Regex('cat|dog|bird');
  ok(r.test('I have a dog'), 'alt: middle');
  ok(r.test('bird!'), 'alt: last');
  ok(!r.test('fish'), 'alt: none');
  eq(new Regex('a|ab').match('ab')[0], 'a', 'alt: leftmost-first picks a');
  eq(new Regex('ab|a').match('ab')[0], 'ab', 'alt: order matters');
  eq(new Regex('(foo|foobar)').match('foobar')[0], 'foo', 'alt in group: first wins');
})();

// ────────────────────────────────────────────── 6. groups & captures ──
(() => {
  const m = new Regex('(\\d+)-(\\d+)').match('12-34');
  eq(m[0], '12-34', 'group: whole');
  eq(m[1], '12', 'group: cap 1');
  eq(m[2], '34', 'group: cap 2');
  // non-capturing
  const n = new Regex('(?:ab)+(c)').match('ababc');
  eq(n[0], 'ababc', 'noncap: whole');
  eq(n[1], 'c', 'noncap: only c captured');
  // nested
  const g = new Regex('((a)(b))').match('ab');
  eq([g[1], g[2], g[3]], ['ab', 'a', 'b'], 'nested groups');
  // unmatched optional group is undefined
  const o = new Regex('(a)?b').match('b');
  eq(o[1], undefined, 'optional group unmatched → undefined');
  // last iteration wins for captures inside a repeat
  eq(new Regex('(?:(a|b))+').match('ab')[1], 'b', 'repeat capture: last wins');
})();

// ─────────────────────────────────────────────────── 7. named groups ──
(() => {
  const m = new Regex('(?<year>\\d{4})-(?<month>\\d{2})').match('2026-12');
  eq(m.groups.year, '2026', 'named: year');
  eq(m.groups.month, '12', 'named: month');
  eq(m[1], '2026', 'named: still positional');
})();

// ──────────────────────────────────────────────── 8. character classes ──
(() => {
  ok(new Regex('[abc]').test('b'), 'class: member');
  ok(!new Regex('[abc]').test('d'), 'class: non-member');
  ok(new Regex('[a-z]').test('q'), 'class: range');
  ok(!new Regex('[a-z]').test('Q'), 'class: range case-sensitive');
  ok(new Regex('[^0-9]').test('a'), 'class: negated');
  ok(!new Regex('[^0-9]').test('5'), 'class: negated excludes');
  eq(new Regex('[0-9]+').match('abc123def')[0], '123', 'class: digit run');
  ok(new Regex('[-a]').test('-'), 'class: leading dash literal');
  ok(new Regex('[a-]').test('-'), 'class: trailing dash literal');
  ok(new Regex('[]a]').test(']'), 'class: leading bracket literal');
  ok(new Regex('[\\d]').test('7'), 'class: shorthand \\d');
  ok(new Regex('[\\w.]').test('.'), 'class: shorthand + literal');
  ok(new Regex('[A-Za-z_][A-Za-z0-9_]*').test('ident9'), 'class: identifier');
})();

// ──────────────────────────────────────────── 9. shorthands \d \w \s ──
(() => {
  ok(new Regex('\\d').test('5'), '\\d digit');
  ok(!new Regex('\\d').test('x'), '\\d non-digit');
  ok(new Regex('\\D').test('x'), '\\D non-digit');
  ok(new Regex('\\w').test('_'), '\\w underscore');
  ok(new Regex('\\W').test('!'), '\\W punctuation');
  ok(new Regex('\\s').test('\t'), '\\s tab');
  ok(new Regex('\\S').test('x'), '\\S non-space');
  eq(new Regex('\\w+').match('  hello  ')[0], 'hello', '\\w+ word');
})();

// ──────────────────────────────────────────────────────── 10. anchors ──
(() => {
  ok(new Regex('^abc').test('abc'), 'anchor: ^ start');
  ok(!new Regex('^abc').test('xabc'), 'anchor: ^ not mid');
  ok(new Regex('abc$').test('abc'), 'anchor: $ end');
  ok(!new Regex('abc$').test('abcx'), 'anchor: $ not mid');
  ok(new Regex('^$').test(''), 'anchor: empty line');
  eq(new Regex('^foo$').match('foo')[0], 'foo', 'anchor: both');
  // multiline
  const r = new Regex('^b', 'm');
  eq(r.match('a\nb\nc').index, 2, 'multiline: ^ after newline');
  const e = new Regex('a$', 'm');
  ok(e.test('x\na\ny'), 'multiline: $ before newline');
})();

// ──────────────────────────────────────────────── 11. word boundaries ──
(() => {
  ok(new Regex('\\bcat\\b').test('the cat sat'), 'wordb: standalone');
  ok(!new Regex('\\bcat\\b').test('concatenate'), 'wordb: inside word');
  eq(new Regex('\\bword\\b').match('a word here').index, 2, 'wordb: index');
  ok(new Regex('\\Bcat').test('concat'), 'nonwordb: inside');
  ok(!new Regex('\\Bcat').test('cat'), 'nonwordb: at boundary fails');
})();

// ──────────────────────────────────────────── 12. case-insensitive flag ──
(() => {
  ok(new Regex('abc', 'i').test('ABC'), 'i: upper');
  ok(new Regex('ABC', 'i').test('abc'), 'i: lower');
  ok(new Regex('[a-z]+', 'i').test('HELLO'), 'i: class range');
  eq(new Regex('hello', 'i').match('Say HELLO now')[0], 'HELLO', 'i: preserves original text');
})();

// ────────────────────────────────────────────────── 13. escapes ──
(() => {
  ok(new Regex('a\\.b').test('a.b'), 'escape: literal dot');
  ok(!new Regex('a\\.b').test('axb'), 'escape: dot not any');
  ok(new Regex('\\(\\)').test('()'), 'escape: parens');
  ok(new Regex('\\$\\d').test('$5'), 'escape: dollar');
  eq(new Regex('\\n').match('x\ny').index, 1, 'escape: newline');
  eq(new Regex('\\x41').match('A')[0], 'A', 'escape: hex');
  eq(new Regex('\\u0041').match('A')[0], 'A', 'escape: unicode');
  ok(new Regex('\\\\').test('\\'), 'escape: backslash');
})();

// ───────────────────────────────────────── 14. findAll / global ──
(() => {
  const nums = new Regex('\\d+').findAll('a1b22c333');
  eq(nums.map(m => m[0]), ['1', '22', '333'], 'findAll: numbers');
  eq(nums.map(m => m.index), [1, 3, 6], 'findAll: indices');
  // zero-width matches advance
  const z = new Regex('a*').findAll('aba');
  eq(z.map(m => m[0]), ['a', '', 'a', ''], 'findAll: zero-width advance');
  eq(new Regex('x').findAll('abc'), [], 'findAll: none');
})();

// ───────────────────────────────────────────────────── 15. replace ──
(() => {
  eq(new Regex('o', 'g').replace('foo boo', '0'), 'f00 b00', 'replace: global');
  eq(new Regex('o').replace('foo', '0'), 'f0o', 'replace: first only');
  eq(new Regex('(\\w+)@(\\w+)').replace('me@host', '$2.$1'), 'host.me', 'replace: $1 $2');
  eq(new Regex('(\\d)').replace('a5', '[$1]'), 'a[5]', 'replace: group ref');
  eq(new Regex('o', 'g').replace('foo', '$&$&'), 'fooooo'.slice(0, 1) + 'oooo', 'replace: $& doubles');
  eq(new Regex('\\d+', 'g').replace('a1b2', (m) => `<${m}>`), 'a<1>b<2>', 'replace: function');
  eq(new Regex('o').replace('foo', '$$'), 'f$o', 'replace: literal dollar');
  eq(new Regex('(?<x>\\d+)').replace('n42', '[$<x>]'), 'n[42]', 'replace: named ref');
})();

// ──────────────────────────────────────────────────────── 16. split ──
(() => {
  eq(new Regex(',').split('a,b,c'), ['a', 'b', 'c'], 'split: comma');
  eq(new Regex('\\s+').split('a  b\tc'), ['a', 'b', 'c'], 'split: whitespace');
  eq(new Regex('x').split('abc'), ['abc'], 'split: no match');
  eq(new Regex(',').split('a,b,c', 2), ['a', 'b'], 'split: limit');
})();

// ───────────────────────────────────────── 17. no catastrophic backtracking ──
(() => {
  // A classic ReDoS pattern. A backtracking engine takes exponential time on
  // this; our NFA simulation is linear, so it returns effectively instantly.
  const r = new Regex('(a+)+$');
  const evil = 'a'.repeat(40) + '!';
  const t0 = Date.now();
  const res = r.test(evil);
  const dt = Date.now() - t0;
  ok(res === false, 'redos: correctly no match');
  ok(dt < 500, `redos: linear time (took ${dt}ms, must be < 500ms)`);
})();

// ───────────────────────────────── 18. parser / compiler introspection ──
(() => {
  const p = new Parser('(ab)+');
  const ast = p.parse();
  eq(ast.type, 'Plus', 'parse: top is Plus');
  eq(p.groupCount, 1, 'parse: one group');
  const c = compile(new Parser('a').parse(), 0);
  ok(c.prog.some(i => i.op === 'match'), 'compile: has match inst');
  ok(c.prog[0].op === 'save', 'compile: first is save-0');
  // raw VM call returns capture slots array
  const saved = pikevm(c, 'xa', 0, {});
  eq(saved[0], 1, 'pikevm: raw start slot');
  eq(saved[1], 2, 'pikevm: raw end slot');
})();

// ───────────────────────────────── 19. syntax errors are rejected ──
(() => {
  const bad = ['(', ')', '[abc', 'a{2,1}', '*', '+abc', 'a\\', '(?#x)'];
  for (const src of bad) {
    let threw = false;
    try { new Regex(src); } catch (e) { threw = true; }
    ok(threw, `error: '${src}' should throw`);
  }
  // backreference explicitly unsupported
  let brThrew = false;
  try { new Regex('(a)\\1'); } catch (e) { brThrew = true; }
  ok(brThrew, 'error: backreference rejected');
  // unknown flag
  let flagThrew = false;
  try { new Regex('a', 'z'); } catch (e) { flagThrew = true; }
  ok(flagThrew, 'error: unknown flag rejected');
})();

// ───────────── 20. differential test vs host RegExp (first-match agreement) ──
(() => {
  const cases = [
    ['a.c', '', 'xxaBcyy'],
    ['a+b', '', 'aaab'],
    ['(ab)+', '', 'ababab'],
    ['\\d{2,4}', '', '1 22 333 4444 55555'],
    ['[a-z]+\\d*', '', 'abc123'],
    ['foo|bar|baz', '', 'xbazy'],
    ['^\\w+@\\w+\\.\\w+$', '', 'me@site.com'],
    ['colou?r', '', 'color and colour'],
    ['<([a-z]+)>', '', 'text <div> more'],
    ['a*?b', '', 'aaab'],
    ['(\\d+)\\.(\\d+)', '', 'pi is 3.14 ok'],
    ['[^,]+', '', 'a,bb,ccc'],
    ['\\bword\\b', '', 'a word!'],
    ['ABC', 'i', 'xxabcyy'],
    ['h[ae]llo', '', 'hello hallo'],
  ];
  for (const [pat, flags, input] of cases) {
    const mine = new Regex(pat, flags).match(input);
    const host = new RegExp(pat, flags).exec(input);
    if (host === null) {
      ok(mine === null, `diff /${pat}/${flags} on "${input}": both null`);
    } else {
      ok(mine !== null, `diff /${pat}/${flags} on "${input}": both match`);
      if (mine) {
        eq(mine[0], host[0], `diff /${pat}/${flags}: whole match`);
        eq(mine.index, host.index, `diff /${pat}/${flags}: index`);
        for (let g = 1; g < host.length; g++) {
          eq(mine[g], host[g], `diff /${pat}/${flags}: group ${g}`);
        }
      }
    }
  }
})();

// ───────────── 21. differential test vs host RegExp (global findAll) ──
(() => {
  const cases = [
    ['\\d+', 'a1 b23 c456'],
    ['\\w+', 'the quick brown fox'],
    ['[aeiou]', 'education'],
    ['ab', 'ababab'],
    ['a*', 'baac'],
  ];
  for (const [pat, input] of cases) {
    const mine = new Regex(pat, 'g').findAll(input).map(m => m[0] + '@' + m.index);
    const host = [];
    const re = new RegExp(pat, 'g');
    let m;
    while ((m = re.exec(input)) !== null) {
      host.push(m[0] + '@' + m.index);
      if (m[0] === '') re.lastIndex++;
    }
    eq(mine, host, `diff-global /${pat}/g on "${input}"`);
  }
})();

// ───────────── 22. differential test vs host RegExp (replace) ──
(() => {
  eq(
    new Regex('(\\w)(\\w)', 'g').replace('abcd', '$2$1'),
    'abcd'.replace(/(\w)(\w)/g, '$2$1'),
    'diff-replace: swap pairs'
  );
  eq(
    new Regex('\\s+', 'g').replace('a   b  c', '_'),
    'a   b  c'.replace(/\s+/g, '_'),
    'diff-replace: collapse spaces'
  );
})();

// ──────────────────────────────────────────────────────────── report ──
console.log(`\nregex-engine tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('All assertions passed. ✓');
}
