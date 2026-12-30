'use strict';
/*
 * grad-core.js — Grad, a neural network from scratch.
 *
 * Grad is a faithful, dependency-free reimplementation of what a deep-learning
 * library does underneath: it builds a computation graph as you compute, and
 * then runs the chain rule backwards over that graph to get the gradient of a
 * single output with respect to every input. Everything a tiny framework needs
 * is here, written by hand with no dependencies, no eval and no new Function:
 *
 *   1. AUTODIFF  — a scalar Value node (reverse-mode automatic differentiation,
 *                  "autograd"). Every operation (+ - * / ** exp log tanh relu
 *                  sigmoid) records how to push a gradient to its inputs; a
 *                  topological sort + one reverse pass fills in every .grad.
 *                  Gradients ACCUMULATE, so a value reused twice is handled
 *                  correctly (the classic autograd gotcha).
 *   2. NEURONS   — Neuron / Layer / MLP built entirely out of Value nodes, so a
 *                  whole network's loss is just one big expression whose
 *                  .backward() yields every weight's gradient.
 *   3. LOSSES    — mean-squared error and binary cross-entropy, as graph ops.
 *   4. OPTIMISER — stochastic gradient descent (with optional momentum and
 *                  weight decay) stepping the parameters down the gradient.
 *   5. DATA      — deterministic synthetic 2-D datasets (xor, circle, moons,
 *                  spiral) from a seeded RNG, plus a learning harness.
 *
 * This is Source 4 — build-your-own-x — in the AppIdeasAutomated routine, from
 * the "Build your own Neural Network" category.
 *
 * The oracle is calculus itself: the gradient a backward pass computes must
 * match the NUMERICAL gradient from finite differences, and known closed-form
 * derivatives (d/dx tanh = 1 - tanh^2, etc.). gradCheck() below is the self-
 * verifying anchor the tests and the browser badge both lean on.
 *
 * Runs unchanged in Node and the browser (pure numbers and arrays):
 *   const { Value, MLP, gradCheck } = require('./grad-core.js');   // Node
 *   const a = new Value(2), b = new Value(3);
 *   const c = a.mul(b).add(a);        // c = a*b + a
 *   c.backward();
 *   a.grad;  // 4  (= b + 1)
 *   b.grad;  // 2  (= a)
 */

