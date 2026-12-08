'use strict';

/*
 * snake-core.js — the entire game of Snake as one DOM-free, timer-free state
 * machine. No canvas, no `requestAnimationFrame`, no `Date`, no `Math.random`
 * reaching into global state. You hand it a board size and a source of
 * randomness; it hands you back an immutable-ish snapshot after every tick.
 *
 * The same engine runs the browser page, the terminal version, and the tests.
 *
 * ---------------------------------------------------------------------------
 * The four things a correct Snake has to get right (and the easy version gets
 * wrong):
 *
 *   1. You cannot reverse 180° into your own neck. If the snake moves RIGHT,
 *      pressing LEFT must be ignored — otherwise the head walks straight into
 *      the second body segment and the game ends on a keypress that felt
 *      harmless. The direction that matters is the one the snake *last moved*,
 *      not the last key pressed (see #2).
 *
 *   2. Two keypresses between two ticks must not let you fold back on yourself.
 *      Moving RIGHT, if you press UP then LEFT before the next tick, a naive
 *      "latest key wins" lets LEFT through (UP made it legal for a moment) and
 *      you die. The fix is a small input QUEUE: each queued turn is validated
 *      against the direction that will actually precede it, not against the
 *      live heading.
 *
 *   3. Chasing your own tail is legal. When the snake moves and does NOT eat,
 *      the tail vacates its cell in the same tick — so moving the head into the
 *      square the tail is leaving is fine. Checking the new head against the
 *      whole body (tail included) reports a phantom collision and kills a snake
 *      that should have lived. The tail is only solid on the tick you grow.
 *
 *   4. Food must land on a free cell, chosen uniformly, in O(free) — never by
 *      "pick a random cell, retry if occupied". Rejection sampling appears to
 *      work and then hangs the game near the end, when the board is almost full
 *      and nearly every guess is a miss. We enumerate the empty cells and index
 *      one directly, so placing the last apple is as cheap as the first — and
 *      when there is no empty cell the snake has filled the board: you WIN.
 * ---------------------------------------------------------------------------
 */

// --- Directions -------------------------------------------------------------

const DIRECTIONS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const OPPOSITE = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

/** Are two direction names exact opposites (a 180° reversal)? */
function isOpposite(a, b) {
  return OPPOSITE[a] === b;
}

// --- A tiny seeded PRNG so games are reproducible and testable --------------
//
// mulberry32: one 32-bit state, good enough for apple placement and fully
// deterministic given a seed. The engine never calls Math.random itself — the
// RNG is injected — so a test can replay an exact game and the browser can use
// a fresh seed each run.

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- Game state -------------------------------------------------------------

const STATUS = {
  READY: 'ready', // not started yet (or reset) — accepts a first move
  RUNNING: 'running',
  GAME_OVER: 'gameover', // hit a wall or itself
  WON: 'won', // filled the entire board
};

const DEFAULTS = {
  width: 20,
  height: 20,
  startLength: 3,
  // Walls kill by default. With `wrap: true` the snake passes through an edge
  // and reappears on the far side (still dies on self-collision).
  wrap: false,
};

class SnakeGame {
  /**
   * @param {object} [opts]
   * @param {number} [opts.width=20]
   * @param {number} [opts.height=20]
   * @param {number} [opts.startLength=3]
   * @param {boolean} [opts.wrap=false]
   * @param {number} [opts.seed=1] seed for the built-in PRNG
   * @param {() => number} [opts.rng] inject your own [0,1) source (overrides seed)
   */
  constructor(opts = {}) {
    const cfg = { ...DEFAULTS, ...opts };
    if (!Number.isInteger(cfg.width) || cfg.width < 2) {
      throw new Error('width must be an integer >= 2');
    }
    if (!Number.isInteger(cfg.height) || cfg.height < 2) {
      throw new Error('height must be an integer >= 2');
    }
    const cells = cfg.width * cfg.height;
    if (!Number.isInteger(cfg.startLength) || cfg.startLength < 1) {
      throw new Error('startLength must be an integer >= 1');
    }
    if (cfg.startLength > cells) {
      throw new Error('startLength does not fit on the board');
    }

    this.width = cfg.width;
    this.height = cfg.height;
    this.startLength = cfg.startLength;
    this.wrap = !!cfg.wrap;
    this.rng = typeof cfg.rng === 'function' ? cfg.rng : mulberry32(cfg.seed == null ? 1 : cfg.seed);

    this.reset();
  }

