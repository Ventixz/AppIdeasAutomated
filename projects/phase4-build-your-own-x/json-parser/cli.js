#!/usr/bin/env node
'use strict';
/*
 * cli.js — a `jq`-lite command line front-end for the from-scratch JSON engine.
 *
 *   node cli.js [file]                 pretty-print (format) JSON from file or stdin
 *   node cli.js [file] --minify        minify (strip all insignificant whitespace)
 *   node cli.js [file] --indent N      pretty-print with N-space indent (default 2)
 *   node cli.js [file] --sort          sort object keys (canonical output)
 *   node cli.js [file] --validate      just check validity; print OK or the error
 *   node cli.js [file] --get PTR       resolve an RFC 6901 JSON Pointer and print it
 *   node cli.js --demo                 run a short built-in demonstration
 *
 * Reads stdin when no file is given. Exit code is non-zero on invalid JSON.
 */

const fs = require('fs');
const J = require('./json-core.js');

function readInput(file) {
  if (file && file !== '-') return fs.readFileSync(file, 'utf8');
  try { return fs.readFileSync(0, 'utf8'); } catch { return ''; }
}

function parseArgs(argv) {
  const opts = { mode: 'format', indent: 2, sort: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--minify' || a === '-m') opts.mode = 'minify';
    else if (a === '--validate' || a === '-v') opts.mode = 'validate';
    else if (a === '--sort' || a === '-s') opts.sort = true;
    else if (a === '--indent') opts.indent = parseInt(argv[++i], 10) || 0;
    else if (a === '--get' || a === '-g') { opts.mode = 'get'; opts.pointer = argv[++i]; }
    else if (a === '--demo') opts.mode = 'demo';
    else if (a === '-h' || a === '--help') opts.mode = 'help';
    else positional.push(a);
  }
  opts.file = positional[0];
  return opts;
}

const HELP = `json-parser CLI — a jq-lite built on a from-scratch JSON engine

Usage:
  node cli.js [file]                pretty-print JSON (reads stdin if no file)
  node cli.js [file] --minify       minify (strip insignificant whitespace)
  node cli.js [file] --indent N     pretty-print with N-space indent (default 2)
  node cli.js [file] --sort         sort object keys (canonical output)
  node cli.js [file] --validate     check validity only; print OK or the error
  node cli.js [file] --get <ptr>    resolve an RFC 6901 JSON Pointer (e.g. /a/0/b)
  node cli.js --demo                built-in demonstration

No JSON.parse / JSON.stringify under the hood — it is all json-core.js.`;

function runDemo() {
  const show = (label, val) => console.log(label.padEnd(44), val);
  console.log('=== json-parser demo ===\n');

  const text = '{ "name":"Ada", "langs":["Pascal","Ada"], "born":1815, "alive":false }';
  show('parse keeps types', JSON.stringify(Object.keys(J.parse(text))));
  show('minify', J.minify(text));
  show('sorted canonical', J.stringify(J.parse(text), null, 0, { sortKeys: true }));
  show('pointer /langs/1', J.resolvePointer(J.parse(text), '/langs/1'));
  show('unicode escape', J.parse('"caf\\u00e9 \\uD83D\\uDE00"'));

  console.log('\n--- pretty-printed ---');
  console.log(J.format(text, 2));

  console.log('\n--- a precise parse error ---');
  const v = J.validate('{\n  "a": 1,\n  "b":\n}');
  console.log(v.full);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.mode === 'help') { console.log(HELP); return; }
  if (opts.mode === 'demo') { runDemo(); return; }

  const text = readInput(opts.file);

  if (opts.mode === 'validate') {
    const res = J.validate(text);
    if (res.valid) { console.log('OK — valid JSON'); return; }
    console.error(res.full);
    process.exit(1);
  }

  let value;
  try {
    value = J.parse(text);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }

  if (opts.mode === 'get') {
    try {
      const result = J.resolvePointer(value, opts.pointer || '');
      console.log(typeof result === 'string' ? result : J.stringify(result, null, opts.indent));
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
    return;
  }

  const space = opts.mode === 'minify' ? 0 : opts.indent;
  process.stdout.write(J.stringify(value, null, space, { sortKeys: opts.sort }) + '\n');
}

main();
