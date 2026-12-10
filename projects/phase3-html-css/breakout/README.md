# Breakout

> Day 177 of the [AppIdeasAutomated](../../../README.md) routine — the first
> **game** of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning),
> from the Game Development subsection of its **HTML and CSS** section
> (_"Make 2D Breakout Game"_), rebuilt from scratch in vanilla JS — no Phaser,
> no engine, no build step.

Bricks, a ball, a paddle. It looks like an afternoon's work, and the *drawing*
is — the hard part is the **physics**, and every bit of it is logic, not
rendering. So all of it lives in one DOM-free, timer-free module,
[`breakout-core.js`](./breakout-core.js): a continuous-space state machine you
tick one fixed step at a time. The exact same engine drives the browser canvas,
a terminal version (with a bot that plays itself), and the test suite.

## The four things a correct Breakout has to get right

### 1. A fast ball must not tunnel through a brick

The ball moves by its velocity each tick. If the velocity is larger than a
brick is thick, testing only the ball's *end* position lets it teleport clean
through a brick — or the paddle — between frames and the collision is simply
never seen. The engine **sub-steps** every tick: it splits the move into pieces
no longer than half the smallest collidable dimension, so the ball always passes
*through* contact instead of over it. A 50-units/tick ball against a 10-unit
brick still registers the hit.

### 2. Which face did it hit? Reflect on the axis of *minimum penetration*

When the ball overlaps a brick, bouncing is a choice between flipping the
horizontal or the vertical velocity — and picking wrong sends the ball off at a
nonsensical angle. The engine expands the brick by the ball's radius (a
Minkowski sum) and measures how far the ball's centre has crossed each of the
four edges; the **shallowest** crossing is the face it actually struck, so a hit
on a brick's underside flips `vy` and a hit on its side flips `vx`, with corners
handled by a real circle-vs-corner distance test rather than a guess.

### 3. One brick per sub-step — no double-counting

A ball straddling the seam between two bricks overlaps *both* at once. Resolving
every overlap in a single step would destroy two bricks on one touch and reflect
the ball twice, folding it back on itself. The engine resolves only the **single
deepest** overlap per sub-step: one brick dies, the ball bounces once, and the
neighbour — if the bounce still reaches it — is handled on the next sub-step.

### 4. The paddle is for *aiming*, and speed must be conserved

A naive paddle bounce just flips `vy`, which means the ball can only ever travel
at the angle it arrived — you can't steer, and worse, a corner clip that flips
both components quietly changes the ball's speed. Here the exit angle is a
function of **where** on the paddle the ball lands (centre → straight up, edges →
steep), and the velocity is **renormalised** to a constant speed afterwards, so
the ball never creeps faster or stalls over a long rally. A downward-only check
means a ball rising through the paddle's zone isn't punted back through it.

Everything is seeded: the launch angle comes from a `mulberry32` PRNG, never
`Math.random()`, so a given `(seed, input script)` replays to the identical final
state — which is what lets the tests assert *exact* positions and scores instead
of tolerances.

## Files

| File | What it is |
| --- | --- |
| [`breakout-core.js`](./breakout-core.js) | The engine — the `Breakout` state machine (`launch`/`tick`/`reset`, paddle input, snapshots, `toString`), sub-stepped collision against walls, bricks and paddle, a seeded `mulberry32` PRNG, and a `greedyBot`. No DOM, no timers, no global randomness. Runs in Node and the browser. |
| [`tests.js`](./tests.js) | **128 dependency-free assertions** covering each of the four traps above plus launch, wall/ceiling bounces, scoring, life loss, game over, win, paddle clamping, speed conservation, determinism, a bot run and a fuzz sweep of invariants. |
| [`index.html`](./index.html) · [`style.css`](./style.css) · [`script.js`](./script.js) | The browser game: a canvas board, keyboard (arrows + `A`/`D`) with held movement, `Space` to launch and pause, drag-to-steer and an on-screen pad for touch, a speed slider, a persisted best score, and ready/paused/over/win overlays. `script.js` contains **no game rules** — it only draws the engine's snapshots and forwards input. |
| [`cli.js`](./cli.js) | The same engine in your terminal: an interactive raw-mode game, and `--auto` where a bundled paddle-tracking bot plays itself (no TTY needed, runs flat-out to the end). |
| [`e2e.js`](./e2e.js) | A Playwright check that the real page starts READY, launches on `Space`, moves the ball and paddle, paints the canvas, and honours the brick-hit and win contract. |

## Try it

**In the browser** — open [`index.html`](./index.html). `←`/`→` or `A`/`D` to
move, `Space` to launch and to pause, the slider for pace. On a phone, drag the
board or use the on-screen pad.

**In the terminal:**

```bash
node cli.js                     # play it (← → or a/d, space launch, p pause, q quit)
node cli.js --auto              # watch the tracking bot clear the board
node cli.js --auto --speed 40 --rows 4 --cols 8 --seed 42
```

**Run the tests:**

```bash
node tests.js    # the engine's unit + fuzz suite  -> 128 passed, 0 failed.
node e2e.js      # Playwright end-to-end test of the page
```

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla HTML, CSS
and JavaScript, no build step and no dependencies (Playwright is only needed for
the optional end-to-end check). The source list entry points at a Phaser
tutorial; this is a from-scratch reimplementation so the game stays
dependency-free and the physics stays testable in isolation.
