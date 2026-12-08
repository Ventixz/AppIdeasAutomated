#!/usr/bin/env node
'use strict';

/*
 * cli.js — Snake in your terminal, driven by the exact same engine as the web
 * page (snake-core.js). Two modes:
 *
 *   node cli.js            interactive: raw-mode arrow keys / WASD, live board
 *   node cli.js --auto     a bundled greedy bot plays itself (no TTY needed),
 *                          handy as a smoke test and to watch the engine run
 *
 * Flags: --width N --height N --speed MS --wrap --seed N --auto --steps N
 */

const { SnakeGame, DIRECTIONS, STATUS } = require('./snake-core.js');

function parseArgs(argv) {
  const o = { width: 20, height: 20, speed: 110, wrap: false, seed: (Date.now() >>> 0), auto: false, steps: 2000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--wrap') o.wrap = true;
    else if (a === '--auto') o.auto = true;
    else if (a === '--width') o.width = parseInt(argv[++i], 10);
    else if (a === '--height') o.height = parseInt(argv[++i], 10);
    else if (a === '--speed') o.speed = parseInt(argv[++i], 10);
    else if (a === '--seed') o.seed = parseInt(argv[++i], 10) >>> 0;
    else if (a === '--steps') o.steps = parseInt(argv[++i], 10);
    else if (a === '--help' || a === '-h') o.help = true;
  }
  return o;
}

const HELP = `Snake (terminal)

  node cli.js [options]

Options:
  --auto          watch a greedy bot play (no keyboard needed)
  --width N       board width  (default 20)
  --height N      board height (default 20)
  --speed MS      ms per step  (default 110)
  --wrap          walls wrap instead of killing
  --seed N        PRNG seed for apple placement
  --steps N       max steps in --auto mode (default 2000)
  -h, --help      this help

Interactive controls: arrow keys or WASD to turn, 'p' pause, 'q' quit.`;

// ANSI helpers
const CLEAR = '\x1b[2J\x1b[H';
const HIDE = '\x1b[?25l';
const SHOW = '\x1b[?25h';
const GREEN = (s) => `\x1b[32m${s}\x1b[0m`;
const CYAN = (s) => `\x1b[36m${s}\x1b[0m`;
const RED = (s) => `\x1b[31m${s}\x1b[0m`;

function render(game) {
  const s = game.getState();
  const head = s.snake[0];
  const bodySet = new Set(s.snake.map((seg) => seg.y * s.width + seg.x));
  let out = '';
  out += `  Score ${s.score}   Length ${s.length}   ${s.status.toUpperCase()}\n`;
  out += '  ┌' + '─'.repeat(s.width * 2) + '┐\n';
  for (let y = 0; y < s.height; y++) {
    out += '  │';
    for (let x = 0; x < s.width; x++) {
      if (head.x === x && head.y === y) out += CYAN('██');
      else if (bodySet.has(y * s.width + x)) out += GREEN('▓▓');
      else if (s.food && s.food.x === x && s.food.y === y) out += RED('●●');
      else out += '  ';
    }
    out += '│\n';
  }
  out += '  └' + '─'.repeat(s.width * 2) + '┘\n';
  return out;
}

// A tiny greedy bot for --auto: head toward the food, prefer a safe move
// (won't instantly hit a wall or the body), never reverse. Good enough to
// exercise the engine for a long self-playing run; not an optimal solver.
function greedyMove(game) {
  const s = game.getState();
  const head = s.snake[0];
  const food = s.food;
  const bodySet = new Set(s.snake.slice(0, -1).map((seg) => seg.y * s.width + seg.x));

  const candidates = ['up', 'down', 'left', 'right'].filter((d) => d !== opposite(s.direction));

  function score(dir) {
    const delta = DIRECTIONS[dir];
    let nx = head.x + delta.x;
    let ny = head.y + delta.y;
    if (s.wrap) {
      nx = (nx + s.width) % s.width;
      ny = (ny + s.height) % s.height;
    } else if (nx < 0 || nx >= s.width || ny < 0 || ny >= s.height) {
      return -Infinity; // fatal
    }
    if (bodySet.has(ny * s.width + nx)) return -Infinity; // fatal
    // Manhattan distance to food (lower is better) — negated so higher = better.
    const dist = food ? Math.abs(nx - food.x) + Math.abs(ny - food.y) : 0;
    return -dist;
  }

  let best = null;
  let bestScore = -Infinity;
  for (const d of candidates) {
    const sc = score(d);
    if (sc > bestScore) {
      bestScore = sc;
      best = d;
    }
  }
  return best;
}

function opposite(d) {
  return { up: 'down', down: 'up', left: 'right', right: 'left' }[d];
}

async function runAuto(opts) {
  const game = new SnakeGame({ width: opts.width, height: opts.height, wrap: opts.wrap, seed: opts.seed, startLength: 3 });
  game.turn(game.direction);
  process.stdout.write(HIDE);
  for (let i = 0; i < opts.steps; i++) {
    const mv = greedyMove(game);
    if (mv) game.turn(mv);
    const r = game.tick();
    process.stdout.write(CLEAR + render(game) + `  (auto · step ${i + 1})\n`);
    if (r.died || r.won) break;
    await sleep(opts.speed);
  }
  process.stdout.write(SHOW);
  const final = game.getState();
  console.log(`\n  ${final.status === STATUS.WON ? 'Solved the board!' : 'Bot finished.'} Score ${final.score}.`);
}

function runInteractive(opts) {
  if (!process.stdin.isTTY) {
    console.error('Interactive mode needs a TTY. Try: node cli.js --auto');
    process.exit(1);
  }
  const game = new SnakeGame({ width: opts.width, height: opts.height, wrap: opts.wrap, seed: opts.seed, startLength: 3 });
  let paused = false;
  let quit = false;

  const readline = require('readline');
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdout.write(HIDE);

  process.stdin.on('keypress', (str, key) => {
    const name = key && key.name;
    if (name === 'q' || (key && key.ctrl && name === 'c')) {
      quit = true;
      return;
    }
    if (name === 'p') {
      paused = !paused;
      return;
    }
    const map = { up: 'up', down: 'down', left: 'left', right: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
    const dir = map[name];
    if (dir) game.turn(dir);
  });

  game.turn(game.direction); // start moving

  const timer = setInterval(() => {
    if (quit) {
      cleanup();
      return;
    }
    if (!paused && game.status === STATUS.RUNNING) {
      game.tick();
    }
    const banner = paused ? '  [paused — p to resume]' : '  arrows/WASD · p pause · q quit';
    process.stdout.write(CLEAR + render(game) + banner + '\n');
    if (game.status === STATUS.GAME_OVER || game.status === STATUS.WON) {
      cleanup();
    }
  }, opts.speed);

  function cleanup() {
    clearInterval(timer);
    process.stdin.setRawMode(false);
    process.stdout.write(SHOW);
    const f = game.getState();
    console.log(`\n  ${f.status === STATUS.WON ? 'You win! 🏆' : 'Game over.'} Score ${f.score}.`);
    process.exit(0);
  }
}

function sleep(ms) {
  return new Promise((res) => setTimeout(res, ms));
}

(function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(HELP);
    return;
  }
  if (opts.auto) {
    runAuto(opts);
  } else {
    runInteractive(opts);
  }
})();
