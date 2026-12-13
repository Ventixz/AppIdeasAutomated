/*
 * tests.js — dependency-free test suite for the Pascal-subset interpreter.
 *
 *   node tests.js
 *
 * No framework: a tiny harness counts assertions and prints a summary. Covers
 * the lexer, parser, semantic analyzer and interpreter, plus fuzz runs that
 * check arithmetic and expression evaluation against a reference oracle.
 */
'use strict';
const I = require('./interpreter-core.js');

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; failures.push(msg); if (failures.length <= 40) console.error('  ✗ ' + msg); }
}
function eq(a, b, msg) { ok(a === b, `${msg} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
function section(name) { console.log('\n' + name); }

// run helper
const run = (src, opts) => I.run(src, opts);
const prog = (body, decls) => `PROGRAM T; ${decls || ''} BEGIN ${body} END.`;

// throws-with-kind helper
function throwsKind(fn, kind, label) {
  try { fn(); ok(false, `${label} — expected ${kind}Error, but nothing was thrown`); }
  catch (e) {
    if (e instanceof I.InterpError) ok(e.kind === kind, `${label} — expected ${kind}Error, got ${e.kind}Error: ${e.message}`);
    else ok(false, `${label} — threw non-InterpError: ${e && e.message}`);
  }
}

/* ===================== Lexer ===================== */
section('Lexer');
{
  const toks = I.tokenize('PROGRAM x; BEGIN a := 3 + 4.5 * (b DIV 2) END.');
  const types = toks.map((t) => t.type);
  ok(types[0] === I.T.PROGRAM, 'first token is PROGRAM');
  ok(types.indexOf(I.T.ASSIGN) !== -1, 'has ASSIGN token');
  ok(types.indexOf(I.T.REAL_CONST) !== -1, 'has REAL_CONST token');
  ok(types.indexOf(I.T.DIV) !== -1, 'DIV keyword lexed');
  eq(toks[toks.length - 1].type, I.T.EOF, 'ends with EOF');

  // numbers
  const n = I.tokenize('42 3.14 0 100');
  eq(n[0].type, I.T.INTEGER_CONST, 'int const type'); eq(n[0].value, 42, 'int const value');
  eq(n[1].type, I.T.REAL_CONST, 'real const type'); eq(n[1].value, 3.14, 'real const value');

  // strings with doubled-quote escape
  const s = I.tokenize("'hello' 'it''s'");
  eq(s[0].type, I.T.STRING_CONST, 'string const type'); eq(s[0].value, 'hello', 'string value');
  eq(s[1].value, "it's", "doubled '' becomes single quote");

  // case-insensitive keywords, lowercased identifiers
  const c = I.tokenize('Program Begin End WHILE myVar');
  eq(c[0].type, I.T.PROGRAM, 'Program (mixed case) → PROGRAM');
  eq(c[3].type, I.T.WHILE, 'WHILE keyword');
  eq(c[4].type, I.T.ID, 'identifier type'); eq(c[4].value, 'myvar', 'identifier folded to lower');

  // comments
  const cm = I.tokenize('a { brace comment } := (* paren comment *) 1');
  eq(cm.filter((t) => t.type !== I.T.EOF).length, 3, 'comments skipped: a := 1');

  // multi-char operators
  const ops = I.tokenize(':= <> <= >= < > = + - * /');
  const expect = [I.T.ASSIGN, I.T.NE, I.T.LE, I.T.GE, I.T.LT, I.T.GT, I.T.EQ, I.T.PLUS, I.T.MINUS, I.T.MUL, I.T.FLOAT_DIV];
  for (let i = 0; i < expect.length; i++) eq(ops[i].type, expect[i], `operator ${expect[i]}`);

  // line/column tracking
  const lc = I.tokenize('a\n  b');
  eq(lc[0].line, 1, 'token a on line 1');
  eq(lc[1].line, 2, 'token b on line 2');
  eq(lc[1].column, 3, 'token b at column 3');

  // lexer errors
  throwsKind(() => I.tokenize('{ unterminated'), 'Lexer', 'unterminated brace comment');
  throwsKind(() => I.tokenize("'unterminated"), 'Lexer', 'unterminated string');
  throwsKind(() => I.tokenize('a @ b'), 'Lexer', 'unexpected character @');
}

/* ===================== Parser ===================== */
section('Parser');
{
  const t = I.parse('PROGRAM p; VAR x: INTEGER; BEGIN x := 1 END.');
  ok(t instanceof I.Program, 'parse returns Program');
  eq(t.name, 'p', 'program name');
  ok(t.block instanceof I.Block, 'has a Block');
  eq(t.block.declarations.length, 1, 'one var decl');

  // precedence: 2 + 3 * 4 → 2 + (3*4)
  const r1 = run(prog('writeln(2 + 3 * 4)'));
  eq(r1.output, '14', 'precedence * over +');
  const r2 = run(prog('writeln((2 + 3) * 4)'));
  eq(r2.output, '20', 'parens override precedence');
  const r3 = run(prog('writeln(2 - 3 - 4)'));
  eq(r3.output, '-5', 'left-assoc subtraction');
  const r4 = run(prog('writeln(100 DIV 10 DIV 2)'));
  eq(r4.output, '5', 'left-assoc DIV');

  // unary
  eq(run(prog('writeln(-5 + 3)')).output, '-2', 'unary minus');
  eq(run(prog('writeln(- - 5)')).output, '5', 'double unary minus');
  eq(run(prog('writeln(5 - - 3)')).output, '8', 'binary minus then unary minus');

  // parser errors
  throwsKind(() => I.parse('VAR x: INTEGER; BEGIN END.'), 'Parser', 'missing PROGRAM');
  throwsKind(() => I.parse('PROGRAM p BEGIN END.'), 'Parser', 'missing semicolon after name');
  throwsKind(() => I.parse('PROGRAM p; BEGIN x := END.'), 'Parser', 'missing expression');
  throwsKind(() => I.parse('PROGRAM p; BEGIN END'), 'Parser', 'missing final dot');
  throwsKind(() => I.parse('PROGRAM p; BEGIN END. extra'), 'Parser', 'trailing input after program');
  throwsKind(() => I.parse('PROGRAM p; VAR x: FLOAT; BEGIN END.'), 'Parser', 'unknown type name');
}

/* ===================== Arithmetic & number semantics ===================== */
section('Arithmetic & numeric types');
{
  eq(run(prog('writeln(7 DIV 2)')).output, '3', 'integer DIV truncates');
  eq(run(prog('writeln(7 / 2)')).output, '3.5', 'float / yields real');
  eq(run(prog('writeln(7 MOD 3)')).output, '1', 'MOD');
  eq(run(prog('writeln(-7 DIV 2)')).output, '-3', 'DIV truncates toward zero');
  eq(run(prog('writeln(-7 MOD 3)')).output, '-1', 'MOD sign follows dividend (trunc)');
  eq(run(prog('writeln(2 + 3)')).output, '5', 'int + int = int');
  eq(run(prog('writeln(2 + 3.0)')).output, '5.0', 'int + real = real (shows point)');
  eq(run(prog('writeln(10 * 10 * 10)')).output, '1000', 'multiplication chain');

  // real formatting
  eq(run(prog('writeln(1.0 / 4.0)')).output, '0.25', 'real formatting 0.25');
  eq(run(prog('writeln(1.0 / 3.0)')).output.slice(0, 5), '0.333', 'real 1/3 prints decimals');

  // division by zero
  throwsKind(() => run(prog('writeln(1 DIV 0)')), 'Runtime', 'DIV by zero');
  throwsKind(() => run(prog('writeln(1 / 0)')), 'Runtime', 'float div by zero');
  throwsKind(() => run(prog('writeln(1 MOD 0)')), 'Runtime', 'MOD by zero');
}

/* ===================== Booleans & comparisons ===================== */
section('Booleans & comparisons');
{
  eq(run(prog('writeln(3 < 5)')).output, 'TRUE', '3 < 5');
  eq(run(prog('writeln(3 > 5)')).output, 'FALSE', '3 > 5');
  eq(run(prog('writeln(5 = 5)')).output, 'TRUE', '5 = 5');
  eq(run(prog('writeln(5 <> 5)')).output, 'FALSE', '5 <> 5');
  eq(run(prog('writeln(5 <= 5)')).output, 'TRUE', '5 <= 5');
  eq(run(prog('writeln(true AND false)')).output, 'FALSE', 'and');
  eq(run(prog('writeln(true OR false)')).output, 'TRUE', 'or');
  eq(run(prog('writeln(NOT true)')).output, 'FALSE', 'not');
  eq(run(prog('writeln((1 < 2) AND (2 < 3))')).output, 'TRUE', 'chained and');
  eq(run(prog('writeln(NOT (1 = 2))')).output, 'TRUE', 'not of comparison');

  // short-circuit: right side with a div-by-zero must not run
  eq(run(prog('writeln(false AND (1 DIV 0 = 0))')).output, 'FALSE', 'AND short-circuits');
  eq(run(prog('writeln(true OR (1 DIV 0 = 0))')).output, 'TRUE', 'OR short-circuits');

  // comparison across int/real
  eq(run(prog('writeln(2 = 2.0)')).output, 'TRUE', 'int equals real');
  eq(run(prog('writeln(2.5 > 2)')).output, 'TRUE', 'real > int');

  // string comparison / concat
  eq(run(prog("writeln('ab' + 'cd')")).output, 'abcd', 'string concat');
  eq(run(prog("writeln('ab' = 'ab')")).output, 'TRUE', 'string equals');
  eq(run(prog("writeln('ab' < 'ac')")).output, 'TRUE', 'string ordering');

  // type errors
  throwsKind(() => run(prog('writeln(1 AND 2)')), 'Runtime', 'AND on ints');
  throwsKind(() => run(prog("writeln(1 + 'x')")), 'Runtime', 'int + string');
  throwsKind(() => run(prog("IF 1 THEN writeln('x')")), 'Runtime', 'non-boolean IF condition');
}

/* ===================== Variables & assignment ===================== */
section('Variables & assignment');
{
  const r = run('PROGRAM p; VAR a, b, c: INTEGER; BEGIN a := 2; b := 3; c := a * b + 1 END.');
  eq(r.globals.a, '2', 'a'); eq(r.globals.b, '3', 'b'); eq(r.globals.c, '7', 'c = a*b+1');

  // int widens to real on assignment to a REAL var
  const w = run('PROGRAM p; VAR x: REAL; BEGIN x := 5 END.');
  eq(w.globals.x, '5.0', 'int widens to real slot');

  // real into int slot: error if not integral, ok if integral
  throwsKind(() => run('PROGRAM p; VAR x: INTEGER; BEGIN x := 2.5 END.'), 'Runtime', 'real 2.5 into int slot');
  eq(run('PROGRAM p; VAR x: INTEGER; BEGIN x := 6.0 / 2.0 END.').globals.x, '3', 'integral real into int slot ok');

  // multiple declaration groups
  const m = run('PROGRAM p; VAR x: INTEGER; VAR y: REAL; BEGIN x := 1; y := 2 END.');
  eq(m.globals.x, '1', 'x from first group'); eq(m.globals.y, '2.0', 'y from second group');

  // semantic: undeclared / duplicate
  throwsKind(() => run('PROGRAM p; BEGIN q := 1 END.'), 'Semantic', 'assign to undeclared');
  throwsKind(() => run('PROGRAM p; VAR x: INTEGER; BEGIN y := x END.'), 'Semantic', 'read undeclared in expr');
  throwsKind(() => run('PROGRAM p; VAR x: INTEGER; x: REAL; BEGIN END.'), 'Semantic', 'duplicate declaration');
}

/* ===================== Control flow ===================== */
section('Control flow');
{
  eq(run(prog("IF 3 > 2 THEN writeln('yes') ELSE writeln('no')")).output, 'yes', 'if-then taken');
  eq(run(prog("IF 3 < 2 THEN writeln('yes') ELSE writeln('no')")).output, 'no', 'else taken');
  eq(run(prog("IF 3 < 2 THEN writeln('yes')")).output, '', 'if with no else, false → no output');

  // dangling else binds to nearest if
  const de = run(prog("IF true THEN IF false THEN writeln('a') ELSE writeln('b')"));
  eq(de.output, 'b', 'dangling else binds to inner if');

  // while loop sum
  const s = run('PROGRAM p; VAR i, s: INTEGER; BEGIN i := 1; s := 0; WHILE i <= 100 DO BEGIN s := s + i; i := i + 1 END END.');
  eq(s.globals.s, '5050', 'while: sum 1..100 = 5050');

  // nested loops: multiplication count
  const nl = run('PROGRAM p; VAR i, j, c: INTEGER; BEGIN c := 0; i := 1; WHILE i <= 3 DO BEGIN j := 1; WHILE j <= 4 DO BEGIN c := c + 1; j := j + 1 END; i := i + 1 END END.');
  eq(nl.globals.c, '12', 'nested while runs 3*4 times');

  // while that never enters
  eq(run('PROGRAM p; VAR i: INTEGER; BEGIN i := 10; WHILE i < 0 DO i := i + 1 END.').globals.i, '10', 'while body skipped when false');

  // step limit guards infinite loop
  throwsKind(() => run('PROGRAM p; VAR i: INTEGER; BEGIN i := 0; WHILE true DO i := i + 1 END.', { maxSteps: 10000 }), 'Runtime', 'infinite loop hits step limit');
}

/* ===================== Procedures & functions ===================== */
section('Procedures & functions');
{
  // procedure with output
  const p = run(`PROGRAM p; PROCEDURE greet(n: STRING); BEGIN writeln('hi ' + n) END; BEGIN greet('sam'); greet('max') END.`);
  eq(p.output, 'hi sam\nhi max', 'procedure called twice');

  // function returns via name-assignment
  const sq = run(`PROGRAM p; VAR r: INTEGER; FUNCTION square(x: INTEGER): INTEGER; BEGIN square := x * x END; BEGIN r := square(7) END.`);
  eq(sq.globals.r, '49', 'function square(7) = 49');

  // recursion: factorial
  const f = run(`PROGRAM p; VAR r: INTEGER; FUNCTION fact(n: INTEGER): INTEGER; BEGIN IF n <= 1 THEN fact := 1 ELSE fact := n * fact(n - 1) END; BEGIN r := fact(6) END.`);
  eq(f.globals.r, '720', 'fact(6) = 720');

  // recursion: fibonacci
  const fib = run(`PROGRAM p; VAR r: INTEGER; FUNCTION fib(n: INTEGER): INTEGER; BEGIN IF n < 2 THEN fib := n ELSE fib := fib(n-1) + fib(n-2) END; BEGIN r := fib(15) END.`);
  eq(fib.globals.r, '610', 'fib(15) = 610');

  // recursion: gcd (mutual use of MOD)
  const gcd = run(`PROGRAM p; VAR r: INTEGER; FUNCTION gcd(a, b: INTEGER): INTEGER; BEGIN IF b = 0 THEN gcd := a ELSE gcd := gcd(b, a MOD b) END; BEGIN r := gcd(48, 36) END.`);
  eq(gcd.globals.r, '12', 'gcd(48,36) = 12');

  // two params, local does not leak to globals
  const loc = run(`PROGRAM p; VAR g: INTEGER; PROCEDURE work(a, b: INTEGER); VAR t: INTEGER; BEGIN t := a + b; g := t END; BEGIN g := 0; work(10, 5) END.`);
  eq(loc.globals.g, '15', 'global updated from proc');
  ok(!('t' in loc.globals) && !('a' in loc.globals), 'locals/params do not leak to globals');

  // global fallback: procedure reads a global it does not shadow
  const gf = run(`PROGRAM p; VAR base: INTEGER; VAR out: INTEGER; FUNCTION addBase(x: INTEGER): INTEGER; BEGIN addBase := x + base END; BEGIN base := 100; out := addBase(5) END.`);
  eq(gf.globals.out, '105', 'function reads global via fallback');

  // local shadows global
  const sh = run(`PROGRAM p; VAR x: INTEGER; FUNCTION f(x: INTEGER): INTEGER; BEGIN f := x * 2 END; BEGIN x := 99; x := f(3) END.`);
  eq(sh.globals.x, '6', 'param x shadows global x inside f');

  // real-returning function, int arg widens
  const rr = run(`PROGRAM p; VAR r: REAL; FUNCTION half(x: REAL): REAL; BEGIN half := x / 2 END; BEGIN r := half(5) END.`);
  eq(rr.globals.r, '2.5', 'real function with widened int arg');

  // semantic: arity + kind errors
  throwsKind(() => run(`PROGRAM p; PROCEDURE a(x: INTEGER); BEGIN END; BEGIN a() END.`), 'Semantic', 'too few args');
  throwsKind(() => run(`PROGRAM p; PROCEDURE a(x: INTEGER); BEGIN END; BEGIN a(1, 2) END.`), 'Semantic', 'too many args');
  throwsKind(() => run(`PROGRAM p; VAR r: INTEGER; FUNCTION f: INTEGER; BEGIN f := 1 END; BEGIN f END.`), 'Semantic', 'calling function as statement');
  throwsKind(() => run(`PROGRAM p; VAR r: INTEGER; PROCEDURE q; BEGIN END; BEGIN r := q() END.`), 'Semantic', 'calling procedure in expression');
  throwsKind(() => run(`PROGRAM p; BEGIN nope(1) END.`), 'Semantic', 'call to undeclared');

  // argument type error at runtime
  throwsKind(() => run(`PROGRAM p; PROCEDURE a(x: INTEGER); BEGIN END; BEGIN a(2.5) END.`), 'Runtime', 'non-integral real arg to int param');
}

/* ===================== Output (write/writeln) ===================== */
section('Output');
{
  eq(run(prog("write('a'); write('b'); writeln('c')")).output, 'abc', 'write concatenates, writeln ends line');
  eq(run(prog("writeln('line1'); writeln('line2')")).output, 'line1\nline2', 'two lines');
  eq(run(prog("writeln()")).output, '', 'empty writeln makes a blank line');
  const multi = run(prog("writeln(1, ' ', 2, ' ', 3)"));
  eq(multi.output, '1 2 3', 'writeln with mixed args');
  const lines = run(prog("writeln('a'); writeln('b'); write('c')"));
  eq(lines.outputLines.length, 3, 'three output lines incl. partial');
  eq(lines.outputLines[2], 'c', 'partial last line present');
}

/* ===================== Larger end-to-end programs ===================== */
section('End-to-end programs');
{
  // FizzBuzz 1..15
  const fb = run(`
    PROGRAM fizzbuzz;
    VAR i: INTEGER;
    BEGIN
      i := 1;
      WHILE i <= 15 DO
      BEGIN
        IF (i MOD 15) = 0 THEN writeln('FizzBuzz')
        ELSE IF (i MOD 3) = 0 THEN writeln('Fizz')
        ELSE IF (i MOD 5) = 0 THEN writeln('Buzz')
        ELSE writeln(i);
        i := i + 1
      END
    END.`);
  eq(fb.outputLines.join(','), '1,2,Fizz,4,Buzz,Fizz,7,8,Fizz,Buzz,11,Fizz,13,14,FizzBuzz', 'FizzBuzz 1..15');

  // primality by trial division, using a boolean function
  const primes = run(`
    PROGRAM primes;
    VAR n: INTEGER; VAR count: INTEGER;
    FUNCTION isPrime(k: INTEGER): BOOLEAN;
    VAR d: INTEGER; VAR p: BOOLEAN;
    BEGIN
      IF k < 2 THEN p := false
      ELSE
      BEGIN
        p := true;
        d := 2;
        WHILE (d * d <= k) AND p DO
        BEGIN
          IF (k MOD d) = 0 THEN p := false;
          d := d + 1
        END
      END;
      isPrime := p
    END;
    BEGIN
      count := 0;
      n := 2;
      WHILE n <= 30 DO
      BEGIN
        IF isPrime(n) THEN count := count + 1;
        n := n + 1
      END
    END.`);
  eq(primes.globals.count, '10', '10 primes below 31');

  // power via recursion, real result
  const pw = run(`
    PROGRAM powdemo;
    VAR r: REAL;
    FUNCTION power(base: REAL; exp: INTEGER): REAL;
    BEGIN
      IF exp = 0 THEN power := 1.0
      ELSE power := base * power(base, exp - 1)
    END;
    BEGIN r := power(2.0, 10) END.`);
  eq(pw.globals.r, '1024.0', '2^10 = 1024.0 via recursion');
}

/* ===================== Fuzz: arithmetic oracle ===================== */
section('Fuzz — integer arithmetic vs. reference oracle');
{
  // deterministic PRNG so failures reproduce
  let seed = 0x2545f4914f6cdd1d >>> 0;
  function rnd() { seed ^= seed << 13; seed >>>= 0; seed ^= seed >> 17; seed ^= seed << 5; seed >>>= 0; return seed / 0xffffffff; }
  const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

  const ops = ['+', '-', '*', 'DIV', 'MOD'];
  let runs = 0;
  for (let k = 0; k < 1500; k++) {
    // build a small expression of 2-4 integer terms
    const terms = ri(2, 4);
    let parts = [];
    for (let i = 0; i < terms; i++) parts.push(ri(-50, 50));
    let chosen = [];
    for (let i = 0; i < terms - 1; i++) chosen.push(ops[ri(0, ops.length - 1)]);
    // avoid div/mod by zero by ensuring the following term is non-zero
    let exprJs = '';
    let exprPas = '';
    for (let i = 0; i < terms; i++) {
      let term = parts[i];
      if (i > 0) {
        const op = chosen[i - 1];
        if ((op === 'DIV' || op === 'MOD') && term === 0) { term = 1; parts[i] = 1; }
        exprPas += ' ' + op + ' ';
        exprJs += (op === 'DIV' ? '#DIV#' : op === 'MOD' ? '#MOD#' : op);
      }
      // wrap negatives in parens for valid Pascal (unary binds in factor)
      const t = term < 0 ? `(${term})` : `${term}`;
      exprPas += t; exprJs += `${term}`;
    }
    // reference: evaluate left-to-right with same precedence by reusing JS with
    // a Pascal-faithful DIV/MOD; to keep precedence identical we just compute via
    // our own small evaluator that honors * / DIV MOD over + -.
    const ref = refEval(parts, chosen);
    let got;
    try { got = run(prog(`writeln(${exprPas})`)); } catch (e) {
      ok(false, `fuzz arithmetic threw for "${exprPas}": ${e.message}`); continue;
    }
    eq(Number(got.output), ref, `fuzz arithmetic "${exprPas}"`);
    runs++;
  }
  ok(runs > 1400, `ran ${runs} arithmetic fuzz cases`);

  // a precedence-faithful reference evaluator over the SAME grammar
  function refEval(terms, operators) {
    // first pass: * / DIV MOD
    let vals = [terms[0]];
    let addOps = [];
    for (let i = 0; i < operators.length; i++) {
      const op = operators[i]; const next = terms[i + 1];
      if (op === '*' || op === 'DIV' || op === 'MOD') {
        const a = vals.pop();
        if (op === '*') vals.push(a * next);
        else if (op === 'DIV') vals.push(Math.trunc(a / next));
        else vals.push(a - Math.trunc(a / next) * next);
      } else { addOps.push(op); vals.push(next); }
    }
    let acc = vals[0];
    for (let i = 0; i < addOps.length; i++) acc = addOps[i] === '+' ? acc + vals[i + 1] : acc - vals[i + 1];
    return acc;
  }
}

/* ===================== Fuzz: boolean expression oracle ===================== */
section('Fuzz — boolean/relational vs. reference');
{
  let seed = 123456789 >>> 0;
  function rnd() { seed ^= seed << 13; seed >>>= 0; seed ^= seed >> 17; seed ^= seed << 5; seed >>>= 0; return seed / 0xffffffff; }
  const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const cmp = [['<', (a, b) => a < b], ['>', (a, b) => a > b], ['<=', (a, b) => a <= b], ['>=', (a, b) => a >= b], ['=', (a, b) => a === b], ['<>', (a, b) => a !== b]];
  let runs = 0;
  for (let k = 0; k < 1000; k++) {
    const a = ri(-10, 10), b = ri(-10, 10), c = ri(-10, 10), d = ri(-10, 10);
    const [s1, f1] = cmp[ri(0, 5)];
    const [s2, f2] = cmp[ri(0, 5)];
    const useAnd = rnd() < 0.5;
    const pas = `(${a} ${s1} ${b}) ${useAnd ? 'AND' : 'OR'} (${c} ${s2} ${d})`;
    const ref = useAnd ? (f1(a, b) && f2(c, d)) : (f1(a, b) || f2(c, d));
    const got = run(prog(`writeln(${pas})`)).output;
    eq(got, ref ? 'TRUE' : 'FALSE', `fuzz boolean "${pas}"`);
    runs++;
  }
  ok(runs === 1000, `ran ${runs} boolean fuzz cases`);
}

/* ===================== analyze() surface ===================== */
section('analyze()/parse() surface');
{
  const tree = I.analyze('PROGRAM p; VAR x: INTEGER; FUNCTION f(a: INTEGER): INTEGER; BEGIN f := a END; BEGIN x := f(3) END.');
  ok(tree instanceof I.Program, 'analyze returns the checked Program');
  ok(tree.scope instanceof I.ScopedSymbolTable, 'global scope attached by analyzer');
  ok(tree.scope.lookup('f') instanceof I.FuncSymbol, 'function symbol registered globally');
  ok(tree.scope.lookup('x') instanceof I.VarSymbol, 'var symbol registered globally');
}

/* ===================== Summary ===================== */
console.log(`\n${'='.repeat(48)}`);
console.log(`Interpreter test suite: ${passed} passed, ${failed} failed  (${passed + failed} assertions)`);
if (failed) {
  console.log(`\nFirst ${Math.min(failures.length, 40)} failures listed above.`);
  process.exit(1);
} else {
  console.log('All assertions passed. ✔');
}