  /** Back to a fresh, unstarted board. */
  reset() {
    // Snake starts horizontal, centred, heading right, tail to the left of
    // the head so the first RIGHT tick doesn't instantly self-collide.
    const cy = Math.floor(this.height / 2);
    const headX = Math.floor((this.width + this.startLength) / 2) - 1;
    const body = [];
    for (let i = 0; i < this.startLength; i++) {
      // body[0] is the HEAD; later entries trail behind it to the left.
      body.push({ x: headX - i, y: cy });
    }
    // Guard against a startLength wider than the board.
    for (const seg of body) {
      if (seg.x < 0) throw new Error('startLength does not fit on the board width');
    }

    this.snake = body;
    this.direction = 'right'; // the direction last MOVED
    this.pendingMoves = []; // queued, validated turns (max 2)
    this.status = STATUS.READY;
    this.score = 0;
    this.ticks = 0;
    this.food = null;
    this.placeFood();
    return this;
  }

  // --- Input ----------------------------------------------------------------

  /**
   * Queue a turn. Rejects a move that would reverse 180° relative to the
   * direction that will precede it (live heading, or the last queued move).
   * At most two moves are buffered — enough to turn a tight corner in one tick
   * window without letting a third press fold the snake back.
   *
   * @param {'up'|'down'|'left'|'right'} dir
   * @returns {boolean} whether the move was accepted into the queue
   */
  turn(dir) {
    if (!DIRECTIONS[dir]) throw new Error(`unknown direction: ${dir}`);
    if (this.status === STATUS.GAME_OVER || this.status === STATUS.WON) return false;

    // The move this turn would follow: the last queued one, else the live
    // heading. This is the fix for the "two keys between ticks" reversal bug.
    const prev = this.pendingMoves.length
      ? this.pendingMoves[this.pendingMoves.length - 1]
      : this.direction;

    if (isOpposite(dir, prev)) return false; // 180° reversal — refuse

    // First valid (non-reversal) input on a READY board starts the clock —
    // even when it equals the current heading ("press right to go").
    const wasReady = this.status === STATUS.READY;
    if (wasReady) this.status = STATUS.RUNNING;

    if (dir === prev) return wasReady; // no queue slot needed; counts only as a start
    if (this.pendingMoves.length >= 2) return false; // queue is full
    this.pendingMoves.push(dir);
    return true;
  }

  // --- The tick: advance the world by one step ------------------------------

