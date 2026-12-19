'use strict';
/*
 * tests.js — unit suite for the Mica language core.
 * Dependency-free; run with `node tests.js`.
 *
 * Covers the lexer, the Pratt parser, and the tree-walking interpreter:
 * values, operators, precedence, control flow, closures/recursion, arrays,
 * builtins, scoping, and error reporting (with line/column).
 */

const M = require('./mica-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; fails.push(msg); }
}
function eqJSON(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  ok(A === B, `${msg}\n     expected ${B}\n     got      ${A}`);
}

// Evaluate a program and return its final value.
function val(src) { return M.run(src).result; }
// Evaluate and return everything `print` wrote, joined by newlines.
function out(src) { return M.run(src).output.join('\n'); }
// Expect a MicaError; return it (or null).
function err(src) {
  try { M.run(src); return null; }
  catch (e) { return e; }
}

// ─────────────────────────────────────────────────── 1. lexer ──
(() => {
  const toks = M.tokenize('let x = 3.5 + "hi";');
  eqJSON(toks.map((t) => t.type),
    ['KEYWORD', 'IDENT', 'PUNCT', 'NUMBER', 'PUNCT', 'STRING', 'PUNCT', 'EOF'],
    'lexer token types');
  ok(toks[3].value === 3.5, 'lexer parses float value');
  ok(toks[5].value === 'hi', 'lexer parses string value');

  const ops = M.tokenize('== != <= >= && || += -= *= /=').filter((t) => t.type === 'PUNCT');
  eqJSON(ops.map((t) => t.value), ['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/='],
    'lexer multi-char operators');

  // comments: #, //, /* */
  eqJSON(val('# a comment\n/* block */ 1 + 1 // trailing\n;'), 2, 'comments are skipped');

  // positions
  const t = M.tokenize('\n  foo');
  ok(t[0].line === 2 && t[0].col === 3, `token tracks line/col (${t[0].line},${t[0].col})`);

  // string escapes
  eqJSON(val('"a\\nb\\t\\u0041";'), 'a\nb\tA', 'string escapes incl \\u');
})();

// ─────────────────────────────────────────────────── 2. literals & arithmetic ──
(() => {
  eqJSON(val('42;'), 42, 'number literal');
  eqJSON(val('3.14;'), 3.14, 'float literal');
  eqJSON(val('1e3;'), 1000, 'exponent literal');
  eqJSON(val('"hello";'), 'hello', 'string literal');
  eqJSON(val('true;'), true, 'true');
  eqJSON(val('false;'), false, 'false');
  eqJSON(val('nil;'), null, 'nil');
  eqJSON(val('2 + 3 * 4;'), 14, 'precedence * over +');
  eqJSON(val('(2 + 3) * 4;'), 20, 'parentheses override precedence');
  eqJSON(val('10 - 2 - 3;'), 5, 'left-associative subtraction');
  eqJSON(val('2 + 2 == 4;'), true, 'arithmetic then equality');
  eqJSON(val('17 % 5;'), 2, 'modulo');
  eqJSON(val('-5 + 3;'), -2, 'unary minus');
  eqJSON(val('--5;'), 5, 'double unary minus');
  eqJSON(val('!true;'), false, 'logical not');
  eqJSON(val('!!0;'), false, '0 is falsy');
  eqJSON(val('!"";'), true, 'empty string is falsy');
  ok(err('2 ** 3;') !== null, '** is not a valid operator → error');
})();

// ─────────────────────────────────────────────────── 3. strings & comparison ──
(() => {
  eqJSON(val('"foo" + "bar";'), 'foobar', 'string concat');
  eqJSON(val('"n=" + 42;'), 'n=42', 'string + number coerces');
  eqJSON(val('1 + "x" + 2;'), '1x2', 'mixed concat');
  eqJSON(val('"apple" < "banana";'), true, 'string comparison <');
  eqJSON(val('"a" == "a";'), true, 'string equality');
  eqJSON(val('"a" != "b";'), true, 'string inequality');
  eqJSON(val('1 == "1";'), false, 'number != string (no coercion in ==)');
  eqJSON(val('nil == nil;'), true, 'nil == nil');
  eqJSON(val('nil == false;'), false, 'nil != false');
})();

