# Grad — a neural network from scratch

> Source 4 — [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x),
> **Build your own Neural Network** category. Part of the automated
> [AppIdeasAutomated](../../../README.md) routine.

**Grad** is a faithful, dependency-free reimplementation of what a deep-learning
library does underneath: it builds a **computation graph** as you compute, then
runs the **chain rule backwards** over that graph (reverse-mode automatic
differentiation — "autograd") to get the gradient of a scalar loss with respect
to every weight. A small multi-layer perceptron is then built entirely out of
those graph nodes, so training a network is just repeatedly differentiating one
big expression and stepping downhill. **No dependencies, no `eval`, no
`new Function`.** One core runs unchanged in Node and the browser.

It is genuinely distinct from the earlier interpreter/VM projects in this source:
those walk a program *you* wrote; this one differentiates a function *it* built,
and uses that to **learn**.

## The oracle — calculus itself

A neural-net library has an unusually clean way to be checked: **gradient
checking**. Every derivative has a known closed form, and the gradient computed
by the backward pass must match the **numerical gradient** from central finite
differences:

```
dL/dθ ≈ ( L(θ + h) − L(θ − h) ) / 2h
```

`gradCheck()` does exactly this over a whole network's parameters; the suite and
the browser's **green badge** both lean on it (`err ≈ 1e-8`). On top of that the
tests anchor to:

- hand-computed closed-form derivatives for **every op** (`d/dx tanh = 1−tanh²`,
  `d/dx σ = σ(1−σ)`, `d/dx ln = 1/x`, the `relu` subgradient, …),
- the classic **accumulation gotcha** — `z = a·a` must give `dz/da = 2a`, not `a`
  (a value reused on two paths accumulates gradient from both),
- **known training outcomes** — XOR, the circle and the moons are *not* linearly
  separable, so a hidden layer reaches ≥ 90–99 % accuracy while a single linear
  neuron provably **cannot** (asserted, in both the unit tests and the e2e).

## What's in the core (`grad-core.js`)

1. **Autodiff** — a scalar `Value` node. Ops `+ − * / ** exp log tanh relu
   sigmoid` each record a `_backward` closure (the local derivative); `backward()`
   does a topological sort of the graph and runs the closures in reverse,
   **accumulating** gradients so reuse is handled correctly.
2. **Neurons** — `Neuron` / `Layer` / `MLP`, built from `Value` nodes. A whole
   network's loss is one expression whose `.backward()` fills in every weight's
   `.grad`. Seeded init → reproducible.
3. **Losses** — mean-squared error and binary cross-entropy, as graph ops.
4. **Optimiser** — `SGD` with optional momentum and weight decay.
5. **Data** — deterministic synthetic 2-D datasets (`xor`, `circle`, `moons`,
   `spiral`) from a seeded RNG, plus a `train()` harness and `accuracy()`.

## Run it

```bash
# Browser playground — watch the decision boundary learn:
open index.html            # (or: python3 -m http.server)

# Headless CLI (self-contained, seeded):
node cli.js                              # guided --demo walkthrough
node cli.js --gradcheck                  # the numerical gradient-check oracle
node cli.js --train moons --hidden "12,12" --epochs 300
node cli.js --train xor   --hidden "8,8" --epochs 300 --lr 0.5
node cli.js --expr                       # differentiate a tiny loss by hand

# Tests:
node tests.js              # unit tests (autodiff, grad checks, learning): 78 assertions
node e2e.js                # Playwright: drives the playground in a real browser (20 checks)
```

## The playground

A TensorFlow-Playground-style canvas: pick a dataset, an architecture (including
*none (linear)* to see it fail on XOR), an activation and a learning rate, then
**Train** and watch the background heat-map — the network's `P(class 1)` over the
plane — bend into shape around the points while the loss curve falls. The green
**∂ gradients verified** badge is the live oracle: the hand-derived gradients
match finite differences every load.

## Files

| file | what |
| --- | --- |
| `grad-core.js` | the engine: autodiff `Value`, `MLP`, losses, `SGD`, datasets, `gradCheck` (no deps, Node + browser) |
| `tests.js` | 78 assertions — closed-form derivatives, numerical grad checks, learning outcomes |
| `cli.js` | headless front-end: `--demo`, `--gradcheck`, `--train`, `--expr` |
| `index.html` / `style.css` / `script.js` | the browser playground |
| `e2e.js` | Playwright end-to-end (20 checks) |
