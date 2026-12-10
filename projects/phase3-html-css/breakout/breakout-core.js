// breakout-core.js — the Breakout engine.
//
// A DOM-free, timer-free, dependency-free state machine for Breakout. You tick
// it one fixed step at a time; the exact same engine drives the browser canvas,
// a terminal version with a self-playing bot, and the test suite. There is no
// `Math.random()` anywhere in here — all randomness comes from a seeded PRNG, so
// a given (seed, input script) replays to the identical final state, which is
// what lets the tests assert *exact* outcomes rather than tolerances.
//
// Coordinate system: x grows right, y grows DOWN. Bricks sit at small y (top),
// the paddle near large y (bottom). The ball "falls" when its y increases past
// the paddle line, which costs a life.
//
// Everything is in plain units; the renderer scales units to pixels/cells. The
// engine never knows about pixels.

'use strict';

// ---------------------------------------------------------------------------
// Seeded PRNG — mulberry32, with xmur3 to turn a string/number seed into 32 bits.
// Tiny, fast, and crucially deterministic across runs and across Node/browser.
// ---------------------------------------------------------------------------

function xmur3(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function () {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRng(seed) {
  const seedStr = String(seed === undefined || seed === null ? 'breakout' : seed);
  const seedFn = xmur3(seedStr);
  return mulberry32(seedFn());
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Default brick colour cycle by row — purely cosmetic metadata the engine
// carries so renderers don't have to reinvent it. Row 0 is the top row.
const ROW_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#a855f7'];

// Default scoring: top rows (which you clear last and are hardest to reach)
// are worth more. Index is the row number.
function defaultBrickScore(row, rows) {
  // Rows nearer the top score higher: top row = rows points, bottom row = 1.
  return rows - row;
}

const DEFAULTS = {
  width: 240,
  height: 320,
  rows: 6,
  cols: 10,
  // Brick layout
  brickGap: 2,
  brickTop: 40, // y of the top edge of the first brick row
  brickHeight: 10,
  sideMargin: 6, // left/right margin of the brick field
  // Paddle
  paddleWidth: 48,
  paddleHeight: 8,
  paddleSpeed: 6, // units per tick when a direction is held
  paddleBottomGap: 16, // distance from paddle top to field bottom
  // Ball
  ballRadius: 4,
  ballSpeed: 4, // units per tick (magnitude of velocity vector)
  maxBounceAngle: (60 * Math.PI) / 180, // max deflection from vertical off the paddle
  // Rules
  lives: 3,
};

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

class Breakout {
  constructor(opts = {}) {
    this.cfg = Object.assign({}, DEFAULTS, opts);
    if (this.cfg.rows < 1 || this.cfg.cols < 1) {
      throw new Error('rows and cols must be >= 1');
    }
    if (this.cfg.ballSpeed <= 0) throw new Error('ballSpeed must be > 0');
    this.reset(this.cfg.seed);
  }

  // ----- lifecycle -------------------------------------------------------

  reset(seed) {
    if (seed !== undefined) this.cfg.seed = seed;
    this.rng = makeRng(this.cfg.seed);
    this.status = 'ready'; // 'ready' | 'playing' | 'won' | 'lost'
    this.score = 0;
    this.lives = this.cfg.lives;
    this.ticks = 0;
    this.paddleDir = 0;
    this._buildBricks();
    this._placePaddle();
    this._resetBall();
    return this;
  }

  _buildBricks() {
    const { cols, rows, sideMargin, width, brickGap, brickTop, brickHeight } = this.cfg;
    const fieldW = width - 2 * sideMargin;
    const brickW = (fieldW - (cols - 1) * brickGap) / cols;
    this.brickW = brickW;
    this.bricks = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        this.bricks.push({
          row: r,
          col: c,
          x: sideMargin + c * (brickW + brickGap),
          y: brickTop + r * (brickHeight + brickGap),
          w: brickW,
          h: brickHeight,
          alive: true,
          color: ROW_COLORS[r % ROW_COLORS.length],
          score: defaultBrickScore(r, rows),
        });
      }
    }
    this.bricksRemaining = this.bricks.length;
    this.bricksTotal = this.bricks.length;
  }

  _placePaddle() {
    const { width, height, paddleWidth, paddleHeight, paddleBottomGap } = this.cfg;
    this.paddle = {
      cx: width / 2, // centre x
      y: height - paddleBottomGap - paddleHeight, // top edge
      w: paddleWidth,
      h: paddleHeight,
    };
  }

  // Put the ball resting on the paddle, awaiting launch.
  _resetBall() {
    const { ballRadius } = this.cfg;
    this.ball = {
      x: this.paddle.cx,
      y: this.paddle.y - ballRadius,
      vx: 0,
      vy: 0,
      r: ballRadius,
      stuck: true,
    };
  }

  // Launch the ball off the paddle. Angle is seeded so replays are exact; it
  // always goes UP (negative vy) and slightly to one side.
  launch() {
    if (this.status === 'ready') this.status = 'playing';
    if (!this.ball.stuck) return this;
    const spread = this.cfg.maxBounceAngle * 0.5;
    const angle = (this.rng() * 2 - 1) * spread; // small random lean, left or right
    const s = this.cfg.ballSpeed;
    this.ball.vx = Math.sin(angle) * s;
    this.ball.vy = -Math.cos(angle) * s; // up
    this.ball.stuck = false;
    return this;
  }

  // ----- input -----------------------------------------------------------

  // Set the paddle movement intent for subsequent ticks: -1 left, 0 stop, 1 right.
  setPaddleDir(dir) {
    this.paddleDir = dir < 0 ? -1 : dir > 0 ? 1 : 0;
    return this;
  }

  // Teleport the paddle centre (used by the bot and by tests). Clamped to field.
  setPaddleCenter(cx) {
    const half = this.paddle.w / 2;
    this.paddle.cx = clamp(cx, half, this.cfg.width - half);
    if (this.ball.stuck) this.ball.x = this.paddle.cx;
    return this;
  }

  // ----- the tick --------------------------------------------------------

  tick() {
    if (this.status !== 'playing' && this.status !== 'ready') return this;
    this.ticks++;

    // Move the paddle first.
    if (this.paddleDir !== 0) {
      this.setPaddleCenter(this.paddle.cx + this.paddleDir * this.cfg.paddleSpeed);
    }

    // A stuck ball rides the paddle and nothing else happens.
    if (this.ball.stuck) {
      this.ball.x = this.paddle.cx;
      this.ball.y = this.paddle.y - this.ball.r;
      return this;
    }

    // Sub-step the ball so a fast ball can't tunnel through a thin brick or the
    // paddle between frames. We cap each step's travel at half the smallest
    // collidable dimension.
    const speed = Math.hypot(this.ball.vx, this.ball.vy);
    const minDim = Math.min(this.cfg.brickHeight, this.brickW, this.paddle.h, this.ball.r * 2);
    const maxTravel = Math.max(minDim / 2, 0.0001);
    const substeps = Math.max(1, Math.ceil(speed / maxTravel));
    const inv = 1 / substeps;

    for (let s = 0; s < substeps && this.status === 'playing'; s++) {
      this.ball.x += this.ball.vx * inv;
      this.ball.y += this.ball.vy * inv;
      this._collideWalls();
      this._collideBricks();
      this._collidePaddle();
      this._checkFall();
    }
    return this;
  }

  _collideWalls() {
    const b = this.ball;
    const w = this.cfg.width;
    // Left/right walls.
    if (b.x - b.r < 0) {
      b.x = b.r;
      b.vx = Math.abs(b.vx);
    } else if (b.x + b.r > w) {
      b.x = w - b.r;
      b.vx = -Math.abs(b.vx);
    }
    // Ceiling.
    if (b.y - b.r < 0) {
      b.y = b.r;
      b.vy = Math.abs(b.vy);
    }
    // No floor — falling past the paddle costs a life (see _checkFall).
  }

  // Resolve the single deepest brick overlap this sub-step. Choosing the axis
  // of *minimum penetration* decides whether we bounce vertically or
  // horizontally, which is what makes corner hits behave. We only clear one
  // brick per sub-step so a ball grazing two bricks at once can't be
  // double-counted or double-reflected into nonsense.
  _collideBricks() {
    const b = this.ball;
    let best = null;
    let bestPen = Infinity;
    let bestAxis = null;
    let bestSign = 0;

    for (const brick of this.bricks) {
      if (!brick.alive) continue;
      // Minkowski: expand the brick by the ball radius and test the centre.
      const left = b.x - (brick.x - b.r);
      const right = brick.x + brick.w + b.r - b.x;
      const top = b.y - (brick.y - b.r);
      const bottom = brick.y + brick.h + b.r - b.y;
      if (left <= 0 || right <= 0 || top <= 0 || bottom <= 0) continue; // no overlap

      // Reject the corner "dead zone": if the centre is diagonally outside the
      // real brick, require it to actually be within r of the corner.
      const cornerX = b.x < brick.x ? brick.x : b.x > brick.x + brick.w ? brick.x + brick.w : null;
      const cornerY = b.y < brick.y ? brick.y : b.y > brick.y + brick.h ? brick.y + brick.h : null;
      if (cornerX !== null && cornerY !== null) {
        const dx = b.x - cornerX;
        const dy = b.y - cornerY;
        if (dx * dx + dy * dy > b.r * b.r) continue; // grazes the corner's bounding box but misses the circle
      }

      // Minimum penetration axis.
      const minX = Math.min(left, right);
      const minY = Math.min(top, bottom);
      let axis, pen, sign;
      if (minX < minY) {
        axis = 'x';
        pen = minX;
        sign = left < right ? -1 : 1; // push left (-x) or right (+x)
      } else {
        axis = 'y';
        pen = minY;
        sign = top < bottom ? -1 : 1; // push up (-y) or down (+y)
      }
      if (pen < bestPen) {
        bestPen = pen;
        best = brick;
        bestAxis = axis;
        bestSign = sign;
      }
    }

    if (!best) return;

    // Kill the brick, score it, and reflect/push the ball out along the chosen axis.
    best.alive = false;
    this.bricksRemaining--;
    this.score += best.score;

    if (bestAxis === 'x') {
      b.x += bestSign * bestPen;
      b.vx = bestSign >= 0 ? Math.abs(b.vx) : -Math.abs(b.vx);
    } else {
      b.y += bestSign * bestPen;
      b.vy = bestSign >= 0 ? Math.abs(b.vy) : -Math.abs(b.vy);
    }

    if (this.bricksRemaining === 0) {
      this.status = 'won';
    }
  }

  // Paddle bounce: only when the ball is moving DOWN and overlaps the paddle.
  // The horizontal exit angle depends on where the ball struck relative to the
  // paddle centre, so the player can aim; speed is renormalised so the ball
  // neither speeds up nor stalls, which a naive component-flip would allow.
  _collidePaddle() {
    const b = this.ball;
    const p = this.paddle;
    if (b.vy <= 0) return; // moving up, ignore

    const left = b.x - (p.cx - p.w / 2 - b.r);
    const right = p.cx + p.w / 2 + b.r - b.x;
    const top = b.y - (p.y - b.r);
    const bottom = p.y + p.h + b.r - b.y;
    if (left <= 0 || right <= 0 || top <= 0 || bottom <= 0) return;

    // Only treat it as a paddle hit when the ball is coming down onto the top
    // face (top penetration is the shallow one). This stops a ball that clips
    // the paddle's side on the way down from being punted back up through it.
    if (top > Math.min(left, right)) {
      return;
    }

    // Place the ball on top of the paddle.
    b.y = p.y - b.r;

    // Deflect by hit position.
    const offset = clamp((b.x - p.cx) / (p.w / 2), -1, 1);
    const angle = offset * this.cfg.maxBounceAngle;
    const speed = Math.hypot(b.vx, b.vy) || this.cfg.ballSpeed;
    b.vx = Math.sin(angle) * speed;
    b.vy = -Math.cos(angle) * speed; // always up
  }

  _checkFall() {
    const b = this.ball;
    if (b.y - b.r > this.cfg.height) {
      this.lives--;
      if (this.lives <= 0) {
        this.lives = 0;
        this.status = 'lost';
      } else {
        this._resetBall();
      }
    }
  }

  // ----- views -----------------------------------------------------------

  snapshot() {
    return {
      status: this.status,
      score: this.score,
      lives: this.lives,
      ticks: this.ticks,
      width: this.cfg.width,
      height: this.cfg.height,
      bricksRemaining: this.bricksRemaining,
      bricksTotal: this.bricksTotal,
      ball: { x: this.ball.x, y: this.ball.y, vx: this.ball.vx, vy: this.ball.vy, r: this.ball.r, stuck: this.ball.stuck },
      paddle: { cx: this.paddle.cx, y: this.paddle.y, w: this.paddle.w, h: this.paddle.h },
      bricks: this.bricks.map((k) => ({ x: k.x, y: k.y, w: k.w, h: k.h, alive: k.alive, color: k.color, row: k.row, col: k.col })),
    };
  }

  // A compact ASCII render for the terminal and for eyeballing in tests.
  toString(cols = 40, rows = 24) {
    const grid = [];
    for (let r = 0; r < rows; r++) grid.push(new Array(cols).fill(' '));
    const sx = (cols - 1) / this.cfg.width;
    const sy = (rows - 1) / this.cfg.height;
    const put = (x, y, ch) => {
      const gx = clamp(Math.round(x * sx), 0, cols - 1);
      const gy = clamp(Math.round(y * sy), 0, rows - 1);
      grid[gy][gx] = ch;
    };
    for (const k of this.bricks) {
      if (!k.alive) continue;
      put(k.x + k.w / 2, k.y + k.h / 2, '#');
    }
    // Paddle
    const p = this.paddle;
    const pxl = Math.round((p.cx - p.w / 2) * sx);
    const pxr = Math.round((p.cx + p.w / 2) * sx);
    const py = clamp(Math.round(p.y * sy), 0, rows - 1);
    for (let gx = clamp(pxl, 0, cols - 1); gx <= clamp(pxr, 0, cols - 1); gx++) grid[py][gx] = '=';
    // Ball
    put(this.ball.x, this.ball.y, 'o');
    const border = '+' + '-'.repeat(cols) + '+';
    return border + '\n' + grid.map((row) => '|' + row.join('') + '|').join('\n') + '\n' + border;
  }
}

// ---------------------------------------------------------------------------
// A greedy bot: track the ball's x with the paddle. Returns a direction
// (-1/0/1) to feed setPaddleDir. Deliberately simple — it's a demo opponent,
// not a solver — but good enough to clear boards and to exercise the engine in
// a TTY-free `--auto` run.
// ---------------------------------------------------------------------------

function greedyBot(game, deadzone = 2) {
  const b = game.ball;
  const target = b.x;
  const diff = target - game.paddle.cx;
  if (Math.abs(diff) <= deadzone) return 0;
  return diff < 0 ? -1 : 1;
}

// ---------------------------------------------------------------------------
// Exports (CommonJS for Node; attach to window/globalThis for the browser).
// ---------------------------------------------------------------------------

const api = { Breakout, greedyBot, makeRng, clamp, DEFAULTS, ROW_COLORS };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof globalThis !== 'undefined') {
  globalThis.BreakoutCore = api;
}