// ─────────────────────────────────────────────────── 4. logical short-circuit ──
(() => {
  eqJSON(val('true && 5;'), 5, '&& returns right when left truthy');
  eqJSON(val('false && 5;'), false, '&& short-circuits to left when falsy');
  eqJSON(val('nil || "fallback";'), 'fallback', '|| returns right when left falsy');
  eqJSON(val('7 || crash;'), 7, '|| does not evaluate right when left truthy (no undefined var error)');
  eqJSON(val('false && crash;'), false, '&& does not evaluate right when left falsy');
})();

// ─────────────────────────────────────────────────── 5. variables & assignment ──
(() => {
  eqJSON(val('let x = 10; x;'), 10, 'let then read');
  eqJSON(val('let x = 1; x = 2; x;'), 2, 'reassignment');
  eqJSON(val('let x = 5; x += 3; x;'), 8, 'compound += ');
  eqJSON(val('let x = 10; x -= 4; x -= 1; x;'), 5, 'compound -= chained');
  eqJSON(val('let x = 3; x *= 4; x;'), 12, 'compound *=');
  eqJSON(val('let x = 20; x /= 5; x;'), 4, 'compound /=');
  ok(err('y = 5;').message.includes('undefined'), 'assign to undefined var errors');
  ok(err('5 = 3;') !== null, 'assign to non-lvalue errors');
})();

// ─────────────────────────────────────────────────── 6. control flow ──
(() => {
  eqJSON(val('if (true) 1; else 2;'), 1, 'if true branch');
  eqJSON(val('let r = 0; if (false) r = 1; else r = 2; r;'), 2, 'else branch');
  eqJSON(val('let r = 0; if (1 < 2) { r = 10; } r;'), 10, 'if with block');
  eqJSON(out('let i = 0; while (i < 3) { print(i); i += 1; }'), '0\n1\n2', 'while loop');
  eqJSON(out('for (let i = 0; i < 3; i += 1) print(i);'), '0\n1\n2', 'C-style for loop');
  eqJSON(val('let s = 0; for (let i = 1; i <= 5; i += 1) s += i; s;'), 15, 'for accumulates sum');
  // break / continue
  eqJSON(out('for (let i = 0; i < 10; i += 1) { if (i == 3) break; print(i); }'), '0\n1\n2', 'break exits loop');
  eqJSON(out('for (let i = 0; i < 5; i += 1) { if (i % 2 == 0) continue; print(i); }'), '1\n3', 'continue skips');
  eqJSON(out('let i = 0; while (true) { i += 1; if (i > 2) break; print(i); }'), '1\n2', 'break in while');
})();

// ─────────────────────────────────────────────────── 7. functions, closures, recursion ──
(() => {
  eqJSON(val('fn add(a, b) { return a + b; } add(2, 3);'), 5, 'named function declaration');
  eqJSON(val('let sq = fn(x) { return x * x; }; sq(9);'), 81, 'function expression assigned to let');
  eqJSON(val('let f = fn(x) { x + 1; }; f(4);'), null, 'no return → nil (last expr not auto-returned)');
  // recursion: factorial
  eqJSON(val('fn fact(n) { if (n <= 1) return 1; return n * fact(n - 1); } fact(6);'), 720, 'recursive factorial');
  // recursion: fibonacci
  eqJSON(val('fn fib(n) { if (n < 2) return n; return fib(n-1) + fib(n-2); } fib(10);'), 55, 'recursive fibonacci');
  // closure captures environment
  eqJSON(val(`
    fn makeCounter() {
      let count = 0;
      return fn() { count += 1; return count; };
    }
    let c = makeCounter();
    c(); c(); c();
  `), 3, 'closure keeps private mutable state');
  // two counters are independent
  eqJSON(val(`
    fn makeCounter() { let n = 0; return fn() { n += 1; return n; }; }
    let a = makeCounter(); let b = makeCounter();
    a(); a(); b();
    [a(), b()];
  `), [3, 2], 'independent closures');
  // closure over loop-created values (adder factory)
  eqJSON(val('fn adder(x) { return fn(y) { return x + y; }; } let add5 = adder(5); add5(10);'), 15, 'curried adder closure');
  // higher-order: pass a function as an argument
  eqJSON(val(`
    fn apply(f, x) { return f(x); }
    apply(fn(n) { return n * 3; }, 7);
  `), 21, 'function passed as argument');
  // arity checking
  ok(err('fn f(a, b) { return a; } f(1);').message.includes('expects 2'), 'arity mismatch errors');
})();

