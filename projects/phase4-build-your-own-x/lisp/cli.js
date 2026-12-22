#!/usr/bin/env node
'use strict';
/*
 * cli.js — a command-line front-end for Sprig, the from-scratch Lisp.
 *
 *   node cli.js --demo                 run a built-in demo program
 *   node cli.js -e '(+ 1 2 3)'         evaluate a one-liner, print the result
 *   node cli.js program.lisp           run a file (prints display output)
 *   node cli.js --tokens '(+ 1 2)'     dump the token stream
 *   node cli.js --read   '(+ 1 2)'     dump the parsed s-expression(s)
 *   node cli.js --repl                 interactive read-eval-print loop
 *   cat program.lisp | node cli.js     run from stdin
 *
 * Exit status is non-zero on a read/eval error, with a precise message.
 */

const fs = require('fs');
const path = require('path');
const S = require('./sprig-core.js');

const argv = process.argv.slice(2);

function printValue(v) {
  if (v !== S.NIL) process.stdout.write(S.writeStr(v) + '\n');
}

// Flush an interpreter's buffered display/print output to stdout.
function flush(interp) {
  const o = interp.getOutput();
  if (o) process.stdout.write(o);
  interp.clearOutput();
}

function runSource(src, { showResult }) {
  const interp = new S.Interpreter();
  const forms = S.readAll(src);
  let last = S.NIL;
  for (const f of forms) last = interp.evalForm(f);
  flush(interp);
  if (showResult) printValue(last);
  return last;
}

const DEMO = `
; ── Sprig demo ─────────────────────────────────────────────
; closures that keep private state
(define (make-counter)
  (let ((n 0))
    (lambda () (set! n (+ n 1)) n)))
(define c (make-counter))
(print "counter:" (c) (c) (c))

; a quicksort written in Sprig itself
(define (quicksort lst)
  (if (or (null? lst) (null? (cdr lst)))
      lst
      (let ((pivot (car lst)) (rest (cdr lst)))
        (append (quicksort (filter (lambda (x) (<  x pivot)) rest))
                (list pivot)
                (quicksort (filter (lambda (x) (>= x pivot)) rest))))))
(print "quicksort:" (quicksort '(3 1 4 1 5 9 2 6 5)))

; FizzBuzz via cond + map
(define (fb n)
  (cond ((= 0 (modulo n 15)) "FizzBuzz")
        ((= 0 (modulo n 3))  "Fizz")
        ((= 0 (modulo n 5))  "Buzz")
        (else (number->string n))))
(print "fizzbuzz:" (map fb '(1 2 3 4 5 6 15)))

; a macro (sees unevaluated code) that swaps two variables
(define-macro (swap! a b) \`(let ((tmp ,a)) (set! ,a ,b) (set! ,b tmp)))
(define x 1) (define y 2) (swap! x y)
(print "after swap! x y ->" x y)

; quasiquote templating
(define name 'world)
(print "quasiquote:" \`(hello ,name !))

; proper tail calls: count to a million in constant stack
(define (count-up i limit) (if (= i limit) i (count-up (+ i 1) limit)))
(print "tail-call loop to 1e6 ->" (count-up 0 1000000))
`;

function doTokens(src) {
  const toks = S.tokenize(src);
  for (const t of toks) {
    if (t.t === 'eof') break;
    console.log(`${String(t.pos.line).padStart(3)}:${String(t.pos.col).padEnd(3)} ${t.t.padEnd(7)} ${S.displayStr ? JSON.stringify(t.v) : t.v}`);
  }
}

function doRead(src) {
  for (const form of S.readAll(src)) console.log(S.writeStr(form));
}

function repl() {
  const interp = new S.Interpreter();
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout, prompt: 'sprig> ' });
  console.log('Sprig REPL — Ctrl-D to exit.');
  rl.prompt();
  let buffer = '';
  rl.on('line', (line) => {
    buffer += line + '\n';
    // only evaluate once parentheses balance (so multi-line forms work)
    if (!balanced(buffer)) { rl.setPrompt('  ... '); rl.prompt(); return; }
    const src = buffer; buffer = '';
    rl.setPrompt('sprig> ');
    try {
      const forms = S.readAll(src);
      let last = S.NIL;
      for (const f of forms) last = interp.evalForm(f);
      flush(interp);
      if (last !== S.NIL) console.log(S.writeStr(last));
    } catch (e) {
      console.error('error: ' + e.message);
    }
    rl.prompt();
  });
  rl.on('close', () => { console.log(); process.exit(0); });
}

// A cheap paren-balance check that ignores parens inside strings/comments.
function balanced(src) {
  let depth = 0, inStr = false, esc = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === ';') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '"') inStr = true;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
  }
  return depth <= 0;
}

function main() {
  try {
    if (argv.length === 0) {
      // stdin, or REPL if interactive
      if (process.stdin.isTTY) { repl(); return; }
      const src = fs.readFileSync(0, 'utf8');
      runSource(src, { showResult: false });
      return;
    }
    const flag = argv[0];
    if (flag === '--demo') { runSource(DEMO, { showResult: false }); return; }
    if (flag === '-e' || flag === '--eval') { runSource(argv.slice(1).join(' '), { showResult: true }); return; }
    if (flag === '--tokens') { doTokens(argv.slice(1).join(' ')); return; }
    if (flag === '--read') { doRead(argv.slice(1).join(' ')); return; }
    if (flag === '--repl') { repl(); return; }
    if (flag === '-h' || flag === '--help') { printHelp(); return; }
    if (flag.startsWith('-')) { console.error('unknown flag: ' + flag); process.exit(2); }
    // otherwise: a file path
    const file = path.resolve(flag);
    const src = fs.readFileSync(file, 'utf8');
    runSource(src, { showResult: false });
  } catch (e) {
    console.error('error: ' + (e && e.message ? e.message : e));
    process.exit(1);
  }
}

function printHelp() {
  console.log(`Sprig — a tiny Lisp (build-your-own-x)

usage:
  node cli.js --demo                 run the built-in demo
  node cli.js -e '(+ 1 2 3)'         evaluate a one-liner
  node cli.js program.lisp           run a file
  node cli.js --tokens '(+ 1 2)'     dump the token stream
  node cli.js --read   '(+ 1 2)'     dump the parsed s-expression
  node cli.js --repl                 interactive REPL
  cat program.lisp | node cli.js     run from stdin`);
}

main();
