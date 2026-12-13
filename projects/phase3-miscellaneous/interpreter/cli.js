#!/usr/bin/env node
/*
 * cli.js — a terminal front end for the Pascal-subset interpreter.
 *
 *   node cli.js                 run the bundled demo programs
 *   node cli.js demo <name>     run one demo (factorial | fizzbuzz | primes | gcd)
 *   node cli.js run <file.pas>  parse, check and run a program file
 *   node cli.js tokens <file>   print the token stream
 *   node cli.js ast <file>      print the abstract syntax tree
 *   node cli.js repl            interactive REPL (type/paste a program, then run)
 *   node cli.js --smoke         run demos and assert their output (headless, no deps)
 *
 * Everything runs on the same interpreter-core.js that backs the tests and the
 * browser demo — no shims.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const I = require('./interpreter-core.js');

const DEMOS = {
  factorial: {
    title: 'Recursive factorial 1..10',
    src: `
      PROGRAM factorials;
      VAR i: INTEGER;
      FUNCTION fact(n: INTEGER): INTEGER;
      BEGIN
        IF n <= 1 THEN fact := 1 ELSE fact := n * fact(n - 1)
      END;
      BEGIN
        i := 1;
        WHILE i <= 10 DO
        BEGIN
          writeln(i, '! = ', fact(i));
          i := i + 1
        END
      END.`,
  },
  fizzbuzz: {
    title: 'FizzBuzz 1..20',
    src: `
      PROGRAM fizzbuzz;
      VAR i: INTEGER;
      BEGIN
        i := 1;
        WHILE i <= 20 DO
        BEGIN
          IF (i MOD 15) = 0 THEN writeln('FizzBuzz')
          ELSE IF (i MOD 3) = 0 THEN writeln('Fizz')
          ELSE IF (i MOD 5) = 0 THEN writeln('Buzz')
          ELSE writeln(i);
          i := i + 1
        END
      END.`,
  },
  primes: {
    title: 'Primes below 30 (trial division, boolean function)',
    src: `
      PROGRAM primes;
      VAR n: INTEGER;
      FUNCTION isPrime(k: INTEGER): BOOLEAN;
      VAR d: INTEGER; VAR p: BOOLEAN;
      BEGIN
        IF k < 2 THEN p := false
        ELSE BEGIN
          p := true; d := 2;
          WHILE (d * d <= k) AND p DO
          BEGIN
            IF (k MOD d) = 0 THEN p := false;
            d := d + 1
          END
        END;
        isPrime := p
      END;
      BEGIN
        n := 2;
        WHILE n < 30 DO
        BEGIN
          IF isPrime(n) THEN write(n, ' ');
          n := n + 1
        END;
        writeln()
      END.`,
  },
  gcd: {
    title: 'Euclid gcd + a small average',
    src: `
      PROGRAM gcddemo;
      VAR a, b: INTEGER; VAR avg: REAL;
      FUNCTION gcd(x, y: INTEGER): INTEGER;
      BEGIN
        IF y = 0 THEN gcd := x ELSE gcd := gcd(y, x MOD y)
      END;
      BEGIN
        a := 1071; b := 462;
        writeln('gcd(', a, ', ', b, ') = ', gcd(a, b));
        avg := (a + b) / 2;
        writeln('mean = ', avg)
      END.`,
  },
};

function hr() { console.log('-'.repeat(60)); }

function runSource(src, label) {
  try {
    const result = I.run(src);
    if (label) { console.log(label); hr(); }
    if (result.output.length) console.log(result.output);
    return result;
  } catch (e) {
    if (e instanceof I.InterpError) {
      console.error(`${e.name}: ${e.message}`);
      process.exitCode = 1;
      return null;
    }
    throw e;
  }
}

function runDemos() {
  for (const key of Object.keys(DEMOS)) {
    const d = DEMOS[key];
    console.log(`\n### ${d.title}  (demo: ${key})`);
    hr();
    const r = runSource(d.src);
    if (r && Object.keys(r.globals).length) {
      // show final global memory, which is the interpreter's state snapshot
      const g = Object.entries(r.globals).map(([k, v]) => `${k}=${v}`).join('  ');
      if (g) console.log('  [globals] ' + g);
    }
  }
  console.log('\nTip: `node cli.js run myprog.pas` to run your own program, or `node cli.js repl`.');
}

function printTokens(src) {
  const toks = I.tokenize(src);
  for (const t of toks) console.log(`${String(t.line).padStart(3)}:${String(t.column).padStart(3)}  ${t.type.padEnd(14)} ${t.value === null ? '' : JSON.stringify(t.value)}`);
}

function printAst(src) {
  const tree = I.analyze(src);
  console.log(astToString(tree, 0));
}
function astToString(node, depth) {
  const pad = '  '.repeat(depth);
  if (node == null) return pad + '·';
  const name = node.constructor.name;
  const lines = [];
  switch (name) {
    case 'Program': lines.push(`${pad}Program ${node.name}`); lines.push(astToString(node.block, depth + 1)); break;
    case 'Block':
      lines.push(`${pad}Block`);
      for (const d of node.declarations) lines.push(astToString(d, depth + 1));
      lines.push(astToString(node.compound, depth + 1));
      break;
    case 'VarDecl': lines.push(`${pad}VarDecl ${node.varNode.name}: ${node.typeNode.value}`); break;
    case 'ProcDecl':
      lines.push(`${pad}Proc ${node.name}(${node.params.map((p) => p.varNode.name + ':' + p.typeNode.value).join(', ')})`);
      lines.push(astToString(node.block, depth + 1)); break;
    case 'FuncDecl':
      lines.push(`${pad}Func ${node.name}(${node.params.map((p) => p.varNode.name + ':' + p.typeNode.value).join(', ')}): ${node.returnType.value}`);
      lines.push(astToString(node.block, depth + 1)); break;
    case 'Compound': lines.push(`${pad}Compound`); for (const c of node.children) lines.push(astToString(c, depth + 1)); break;
    case 'Assign': lines.push(`${pad}Assign ${node.left.name} :=`); lines.push(astToString(node.right, depth + 1)); break;
    case 'If':
      lines.push(`${pad}If`); lines.push(astToString(node.cond, depth + 1));
      lines.push(`${pad}  then`); lines.push(astToString(node.thenBranch, depth + 2));
      if (node.elseBranch) { lines.push(`${pad}  else`); lines.push(astToString(node.elseBranch, depth + 2)); }
      break;
    case 'While': lines.push(`${pad}While`); lines.push(astToString(node.cond, depth + 1)); lines.push(astToString(node.body, depth + 1)); break;
    case 'Write': lines.push(`${pad}${node.newline ? 'Writeln' : 'Write'}`); for (const a of node.args) lines.push(astToString(a, depth + 1)); break;
    case 'ProcCall': lines.push(`${pad}Call ${node.name}`); for (const a of node.args) lines.push(astToString(a, depth + 1)); break;
    case 'FuncCall': lines.push(`${pad}FuncCall ${node.name}`); for (const a of node.args) lines.push(astToString(a, depth + 1)); break;
    case 'BinOp': lines.push(`${pad}BinOp ${node.op.value}`); lines.push(astToString(node.left, depth + 1)); lines.push(astToString(node.right, depth + 1)); break;
    case 'UnaryOp': lines.push(`${pad}Unary ${node.op.value}`); lines.push(astToString(node.operand, depth + 1)); break;
    case 'Num': lines.push(`${pad}Num ${node.value}${node.isReal ? ' (real)' : ''}`); break;
    case 'Str': lines.push(`${pad}Str ${JSON.stringify(node.value)}`); break;
    case 'Bool': lines.push(`${pad}Bool ${node.value}`); break;
    case 'NoOp': lines.push(`${pad}NoOp`); break;
    default: lines.push(`${pad}${name}`);
  }
  return lines.join('\n');
}

function repl() {
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'pas> ' });
  console.log('Pascal-subset REPL. Enter a full PROGRAM and finish with a line containing just "." ,');
  console.log('or type an expression to evaluate (e.g. `2 + 3 * 4`). Ctrl-C to quit.\n');
  let buffer = [];
  rl.prompt();
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (buffer.length === 0 && /^(program)\b/i.test(trimmed)) { buffer.push(line); rl.setPrompt('...> '); rl.prompt(); return; }
    if (buffer.length > 0) {
      buffer.push(line);
      if (/\.\s*$/.test(trimmed)) { runSource(buffer.join('\n')); buffer = []; rl.setPrompt('pas> '); }
      rl.prompt(); return;
    }
    // single-line: evaluate as an expression via a tiny wrapper program
    if (trimmed.length) {
      const src = `PROGRAM _e; BEGIN writeln(${trimmed}) END.`;
      runSource(src);
    }
    rl.prompt();
  });
  rl.on('close', () => { console.log('\nbye'); });
}

/* ---- smoke mode: assert demo output, no framework ---- */
function smoke() {
  let ok = 0, bad = 0;
  const check = (label, got, want) => {
    if (got === want) { ok++; }
    else { bad++; console.error(`SMOKE FAIL ${label}\n  expected: ${JSON.stringify(want)}\n  got:      ${JSON.stringify(got)}`); }
  };
  check('factorial', I.run(DEMOS.factorial.src).outputLines[9], '10! = 3628800');
  check('fizzbuzz#15', I.run(DEMOS.fizzbuzz.src).outputLines[14], 'FizzBuzz');
  check('fizzbuzz#3', I.run(DEMOS.fizzbuzz.src).outputLines[2], 'Fizz');
  check('primes', I.run(DEMOS.primes.src).output.trim(), '2 3 5 7 11 13 17 19 23 29');
  check('gcd', I.run(DEMOS.gcd.src).outputLines[0], 'gcd(1071, 462) = 21');
  // a couple of direct invariants
  check('mean', I.run(DEMOS.gcd.src).outputLines[1], 'mean = 766.5');
  console.log(`\nsmoke: ${ok} passed, ${bad} failed`);
  if (bad) process.exit(1);
  console.log('smoke OK ✔');
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (cmd === '--smoke') return smoke();
  if (!cmd) return runDemos();
  if (cmd === 'demo') {
    const name = argv[1];
    if (!name || !DEMOS[name]) { console.error(`Unknown demo. Choose one of: ${Object.keys(DEMOS).join(', ')}`); process.exit(1); }
    console.log(DEMOS[name].title); hr();
    return void runSource(DEMOS[name].src);
  }
  if (cmd === 'repl') return repl();
  const needsFile = cmd === 'run' || cmd === 'tokens' || cmd === 'ast';
  if (needsFile) {
    const file = argv[1];
    if (!file) { console.error(`Usage: node cli.js ${cmd} <file.pas>`); process.exit(1); }
    let src;
    try { src = fs.readFileSync(path.resolve(file), 'utf8'); }
    catch (e) { console.error(`Cannot read ${file}: ${e.message}`); process.exit(1); }
    try {
      if (cmd === 'run') return void runSource(src);
      if (cmd === 'tokens') return printTokens(src);
      if (cmd === 'ast') return printAst(src);
    } catch (e) {
      if (e instanceof I.InterpError) { console.error(`${e.name}: ${e.message}`); process.exit(1); }
      throw e;
    }
  }
  console.error(`Unknown command "${cmd}". Run with no args for demos, or see the header for usage.`);
  process.exit(1);
}

main();
