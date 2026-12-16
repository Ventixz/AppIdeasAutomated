#!/usr/bin/env node
/*
 * cli.js — match text against a from-scratch regex engine from the command line.
 *
 * Usage:
 *   node cli.js <pattern> <string> [--flags ims] [--engine nfa|backtrack]
 *   node cli.js <pattern> --string -            (read the subject from stdin)
 *   node cli.js <pattern> <string> --all        (every match, like /g)
 *   node cli.js <pattern> <string> --replace "$1!"
 *   node cli.js <pattern> --nfa                 (print the compiled NFA program)
 *   node cli.js <pattern> <string> --race       (NFA vs backtracker, timed)
 *   node cli.js --demo
 *   node cli.js -h | --help
 *
 * No dependencies — just Node's fs for `--string -`.
 */
'use strict';

const { Regex, tokenize, parse, compile } = require('./regex-core.js');

function usage() {
  console.log(`regex-engine — a regular-expression engine built from scratch

Usage:
  node cli.js <pattern> <string> [options]

Options:
  --flags <ims>          regex flags: i (ignore case) s (dotall) m (multiline)
  --engine <nfa|bt>      pick the engine (default: nfa; backref patterns use bt)
  --all                  print every non-overlapping match (a /g/ scan)
  --replace <template>   replace all matches ($1,$2,$&,$$ supported); prints result
  --string -             read the subject string from stdin
  --nfa                  print the compiled NFA program and exit
  --race [budget]        run BOTH engines and report cost (shows ReDoS)
  --demo                 run a built-in tour and exit
  -h, --help             show this help

Examples:
  node cli.js '\\d{4}-\\d{2}-\\d{2}' 'date: 2026-12-16 ok'
  node cli.js '(\\w+)@(\\w+)' 'ping me@host' --replace '$2.$1'
  node cli.js '(a+)+\$' 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa!' --race
`);
}

function readStdin() {
  try { return require('fs').readFileSync(0, 'utf8'); } catch { return ''; }
}

function showMatch(m, label) {
  if (!m) { console.log(`${label}: no match`); return; }
  console.log(`${label}: matched ${JSON.stringify(m[0])} at index ${m.index}`);
  for (let g = 1; g < m.length; g++) {
    console.log(`    group ${g}: ${m[g] === undefined ? '(unset)' : JSON.stringify(m[g])}`);
  }
}

function printProgram(pattern, flags) {
  const { ast, groupCount } = parse(tokenize(pattern), flags);
  const prog = compile(ast, groupCount, flags);
  console.log(`Compiled NFA program for /${pattern}/${flags}  (${prog.length} instructions):\n`);
  prog.forEach((inst, i) => {
    let text;
    switch (inst.op) {
      case 'char':   text = `char   ${inst.label}`; break;
      case 'split':  text = `split  ${inst.x}, ${inst.y}`; break;
      case 'jmp':    text = `jmp    ${inst.x}`; break;
      case 'save':   text = `save   slot ${inst.slot}  (${inst.slot % 2 === 0 ? 'open' : 'close'} group ${Math.floor(inst.slot / 2)})`; break;
      case 'assert': text = `assert ${inst.kind}`; break;
      case 'match':  text = `match`; break;
      default:       text = inst.op;
    }
    console.log(`  ${String(i).padStart(3)}  ${text}`);
  });
}

function race(pattern, flags, str, budget) {
  const r = new Regex(pattern, flags);
  const res = r.race(str, budget);
  console.log(`\nRacing /${pattern}/${flags} against a ${str.length}-char string:\n`);
  console.log(`  Pike VM (Thompson NFA)`);
  console.log(`    matched : ${res.nfa.matched}`);
  console.log(`    time    : ${res.nfa.ms.toFixed(3)} ms`);
  console.log(`    work    : ≤ ${res.nfa.bound} state-steps (program × input), guaranteed linear`);
  console.log(`\n  Backtracking engine (what Perl/Python/JS RegExp use)`);
  if (res.backtrack.exceeded) {
    console.log(`    matched : — (gave up)`);
    console.log(`    time    : ${res.backtrack.ms.toFixed(3)} ms`);
    console.log(`    work    : exceeded the ${budget}-step budget — CATASTROPHIC BACKTRACKING`);
    console.log(`\n  → The NFA answered instantly; the backtracker would run (effectively) forever.`);
    console.log(`    This is the ReDoS that takes real services down. grep/RE2 use the NFA approach.`);
  } else {
    console.log(`    matched : ${res.backtrack.matched}`);
    console.log(`    time    : ${res.backtrack.ms.toFixed(3)} ms`);
    console.log(`    work    : ${res.backtrack.steps} steps`);
  }
}

