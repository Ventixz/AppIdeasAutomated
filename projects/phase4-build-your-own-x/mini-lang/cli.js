#!/usr/bin/env node
'use strict';
/*
 * cli.js — a command-line front-end for the Mica language.
 *
 *   node cli.js program.mica        run a source file
 *   node cli.js -e 'print(1+2);'    run a one-liner
 *   node cli.js --demo              run a built-in sample program
 *   node cli.js --tokens program    print the token stream
 *   node cli.js --ast program       print the parsed AST as JSON
 *   node cli.js --repl   (or no args, interactively)  start a REPL
 *   cat program.mica | node cli.js  read a program from stdin
 */

const fs = require('fs');
const M = require('./mica-core.js');

const DEMO = `# Mica demo — closures, recursion, arrays, higher-order functions
fn makeCounter() {
  let n = 0;
  return fn() { n += 1; return n; };
}
let next = makeCounter();
print("counter:", next(), next(), next());   # 1 2 3

fn fib(n) { if (n < 2) return n; return fib(n-1) + fib(n-2); }
print("fib(15) =", fib(15));

fn map(a, f) {
  let out = [];
  for (let i = 0; i < len(a); i += 1) push(out, f(a[i]));
  return out;
}
let squares = map(range(1, 8), fn(x) { return x * x; });
print("squares:", squares);

for (let i = 1; i <= 15; i += 1) {
  if (i % 15 == 0) print("FizzBuzz");
  else if (i % 3 == 0) print("Fizz");
  else if (i % 5 == 0) print("Buzz");
  else print(i);
}
`;

function runSource(src, label) {
  try {
    M.run(src, { print: (s) => console.log(s) });
  } catch (e) {
    if (e instanceof M.MicaError) {
      console.error((label ? label + ': ' : '') + e.format(src));
      process.exit(1);
    }
    throw e;
  }
}

function printTokens(src) {
  for (const t of M.tokenize(src)) {
    if (t.type === 'EOF') { console.log(`${t.line}:${t.col}\tEOF`); break; }
    console.log(`${t.line}:${t.col}\t${t.type}\t${JSON.stringify(t.value)}`);
  }
}

function printAst(src) {
  try {
    console.log(JSON.stringify(M.parse(src), null, 2));
  } catch (e) {
    if (e instanceof M.MicaError) { console.error(e.format(src)); process.exit(1); }
    throw e;
  }
}

function repl() {
  const interp = new M.Interpreter({ print: (s) => console.log(s) });
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, prompt: 'mica> ' });
  console.log('Mica REPL — type expressions or statements, Ctrl+D to exit.');
  rl.prompt();
  rl.on('line', (line) => {
    const src = line.trim();
    if (src) {
      // Allow bare expressions without a trailing ";" for convenience.
      const toRun = /[;}]\s*$/.test(src) ? src : src + ';';
      try {
        const tokens = M.tokenize(toRun);
        const ast = new M.Parser(tokens).parseProgram();
        let result = null;
        for (const stmt of ast.body) result = interp.execute(stmt, interp.globals);
        if (result !== null && result !== undefined) console.log(M.micaStr(result));
      } catch (e) {
        if (e instanceof M.MicaError) console.error(e.format(toRun));
        else console.error(e.message);
      }
    }
    rl.prompt();
  });
  rl.on('close', () => { console.log(); process.exit(0); });
}

function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    if (process.stdin.isTTY) return repl();
    // piped stdin
    const src = fs.readFileSync(0, 'utf8');
    return runSource(src, '<stdin>');
  }

  const flag = args[0];
  if (flag === '--help' || flag === '-h') {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 15).join('\n').replace(/^ \* ?/gm, ''));
    return;
  }
  if (flag === '--demo') return runSource(DEMO, '<demo>');
  if (flag === '--repl') return repl();
  if (flag === '-e') { if (!args[1]) { console.error('-e needs a program string'); process.exit(2); } return runSource(args[1], '-e'); }
  if (flag === '--tokens') {
    const src = args[1] ? fs.readFileSync(args[1], 'utf8') : fs.readFileSync(0, 'utf8');
    return printTokens(src);
  }
  if (flag === '--ast') {
    const src = args[1] ? fs.readFileSync(args[1], 'utf8') : fs.readFileSync(0, 'utf8');
    return printAst(src);
  }
  if (flag.startsWith('-')) { console.error('unknown flag: ' + flag); process.exit(2); }

  // treat as a file path
  if (!fs.existsSync(flag)) { console.error('no such file: ' + flag); process.exit(2); }
  runSource(fs.readFileSync(flag, 'utf8'), flag);
}

main();