  /**
   * Advance one step. Returns a result describing what happened this tick:
   *   { moved, ate, status, grew, died, won, collision }
   * A READY or finished game returns a no-op result.
   */
  tick() {
    if (this.status !== STATUS.RUNNING) {
      return { moved: false, ate: false, status: this.status, grew: false, died: false, won: false };
    }

    // Consume one queued turn (if any) as the direction we actually move.
    if (this.pendingMoves.length) {
      this.direction = this.pendingMoves.shift();
    }

    const delta = DIRECTIONS[this.direction];
    const head = this.snake[0];
    let nx = head.x + delta.x;
    let ny = head.y + delta.y;

    // Walls: wrap or die.
    if (this.wrap) {
      nx = (nx + this.width) % this.width;
      ny = (ny + this.height) % this.height;
    } else if (nx < 0 || nx >= this.width || ny < 0 || ny >= this.height) {
      this.status = STATUS.GAME_OVER;
      return { moved: false, ate: false, status: this.status, grew: false, died: true, won: false, collision: 'wall' };
    }

    const willEat = this.food && nx === this.food.x && ny === this.food.y;

    // Self-collision — but the TAIL is about to move away, so it isn't solid
    // this tick UNLESS we're about to grow (eating keeps the tail in place).
    // Walk the body; skip the final segment when we won't grow.
    const bodyLen = this.snake.length;
    const solidUntil = willEat ? bodyLen : bodyLen - 1; // exclusive upper bound
    for (let i = 0; i < solidUntil; i++) {
      if (this.snake[i].x === nx && this.snake[i].y === ny) {
        this.status = STATUS.GAME_OVER;
        return { moved: false, ate: false, status: this.status, grew: false, died: true, won: false, collision: 'self' };
      }
    }

    // Move: push the new head on the front.
    this.snake.unshift({ x: nx, y: ny });
    this.ticks++;

    let grew = false;
    if (willEat) {
      this.score++;
      grew = true;
      // Snake kept its tail (it grew by one). Place the next apple.
      const placed = this.placeFood();
      if (!placed) {
        // No empty cell left — the snake fills the board. Victory.
        this.status = STATUS.WON;
        this.food = null;
        return { moved: true, ate: true, status: this.status, grew: true, died: false, won: true };
      }
    } else {
      // Didn't eat — drop the tail so length is unchanged.
      this.snake.pop();
    }

    return { moved: true, ate: willEat, status: this.status, grew, died: false, won: false };
  }

  // --- Food placement -------------------------------------------------------

  /**
   * Put one apple on a uniformly-chosen EMPTY cell in O(cells) time and O(1)
   * extra passes — no rejection sampling. Returns false when the board is full
   * (no empty cell exists), leaving food unchanged for the caller to detect.
   */
  placeFood() {
    const occupied = new Set();
    for (const seg of this.snake) occupied.add(seg.y * this.width + seg.x);

    const freeCount = this.width * this.height - occupied.size;
    if (freeCount <= 0) {
      return false;
    }

    // Pick the k-th free cell (0-indexed) directly.
    let k = Math.floor(this.rng() * freeCount);
    if (k >= freeCount) k = freeCount - 1; // guard a rng() that returns ~1

    for (let idx = 0, seen = 0; idx < this.width * this.height; idx++) {
      if (occupied.has(idx)) continue;
      if (seen === k) {
        this.food = { x: idx % this.width, y: Math.floor(idx / this.width) };
        return true;
      }
      seen++;
    }
    /* istanbul ignore next — unreachable: k < freeCount guarantees a hit */
    return false;
  }

  // --- Snapshots & helpers --------------------------------------------------

  /** True if (x,y) is any snake segment. */
  isSnake(x, y) {
    return this.snake.some((s) => s.x === x && s.y === y);
  }

  get head() {
    return this.snake[0];
  }

  get length() {
    return this.snake.length;
  }

  /** A plain, copied snapshot — safe to hand to a renderer or serialize. */
  getState() {
    return {
      width: this.width,
      height: this.height,
      wrap: this.wrap,
      status: this.status,
      score: this.score,
      ticks: this.ticks,
      length: this.snake.length,
      direction: this.direction,
      snake: this.snake.map((s) => ({ x: s.x, y: s.y })),
      food: this.food ? { x: this.food.x, y: this.food.y } : null,
    };
  }

  /**
   * Render the board to a string grid — used by the CLI and by tests that
   * want to assert on a whole board at once. `#`=head, `o`=body, `*`=food,
   * `.`=empty.
   */
  toString() {
    const rows = [];
    for (let y = 0; y < this.height; y++) {
      let row = '';
      for (let x = 0; x < this.width; x++) {
        if (this.head.x === x && this.head.y === y) row += '#';
        else if (this.isSnake(x, y)) row += 'o';
        else if (this.food && this.food.x === x && this.food.y === y) row += '*';
        else row += '.';
      }
      rows.push(row);
    }
    return rows.join('\n');
  }
}

// --- Exports (Node + browser) ----------------------------------------------

const api = { SnakeGame, DIRECTIONS, OPPOSITE, isOpposite, mulberry32, STATUS, DEFAULTS };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof window !== 'undefined') {
  window.SnakeCore = api;
}