// ── A seeded RNG, so every run is reproducible ───────────────────────────────
// mulberry32: a tiny, well-distributed 32-bit PRNG.
function makeRNG(seed) {
  let s = seed >>> 0;
  const rng = function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Standard-normal draws via Box–Muller, built on the uniform stream.
  rng.normal = function (mean = 0, std = 1) {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return rng;
}

// ── 1. AUTODIFF: the scalar Value node ───────────────────────────────────────
//
// A Value wraps a number and remembers the operation that produced it and the
// Values it came from (_prev). Each op installs a _backward() closure that,
// given this node's .grad already filled in, pushes the right contribution onto
// its parents' .grad using the chain rule. backward() does a topological sort of
// the graph and runs the closures from the output back to the leaves.
class Value {
  constructor(data, children = [], op = '') {
    this.data = data;
    this.grad = 0;
    this._backward = function () {};
    this._prev = children;          // the Values this one was built from
    this._op = op;                  // a label, for inspection/graphs
  }

  static wrap(x) { return x instanceof Value ? x : new Value(x); }

  add(other) {
    other = Value.wrap(other);
    const out = new Value(this.data + other.data, [this, other], '+');
    out._backward = () => {
      // d(a+b)/da = 1, d(a+b)/db = 1  → pass the gradient straight through.
      this.grad += out.grad;
      other.grad += out.grad;
    };
    return out;
  }

  mul(other) {
    other = Value.wrap(other);
    const out = new Value(this.data * other.data, [this, other], '*');
    out._backward = () => {
      // d(a*b)/da = b, d(a*b)/db = a.
      this.grad += other.data * out.grad;
      other.grad += this.data * out.grad;
    };
    return out;
  }

  // Power with a CONSTANT exponent (the common case in ML: x**2, etc.).
  pow(k) {
    if (typeof k !== 'number') throw new Error('pow expects a numeric exponent');
    const out = new Value(Math.pow(this.data, k), [this], `**${k}`);
    out._backward = () => {
      // d(x^k)/dx = k * x^(k-1).
      this.grad += k * Math.pow(this.data, k - 1) * out.grad;
    };
    return out;
  }

  neg() { return this.mul(-1); }
  sub(other) { return this.add(Value.wrap(other).neg()); }
  // a / b = a * b^-1.
  div(other) { return this.mul(Value.wrap(other).pow(-1)); }

  exp() {
    const e = Math.exp(this.data);
    const out = new Value(e, [this], 'exp');
    out._backward = () => {
      // d(e^x)/dx = e^x = out.data.
      this.grad += e * out.grad;
    };
    return out;
  }

  log() {
    const out = new Value(Math.log(this.data), [this], 'log');
    out._backward = () => {
      // d(ln x)/dx = 1/x.
      this.grad += (1 / this.data) * out.grad;
    };
    return out;
  }

  tanh() {
    const t = Math.tanh(this.data);
    const out = new Value(t, [this], 'tanh');
    out._backward = () => {
      // d(tanh x)/dx = 1 - tanh^2 x.
      this.grad += (1 - t * t) * out.grad;
    };
    return out;
  }

  relu() {
    const out = new Value(this.data > 0 ? this.data : 0, [this], 'relu');
    out._backward = () => {
      // d(relu)/dx = 1 if x>0 else 0 (subgradient 0 at the kink).
      this.grad += (out.data > 0 ? 1 : 0) * out.grad;
    };
    return out;
  }

  sigmoid() {
    const s = 1 / (1 + Math.exp(-this.data));
    const out = new Value(s, [this], 'sigmoid');
    out._backward = () => {
      // d(sigmoid)/dx = sigmoid * (1 - sigmoid).
      this.grad += s * (1 - s) * out.grad;
    };
    return out;
  }

  // Run the whole backward pass from this node (treated as the scalar output).
  backward() {
    // Topological order: a node appears after all of its inputs.
    const topo = [];
    const seen = new Set();
    const build = (v) => {
      if (seen.has(v)) return;
      seen.add(v);
      for (const child of v._prev) build(child);
      topo.push(v);
    };
    build(this);
    // Seed: d(output)/d(output) = 1, everything else starts at 0.
    for (const v of topo) v.grad = 0;
    this.grad = 1;
    for (let i = topo.length - 1; i >= 0; i--) topo[i]._backward();
    return this;
  }

  toString() { return `Value(data=${this.data}, grad=${this.grad})`; }
}

// Sum a list of Values (or numbers) into one Value.
function sum(values) {
  let acc = new Value(0);
  for (const v of values) acc = acc.add(v);
  return acc;
}

// ── 2. NEURONS: Neuron / Layer / MLP, all built from Value nodes ─────────────
class Neuron {
  // nin inputs; `act` is one of 'tanh' | 'relu' | 'sigmoid' | 'linear'.
  constructor(nin, act, rng) {
    // He/Xavier-ish small init: std ~ 1/sqrt(nin) keeps early activations sane.
    const std = 1 / Math.sqrt(Math.max(1, nin));
    this.w = [];
    for (let i = 0; i < nin; i++) this.w.push(new Value(rng.normal(0, std)));
    this.b = new Value(0);
    this.act = act;
  }
  // x is an array of Values (or numbers). Returns one Value.
  call(x) {
    let z = this.b;
    for (let i = 0; i < this.w.length; i++) z = z.add(this.w[i].mul(x[i]));
    switch (this.act) {
      case 'tanh': return z.tanh();
      case 'relu': return z.relu();
      case 'sigmoid': return z.sigmoid();
      case 'linear': return z;
      default: throw new Error('unknown activation: ' + this.act);
    }
  }
  parameters() { return [...this.w, this.b]; }
}

class Layer {
  constructor(nin, nout, act, rng) {
    this.neurons = [];
    for (let i = 0; i < nout; i++) this.neurons.push(new Neuron(nin, act, rng));
  }
  call(x) { return this.neurons.map((n) => n.call(x)); }
  parameters() { return this.neurons.flatMap((n) => n.parameters()); }
}

// A multi-layer perceptron. sizes = [nin, h1, h2, ..., nout].
// Hidden layers use `hidden` activation; the output layer uses `output`.
class MLP {
  constructor(sizes, opts = {}) {
    const hidden = opts.hidden || 'tanh';
    const output = opts.output || 'sigmoid';
    const seed = opts.seed === undefined ? 1 : opts.seed;
    this.rng = makeRNG(seed);
    this.sizes = sizes.slice();
    this.layers = [];
    for (let i = 0; i < sizes.length - 1; i++) {
      const isLast = i === sizes.length - 2;
      this.layers.push(new Layer(sizes[i], sizes[i + 1], isLast ? output : hidden, this.rng));
    }
  }
  // x: number[] (one sample). Returns an array of Values (the output layer).
  call(x) {
    let out = x.map(Value.wrap);
    for (const layer of this.layers) out = layer.call(out);
    return out;
  }
  // Convenience: a single-output network → one scalar Value.
  callScalar(x) {
    const out = this.call(x);
    if (out.length !== 1) throw new Error('callScalar needs a single-output network');
    return out[0];
  }
  parameters() { return this.layers.flatMap((l) => l.parameters()); }
  zeroGrad() { for (const p of this.parameters()) p.grad = 0; }
}

// ── 3. LOSSES (graph ops over Values) ────────────────────────────────────────
// Mean squared error over a batch. preds/targets are arrays of Values/numbers.
function mseLoss(preds, targets) {
  const terms = preds.map((p, i) => Value.wrap(p).sub(targets[i]).pow(2));
  return sum(terms).mul(1 / preds.length);
}

// Binary cross-entropy. preds are probabilities in (0,1); targets are 0/1.
// -mean( y*log(p) + (1-y)*log(1-p) ), with a tiny clamp for numeric safety.
function bceLoss(preds, targets, eps = 1e-7) {
  const terms = preds.map((pv, i) => {
    const p = Value.wrap(pv);
    const pc = p.mul(1 - 2 * eps).add(eps); // clamp into [eps, 1-eps]
    const y = targets[i];
    const a = pc.log().mul(y);
    const b = pc.mul(-1).add(1).log().mul(1 - y);
    return a.add(b);
  });
  return sum(terms).mul(-1 / preds.length);
}

// ── 4. OPTIMISER: stochastic gradient descent ───────────────────────────────
class SGD {
  constructor(params, opts = {}) {
    this.params = params;
    this.lr = opts.lr === undefined ? 0.1 : opts.lr;
    this.momentum = opts.momentum || 0;
    this.weightDecay = opts.weightDecay || 0;
    this._vel = params.map(() => 0);
  }
  zeroGrad() { for (const p of this.params) p.grad = 0; }
  step() {
    for (let i = 0; i < this.params.length; i++) {
      const p = this.params[i];
      let g = p.grad + this.weightDecay * p.data; // L2 regularisation
      // Heavy-ball momentum: v = mu*v - lr*g ; p += v.
      this._vel[i] = this.momentum * this._vel[i] - this.lr * g;
      p.data += this._vel[i];
    }
  }
}

// ── 5. DATA: deterministic synthetic 2-D datasets ───────────────────────────
// Each returns { X:[[x,y],...], Y:[0|1,...] }. All points live in roughly
// [-1,1]^2 so one view/normalisation serves every dataset.
function makeDataset(name, n = 120, seed = 7) {
  const rng = makeRNG(seed);
  const X = [], Y = [];
  const push = (x, y, label) => { X.push([x, y]); Y.push(label); };
  if (name === 'xor') {
    for (let i = 0; i < n; i++) {
      const x = rng() * 2 - 1, y = rng() * 2 - 1;
      // XOR of the sign: opposite-sign quadrants are class 1.
      push(x, y, (x > 0) !== (y > 0) ? 1 : 0);
    }
  } else if (name === 'circle') {
    for (let i = 0; i < n; i++) {
      const x = rng() * 2 - 1, y = rng() * 2 - 1;
      push(x, y, (x * x + y * y) < 0.33 ? 1 : 0); // inside a centred disk
    }
  } else if (name === 'moons') {
    const half = Math.floor(n / 2);
    for (let i = 0; i < n; i++) {
      const upper = i < half;
      const t = rng() * Math.PI;
      const nx = rng.normal(0, 0.06), ny = rng.normal(0, 0.06);
      let x, y;
      if (upper) { x = Math.cos(t) - 0.5; y = Math.sin(t) - 0.2; }
      else { x = 1 - Math.cos(t) - 0.5; y = -Math.sin(t) + 0.2; }
      push((x + nx) * 0.9, (y + ny) * 0.9, upper ? 1 : 0);
    }
  } else if (name === 'spiral') {
    const half = Math.floor(n / 2);
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < half; i++) {
        const r = i / half;
        const theta = c * Math.PI + r * 3 * Math.PI + rng.normal(0, 0.12);
        push(r * Math.cos(theta), r * Math.sin(theta), c);
      }
    }
  } else {
    throw new Error('unknown dataset: ' + name);
  }
  return { X, Y };
}

