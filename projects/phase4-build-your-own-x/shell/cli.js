#!/usr/bin/env node
'use strict';
/*
 * cli.js — a command-line front-end for the msh shell.
 *
 * msh runs entirely inside an in-memory virtual filesystem — it never touches
 * your real files or spawns real processes — so this CLI is a safe sandbox.
 *
 *   node cli.js                      start an interactive REPL (seeded demo FS)
 *   node cli.js -c 'echo hi | rev'   run one command line and exit
 *   node cli.js script.msh           run a script file (from the REAL disk) in msh
 *   node cli.js --demo               run a short scripted demonstration
 *   echo 'ls | sort' | node cli.js   read commands from stdin
 *
 * Exit code mirrors the shell's last $?.
 */

const fs = require('fs');
const { Shell, demoShell } = require('./msh-core.js');

function emit(r) {
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
}

const args = process.argv.slice(2);

if (args[0] === '-c') {
  const sh = demoShell();
  const r = sh.run(args.slice(1).join(' '));
  emit(r);
  process.exit(r.code);
}

if (args[0] === '--demo') {
  const sh = demoShell();
  const steps = [
    'pwd',
    'ls',
    'cat readme.txt',
    'echo "--- word frequency of data/fruits.txt ---"',
    'cat data/fruits.txt | sort | uniq -c | sort -rn',
    'echo "--- build a little tree ---"',
    'mkdir -p site/css site/js',
    'echo "body{}" > site/css/main.css',
    'echo "console.log(1)" > site/js/app.js',
    'ls site',
    'echo "--- variables, globbing, substitution ---"',
    'NAME=msh; echo "hello from $NAME, built $(echo today)"',
    'echo site/*/*',
    'grep -n banana data/fruits.txt',
    'seq 1 5 | tail -2',
  ];
  for (const line of steps) {
    process.stdout.write('\x1b[36m$ ' + line + '\x1b[0m\n');
    emit(sh.run(line));
  }
  process.exit(0);
}

if (args.length && !args[0].startsWith('-') && fs.existsSync(args[0])) {
  const sh = demoShell();
  const src = fs.readFileSync(args[0], 'utf8');
  const r = sh.run(src);
  emit(r);
  process.exit(r.code);
}

// Interactive REPL (or piped stdin).
const sh = demoShell();

if (!process.stdin.isTTY) {
  // Read all of stdin, run it as a script.
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (buf += d));
  process.stdin.on('end', () => {
    const r = sh.run(buf);
    emit(r);
    process.exit(r.code);
  });
} else {
  const readline = require('readline');
  const prompt = () => '\x1b[32mmsh\x1b[0m:\x1b[34m' + sh.vfs.cwd + '\x1b[0m$ ';
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  process.stdout.write('msh — a from-scratch shell (in-memory sandbox). Type `help`, `exit` to quit.\n');
  rl.setPrompt(prompt());
  rl.prompt();
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (trimmed === 'exit' || trimmed === 'quit') { rl.close(); return; }
    if (trimmed.length) {
      const r = sh.run(line);
      if (r.stdout) {
        let out = r.stdout;
        if (out.includes('\x1b[2J')) { process.stdout.write('\x1b[2J\x1b[H'); }
        else process.stdout.write(out.endsWith('\n') ? out : out + '\n');
      }
      if (r.stderr) process.stderr.write(r.stderr);
    }
    rl.setPrompt(prompt());
    rl.prompt();
  });
  rl.on('close', () => { process.stdout.write('\n'); process.exit(sh.status); });
}