function demo() {
  const show = (pat, flags, str) => {
    const r = new Regex(pat, flags);
    showMatch(r.exec(str), `/${pat}/${flags} on ${JSON.stringify(str)}`);
  };
  console.log('=== regex-engine demo — a regex engine built from scratch ===\n');
  console.log('-- everyday patterns --');
  show('\\d{4}-\\d{2}-\\d{2}', '', 'logged 2026-12-16 at noon');
  show('(\\w+)@(\\w+\\.\\w+)', '', 'mail me@host.com please');
  show('colou?r', '', 'the colour grey');
  show('gr(a|e)y', '', 'grey');
  show('[A-Z][a-z]+', '', 'hello World');
  console.log('\n-- greedy vs lazy --');
  show('<.+>', '', '<a><b>');
  show('<.+?>', '', '<a><b>');
  console.log('\n-- backreferences (backtracking engine) --');
  show('(\\w+) \\1', '', 'the the end');
  show('(.)(.)\\2\\1', '', 'abba!');
  console.log('\n-- the headline: catastrophic backtracking --');
  race('(a+)+$', '', 'a'.repeat(30) + '!', 1e6);
  console.log('\nTry:  node cli.js "<pattern>" "<string>" --nfa    to see the compiled program.');
}

function main(argv) {
  const args = argv.slice(2);
  if (args.length === 0 || args.includes('-h') || args.includes('--help')) { usage(); return; }
  if (args.includes('--demo')) { demo(); return; }

  // Parse options out, leaving positionals.
  let flags = '';
  let engine;
  let doAll = false, doNfa = false, doRace = false, raceBudget = 1e6;
  let replaceWith = null, stringFromStdin = false;
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--flags') { flags = args[++i] || ''; }
    else if (a === '--engine') { engine = args[++i]; if (engine === 'bt') engine = 'backtrack'; }
    else if (a === '--all') { doAll = true; }
    else if (a === '--nfa') { doNfa = true; }
    else if (a === '--race') { doRace = true; if (args[i + 1] && /^\d+$/.test(args[i + 1])) raceBudget = parseInt(args[++i], 10); }
    else if (a === '--replace') { replaceWith = args[++i] ?? ''; }
    else if (a === '--string') { const v = args[++i]; if (v === '-') stringFromStdin = true; else pos.push(v); }
    else pos.push(a);
  }

  const pattern = pos[0];
  if (pattern === undefined) { usage(); process.exit(1); }

  if (doNfa) {
    try { printProgram(pattern, flags); }
    catch (e) { console.error('error: ' + e.message); process.exit(1); }
    return;
  }

  let str = stringFromStdin ? readStdin().replace(/\n$/, '') : pos[1];
  if (str === undefined) str = '';

  try {
    if (doRace) { race(pattern, flags, str, raceBudget); return; }
    const r = new Regex(pattern, flags);
    if (replaceWith !== null) { console.log(r.replace(str, replaceWith)); return; }
    if (doAll) {
      const ms = r.matchAll(str, engine);
      if (ms.length === 0) { console.log('no matches'); return; }
      ms.forEach((m, i) => showMatch(m, `match ${i + 1}`));
      return;
    }
    showMatch(r.exec(str, 0, engine), `/${pattern}/${flags}`);
  } catch (e) {
    console.error('error: ' + e.message);
    process.exit(1);
  }
}

main(process.argv);
