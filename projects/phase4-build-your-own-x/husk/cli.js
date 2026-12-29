#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless command-line front-end for Husk, the from-scratch shell.
 *
 * Husk runs against an in-memory virtual filesystem, so it is completely self-
 * contained: no real disk is touched. An interactive session keeps its state
 * (cwd, variables, files) across commands, exactly like a real shell.
 *
 *   node cli.js                      start an interactive REPL (seeded demo FS)
 *   node cli.js -c '<command>'       run one command line and exit
 *   node cli.js <script.sh>          run a script file and exit
 *   node cli.js --demo               a self-contained guided walkthrough
 *   node cli.js --tokens '<line>'    show the token stream for a line
 *   node cli.js --ast '<line>'       show the parse tree for a line
 *
 *   --empty    start with an empty VFS instead of the seeded demo files
 */

const fs = require('fs');
const { Shell, tokenize, parse } = require('./husk-core.js');

function main(argv) {
  const args = argv.slice(2);
  const empty = args.includes('--empty');
  const rest = args.filter((a) => a !== '--empty');
  const sh = new Shell({ seedDemo: !empty });

  if (rest[0] === '--tokens') {
    console.log(JSON.stringify(tokenize(rest.slice(1).join(' ')), null, 2));
    return 0;
  }
  if (rest[0] === '--ast') {
    console.log(JSON.stringify(parse(tokenize(rest.slice(1).join(' '))), null, 2));
    return 0;
  }
  if (rest[0] === '--demo') return demo();
  if (rest[0] === '-c') {
    const r = sh.run(rest.slice(1).join(' '));
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    return r.status;
  }
  if (rest[0] && !rest[0].startsWith('-')) {
    const src = fs.readFileSync(rest[0], 'utf8');
    const r = sh.run(src);
    process.stdout.write(r.stdout);
    process.stderr.write(r.stderr);
    return r.status;
  }
  return repl(sh);
}

function repl(sh) {
  const readline = require('readline');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '' });
  const prompt = () => rl.setPrompt(`husk:${sh.cwd.replace(sh.getVar('HOME'), '~')}$ `) || rl.prompt();
  console.log('husk — a shell built from scratch. Type `help`, or `exit` to quit.\n');
  prompt();
  rl.on('line', (line) => {
    const r = sh.run(line);
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    if (sh._exit !== null) { rl.close(); return; }
    prompt();
  });
  rl.on('close', () => process.exit(sh.status || 0));
  return undefined;
}

function demo() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log(' Husk — a POSIX-style shell, built from scratch (no dependencies)');
  console.log('════════════════════════════════════════════════════════════════\n');
  const sh = new Shell({ seedDemo: true });
  const steps = [
    ['The lexer honours quoting — single quotes are literal, double quotes expand:', null],
    ["x='a  b'; echo \"[$x]\"", 'single quotes keep the double space; "$x" stays one word'],
    ['echo $x', 'unquoted $x field-splits on whitespace into two words'],
    ['The parser builds pipelines and wires stdout → stdin:', null],
    ['seq 1 5 | tail -n 3 | rev', 'count, keep the last three, reverse each'],
    ['Redirections read and write the in-memory filesystem:', null],
    ['echo "hello" > greeting.txt', '> truncates (nothing prints — it went to a file)'],
    ['echo "again" >> greeting.txt; cat greeting.txt', '>> appends, then cat reads it back'],
    ['Control operators short-circuit on the exit status, $?:', null],
    ['false || echo "recovered"; echo "status was $?"', '|| runs only after a failure'],
    ['Globbing matches names in the current directory:', null],
    ['ls *.txt', 'the glob expands against the VFS, sorted'],
    ['Everything composes, like a real shell:', null],
    ['cat fruits.txt | sort | uniq -c', 'the classic sort | uniq -c histogram'],
  ];
  for (const [cmd, note] of steps) {
    if (note === null) { console.log('\n— ' + cmd + '\n'); continue; }
    const promptLine = `husk:~$ ${cmd}`;
    console.log(promptLine);
    const r = sh.run(cmd);
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    console.log(`    \x1b[2m# ${note}\x1b[0m`);
  }
  console.log('\n════════════════════════════════════════════════════════════════');
  console.log(' All of that — lexer, parser, expansion, VFS, builtins — is in');
  console.log(' husk-core.js, hand-written, no dependencies, no eval.');
  console.log('════════════════════════════════════════════════════════════════');
  return 0;
}

const code = main(process.argv);
if (typeof code === 'number') process.exit(code);
