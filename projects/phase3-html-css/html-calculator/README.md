# HTML Calculator

> Day 175 of the [AppIdeasAutomated](../../../README.md) routine — the **second**
> vanilla project of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning),
> from its **HTML and CSS** section (_"Build an HTML Calculator with JS"_).

A four-function calculator. The easy version wires `eval()` to a row of
buttons and calls it a day — but `eval()` is both a security footgun and the
*wrong model*: it parses a whole expression, while a pocket calculator reacts to
one key at a time. This build does it properly: a small **state machine** that
behaves like a real calculator, over **decimal-safe arithmetic** so that
`0.1 + 0.2` shows `0.3` and not `0.30000000000000004`.

All of the behaviour lives in one DOM-free module,
[`calculator-core.js`](./calculator-core.js), so the exact same engine powers the
browser page, a terminal REPL, and the test suite.

## The two things worth getting right

### 1. It's a state machine, not an expression parser

Real calculators use the **immediate-execution** model: pressing an operator
evaluates whatever is already pending. So `2 + 3 × 4 =` is `(2 + 3) × 4 = 20`,
*not* `14`. That falls out of a handful of state variables:

- `display` — the string currently on screen
- `accumulator` — the stored running value
- `pendingOperator` — the operator waiting for its second operand
- `waitingForOperand` — true right after an operator key, so the next digit
  starts a fresh number instead of appending

From those, every button is a short, testable transition. Pressing `+` while an
operation is already pending first computes the old one (`chooseOperator`), which
is what makes chaining work left-to-right. Pressing `=` again repeats the last
operation (`2 + 3 = = =` → 5, 8, 11), which calculators have always done and which
needs the engine to remember the last operator *and* operand.

The model also covers the fiddly keys people forget: `±` sign toggle, `%`
(contextual — `200 + 10 %` is `220`, but a bare `50 %` is `0.5`), backspace,
clear-entry vs all-clear, leading-zero collapse, one-decimal-point-only, a digit
cap so entry can't overflow the display, and a proper **Error** state for
division by zero that any new keystroke clears.

### 2. Floating point is a lie you have to clean up

`0.1 + 0.2` is `0.30000000000000004` in every IEEE-754 language, JavaScript
included. A calculator that shows that looks broken. The fix in
[`calculator-core.js`](./calculator-core.js): scale both operands up to whole
numbers by their decimal-place count, do the operation in integer space, then
scale back and round to 12 significant digits to sweep up any residue. `add`,
`subtract`, `multiply` and `divide` each do this, so `0.3 − 0.1` is `0.2`,
`1.1 × 1.1` is `1.21`, and `1 ÷ 3` is a clean `0.333333333333`.

Formatting is its own small problem: trim trailing zeros, cap the digit budget,
and fall back to exponential notation for numbers too big or too small to fit
(`10¹²` and up), instead of overflowing the display with a wall of digits.

## Files

| File | What it is |
| --- | --- |
| [`calculator-core.js`](./calculator-core.js) | The engine — the `Calculator` state machine plus decimal-safe `add`/`subtract`/`multiply`/`divide` and `formatNumber`. No DOM, no timers. Runs in Node and the browser. |
| [`tests.js`](./tests.js) | 130+ dependency-free assertions covering the arithmetic, formatting, and every state transition. |
| [`index.html`](./index.html) · [`style.css`](./style.css) · [`script.js`](./script.js) | The browser demo: a styled keypad with full keyboard support, a running-operation line, a highlighted pending operator, and an ARIA live display. `script.js` contains **no math** — it only forwards keys to the core. |
| [`cli.js`](./cli.js) | The same engine in your terminal: a one-shot evaluator (`node cli.js "12 + 3 * 4"`) and an interactive REPL. |
| [`e2e.js`](./e2e.js) | A Playwright check that clicking and typing in the real page produce the right results. |

## Try it

**In the browser** — open [`index.html`](./index.html). Click the keys, or just
type: digits, `+ − * /`, `Enter` (=), `%`, `Backspace`, `Esc` (clear).

**In the terminal:**

```bash
node cli.js "12 + 3 * 4"     # -> 60   (immediate execution, not 14)
node cli.js "0.1 + 0.2"      # -> 0.3
node cli.js "100 - 25%"      # -> 75
node cli.js                  # interactive REPL
```

**Run the tests:**

```bash
node tests.js    # unit tests for the engine
node e2e.js      # Playwright end-to-end test of the page
```

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla HTML, CSS
and JavaScript, no build step and no dependencies (Playwright is only needed for
the optional end-to-end check).
