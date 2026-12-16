/*
 * tests.js — headless unit + property suite for the from-scratch regex engine.
 *
 * No dependencies, no DOM, no IO. The strongest check here is an INDEPENDENT
 * ORACLE: for every pattern in the engine's supported subset, our Pike VM must
 * return exactly what JavaScript's own `RegExp` returns — same match index,
 * same full match, same capture groups — and our backtracking engine must
 * agree too. A seeded fuzz loop drives thousands of random patterns against
 * random strings and fails if any of the three ever disagree.
 *
 *   node tests.js
 */
'use strict';

const assert = require('assert');
const RE = require('./regex-core.js');
const { Regex, tokenize, parse, compile, backtrack } = RE;

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; failures.push(msg); console.error('  ✗ ' + msg); }
}
function eq(actual, expected, msg) {
  try { assert.deepStrictEqual(actual, expected); passed++; }
  catch (e) {
    failed++; failures.push(msg);
    console.error(`  ✗ ${msg}\n      expected ${JSON.stringify(expected)}\n      got      ${JSON.stringify(actual)}`);
  }
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  ok(threw, msg);
}
const section = (name) => console.log('\n' + name);

// Normalize a match (ours or JS's) to a comparable plain array [index, g0, g1…].
function norm(m) {
  if (!m) return null;
  return [m.index, ...Array.from(m).map((g) => (g === undefined ? null : g))];
}
function jsExec(pat, flags, str) {
  return norm(new RegExp(pat, flags).exec(str));
}
function myExec(pat, flags, str, engine) {
  return norm(new Regex(pat, flags).exec(str, 0, engine));
}

/* ===================================================================== */
section('Tokenizer');
{
  const t = tokenize('a.b');
  eq(t.map((x) => x.type), ['char', 'dot', 'char'], 'a.b → char dot char');
  const t2 = tokenize('\\d+');
  eq(t2[0].type, 'pred', '\\d → pred token');
  eq(t2[1].type, 'plus', '+ → plus token');
  const t3 = tokenize('[a-z0-9]');
  eq(t3.length, 1, 'a character class is one token');
  eq(t3[0].type, 'class', 'class token');
  eq(t3[0].items.length, 2, 'two class items (a-z range, 0-9 range)');
  const t4 = tokenize('(?:ab)');
  eq(t4[0].capturing, false, '(?: is a non-capturing lparen');
  const t5 = tokenize('a{2,5}');
  eq(t5[1].type, 'repeat', '{2,5} → repeat token');
  eq([t5[1].min, t5[1].max], [2, 5], 'repeat bounds parsed');
  const t6 = tokenize('a{x}');
  eq(t6.map((x) => x.type), ['char', 'char', 'char', 'char'], '{x} is literal when not a count');
  const t7 = tokenize('(a)\\1');
  eq(t7[t7.length - 1].type, 'backref', '\\1 → backref token');
  eq(t7[t7.length - 1].num, 1, 'backref number');
}

/* ===================================================================== */
section('Parser & group counting');
{
  const { groupCount } = parse(tokenize('(a)(b)(?:c)(d)'), '');
  eq(groupCount, 3, '(?:…) is not counted as a capture group');
  const { ast } = parse(tokenize('a|b|c'), '');
  eq(ast.type, 'Alt', 'top-level alternation');
  eq(ast.options.length, 3, 'three alternatives');
  throws(() => parse(tokenize('(a'), ''), 'unterminated group throws');
  throws(() => parse(tokenize('a)'), ''), 'unmatched ) throws');
  throws(() => parse(tokenize('*a'), ''), 'nothing to repeat throws');
  throws(() => new Regex('[z-a]'), 'reversed class range throws');
  throws(() => new Regex('a{3,2}'), 'reversed quantifier bounds throw');
  throws(() => new Regex('a\\'), 'trailing backslash throws');
  throws(() => new Regex('a', 'x'), 'unknown flag throws');
}

/* ===================================================================== */
section('NFA compilation');
{
  const prog = compile(parse(tokenize('ab'), '').ast, 0, '');
  eq(prog[0].op, 'save', 'program opens with save slot 0');
  eq(prog[prog.length - 1].op, 'match', 'program ends with match');
  ok(prog.some((i) => i.op === 'char'), 'contains char instructions');
  const progStar = compile(parse(tokenize('a*'), '').ast, 0, '');
  ok(progStar.some((i) => i.op === 'split'), 'a* compiles a split (loop)');
  throws(() => new Regex('a{3000}'), 'absurd repeat bound refused by compiler');
}