// ─────────────────────────────────────────────────── 8. arrays ──
(() => {
  eqJSON(val('[1, 2, 3];'), [1, 2, 3], 'array literal');
  eqJSON(val('[1, 2, 3][1];'), 2, 'array indexing');
  eqJSON(val('[10, 20, 30][-1];'), 30, 'negative index from end');
  eqJSON(val('let a = [1,2,3]; a[0] = 99; a;'), [99, 2, 3], 'index assignment');
  eqJSON(val('len([1,2,3,4]);'), 4, 'len of array');
  eqJSON(val('let a = [1]; push(a, 2); push(a, 3); a;'), [1, 2, 3], 'push mutates');
  eqJSON(val('let a = [1,2,3]; pop(a); a;'), [1, 2], 'pop mutates');
  eqJSON(val('let a = [1,2,3]; pop(a);'), 3, 'pop returns removed value');
  eqJSON(val('[1,2] + [3,4];'), [1, 2, 3, 4], 'array concat with +');
  eqJSON(val('[1,2,3] == [1,2,3];'), true, 'deep array equality');
  eqJSON(val('[1,2] == [1,2,3];'), false, 'array equality length mismatch');
  eqJSON(val('["a", [1, 2], true];'), ['a', [1, 2], true], 'nested & mixed array');
  ok(err('[1,2,3][5];').message.includes('out of range'), 'out-of-range index errors');
  // array as a stack-ish sum using while
  eqJSON(val(`
    let a = [5, 10, 15, 20];
    let total = 0;
    for (let i = 0; i < len(a); i += 1) total += a[i];
    total;
  `), 50, 'iterate array and sum');
})();

// ─────────────────────────────────────────────────── 9. builtins ──
(() => {
  eqJSON(val('str(42);'), '42', 'str(number)');
  eqJSON(val('str(true);'), 'true', 'str(bool)');
  eqJSON(val('str([1,2]);'), '[1, 2]', 'str(array)');
  eqJSON(val('num("3.5");'), 3.5, 'num(string)');
  eqJSON(val('num(true);'), 1, 'num(bool)');
  eqJSON(val('type(42);'), 'number', 'type number');
  eqJSON(val('type("x");'), 'string', 'type string');
  eqJSON(val('type([1]);'), 'array', 'type array');
  eqJSON(val('type(nil);'), 'nil', 'type nil');
  eqJSON(val('type(fn(){});'), 'function', 'type function');
  eqJSON(val('floor(3.9);'), 3, 'floor');
  eqJSON(val('ceil(3.1);'), 4, 'ceil');
  eqJSON(val('round(2.5);'), 3, 'round');
  eqJSON(val('abs(-7);'), 7, 'abs');
  eqJSON(val('sqrt(144);'), 12, 'sqrt');
  eqJSON(val('min(3, 1, 2);'), 1, 'min variadic');
  eqJSON(val('max(3, 1, 9, 2);'), 9, 'max variadic');
  eqJSON(val('upper("abc");'), 'ABC', 'upper');
  eqJSON(val('lower("ABC");'), 'abc', 'lower');
  eqJSON(val('split("a,b,c", ",");'), ['a', 'b', 'c'], 'split');
  eqJSON(val('split("abc", "");'), ['a', 'b', 'c'], 'split empty → chars');
  eqJSON(val('join(["a","b","c"], "-");'), 'a-b-c', 'join');
  eqJSON(val('slice([1,2,3,4,5], 1, 3);'), [2, 3], 'slice array');
  eqJSON(val('slice("hello", 1, 4);'), 'ell', 'slice string');
  eqJSON(val('range(4);'), [0, 1, 2, 3], 'range(n)');
  eqJSON(val('range(2, 5);'), [2, 3, 4], 'range(start, end)');
  eqJSON(val('range(0, 10, 2);'), [0, 2, 4, 6, 8], 'range(start, end, step)');
  eqJSON(val('range(5, 0, -1);'), [5, 4, 3, 2, 1], 'range descending');
  eqJSON(val('"hello"[1];'), 'e', 'string indexing');
  eqJSON(val('len("hello");'), 5, 'len of string');
})();

