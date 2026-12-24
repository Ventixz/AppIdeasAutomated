#!/usr/bin/env node
'use strict';
/*
 * cli.js — a command-line front-end for Lume, the from-scratch search engine.
 *
 *   node cli.js --demo                        index a built-in corpus and run sample queries
 *   node cli.js index <dir|file...> -q "QUERY" index text files, then query them
 *   node cli.js index <dir|file...> --repl     index text files, then an interactive search REPL
 *   echo "QUERY" | node cli.js index <dir>     query from stdin
 *   node cli.js --stem WORD...                 show the Porter stem of each word
 *   node cli.js --analyze "TEXT"              show the analyzed token stream
 *   node cli.js --parse "QUERY"               dump the parsed query AST
 *
 * Options: --limit N (default 10), --and (default operator AND), --no-stem, --no-stop.
 * Exit status is non-zero on a usage error.
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const L = require('./lume-core.js');

const argv = process.argv.slice(2);

function has(flag) { const i = argv.indexOf(flag); if (i >= 0) { argv.splice(i, 1); return true; } return false; }
function opt(flag, def) { const i = argv.indexOf(flag); if (i >= 0) { const v = argv[i + 1]; argv.splice(i, 2); return v; } return def; }

const limit = parseInt(opt('--limit', '10'), 10);
const andMode = has('--and');
const noStem = has('--no-stem');
const noStop = has('--no-stop');
const queryOpt = opt('-q', null);
const repl = has('--repl');

const engineOpts = {
  defaultOperator: andMode ? 'and' : 'or',
  stemming: !noStem,
  stopwords: !noStop,
};

function makeEngine(fields) { return new L.SearchEngine(Object.assign({ fields: fields || ['title', 'body'] }, engineOpts)); }

function printHits(res) {
  console.log(`${res.total} result${res.total === 1 ? '' : 's'}:`);
  for (const h of res.hits) {
    const title = (h.doc.title || h.id);
    console.log(`\n  [${h.score.toFixed(3)}] ${title}  (id: ${h.id})`);
    if (h.snippet) {
      // Render <mark> spans as »…« in the terminal.
      let out = '', cur = 0;
      for (const m of (h.highlights || []).slice().sort((a, b) => a.start - b.start)) {
        if (m.start < cur) continue;
        out += h.snippet.slice(cur, m.start) + '\u001b[1;33m' + h.snippet.slice(m.start, m.end) + '\u001b[0m';
        cur = m.end;
      }
      out += h.snippet.slice(cur);
      console.log('      ' + out.replace(/\n/g, ' '));
    }
  }
}

// ── subcommand: --stem ──
if (has('--stem')) {
  if (!argv.length) { console.error('usage: cli.js --stem WORD...'); process.exit(1); }
  for (const w of argv) console.log(`${w} → ${L.stem(w.toLowerCase())}`);
  process.exit(0);
}

// ── subcommand: --analyze ──
const analyzeText = opt('--analyze', null);
if (analyzeText !== null) {
  const toks = L.analyze(analyzeText, { stemming: !noStem, stopwords: !noStop });
  for (const t of toks) console.log(`#${t.position}  ${t.term}  (chars ${t.start}-${t.end})`);
  process.exit(0);
}

// ── subcommand: --parse ──
const parseQ = opt('--parse', null);
if (parseQ !== null) {
  console.log(JSON.stringify(L.parseQuery(parseQ, { defaultOperator: andMode ? 'and' : 'or' }), null, 2));
  process.exit(0);
}

// ── subcommand: --demo ──
if (has('--demo')) {
  const e = makeEngine(['title', 'body']);
  e.addAll([
    { id: 1, title: 'The Rust Programming Language', body: 'Rust is a systems programming language focused on memory safety without a garbage collector. Ownership and borrowing are its core ideas.' },
    { id: 2, title: 'Python for Beginners', body: 'Python is a high-level, dynamically typed language that is easy to read. Great for scripting and data work.' },
    { id: 3, title: 'Go Concurrency', body: 'Go makes concurrency simple with goroutines and channels. It compiles fast and is memory safe at runtime.' },
    { id: 4, title: 'Memory Management', body: 'Garbage collection, manual allocation, and ownership are three ways to manage memory in programming languages.' },
    { id: 5, title: 'Baking Bread', body: 'A sourdough starter needs flour, water, and time. Nothing to do with programming.' },
  ]);
  console.log('Indexed corpus:', JSON.stringify(e.stats()), '\n');
  for (const q of ['memory', 'rust OR go', 'memory AND NOT garbage', '"memory safety"', 'program*', 'title:python']) {
    console.log('='.repeat(60));
    console.log('query: ' + q);
    printHits(e.search(q, { limit, snippetLength: 120 }));
    console.log();
  }
  process.exit(0);
}

// ── subcommand: index <paths...> ──
if (argv[0] === 'index') {
  argv.shift();
  if (!argv.length) { console.error('usage: cli.js index <dir|file...> [-q QUERY | --repl]'); process.exit(1); }
  const files = [];
  for (const p of argv) {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const f of fs.readdirSync(p)) {
        if (/\.(txt|md|markdown|text)$/i.test(f)) files.push(path.join(p, f));
      }
    } else files.push(p);
  }
  const e = makeEngine(['title', 'body']);
  for (const f of files) {
    const body = fs.readFileSync(f, 'utf8');
    e.add({ id: f, title: path.basename(f), body });
  }
  console.error(`indexed ${files.length} file(s): ${JSON.stringify(e.stats())}`);

  const run = (q) => printHits(e.search(q, { limit, snippetLength: 160 }));

  if (queryOpt) { run(queryOpt); process.exit(0); }
  if (repl || process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'search> ' });
    rl.prompt();
    rl.on('line', (line) => { const q = line.trim(); if (q) run(q); rl.prompt(); });
    rl.on('close', () => process.exit(0));
  } else {
    // query piped on stdin
    let buf = '';
    process.stdin.on('data', (d) => (buf += d));
    process.stdin.on('end', () => { for (const q of buf.split('\n')) if (q.trim()) run(q.trim()); process.exit(0); });
  }
} else {
  console.error('usage: cli.js [--demo | --stem | --analyze TEXT | --parse QUERY | index <paths...>]');
  console.error('run `node cli.js --demo` for a quick tour.');
  process.exit(1);
}