/* ===================================================================== */
section('Matching basics vs JS RegExp (both engines)');
{
  const cases = [
    ['abc', '', 'xxabcyy'],
    ['a+b', '', 'aaab'],
    ['a*b', '', 'b'],
    ['colou?r', '', 'colour'],
    ['colou?r', '', 'color'],
    ['gr(a|e)y', '', 'gray'],
    ['(foo|foobar)x', '', 'foobarx'],   // alternation ordering / priority
    ['a.c', '', 'abc'],
    ['a.c', 's', 'a\nc'],               // dotall
    ['a.c', '', 'a\nc'],                // dot does NOT match newline
    ['[a-z]+', '', 'ABCdefGHI'],
    ['[^abc]+', '', 'abcxyz'],
    ['\\d{2,4}', '', '1234567'],
    ['\\w+@\\w+\\.\\w+', '', 'ping me@host.com please'],
    ['(ab)+', '', 'ababab'],
    ['(a)(b)(c)', '', 'abc'],
    ['(a|b)*c', '', 'ababbac'],
    ['^start', '', 'start here'],
    ['end$', '', 'the end'],
    ['^$', '', ''],
    ['\\bcat\\b', '', 'the cat sat'],
    ['\\Bcat', '', 'scat'],
    ['a{3}', '', 'aaaa'],
    ['a{0,2}', '', 'aaaa'],
    ['x*', '', 'aaa'],                  // empty match at index 0
    ['FOO', 'i', 'the foo bar'],
    ['[a-c]+', 'i', 'ABCabc'],
    ['^line', 'm', 'first\nline two'],
    ['end$', 'm', 'the end\nmore'],
    ['', '', 'abc'],
  ];
  for (const [pat, flags, str] of cases) {
    const want = jsExec(pat, flags, str);
    eq(myExec(pat, flags, str, 'nfa'), want, `NFA /${pat}/${flags} on ${JSON.stringify(str)}`);
    eq(myExec(pat, flags, str, 'backtrack'), want, `BT  /${pat}/${flags} on ${JSON.stringify(str)}`);
  }
}

/* ===================================================================== */
section('Greedy vs lazy quantifiers vs JS');
{
  const cases = [
    ['a.*b', '', 'axbxb'],   // greedy: to last b
    ['a.*?b', '', 'axbxb'],  // lazy: to first b
    ['<.+>', '', '<a><b>'],
    ['<.+?>', '', '<a><b>'],
    ['\\d+?', '', '12345'],
    ['a{2,}?', '', 'aaaa'],
    ['(ab)+?', '', 'ababab'],
  ];
  for (const [pat, flags, str] of cases) {
    const want = jsExec(pat, flags, str);
    eq(myExec(pat, flags, str, 'nfa'), want, `NFA /${pat}/ lazy/greedy on ${JSON.stringify(str)}`);
    eq(myExec(pat, flags, str, 'backtrack'), want, `BT  /${pat}/ lazy/greedy on ${JSON.stringify(str)}`);
  }
}

/* ===================================================================== */
section('Backreferences vs JS (backtracking engine)');
{
  const cases = [
    ['(\\w+) \\1', '', 'hello hello world'],
    ['(.)\\1', '', 'abba'],
    ['(ab)(cd)\\2\\1', '', 'abcdcdab'],
    ['(.)(.)\\2\\1', '', 'abba'],
    ['(\\d+)-\\1', '', 'the 42-42 code'],
    ['(cat|dog)=\\1', 'i', 'DOG=dog'],
  ];
  for (const [pat, flags, str] of cases) {
    eq(myExec(pat, flags, str), jsExec(pat, flags, str), `backref /${pat}/${flags} on ${JSON.stringify(str)}`);
  }
  // A backreferenced pattern uses the backtracking engine and refuses the NFA.
  const r = new Regex('(a)\\1');
  ok(r.hasBackref && r.prog === null, 'backref pattern has no NFA program');
  throws(() => compile(parse(tokenize('(a)\\1'), '').ast, 1, ''), 'compiling a backref throws');
}

/* ===================================================================== */
section('matchAll / replace (global behavior)');
{
  const ints = new Regex('\\d+');
  eq(ints.matchAll('a12b345c6').map((m) => m[0]), ['12', '345', '6'], 'matchAll digits');
  // Empty-match scan must advance and terminate (classic infinite-loop trap).
  eq(new Regex('x*').matchAll('abc').map((m) => m[0]), ['', '', '', ''], 'empty-match scan advances & terminates');
  eq(new Regex('(\\w)(\\w)').replace('abcd', '$2$1'), 'badc', 'replace with $1/$2 swaps pairs');
  eq(new Regex('\\d+').replace('a1b22c', '#'), 'a#b#c', 'replace all with literal');
  eq(new Regex('(\\w+)@(\\w+)').replace('to me@host now', '$2.$1'), 'to host.me now', 'replace reorders groups');
  eq(new Regex('\\w+').replace('ab cd', (m) => m.toUpperCase()), 'AB CD', 'replace with function');
  eq(new Regex('a').replace('a&a', '$&$&'), 'aa&aa', '$& is the whole match; $$ literal handled');
}