// ─────────────────────────────────────────────────── 10. scope ──
(() => {
  // block scope: inner let does not leak
  eqJSON(val('let x = 1; { let x = 2; } x;'), 1, 'block shadows without leaking');
  // inner block can mutate outer variable
  eqJSON(val('let x = 1; { x = 5; } x;'), 5, 'block mutates outer var');
  // function body has its own scope
  eqJSON(val('let x = 1; fn f() { let x = 99; return x; } f(); x;'), 1, 'function scope isolated');
  // lexical (not dynamic) scoping
  eqJSON(val(`
    let x = "global";
    fn show() { return x; }
    fn caller() { let x = "local"; return show(); }
    caller();
  `), 'global', 'lexical scoping: show() sees global x');
})();

// ─────────────────────────────────────────────────── 11. errors & positions ──
(() => {
  const e1 = err('let x = ;');
  ok(e1 instanceof M.MicaError, 'syntax error is a MicaError');
  ok(e1.line === 1, `syntax error has a line (${e1.line})`);

  const e2 = err('1 +\n  2 +\n  foo;');
  ok(e2.message.includes('undefined') && e2.line === 3, `undefined var reports correct line (${e2.line})`);

  const e3 = err('1 / 0;');
  ok(e3.message.includes('division by zero'), 'division by zero message');

  const e4 = err('"a" - 1;');
  ok(e4.message.includes('needs numbers'), 'type error on bad arithmetic');

  const e5 = err('foo();');
  ok(e5.message.includes('undefined'), 'calling undefined var errors');

  const e6 = err('let f = 5; f();');
  ok(e6.message.includes('not callable'), 'calling a non-function errors');

  const e7 = err('"abc"[10];');
  ok(e7.message.includes('out of range'), 'string index out of range');

  // format() produces a caret line
  const e8 = err('let x = @;');
  const formatted = e8.format('let x = @;');
  ok(formatted.includes('^') && formatted.includes('line 1'), 'error .format() includes caret and position');

  // step limit guards infinite loops
  const e9 = (() => { try { M.run('while (true) {}', { maxSteps: 10000 }); return null; } catch (e) { return e; } })();
  ok(e9 && e9.message.includes('step limit'), 'infinite loop is caught by step limit');
})();

// ─────────────────────────────────────────────────── 12. end-to-end programs ──
(() => {
  // FizzBuzz
  const fizz = out(`
    for (let i = 1; i <= 15; i += 1) {
      if (i % 15 == 0) print("FizzBuzz");
      else if (i % 3 == 0) print("Fizz");
      else if (i % 5 == 0) print("Buzz");
      else print(i);
    }
  `);
  eqJSON(fizz, '1\n2\nFizz\n4\nBuzz\nFizz\n7\n8\nFizz\nBuzz\n11\nFizz\n13\n14\nFizzBuzz', 'FizzBuzz program');

  // map/filter/reduce built in the language itself
  const prog = `
    fn map(a, f) {
      let out = [];
      for (let i = 0; i < len(a); i += 1) push(out, f(a[i]));
      return out;
    }
    fn filter(a, pred) {
      let out = [];
      for (let i = 0; i < len(a); i += 1) { if (pred(a[i])) push(out, a[i]); }
      return out;
    }
    fn reduce(a, f, acc) {
      for (let i = 0; i < len(a); i += 1) acc = f(acc, a[i]);
      return acc;
    }
    let nums = range(1, 11);
    let evens = filter(nums, fn(n) { return n % 2 == 0; });
    let doubled = map(evens, fn(n) { return n * 2; });
    reduce(doubled, fn(a, b) { return a + b; }, 0);
  `;
  // evens = 2,4,6,8,10 ; doubled = 4,8,12,16,20 ; sum = 60
  eqJSON(val(prog), 60, 'map/filter/reduce written in Mica');

  // recursive, closure-based memoized fib
  eqJSON(val(`
    fn makeMemoFib() {
      let cache = [0, 1];
      fn fib(n) {
        if (n < len(cache)) return cache[n];
        let v = fib(n-1) + fib(n-2);
        push(cache, v);
        return v;
      }
      return fib;
    }
    let f = makeMemoFib();
    f(20);
  `), 6765, 'memoized fib via closure + array cache');

  // string processing: reverse words
  eqJSON(val(`
    fn reverse(a) {
      let out = [];
      for (let i = len(a) - 1; i >= 0; i -= 1) push(out, a[i]);
      return out;
    }
    join(reverse(split("the quick brown fox", " ")), " ");
  `), 'fox brown quick the', 'reverse words');
})();

// ─────────────────────────────────────────────────── report ──
console.log(`\nmini-lang (Mica) tests: ${passed} passed, ${failed} failed`);
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
}
process.exit(0);
