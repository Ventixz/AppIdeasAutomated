'use strict';

/*
 * tests.js — dependency-free assertions for the Snake engine. Run with
 * `node tests.js`. Covers the four correctness traps the core calls out
 * (reversal, double-press reversal, tail-follow, uniform food / win) plus the
 * ordinary mechanics (movement, growth, wall death, scoring, snapshots).
 */

const {
  SnakeGame,
  DIRECTIONS,
  OPPOSITE,
  isOpposite,
  mulberry32,
  STATUS,
} = require('./snake-core.js');

let passed = 0;
let failed = 0;
const failures = [];

function ok(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(msg);
  }
}
function eq(a, b, msg) {
  ok(a === b, `${msg} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
function deepEq(a, b, msg) {
  ok(JSON.stringify(a) === JSON.stringify(b), `${msg} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
function throws(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch (_) {
    threw = true;
  }
  ok(threw, `${msg} — expected a throw`);
}

// A game whose food is parked somewhere the snake won't reach, so we can test
// movement/collision without an accidental apple changing the length.
function gameNoFood(opts = {}) {
  const g = new SnakeGame({ width: 20, height: 20, startLength: 3, ...opts });
  g.food = { x: -1, y: -1 }; // off-board: never eaten
  return g;
}

// ===========================================================================
// Construction & validation
// ===========================================================================

(function construction() {
  const g = new SnakeGame({ width: 10, height: 8, startLength: 3, seed: 1 });
  eq(g.width, 10, 'width stored');
  eq(g.height, 8, 'height stored');
  eq(g.length, 3, 'starts at startLength');
  eq(g.direction, 'right', 'starts heading right');
  eq(g.status, STATUS.READY, 'starts READY');
  eq(g.score, 0, 'score starts at 0');
  ok(g.food !== null, 'food placed on construction');

  // Head is to the right of the tail (so the first RIGHT tick is safe).
  ok(g.head.x > g.snake[g.length - 1].x, 'head is right of tail');
  // All segments share the centre row.
  const cy = g.snake[0].y;
  ok(g.snake.every((s) => s.y === cy), 'body starts on one row');

  throws(() => new SnakeGame({ width: 1 }), 'rejects width < 2');
  throws(() => new SnakeGame({ height: 0 }), 'rejects height < 2');
  throws(() => new SnakeGame({ width: 5, height: 5, startLength: 0 }), 'rejects startLength < 1');
  throws(() => new SnakeGame({ width: 3, height: 3, startLength: 10 }), 'rejects startLength bigger than board');
  throws(() => new SnakeGame({ width: 3, height: 5, startLength: 4 }), 'rejects startLength wider than board');
})();

// ===========================================================================
// Direction helpers
// ===========================================================================

(function directions() {
  ok(isOpposite('up', 'down'), 'up/down are opposite');
  ok(isOpposite('left', 'right'), 'left/right are opposite');
  ok(!isOpposite('up', 'left'), 'up/left are not opposite');
  ok(!isOpposite('up', 'up'), 'up/up are not opposite');
  eq(OPPOSITE.up, 'down', 'OPPOSITE map up');
  eq(OPPOSITE.right, 'left', 'OPPOSITE map right');
  deepEq(DIRECTIONS.up, { x: 0, y: -1 }, 'up delta');
  deepEq(DIRECTIONS.right, { x: 1, y: 0 }, 'right delta');
})();

// ===========================================================================
// Movement basics
// ===========================================================================

(function movement() {
  const g = gameNoFood();
  const h0 = { ...g.head };
  g.turn('right'); // starts the game (same as current heading: it's a no-op in the queue but starts)
  const r = g.tick();
  ok(r.moved, 'tick moves when running');
  eq(g.head.x, h0.x + 1, 'head advanced right by 1');
  eq(g.head.y, h0.y, 'head stayed on its row');
  eq(g.length, 3, 'length unchanged without food');
  eq(g.ticks, 1, 'tick counter incremented');

  // Body follows: each tick the snake should still be contiguous.
  g.tick();
  g.tick();
  for (let i = 1; i < g.length; i++) {
    const dx = Math.abs(g.snake[i].x - g.snake[i - 1].x);
    const dy = Math.abs(g.snake[i].y - g.snake[i - 1].y);
    eq(dx + dy, 1, `segment ${i} is adjacent to the one ahead`);
  }
})();

(function readyBoardDoesNotMove() {
  const g = gameNoFood();
  const before = g.toString();
  const r = g.tick(); // not started yet
  ok(!r.moved, 'READY board does not move on tick');
  eq(g.toString(), before, 'board unchanged while READY');
  eq(g.status, STATUS.READY, 'still READY');
})();

(function turningStartsGame() {
  const g = gameNoFood();
  eq(g.status, STATUS.READY, 'READY before input');
  g.turn('up');
  eq(g.status, STATUS.RUNNING, 'first turn starts the game');
})();

// ===========================================================================
// TRAP #1 — you cannot reverse 180° into your neck
// ===========================================================================

(function noReversal() {
  const g = gameNoFood();
  g.turn('right');
  g.tick(); // now moving right
  const accepted = g.turn('left'); // straight reversal
  ok(!accepted, 'reversal into the neck is refused');
  const r = g.tick();
  eq(g.direction, 'right', 'heading unchanged after refused reversal');
  ok(!r.died, 'snake did not die from a refused reversal');
})();

(function perpendicularTurnsAllowed() {
  const g = gameNoFood();
  g.turn('right');
  g.tick();
  ok(g.turn('up'), 'perpendicular turn (up) accepted');
  g.tick();
  eq(g.direction, 'up', 'now heading up');
  ok(g.turn('left'), 'perpendicular turn (left) accepted');
  g.tick();
  eq(g.direction, 'left', 'now heading left');
})();

// ===========================================================================
// TRAP #2 — two keypresses between ticks must not fold the snake back
// ===========================================================================

(function doublePressReversal() {
  const g = gameNoFood();
  g.turn('right');
  g.tick(); // moving right
  // Press UP then LEFT before the next tick. UP is legal; LEFT relative to UP
  // is also legal in isolation — but LEFT relative to the queued UP is a turn,
  // and crucially the snake must not end up heading LEFT this tick.
  ok(g.turn('up'), 'first queued turn up accepted');
  const leftAccepted = g.turn('left'); // relative to queued UP, left is valid
  // The important invariant: after the next tick we are NOT moving opposite to
  // the pre-tick heading (right). We should be moving UP (the first queued).
  g.tick();
  eq(g.direction, 'up', 'first queued turn is applied, not the reversal');
  ok(!g.getState().snake.slice(1).some((s) => s.x === g.head.x && s.y === g.head.y), 'head did not land on the neck');

  // Now the classic killer: moving right, queue UP then DOWN. DOWN is opposite
  // UP so it must be refused outright.
  const g2 = gameNoFood();
  g2.turn('right');
  g2.tick();
  ok(g2.turn('up'), 'queue up');
  ok(!g2.turn('down'), 'down (opposite of queued up) is refused');
})();

(function queueCapAtTwo() {
  const g = gameNoFood();
  g.turn('right');
  g.tick();
  ok(g.turn('up'), 'queue slot 1');
  ok(g.turn('left'), 'queue slot 2');
  ok(!g.turn('down'), 'queue slot 3 refused (cap at 2)');
  // down would also be a reversal of left, but the cap is the first guard
  eq(g.pendingMoves.length, 2, 'exactly two moves queued');
})();

(function duplicateTurnIgnored() {
  const g = gameNoFood();
  g.turn('right');
  g.tick();
  ok(g.turn('up'), 'up accepted');
  ok(!g.turn('up'), 'duplicate up does not take a queue slot');
  eq(g.pendingMoves.length, 1, 'still only one queued');
})();

// ===========================================================================
// TRAP #3 — chasing your own tail is legal (tail vacates on a non-eating move)
// ===========================================================================

(function tailFollowIsLegal() {
  // Build a snake curled so the head would move into the tail's current cell.
  // Layout: a 4-long snake in a 2x2 square, head chasing tail. Moving forward
  // frees the tail cell on the same tick, so entering it must NOT be a death.
  //
  //   head at (1,0) heading... we set up a U-turn loop manually.
  const g = new SnakeGame({ width: 6, height: 6, startLength: 1, seed: 1 });
  g.food = { x: -1, y: -1 };
  // Hand-place a 4-segment snake:  (1,1)=head going down, body (1,0)(0,0)(0,1)
  // Head(1,1) heading 'down' -> next (1,2) empty, trivial. Instead craft the
  // tail-chase precisely:
  //   body: head (0,0), (1,0), (1,1), (0,1)  — a square loop, head top-left
  // heading 'left'? head (0,0) left -> off board. Let's head 'up' impossible.
  // Simpler, robust construction below.
  g.snake = [
    { x: 1, y: 0 }, // head
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: 0, y: 0 }, // tail — directly left of the head's intended target?
  ];
  g.direction = 'left'; // head (1,0) -> (0,0), which is the tail cell
  g.status = STATUS.RUNNING;
  g.pendingMoves = [];
  const r = g.tick();
  ok(!r.died, 'moving into the vacating tail cell is not death');
  eq(g.head.x, 0, 'head moved into the old tail cell (x)');
  eq(g.head.y, 0, 'head moved into the old tail cell (y)');
  eq(g.length, 4, 'length unchanged');
})();

(function tailIsSolidWhenGrowing() {
  // Same curled snake, but with food ON the target cell so the snake grows —
  // now the tail stays put and moving onto it IS a self-collision.
  const g = new SnakeGame({ width: 6, height: 6, startLength: 1, seed: 1 });
  g.snake = [
    { x: 1, y: 0 }, // head
    { x: 1, y: 1 },
    { x: 0, y: 1 },
    { x: 0, y: 0 }, // tail
  ];
  g.direction = 'left';
  g.status = STATUS.RUNNING;
  g.pendingMoves = [];
  g.food = { x: 0, y: 0 }; // apple sits on the tail cell
  const r = g.tick();
  ok(r.died, 'growing into your own (now stationary) tail is death');
  eq(r.collision, 'self', 'collision reported as self');
})();

(function straightSelfCollision() {
  // A longer snake folded so the head runs into a mid-body segment.
  const g = new SnakeGame({ width: 6, height: 6, startLength: 1, seed: 1 });
  g.food = { x: -1, y: -1 };
  g.snake = [
    { x: 2, y: 2 }, // head
    { x: 2, y: 1 },
    { x: 3, y: 1 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
  ];
  g.direction = 'right'; // (2,2) -> (3,2) which is a mid-body segment
  g.status = STATUS.RUNNING;
  g.pendingMoves = [];
  const r = g.tick();
  ok(r.died, 'running into a mid-body segment is death');
  eq(r.collision, 'self', 'collision reported as self');
})();

// ===========================================================================
// Wall collisions & wrap mode
// ===========================================================================

(function wallDeath() {
  const g = new SnakeGame({ width: 5, height: 5, startLength: 1, seed: 1 });
  g.food = { x: -1, y: -1 };
  g.snake = [{ x: 4, y: 2 }]; // head against the right wall
  g.direction = 'right';
  g.status = STATUS.RUNNING;
  g.pendingMoves = [];
  const r = g.tick();
  ok(r.died, 'hitting the right wall kills');
  eq(r.collision, 'wall', 'collision reported as wall');
  eq(g.status, STATUS.GAME_OVER, 'status is game over');
  // A finished game ignores further ticks and turns.
  const r2 = g.tick();
  ok(!r2.moved, 'no movement after game over');
  ok(!g.turn('up'), 'turns refused after game over');
})();

(function wrapMode() {
  const g = new SnakeGame({ width: 5, height: 5, startLength: 1, wrap: true, seed: 1 });
  g.food = { x: -1, y: -1 };
  g.snake = [{ x: 4, y: 2 }];
  g.direction = 'right';
  g.status = STATUS.RUNNING;
  g.pendingMoves = [];
  const r = g.tick();
  ok(!r.died, 'wrap mode does not die at the wall');
  eq(g.head.x, 0, 'wrapped around to x=0');
  eq(g.head.y, 2, 'row unchanged on horizontal wrap');

  // Vertical wrap up from the top edge.
  g.snake = [{ x: 2, y: 0 }];
  g.direction = 'up';
  g.pendingMoves = [];
  g.tick();
  eq(g.head.y, 4, 'wrapped to the bottom row');
})();

// ===========================================================================
// Eating & growth
// ===========================================================================

(function eatingGrows() {
  const g = new SnakeGame({ width: 10, height: 10, startLength: 3, seed: 1 });
  // Put the apple directly ahead of the head.
  g.food = { x: g.head.x + 1, y: g.head.y };
  g.turn('right');
  const r = g.tick();
  ok(r.ate, 'ate the apple');
  ok(r.grew, 'grew flag set');
  eq(g.length, 4, 'length increased by 1');
  eq(g.score, 1, 'score incremented');
  ok(g.food !== null, 'a new apple was placed');
  ok(!(g.food.x === g.head.x && g.food.y === g.head.y), 'new apple not under the head');
})();

(function foodNeverOnSnake() {
  // Run many ticks on a small board and assert the apple is never on the snake.
  const g = new SnakeGame({ width: 8, height: 8, startLength: 3, seed: 42 });
  g.turn('right');
  let safe = true;
  for (let i = 0; i < 200; i++) {
    const r = g.tick();
    if (r.died || r.won) break;
    if (g.food && g.isSnake(g.food.x, g.food.y)) safe = false;
    // Wander a little so we actually eat things.
    if (i % 5 === 0) g.turn(['up', 'down', 'left', 'right'][i % 4]);
  }
  ok(safe, 'apple is never placed on the snake across a long run');
})();

// ===========================================================================
// TRAP #4 — uniform food placement & winning by filling the board
// ===========================================================================

(function placeFoodIsUniform() {
  // On an empty-ish board, over many draws every free cell should appear.
  const g = new SnakeGame({ width: 4, height: 4, startLength: 1, seed: 7 });
  g.snake = [{ x: 0, y: 0 }]; // one cell occupied -> 15 free
  const seen = new Set();
  for (let i = 0; i < 5000; i++) {
    g.placeFood();
    ok(!(g.food.x === 0 && g.food.y === 0), 'food never on the one occupied cell');
    seen.add(g.food.y * 4 + g.food.x);
  }
  eq(seen.size, 15, 'every one of the 15 free cells gets chosen at least once');
})();

(function winByFillingBoard() {
  // Tiny board, snake already filling all but one cell, apple on the last cell.
  // Eating it should WIN (no empty cell left to place a new apple).
  const g = new SnakeGame({ width: 2, height: 2, startLength: 1, seed: 1 });
  // Fill 3 of 4 cells; head positioned to step onto the 4th (the apple).
  g.snake = [
    { x: 1, y: 0 }, // head
    { x: 0, y: 0 },
    { x: 0, y: 1 },
  ];
  g.direction = 'down'; // (1,0) -> (1,1): the last free cell
  g.status = STATUS.RUNNING;
  g.pendingMoves = [];
  g.food = { x: 1, y: 1 };
  const r = g.tick();
  ok(r.won, 'filling the final cell wins the game');
  eq(g.status, STATUS.WON, 'status is WON');
  eq(g.length, 4, 'snake fills all four cells');
  eq(g.food, null, 'no apple remains on a full board');
})();

(function placeFoodReturnsFalseWhenFull() {
  const g = new SnakeGame({ width: 2, height: 2, startLength: 1, seed: 1 });
  g.snake = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]; // all four cells
  eq(g.placeFood(), false, 'placeFood returns false on a full board');
})();

// ===========================================================================
// Reset & snapshots
// ===========================================================================

(function resetRestores() {
  const g = gameNoFood({ width: 10, height: 10, startLength: 3 });
  g.turn('up');
  g.tick();
  g.tick();
  g.reset();
  eq(g.status, STATUS.READY, 'reset returns to READY');
  eq(g.length, 3, 'reset restores start length');
  eq(g.score, 0, 'reset zeroes score');
  eq(g.ticks, 0, 'reset zeroes ticks');
  eq(g.direction, 'right', 'reset restores heading');
  eq(g.pendingMoves.length, 0, 'reset clears the input queue');
})();

(function snapshotIsACopy() {
  const g = gameNoFood();
  const s = g.getState();
  s.snake[0].x = 999; // mutate the snapshot
  ok(g.head.x !== 999, 'getState returns a copy, not live references');
  eq(typeof s.width, 'number', 'snapshot has width');
  eq(typeof s.status, 'string', 'snapshot has status');
  ok(Array.isArray(s.snake), 'snapshot snake is an array');
})();

(function toStringRenders() {
  const g = new SnakeGame({ width: 3, height: 3, startLength: 1, seed: 1 });
  g.snake = [{ x: 1, y: 1 }];
  g.food = { x: 0, y: 0 };
  const s = g.toString();
  const rows = s.split('\n');
  eq(rows.length, 3, 'toString has one line per row');
  eq(rows[1][1], '#', 'head rendered as #');
  eq(rows[0][0], '*', 'food rendered as *');
  eq(rows[2][2], '.', 'empty rendered as .');
})();

// ===========================================================================
// PRNG determinism
// ===========================================================================

(function rngIsDeterministic() {
  const a = mulberry32(12345);
  const b = mulberry32(12345);
  for (let i = 0; i < 100; i++) {
    eq(a(), b(), `mulberry32 is deterministic at draw ${i}`);
  }
  const vals = [];
  const r = mulberry32(999);
  for (let i = 0; i < 1000; i++) {
    const v = r();
    ok(v >= 0 && v < 1, 'rng in [0,1)');
    vals.push(v);
  }
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  ok(mean > 0.45 && mean < 0.55, `rng mean is roughly 0.5 (got ${mean.toFixed(3)})`);
})();

(function sameSeedSameGame() {
  // Two games with the same seed, driven identically, stay byte-identical.
  const drive = (g) => {
    const moves = ['right', 'down', 'left', 'up', 'right', 'right', 'down'];
    for (let i = 0; i < 60; i++) {
      if (i < moves.length) g.turn(moves[i]);
      const r = g.tick();
      if (r.died || r.won) break;
    }
    return g.toString();
  };
  const g1 = new SnakeGame({ width: 12, height: 12, startLength: 3, seed: 2024 });
  const g2 = new SnakeGame({ width: 12, height: 12, startLength: 3, seed: 2024 });
  eq(drive(g1), drive(g2), 'same seed + same inputs => identical board');
})();

// ===========================================================================
// A full scripted game: eat several apples deterministically
// ===========================================================================

(function scriptedEating() {
  const g = new SnakeGame({ width: 10, height: 10, startLength: 3, seed: 1 });
  let apples = 0;
  g.turn('right');
  // Drive a serpentine: run along a row eating an apple each step, and when the
  // head nears a wall, drop down one row and reverse horizontal direction. This
  // keeps the snake alive long enough to eat well past the board width.
  for (let i = 0; i < 60; i++) {
    const dir = g.direction;
    // Decide a turn BEFORE placing the apple, so the apple lands where we go.
    if (dir === 'right' && g.head.x >= g.width - 1) g.turn('down');
    else if (dir === 'left' && g.head.x <= 0) g.turn('down');
    else if (dir === 'down') g.turn(g.head.x === 0 ? 'right' : 'left');

    const nextDir = g.pendingMoves.length ? g.pendingMoves[0] : g.direction;
    const d = DIRECTIONS[nextDir];
    const fx = g.head.x + d.x;
    const fy = g.head.y + d.y;
    if (fx < 0 || fx >= g.width || fy < 0 || fy >= g.height) break;
    g.food = { x: fx, y: fy };

    const r = g.tick();
    if (r.ate) apples++;
    if (r.died || r.won) break;
  }
  ok(apples >= 8, `ate many apples in the scripted serpentine run (got ${apples})`);
  eq(g.length, 3 + apples, 'length equals start + apples eaten');
  eq(g.score, apples, 'score equals apples eaten');
})();

// ===========================================================================

console.log(`\nSnake engine tests: ${passed} passed, ${failed} failed.`);
if (failed) {
  console.log('\nFailures:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('All green. ✔');
}