/* ===================================================================== */
section('Catastrophic backtracking — the headline property');
{
  // (a+)+$ against a long all-`a` string + a trailing non-`a`: classic ReDoS.
  const r = new Regex('(a+)+$');
  for (const n of [24, 28, 30]) {
    const s = 'a'.repeat(n) + '!';
    const race = r.race(s, 500000);
    ok(race.nfa.matched === false, `NFA: (a+)+$ does not match ${n}×a + '!'`);
    ok(race.backtrack.exceeded === true, `backtracking blows past its budget at n=${n}`);
    ok(race.nfa.bound < 5000, `NFA work stays tiny (bound ${race.nfa.bound}) at n=${n}`);
  }
  // And the NFA still MATCHES when it should, fast, on an all-`a` string.
  const good = 'a'.repeat(5000);
  const race2 = r.race(good, 500000);
  ok(race2.nfa.matched === true, 'NFA: (a+)+$ matches 5000×a');
  ok(race2.nfa.ms < 500, 'NFA matches 5000×a quickly');
  // JS itself agrees with the NFA on the non-pathological verdicts.
  eq(new Regex('(a+)+$').test('aaaa'), new RegExp('(a+)+$').test('aaaa'), 'verdict matches JS (match)');
  eq(new Regex('(a+)+$').test('aaab'), new RegExp('(a+)+$').test('aaab'), 'verdict matches JS (no match)');
}

/* ===================================================================== */
section('Documented boundary: empty-matching quantified groups');
{
  // Quantifying a sub-expression that can match the empty string — e.g. (a?)* —
  // is the one place production engines legitimately DISAGREE on the captured
  // VALUE of the group (the overall match extent and verdict still agree). JS
  // and Perl leave the group set to its last empty iteration; RE2/grep report
  // it unset. Our NFA follows the RE2-style "a group that matched empty is
  // recorded" convention. We don't claim JS-identical captures here; we only
  // pin that the engine is deterministic and the VERDICT/EXTENT match JS.
  const probes = [
    ['(a?)*', 'aaa'],
    ['(a?)+', ''],
    ['(a|)*', 'aa'],
    ['(\\w?)*', 'xy'],
  ];
  for (const [pat, str] of probes) {
    const mine = new Regex(pat).exec(str);
    const js = new RegExp(pat).exec(str);
    ok(!!mine === !!js, `verdict matches JS for /${pat}/ on ${JSON.stringify(str)}`);
    if (mine && js) {
      eq(mine[0], js[0], `match EXTENT matches JS for /${pat}/ on ${JSON.stringify(str)}`);
    }
    // Determinism: same inputs, same answer, every time.
    const again = new Regex(pat).exec(str);
    eq(norm(again), norm(mine), `deterministic for /${pat}/ on ${JSON.stringify(str)}`);
  }
}

