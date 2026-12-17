#!/usr/bin/env node
'use strict';
/*
 * cli.js — a grep-like command line front-end for the from-scratch regex engine.
 *
 *   node cli.js <pattern> [file]        match lines (file or stdin), grep-style
 *   node cli.js <pattern> [file] -o     print only the matched substrings
 *   node cli.js <pattern> [file] -c     count matching lines
 *   node cli.js <pattern> [file] -n     prefix each match with its line number
 *   node cli.js <pattern> --replace R   replace (every match) and print result
 *   node cli.js <pattern> --split       split stdin/file on the pattern, one per line
 *   node cli.js --demo                  run a short built-in demonstration
 *
 * Flags for the pattern itself: -i (ignore case), -m (multiline), -s (dotall).
 * The global 'g' flag is implied for --replace / -o / --split.
 */

const fs = require('fs');
const { Regex } = require('./regex-core.js');

function readInput(file) {
  if (file && file !== '-') return fs.readFileSync(file, 'utf8');
  try { return fs.readFileSync(0, 'utf8'); } catch { return ''; }
}

function parseArgs(argv) {
  const opts = { flags: '', mode: 'grep', only: false, count: false, number: false, invert: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-i') opts.flags += 'i';
    else if (a === '-m') opts.flags += 'm';
    else if (a === '-s') opts.flags += 's';
    else if (a === '-o') opts.only = true;
    else if (a === '-c') opts.count = true;
    else if (a === '-n') opts.number = true;
    else if (a === '-v') opts.invert = true;
    else if (a === '--demo') opts.mode = 'demo';
    else if (a === '--split') opts.mode = 'split';
    else if (a === '--replace') { opts.mode = 'replace'; opts.replacement = argv[++i]; }
    else if (a === '-h' || a === '--help') opts.mode = 'help';
    else positional.push(a);
  }
  opts.pattern = positional[0];
  opts.file = positional[1];
  return opts;
}

const HELP = `regex-engine CLI — grep built on a from-scratch NFA regex engine

Usage:
  node cli.js <pattern> [file]            match lines (reads stdin if no file)
  node cli.js <pattern> [file] -o         print only matched substrings
  node cli.js <pattern> [file] -c         count matching lines
  node cli.js <pattern> [file] -n         show line numbers
  node cli.js <pattern> [file] -v         invert (print non-matching lines)
  node cli.js <pattern> --replace <repl>  replace all matches, print result
  node cli.js <pattern> [file] --split    split input on the pattern
  node cli.js --demo                      built-in demonstration

Pattern flags: -i ignore case, -m multiline, -s dotall.
Replacement supports $1.. $&  $<name>  $$.`;

function runDemo() {
  const show = (label, val) => console.log(label.padEnd(42), val);
  console.log('=== regex-engine demo ===\n');

  show('/\\d+/ findAll "a12 b3 c456"',
    JSON.stringify(new Regex('\\d+', 'g').findAll('a12 b3 c456').map(m => m[0])));
  show('/(\\w+)@(\\w+)/ captures "me@host"',
    JSON.stringify(new Regex('(\\w+)@(\\w+)').match('me@host').slice(0, 3)));
  show('/(?<y>\\d{4})-(?<m>\\d{2})/ named',
    JSON.stringify(new Regex('(?<y>\\d{4})-(?<m>\\d{2})').match('2026-12').groups));
  show('/o/g replace "foo boo" -> 0',
    new Regex('o', 'g').replace('foo boo', '0'));
  show('/<.+?>/ lazy "<a><b>"',
    new Regex('<.+?>').match('<a><b>')[0]);
  show('/colou?r/ "colour"',
    new Regex('colou?r').match('my colour')[0]);
  show('/\\s+/ split "a  b\\tc"',
    JSON.stringify(new Regex('\\s+').split('a  b\tc')));

  console.log('\n--- linear time on a ReDoS pattern ---');
  const evil = 'a'.repeat(50) + '!';
  const t0 = Date.now();
  const res = new Regex('(a+)+$').test(evil);
  console.log(`/(a+)+$/.test("${'a'.repeat(50)}!") = ${res}  (in ${Date.now() - t0}ms — no backtracking blowup)`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.mode === 'help' || (opts.mode === 'grep' && !opts.pattern)) {
    console.log(HELP);
    process.exit(opts.pattern ? 0 : (opts.mode === 'help' ? 0 : 1));
  }
  if (opts.mode === 'demo') { runDemo(); return; }

  let re;
  try {
    const gflag = (opts.only || opts.mode === 'replace') ? 'g' : '';
    re = new Regex(opts.pattern, opts.flags + gflag);
  } catch (e) {
    console.error('regex error: ' + e.message);
    process.exit(2);
  }

  const text = readInput(opts.file);

  if (opts.mode === 'replace') {
    process.stdout.write(re.replace(text, opts.replacement));
    if (!text.endsWith('\n')) process.stdout.write('\n');
    return;
  }

  if (opts.mode === 'split') {
    for (const piece of re.split(text.replace(/\n$/, ''))) console.log(piece);
    return;
  }

  // grep mode
  const lines = text.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  let count = 0;
  const out = [];
  lines.forEach((line, idx) => {
    const matched = re.test(line);
    if (matched === !opts.invert) {
      count++;
      if (opts.only && !opts.invert) {
        for (const m of new Regex(opts.pattern, opts.flags + 'g').findAll(line)) {
          out.push((opts.number ? (idx + 1) + ':' : '') + m[0]);
        }
      } else {
        out.push((opts.number ? (idx + 1) + ':' : '') + line);
      }
    }
  });

  if (opts.count) { console.log(count); return; }
  for (const l of out) console.log(l);
  process.exit(count ? 0 : 1);
}

main();