// Accuracy of a single-output probabilistic classifier at threshold 0.5.
function accuracy(net, X, Y) {
  let correct = 0;
  for (let i = 0; i < X.length; i++) {
    const p = net.callScalar(X[i]).data;
    if ((p >= 0.5 ? 1 : 0) === Y[i]) correct++;
  }
  return correct / X.length;
}

// Full-batch training harness. Returns { losses:[], acc, epochs }.
function train(net, X, Y, opts = {}) {
  const epochs = opts.epochs || 200;
  const opt = new SGD(net.parameters(), { lr: opts.lr === undefined ? 0.3 : opts.lr, momentum: opts.momentum || 0 });
  const lossFn = opts.loss === 'mse' ? mseLoss : bceLoss;
  const losses = [];
  for (let e = 0; e < epochs; e++) {
    const preds = X.map((x) => net.callScalar(x));
    const loss = lossFn(preds, Y);
    opt.zeroGrad();
    loss.backward();
    opt.step();
    losses.push(loss.data);
  }
  return { losses, acc: accuracy(net, X, Y), epochs };
}

// ── THE ORACLE: numerical gradient checking ──────────────────────────────────
//
// Build a scalar loss from a set of leaf parameters, get the analytic gradient
// via backward(), then perturb each leaf by ±h and recompute the loss to get a
// central-difference numerical gradient. The two must agree. This is the single
// most trusted check in all of ML — it catches any wrong derivative.
//
//   fn(params) -> a scalar Value (the output), where `params` is a Value[].
// Returns { maxRelErr, maxAbsErr, analytic:[], numeric:[] }.
function gradCheck(fn, params, h = 1e-5) {
  // Analytic gradient.
  const out = fn(params);
  out.backward();
  const analytic = params.map((p) => p.grad);

  // Numerical gradient (central differences). fn must rebuild its graph from
  // the CURRENT param .data each call, so we only move .data here.
  const numeric = [];
  for (let i = 0; i < params.length; i++) {
    const orig = params[i].data;
    params[i].data = orig + h;
    const plus = fn(params).data;
    params[i].data = orig - h;
    const minus = fn(params).data;
    params[i].data = orig; // restore
    numeric.push((plus - minus) / (2 * h));
  }

  let maxRelErr = 0, maxAbsErr = 0;
  for (let i = 0; i < analytic.length; i++) {
    const a = analytic[i], nu = numeric[i];
    const abs = Math.abs(a - nu);
    const rel = abs / Math.max(1e-8, Math.abs(a) + Math.abs(nu));
    if (abs > maxAbsErr) maxAbsErr = abs;
    if (rel > maxRelErr) maxRelErr = rel;
  }
  return { maxRelErr, maxAbsErr, analytic, numeric };
}

// ── Exports ──────────────────────────────────────────────────────────────────
const API = {
  Value, sum,
  Neuron, Layer, MLP,
  mseLoss, bceLoss,
  SGD,
  makeRNG, makeDataset, accuracy, train,
  gradCheck,
};

if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.Grad = API;