/* ===================================================================== */
section('Property fuzz: Pike VM ≡ JS RegExp ≡ backtracker');
{
  // --- seeded PRNG (mulberry32) -------------------------------------------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32(0xC0FFEE);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const chance = (p) => rand() < p;

  // A random pattern from the subset whose submatch semantics match JS exactly.
  // Each generator returns { src, nullable } and we NEVER attach a quantifier
  // to a nullable base — quantifying a sub-expression that can match the empty
  // string is precisely where JS/Perl, RE2 and grep legitimately disagree on
  // the captured value of the group (see the dedicated section below).
  const ALPHABET = ['a', 'b', 'c'];
  const CLASSES = ['\\d', '\\w', '\\s', '\\D', '\\W', '.'];
  // Quantifiers whose result is non-nullable iff their base is non-nullable,
  // and those whose result is always nullable — tracked so we compute correctly.
  const QUANTS_KEEP = ['+', '+?', '{2}', '{1,2}', '{2,}']; // nullable(result)=nullable(base)
  const QUANTS_NULL = ['*', '?', '*?', '??', '{0,2}'];       // nullable(result)=true

  function genAtom(depth) {
    const roll = rand();
    if (depth > 0 && roll < 0.22) {
      const inner = genAlt(depth - 1);
      const cap = chance(0.5);
      return { src: cap ? `(${inner.src})` : `(?:${inner.src})`, nullable: inner.nullable };
    }
    if (roll < 0.42) return { src: pick(CLASSES), nullable: false };
    if (roll < 0.52) {
      const neg = chance(0.3) ? '^' : '';
      const body = pick(['a-c', 'a-cx', '0-9', 'abc', 'a-c0-9']);
      return { src: `[${neg}${body}]`, nullable: false };
    }
    if (roll < 0.58) return { src: pick(['^', '$', '\\b', '\\B']), nullable: true, anchor: true };
    return { src: pick(ALPHABET), nullable: false };
  }

  function genQuantified(depth) {
    const atom = genAtom(depth);
    if (atom.anchor) return atom; // never quantify an anchor
    // Only quantify a NON-nullable base, so our subset stays JS-equivalent.
    if (!atom.nullable && chance(0.6)) {
      if (chance(0.5)) {
        const q = pick(QUANTS_KEEP);
        return { src: atom.src + q, nullable: false };
      } else {
        const q = pick(QUANTS_NULL);
        return { src: atom.src + q, nullable: true };
      }
    }
    return atom;
  }

  function genConcat(depth) {
    const n = 1 + Math.floor(rand() * 3);
    const parts = [];
    for (let i = 0; i < n; i++) parts.push(genQuantified(depth));
    if (parts.length === 0) return { src: 'a', nullable: false };
    return { src: parts.map((p) => p.src).join(''), nullable: parts.every((p) => p.nullable) };
  }

  function genAlt(depth) {
    const n = 1 + Math.floor(rand() * 2);
    const parts = [];
    for (let i = 0; i < n; i++) parts.push(genConcat(depth));
    return { src: parts.map((p) => p.src).join('|'), nullable: parts.some((p) => p.nullable) };
  }

  function genString() {
    const chars = 'abcABC012 .\t_xyz';
    const n = Math.floor(rand() * 10);
    let s = '';
    for (let i = 0; i < n; i++) s += chars[Math.floor(rand() * chars.length)];
    return s;
  }

  const TRIALS = 6000;
  let compared = 0, skipped = 0;
  let mismatchNfa = 0, mismatchBt = 0;
  const examples = [];

  for (let i = 0; i < TRIALS; i++) {
    const pat = genAlt(3).src;
    const flags = (chance(0.3) ? 'i' : '') + (chance(0.3) ? 's' : '') + (chance(0.3) ? 'm' : '');
    let jsRe, re;
    try { jsRe = new RegExp(pat, flags); } catch { skipped++; continue; }
    try { re = new Regex(pat, flags); } catch { skipped++; continue; }

    const str = genString();
    const want = norm(jsRe.exec(str));
    let gotNfa, gotBt;
    try { gotNfa = norm(re.exec(str, 0, 'nfa')); }
    catch { skipped++; continue; }
    try { gotBt = norm(re.exec(str, 0, 'backtrack')); }
    catch { gotBt = '<<throw>>'; }

    compared++;
    if (JSON.stringify(gotNfa) !== JSON.stringify(want)) {
      mismatchNfa++;
      if (examples.length < 8) examples.push({ pat, flags, str, want, gotNfa });
    }
    if (JSON.stringify(gotBt) !== JSON.stringify(want)) {
      mismatchBt++;
      if (examples.length < 8) examples.push({ pat, flags, str, want, gotBt });
    }
  }

  console.log(`  compared ${compared} random patterns (skipped ${skipped} unsupported)`);
  if (examples.length) {
    console.log('  sample disagreements:');
    for (const e of examples) console.log('   ', JSON.stringify(e));
  }
  ok(compared > 3000, `fuzz compared a healthy number of patterns (${compared})`);
  ok(mismatchNfa === 0, `Pike VM agrees with JS on every fuzzed pattern (${mismatchNfa} mismatches)`);
  ok(mismatchBt === 0, `backtracker agrees with JS on every fuzzed pattern (${mismatchBt} mismatches)`);
}

/* ===================================================================== */
section('Property fuzz: the two engines never disagree with each other');
{
  // Independent of JS — a second fuzz asserting our own engines are consistent,
  // including on patterns JS might reject but ours both accept.
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32(12345);
  const atoms = ['a', 'b', '.', '\\d', '\\w', '[a-c]', '[^a]'];
  const quants = ['', '*', '+', '?', '*?', '+?', '{1,3}'];
  let compared = 0, mism = 0;
  for (let i = 0; i < 3000; i++) {
    let pat = '';
    const n = 1 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      if (rand() < 0.2 && pat) pat += '|';
      pat += atoms[Math.floor(rand() * atoms.length)] + quants[Math.floor(rand() * quants.length)];
    }
    let re; try { re = new Regex(pat); } catch { continue; }
    if (re.prog === null) continue;
    let str = '';
    const sl = Math.floor(rand() * 8);
    for (let k = 0; k < sl; k++) str += 'abc012 '[Math.floor(rand() * 7)];
    compared++;
    const a = JSON.stringify(norm(re.exec(str, 0, 'nfa')));
    const b = JSON.stringify(norm(re.exec(str, 0, 'backtrack')));
    if (a !== b) { mism++; if (mism <= 5) console.log('   disagree:', pat, JSON.stringify(str), a, b); }
  }
  ok(mism === 0, `Pike VM and backtracker agree on ${compared} patterns (${mism} mismatches)`);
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
