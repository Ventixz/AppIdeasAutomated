#!/usr/bin/env node
// cli.js — play Breakout in the terminal, or watch the bundled bot play itself.
//
//   node cli.js                 interactive (← →  or a/d to move, space to launch,
//                               p pause, q quit)
//   node cli.js --auto          a paddle-tracking bot plays itself (no TTY needed)
//   node cli.js --auto --speed 30
//   node cli.js --rows 4 --cols 8 --ball-speed 5 --seed 42
//
// The exact same engine as the browser and the tests — this file only draws its
// snapshots and forwards keys.

'use strict';

const { Breakout, greedyBot } = require('./breakout-core.js');

// ----- args ----------------------------------------------------------------

function parseArgs(argv) {
  const o = { auto: false, speed: 24, seed: Date.now() & 0xffff, rows: 6, cols: 10, ballSpeed: 4 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--auto') o.auto = true;
    else if (a === '--speed') o.speed = Number(argv[++i]);
    else if (a === '--seed') o.seed = argv[++i];
    else if (a === '--rows') o.rows = Number(argv[++i]);
    else if (a === '--cols') o.cols = Number(argv[++i]);
    else if (a === '--ball-speed') o.ballSpeed = Number(argv[++i]);
    else if (a === '--help' || a === '-h') o.help = true;
  }
  return o;
}

function usage() {
  console.log(`Breakout — terminal edition

Usage:
  node cli.js [options]

Options:
  --auto             a bot plays itself (works without a TTY)
  --speed <fps>      ticks per second (default 24)
  --seed <value>     seed the launch angle for a repeatable game
  --rows <n>         brick rows (default 6)
  --cols <n>         brick columns (default 10)
  --ball-speed <n>   ball speed in units/tick (default 4)
  -h, --help         this help

Controls (interactive):
  left / a     move paddle left
  right / d    move paddle right
  space        launch the ball (and after losing a life)
  p            pause / resume
  q / Ctrl-C   quit`);
}

// ----- rendering ------------------------------------------------------------

const COLS = 48;
const ROWS = 26;

function hud(g) {
  const hearts = '♥'.repeat(g.lives) + '♡'.repeat(Math.max(0, g.cfg.lives - g.lives));
  const status =
    g.status === 'won' ? '  ★ YOU WIN ★' :
    g.status === 'lost' ? '  GAME OVER' :
    g.status === 'ready' ? '  (space to launch)' : '';
  return ` score ${String(g.score).padStart(4)}   lives ${hearts}   bricks ${g.bricksRemaining}/${g.bricksTotal}${status}`;
}

function draw(g, paused) {
  const frame = g.toString(COLS, ROWS);
  const lines = [];
  lines.push(hud(g) + (paused ? '   [paused]' : ''));
  lines.push(frame);
  // Move cursor home and repaint (no scroll).
  process.stdout.write('\x1b[H\x1b[2J' + lines.join('\n') + '\n');
}

// ----- auto (bot) mode ------------------------------------------------------

function runAuto(opts) {
  const g = new Breakout({ seed: opts.seed, rows: opts.rows, cols: opts.cols, ballSpeed: opts.ballSpeed });
  g.launch();
  const maxTicks = 500000;

  function step() {
    g.setPaddleDir(greedyBot(g));
    g.tick();
    if (g.status === 'playing' && g.ball.stuck) g.launch();
  }

  function finish() {
    console.log(g.toString(COLS, ROWS));
    console.log(hud(g));
    console.log(g.status === 'won' ? 'Bot cleared the board.' : g.status === 'lost' ? 'Bot ran out of lives.' : 'Stopped.');
    process.exit(0);
  }

  if (!process.stdout.isTTY) {
    // Headless: run flat-out to the end, no real-time delay.
    let guard = 0;
    while (g.status === 'playing' && guard++ < maxTicks) step();
    return finish();
  }

  // Terminal: animate it.
  const interval = Math.max(1, Math.round(1000 / opts.speed));
  let guard = 0;
  const timer = setInterval(() => {
    step();
    guard++;
    draw(g, false);
    if (g.status !== 'playing' || guard > maxTicks) {
      clearInterval(timer);
      finish();
    }
  }, interval);
}

// ----- interactive mode -----------------------------------------------------

function runInteractive(opts) {
  if (!process.stdin.isTTY) {
    console.error('No interactive terminal detected. Try: node cli.js --auto');
    process.exit(1);
  }
  const g = new Breakout({ seed: opts.seed, rows: opts.rows, cols: opts.cols, ballSpeed: opts.ballSpeed });
  let paused = false;

  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');

  function quit() {
    try { stdin.setRawMode(false); } catch (e) {}
    process.stdout.write('\x1b[?25h'); // show cursor
    console.log('\nThanks for playing!');
    process.exit(0);
  }

  process.stdout.write('\x1b[?25l'); // hide cursor

  stdin.on('data', (key) => {
    if (key === '\u0003' || key === 'q') return quit(); // Ctrl-C / q
    if (key === 'p') { paused = !paused; return; }
    if (key === ' ') { g.launch(); return; }
    const step = g.cfg.paddleSpeed * 2;
    if (key === '\x1b[D' || key === 'a') { g.setPaddleCenter(g.paddle.cx - step); }
    else if (key === '\x1b[C' || key === 'd') { g.setPaddleCenter(g.paddle.cx + step); }
  });

  const interval = Math.max(1, Math.round(1000 / opts.speed));
  const timer = setInterval(() => {
    if (!paused) {
      g.tick();
    }
    draw(g, paused);
    if (g.status === 'won' || g.status === 'lost') {
      clearInterval(timer);
      setTimeout(quit, 1200);
    }
  }, interval);
}

// ----- main -----------------------------------------------------------------

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { usage(); process.exit(0); }
  if (opts.auto) runAuto(opts);
  else runInteractive(opts);
}

main();
