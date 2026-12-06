# Loading Screen

> Day 174 of the [AppIdeasAutomated](../../../README.md) routine — the **first**
> project of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning),
> from its **HTML and CSS** section (_"Build A Loading Screen"_).

A loading screen is mostly animation — but the interesting part is the logic
underneath it. This project puts that logic in a single, DOM-free module and
then drives it from two very different front-ends: a browser page and a terminal.

## The idea

Anyone can make a spinner. The honest questions a real loading screen has to
answer are:

- **How far along are we?** If you're preloading seven assets of wildly
  different sizes, "3 of 7 done" lies. The hero image is worth more than a tiny
  JSON config.
- **Why does the bar jump?** Each finished asset arrives as a leap. A good bar
  *glides* toward the new value instead of snapping.
- **How long is left?** A believable ETA, projected from the rate so far.
- **Why did it flash?** On a cached load the screen can appear for 40 ms, which
  reads as a glitch. A minimum display time fixes it.

All four answers live in [`loader-core.js`](./loader-core.js), with no DOM and no
timers of its own, so they can be unit-tested and reused anywhere.

## Files

| File | What it is |
| --- | --- |
| [`loader-core.js`](./loader-core.js) | The engine — pure logic, no DOM. Works in Node and the browser. |
| [`tests.js`](./tests.js) | 480+ dependency-free assertions covering every piece of the engine. |
| [`index.html`](./index.html) · [`style.css`](./style.css) · [`script.js`](./script.js) | The browser demo: a real loading screen that preloads simulated assets and reveals the page. |
| [`cli.js`](./cli.js) | The same engine rendering a live progress bar in your terminal. |

## The engine (`loader-core.js`)

A small, framework-agnostic API:

- **`ProgressTracker`** — add weighted tasks, update each one's sub-progress, and
  read back a single weighted-mean percentage. Progress only ever moves forward.
  Emits `progress` on every change and `complete` exactly once.
- **`DisplaySmoother`** — eases a *shown* value toward a moving target using
  framerate-independent exponential smoothing. Never overshoots, never goes
  backward, always reaches the end.
- **`estimateRemainingMs(elapsed, progress)`** / **`formatDuration(ms)`** — the
  ETA, projected and then printed as `0.4s`, `7s` or `1:05`.
- **`canHide(elapsed, isComplete, minMs)`** — the no-flicker gate.
- **`renderBar(fraction, width, opts)`** — a text progress bar for CLIs/tests.
- **`runTasks(tasks, opts)`** — runs async tasks (with a concurrency limit and
  optional streamed sub-progress), feeding a `ProgressTracker` as they finish.
- **`LoadingScreen`** — composes all of the above into one `tick(dt)`-able
  controller: push real progress in, advance it each animation frame, read
  `percent()` / `etaText()`, and `hidden()` tells you when it's safe to reveal
  the page. Emits `loaded` and `hide`.

### Why weighted progress matters

```js
const t = new Loader.ProgressTracker();
t.addTask('config', 1);     // tiny
t.addTask('hero', 4);       // heavy
t.completeTask('config');   // 1 of 2 tasks done, but only...
t.percent();                // => 20   (not 50 — weight, not file count)
```

## Run it

### In the browser

Open [`index.html`](./index.html) in any browser (no build step, no server
needed). You'll see the loading screen count up with a smoothed bar, a live
status line and an ETA, then fade out to reveal the page. Use the **Replay**
button to watch it again and the **Spinner** dropdown to switch between the four
bundled spinner styles (`ring`, `dots`, `bars`, `pulse`).

### In the terminal

```sh
node cli.js            # simulated weighted asset load
node cli.js --fast     # shorter delays
node cli.js --bar 40   # wider bar
node cli.js --help
```

```
[###########################-]  97%   ETA 0s       finalizing…
[############################] 100%   ETA 0s       done

✓ Loaded 5 assets in 0.6s (min-display 600ms).
```

### Tests

```sh
node tests.js
# ✓ All 483 passed.
```

## Notes & accessibility

- The loader is a `role="progressbar"` with a live `aria-valuenow`, so assistive
  tech hears it count up.
- `@media (prefers-reduced-motion: reduce)` stops the spinner animation and the
  fade for users who ask for less motion.
- The bar's width is written every frame by JS (not via a CSS transition) so the
  easing in `DisplaySmoother` is the single source of truth for how it moves.

---

_Part of an automated [Claude Code](https://claude.com/claude-code) routine —
one project built per day. See the [repo README](../../../README.md)._
