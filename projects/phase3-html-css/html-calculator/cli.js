#!/usr/bin/env node
// cli.js — the same calculator engine, driven from the terminal.
//
// Two modes:
//   node cli.js "12 + 3 * 4"      evaluate one expression and print the result
//   node cli.js                   interactive REPL (type keystrokes or expressions)
//
// The point of this file is to prove the core is genuinely front-end agnostic:
// it is the identical Calculator class the browser page uses, with a different
// skin.

'use strict';

const { Calculator } = require('./calculator-core.js');

// Turn a human expression like "12 + 3 * 4" or "50%" into the keystroke string
// the core understands ("12+3*4", "50%"). Spaces are ignored; a leading minus
// on a number becomes the negate key.
function expressionToKeys(expr) {
  const out = [];
  const tokens = String(expr).replace(/\s+/g, '');
  for (let i = 0; i < tokens.length; i++) {
    const ch = tokens[i];
    if (/[0-9.]/.test(ch)) {
      out.push(ch);
    } else if (ch === '+' || ch === '*' || ch === '/' || ch === '%') {
      out.push(ch);
    } else if (ch === '-') {
      // A minus that starts the whole expression, or follows another operator,
      // is a unary negate; otherwise it's subtraction.
      const prev = out.length ? out[out.length - 1] : null;
      if (prev === null || /[+\-*/]/.test(prev)) {
        out.push('n');
      } else {
        out.push('-');
      }
    } else {
      throw new Error('Unexpected character: ' + ch);
    }
  }
  return out.join('');
}

function evaluate(expr) {
  const calc = new Calculator();
  // A trailing/embedded "=" is implied here — evaluate() always finishes with
  // equals — so drop it before tokenising.
  calc.sequence(expressionToKeys(String(expr).replace(/=/g, '')));
  calc.equals();
  return calc.display;
}

function runOnce(expr) {
  try {
    console.log(evaluate(expr));
  } catch (e) {
    console.error('Error: ' + e.message);
    process.exitCode = 1;
  }
}

function runRepl() {
  const calc = new Calculator();
  const readline = require('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: 'calc> ',
  });

  console.log('Calculator REPL — type an expression ("12 + 3 * 4"), or:');
  console.log('  single keys: digits . + - * / = % ,  "ac" clear, "ce" clear-entry, "bs" backspace');
  console.log('  "q" or Ctrl-D to quit. The running display is shown after each line.\n');

  function show() {
    const hint = calc.pendingOperator ? '  [' + calc.accumulator + ' ' + calc.pendingOperator + ' …]' : '';
    console.log('  = ' + calc.display + hint);
  }

  rl.prompt();
  rl.on('line', function (line) {
    const input = line.trim();
    if (input === 'q' || input === 'quit' || input === 'exit') {
      rl.close();
      return;
    }
    try {
      if (input === 'ac') calc.clear();
      else if (input === 'ce') calc.clearEntry();
      else if (input === 'bs') calc.backspace();
      else if (input === '' ) { /* just re-show */ }
      else if (/^[0-9.+\-*/%= ]+$/.test(input)) {
        // Treat as an expression: convert, then press "=" at the end if the
        // line didn't already contain one.
        const keys = expressionToKeys(input.replace(/=/g, ''));
        calc.sequence(keys);
        if (input.indexOf('=') !== -1) calc.equals();
      } else {
        console.log('  ? unrecognised input');
      }
    } catch (e) {
      console.log('  ! ' + e.message);
    }
    show();
    rl.prompt();
  });

  rl.on('close', function () {
    console.log('\nbye.');
  });
}

// --- entry point ---------------------------------------------------------
const arg = process.argv.slice(2).join(' ').trim();
if (arg) {
  runOnce(arg);
} else if (process.stdin.isTTY) {
  runRepl();
} else {
  // Piped input, no TTY: evaluate each line.
  const data = require('fs').readFileSync(0, 'utf8');
  for (const line of data.split('\n')) {
    if (line.trim()) runOnce(line.trim());
  }
}

module.exports = { expressionToKeys, evaluate };
