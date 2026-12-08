# Snake

> Day 176 of the [AppIdeasAutomated](../../../README.md) routine — the **third**
> and final vanilla project of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning),
> from its **HTML and CSS** section (_"Build Snake using only JavaScript, HTML &
> CSS"_).

The game everyone thinks is a weekend toy. It mostly is — until you notice that
the "simple" version is subtly broken in four ways, and every one of the bugs is
*logic*, not rendering. So all of it lives in one DOM-free, timer-free module,
[`snake-core.js`](./snake-core.js): a grid state machine you tick one step at a
time. The exact same engine drives the browser canvas, a terminal version (with
a bot that plays itself), and the test suite.

## The four things a correct Snake has to get right

### 1. You can't reverse 180° into your own neck

Moving right, pressing **left** walks the head straight into the second body
segment and ends the game on a keystroke that felt harmless. The refusal has to
be measured against the direction the snake **last moved**, not the last key
pressed — which is where bug #2 comes from.

### 2. Two keypresses between two ticks must not fold you back

Moving right, if you press **up** then **left** before the next tick, "latest key
wins" lets left through (up made it legal for a moment) and you die. The fix is a
small **input queue**: each queued turn is validated against the move that will
actually precede it, not against the live heading. The queue is capped at two —
enough to round a tight corner in one frame, not enough to curl back on yourself.

### 3. Chasing your own tail is *legal*

When the snake moves and **doesn't** eat, the tail vacates its cell in the same
tick — so moving the head into the square the tail is leaving is fine. Checking
the new head against the whole body (tail included) reports a phantom collision
and kills a snake that should have lived. The tail is only solid on the tick you
grow (eating keeps it in place). The engine encodes exactly that:

```js
const solidUntil = willEat ? bodyLen : bodyLen - 1; // tail isn't solid unless we grow
```

### 4. Food placement must be O(free) and winning is "board full"

The tempting apple-placer is "pick a random cell, retry if occupied." It looks
fine and then **hangs the game** near the end, when the board is almost full and
nearly every guess is a miss. Instead the engine enumerates the empty cells and
indexes the *k*-th one directly, so placing the last apple costs the same as the
first — and when there is **no** empty cell, the snake has filled the board and
you **win**.

## Files

| File | What it is |
| --- | --- |
| [`snake-core.js`](./snake-core.js) | The engine — the `SnakeGame` grid state machine (`turn`/`tick`/`reset`), uniform `placeFood`, a seeded `mulberry32` PRNG for reproducible games, and snapshot/`toString` helpers. No DOM, no timers, no global randomness. Runs in Node and the browser. |
| [`tests.js`](./tests.js) | **6,200+ dependency-free assertions** (the count is loop-heavy: a 5,000-draw uniformity test and a 1,000-draw PRNG test dominate it) covering each of the four traps above plus movement, growth, wall death, wrap mode, reset, snapshots and determinism. |
| [`index.html`](./index.html) · [`style.css`](./style.css) · [`script.js`](./script.js) | The browser game: a canvas board, keyboard (arrows + WASD), `Space` to pause, an on-screen D-pad and swipe for touch, a speed slider, a wrap-walls toggle, a persisted best score, and ready/paused/game-over/win overlays. `script.js` contains **no game rules** — it only draws the engine's snapshots and forwards keys. |
| [`cli.js`](./cli.js) | The same engine in your terminal: an interactive raw-mode game, and `--auto` where a bundled greedy bot plays itself (no TTY needed). |
| [`e2e.js`](./e2e.js) | A Playwright check that the real page starts on a keypress, scores, refuses a reversal, shows the win state, and actually paints the canvas. |

## Try it

**In the browser** — open [`index.html`](./index.html). Arrow keys or `WASD` to
turn, `Space` to pause, the slider for speed, the checkbox for wrap-around walls.
On a phone, swipe the board or use the D-pad.

**In the terminal:**

```bash
node cli.js              # play it (arrows/WASD, p pause, q quit)
node cli.js --auto       # watch the greedy bot play itself
node cli.js --wrap --speed 80 --width 24 --height 16
```

**Run the tests:**

```bash
node tests.js    # the engine's unit + fuzz suite
node e2e.js      # Playwright end-to-end test of the page
```

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla HTML, CSS
and JavaScript, no build step and no dependencies (Playwright is only needed for
the optional end-to-end check).
