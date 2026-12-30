'use strict';
/*
 * tests.js — unit tests for Grad, the from-scratch neural network.
 *
 * A neural net library has an unusually clean oracle: CALCULUS. Every
 * derivative has a known closed form, and the gradient a backward pass computes
 * must match the NUMERICAL gradient from finite differences. So the cases below
 * are anchored to:
 *   • hand-computed closed-form derivatives (d/dx tanh = 1 - tanh^2, ...),
 *   • central-difference gradient checks on random expressions AND whole nets,
 *   • known training outcomes (XOR / circle learn to high accuracy, seeded),
 * — never to Grad's own behaviour.
 *
 *   node tests.js
 */

const G = require('./grad-core.js');
const { Value, MLP, SGD, mseLoss, bceLoss, makeRNG, makeDataset, accuracy, train, gradCheck } = G;

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); console.log('  ✗ ' + msg); } }
function close(a, b, tol, msg) { ok(Math.abs(a - b) <= tol, `${msg} (expected ${b}, got ${a}, tol ${tol})`); }
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
function group(name) { console.log('• ' + name); }

// ── 1. AUTODIFF — forward values and hand-computed derivatives ───────────────
group('autodiff — basic ops compute the right value and gradient');
{
  // c = a*b + a, a=2, b=3  →  c=8, dc/da=b+1=4, dc/db=a=2.
  const a = new Value(2), b = new Value(3);
  const c = a.mul(b).add(a);
  c.backward();
  eq(c.data, 8, 'a*b+a forward value');
  eq(a.grad, 4, 'd(a*b+a)/da = b+1');
  eq(b.grad, 2, 'd(a*b+a)/db = a');
}
{
  // sub and div: f = (a - b) / b, a=6, b=2 → f=2 ; df/da=1/b=0.5 ; df/db=-a/b^2=-1.5.
  const a = new Value(6), b = new Value(2);
  const f = a.sub(b).div(b);
  f.backward();
  close(f.data, 2, 1e-12, '(a-b)/b forward');
  close(a.grad, 0.5, 1e-9, 'd/da (a-b)/b = 1/b');
  close(b.grad, -1.5, 1e-9, 'd/db (a-b)/b = -a/b^2');
}
{
  // pow: f = x^3, x=2 → 8 ; df/dx = 3x^2 = 12.
  const x = new Value(2);
  const f = x.pow(3);
  f.backward();
  eq(f.data, 8, 'x^3 forward'); close(x.grad, 12, 1e-9, 'd(x^3)/dx = 3x^2');
}

group('autodiff — transcendental ops against closed-form derivatives');
{
  const x = new Value(0.7);
  const t = x.tanh(); t.backward();
  close(t.data, Math.tanh(0.7), 1e-12, 'tanh forward');
  close(x.grad, 1 - Math.tanh(0.7) ** 2, 1e-9, 'd(tanh)/dx = 1 - tanh^2');
}
{
  const x = new Value(1.3);
  const e = x.exp(); e.backward();
  close(e.data, Math.exp(1.3), 1e-12, 'exp forward');
  close(x.grad, Math.exp(1.3), 1e-9, 'd(e^x)/dx = e^x');
}
{
  const x = new Value(2.5);
  const l = x.log(); l.backward();
  close(l.data, Math.log(2.5), 1e-12, 'log forward');
  close(x.grad, 1 / 2.5, 1e-9, 'd(ln x)/dx = 1/x');
}
{
  const x = new Value(0.4);
  const s = x.sigmoid(); s.backward();
  const sv = 1 / (1 + Math.exp(-0.4));
  close(s.data, sv, 1e-12, 'sigmoid forward');
  close(x.grad, sv * (1 - sv), 1e-9, 'd(sigmoid)/dx = s(1-s)');
}
{
  // relu: positive side passes grad; negative side is zero.
  const p = new Value(3), q = new Value(-3);
  const rp = p.relu(); rp.backward();
  const rq = q.relu(); rq.backward();
  eq(rp.data, 3, 'relu(3) = 3'); eq(p.grad, 1, 'd relu/dx = 1 for x>0');
  eq(rq.data, 0, 'relu(-3) = 0'); eq(q.grad, 0, 'd relu/dx = 0 for x<0');
}

// ── 2. THE GOTCHA — a value reused multiple times accumulates gradient ───────
group('autodiff — gradients accumulate over reuse (the classic bug)');
{
  // z = a*a, a=3  →  dz/da = 2a = 6 (NOT a = 3, which a naive impl gives).
  const a = new Value(3);
  const z = a.mul(a); z.backward();
  eq(z.data, 9, 'a*a forward'); eq(a.grad, 6, 'd(a*a)/da = 2a via accumulation');
}
{
  // Diamond: b = a + a ; c = b * a ; a=2. c = 2a*a = 2a^2 → dc/da = 4a = 8.
  const a = new Value(2);
  const b = a.add(a);
  const c = b.mul(a); c.backward();
  eq(c.data, 8, 'diamond forward (2a^2)');
  eq(a.grad, 8, 'diamond gradient = 4a (grad flows both paths)');
}
{
  // backward() re-seeds grads each call, so calling twice is idempotent.
  const a = new Value(3);
  const z = a.mul(a);
  z.backward(); const g1 = a.grad;
  z.backward(); const g2 = a.grad;
  eq(g1, g2, 'backward() is idempotent (re-zeros grads each call)');
}

// ── 3. THE ORACLE — numerical gradient check on random expressions ───────────
group('gradient check — backprop matches central differences');
{
  // A gnarly expression touching every op. Rebuilds its graph from params each
  // call so gradCheck can perturb the leaves.
  const fn = (p) => {
    const [a, b, c] = p;
    // f = tanh(a*b + c) * exp(c/2) + (a - b)^2 + relu(a + 1) + log(b*b + 1)
    const t = a.mul(b).add(c).tanh();
    const e = c.div(2).exp();
    const sq = a.sub(b).pow(2);
    const r = a.add(1).relu();
    const lg = b.mul(b).add(1).log();
    return t.mul(e).add(sq).add(r).add(lg);
  };
  // Try several random points; all must pass.
  const rng = makeRNG(99);
  let worst = 0;
  for (let k = 0; k < 20; k++) {
    const params = [new Value(rng.normal(0, 1.2)), new Value(rng.normal(0.5, 1)), new Value(rng.normal(0, 1))];
    const { maxRelErr } = gradCheck(fn, params);
    if (maxRelErr > worst) worst = maxRelErr;
  }
  ok(worst < 1e-5, `random-expression grad check max rel err ${worst.toExponential(2)} < 1e-5`);
}

group('gradient check — each op individually matches finite differences');
{
  // One leaf x; f(x) is a single op. Checks every derivative in isolation.
  const cases = [
    ['x^2',      (x) => x.pow(2),            0.9],
    ['x^-1',     (x) => x.pow(-1),           1.7],
    ['1/x (div)',(x) => new Value(1).div(x), 1.3],
    ['exp',      (x) => x.exp(),             0.6],
    ['log',      (x) => x.log(),             2.2],
    ['tanh',     (x) => x.tanh(),            0.3],
    ['sigmoid',  (x) => x.sigmoid(),        -0.8],
    ['relu(+)',  (x) => x.relu(),            1.5],
    ['nested',   (x) => x.mul(x).add(x).tanh().exp(), 0.4],
  ];
  for (const [label, f, at] of cases) {
    const { maxRelErr } = gradCheck((p) => f(p[0]), [new Value(at)], 1e-6);
    ok(maxRelErr < 1e-4, `${label}: grad check ${maxRelErr.toExponential(2)} < 1e-4`);
  }
}
{
  // A DEEP network (3 hidden layers) — derivatives must still chain correctly.
  const net = new MLP([2, 4, 4, 3, 1], { seed: 17, hidden: 'tanh', output: 'sigmoid' });
  const X = [[0.4, -0.6], [-0.1, 0.9]];
  const Y = [1, 0];
  const fn = () => bceLoss(X.map((x) => net.callScalar(x)), Y);
  const { maxRelErr } = gradCheck(fn, net.parameters(), 1e-5);
  ok(maxRelErr < 1e-3, `deep 2-4-4-3-1 net grad check ${maxRelErr.toExponential(2)} < 1e-3`);
}

// ── 4. NEURONS / MLP — shape, determinism, and gradient check ────────────────
group('MLP — construction, forward shape, determinism');
{
  const net = new MLP([2, 4, 1], { seed: 1 });
  const nParams = net.parameters().length; // 2 layers: (2*4+4) + (4*1+1) = 12+5 = 17
  eq(nParams, 17, 'parameter count = (2*4+4)+(4*1+1) = 17');
  const out = net.call([0.3, -0.7]);
  eq(out.length, 1, 'single-output network returns one Value');
  ok(out[0].data > 0 && out[0].data < 1, 'sigmoid output is a probability in (0,1)');
}
{
  // Same seed → identical initial weights and identical forward output.
  const n1 = new MLP([2, 5, 3, 1], { seed: 42 });
  const n2 = new MLP([2, 5, 3, 1], { seed: 42 });
  const w1 = n1.parameters().map((p) => p.data);
  const w2 = n2.parameters().map((p) => p.data);
  ok(w1.every((v, i) => v === w2[i]), 'same seed → bit-identical initial weights');
  eq(n1.callScalar([0.1, 0.2]).data, n2.callScalar([0.1, 0.2]).data, 'same seed → identical forward output');
  // Different seed → different weights.
  const n3 = new MLP([2, 5, 3, 1], { seed: 43 });
  ok(n3.parameters().some((p, i) => p.data !== w1[i]), 'different seed → different weights');
}
{
  // Gradient-check a WHOLE network's loss w.r.t. every parameter. This is the
  // real test: if any layer's derivative were wrong, this would blow up.
  const net = new MLP([2, 3, 1], { seed: 5, hidden: 'tanh', output: 'sigmoid' });
  const X = [[0.5, -0.2], [-0.3, 0.8]];
  const Y = [1, 0];
  const params = net.parameters();
  const fn = () => bceLoss(X.map((x) => net.callScalar(x)), Y);
  const { maxRelErr } = gradCheck(fn, params, 1e-5);
  ok(maxRelErr < 1e-4, `whole-MLP + BCE grad check max rel err ${maxRelErr.toExponential(2)} < 1e-4`);
}
{
  // Same, with an MSE loss and tanh output + relu hidden.
  const net = new MLP([2, 4, 1], { seed: 8, hidden: 'relu', output: 'tanh' });
  const X = [[0.6, 0.1], [-0.4, -0.9], [0.2, 0.7]];
  const Y = [1, -1, 1];
  const params = net.parameters();
  const fn = () => mseLoss(X.map((x) => net.callScalar(x)), Y);
  const { maxRelErr } = gradCheck(fn, params, 1e-5);
  ok(maxRelErr < 1e-4, `whole-MLP + MSE (relu/tanh) grad check ${maxRelErr.toExponential(2)} < 1e-4`);
}

// ── 5. LOSSES — exact hand-computed values ───────────────────────────────────
group('losses — exact values');
{
  // MSE of preds [1, 2, 3] vs targets [1, 0, 0] = (0 + 4 + 9)/3 = 13/3.
  const loss = mseLoss([1, 2, 3], [1, 0, 0]);
  close(loss.data, 13 / 3, 1e-12, 'MSE = mean of squared residuals');
}
{
  // BCE of a perfect prediction → ~0 ; of a confident wrong one → large.
  const good = bceLoss([0.999, 0.001], [1, 0]);
  const bad = bceLoss([0.001, 0.999], [1, 0]);
  ok(good.data < 0.01, 'BCE near 0 for confident-correct predictions');
  ok(bad.data > 5, 'BCE large for confident-wrong predictions');
}
{
  // BCE gradient w.r.t. a logit's sigmoid simplifies to (p - y); check end-to-end
  // via gradCheck on a single probability treated as a leaf is awkward, so check
  // the known value: BCE(p=0.5, y=1) = -log(0.5) = ln 2.
  const l = bceLoss([0.5], [1]);
  close(l.data, Math.log(2), 1e-6, 'BCE(0.5, 1) = ln 2');
}

// ── 6. OPTIMISER — a step moves params downhill; SGD solves a quadratic ──────
group('SGD — descent direction and convergence');
{
  // One param, loss = (p - 5)^2, minimum at p=5. Gradient at p=0 is -10, so a
  // step should INCREASE p (move toward 5).
  const p = new Value(0);
  const opt = new SGD([p], { lr: 0.1 });
  const loss = p.sub(5).pow(2);
  opt.zeroGrad(); loss.backward(); const g = p.grad;
  eq(g, -10, 'gradient of (p-5)^2 at p=0 is 2(p-5) = -10');
  opt.step();
  ok(p.data > 0, 'a step moves p toward the minimum (uphill in -grad direction)');
}
{
  // Full convergence: minimise (p-3)^2 + (q+2)^2 → (3, -2).
  const p = new Value(0), q = new Value(0);
  const opt = new SGD([p, q], { lr: 0.1 });
  for (let i = 0; i < 200; i++) {
    const loss = p.sub(3).pow(2).add(q.add(2).pow(2));
    opt.zeroGrad(); loss.backward(); opt.step();
  }
  close(p.data, 3, 1e-3, 'SGD converges p → 3');
  close(q.data, -2, 1e-3, 'SGD converges q → -2');
}
{
  // Momentum reaches the minimum too (and faster on this ill-conditioned bowl).
  const p = new Value(0);
  const opt = new SGD([p], { lr: 0.05, momentum: 0.9 });
  for (let i = 0; i < 500; i++) {
    const loss = p.sub(7).pow(2);
    opt.zeroGrad(); loss.backward(); opt.step();
  }
  close(p.data, 7, 1e-2, 'SGD+momentum converges to the minimum');
}

// ── 7. DATASETS — deterministic, labelled, in range ──────────────────────────
group('datasets — deterministic and well-formed');
for (const name of ['xor', 'circle', 'moons', 'spiral']) {
  const { X, Y } = makeDataset(name, 80, 7);
  const { X: X2 } = makeDataset(name, 80, 7);
  ok(X.length === Y.length && X.length > 0, `${name}: X and Y same non-zero length`);
  ok(Y.every((y) => y === 0 || y === 1), `${name}: labels are 0/1`);
  ok(X.every((p) => Math.abs(p[0]) <= 2 && Math.abs(p[1]) <= 2), `${name}: points in a sane range`);
  ok(X.every((p, i) => p[0] === X2[i][0] && p[1] === X2[i][1]), `${name}: same seed → identical points`);
  ok(Y.some((y) => y === 0) && Y.some((y) => y === 1), `${name}: both classes present`);
}

// ── 8. LEARNING — the whole thing actually learns (seeded, reproducible) ─────
group('learning — networks reach high accuracy on known problems');
{
  // XOR: the textbook "needs a hidden layer" problem. A 2-8-1 tanh/sigmoid net
  // trained with BCE should separate it well.
  const { X, Y } = makeDataset('xor', 200, 7);
  const net = new MLP([2, 8, 8, 1], { seed: 3, hidden: 'tanh', output: 'sigmoid' });
  const { losses, acc } = train(net, X, Y, { epochs: 300, lr: 0.5, loss: 'bce' });
  ok(losses[losses.length - 1] < losses[0], 'XOR: loss decreased over training');
  ok(acc >= 0.9, `XOR: final accuracy ${(acc * 100).toFixed(1)}% >= 90%`);
}
{
  // Circle: inside/outside a disk — also not linearly separable.
  const { X, Y } = makeDataset('circle', 200, 11);
  const net = new MLP([2, 8, 1], { seed: 2, hidden: 'tanh', output: 'sigmoid' });
  const { acc } = train(net, X, Y, { epochs: 250, lr: 0.5, loss: 'bce' });
  ok(acc >= 0.9, `circle: final accuracy ${(acc * 100).toFixed(1)}% >= 90%`);
}
{
  // A reproducibility guarantee: identical seed + data → identical final loss.
  const d = makeDataset('xor', 120, 7);
  const a = new MLP([2, 6, 1], { seed: 9 });
  const b = new MLP([2, 6, 1], { seed: 9 });
  const ra = train(a, d.X, d.Y, { epochs: 50, lr: 0.3, loss: 'bce' });
  const rb = train(b, d.X, d.Y, { epochs: 50, lr: 0.3, loss: 'bce' });
  eq(ra.losses[49], rb.losses[49], 'identical seed+data → bit-identical final loss');
}
{
  // A single linear neuron CANNOT solve XOR (sanity on the problem's difficulty)
  // but CAN solve a linearly-separable split (x>0). Confirms learning is real,
  // not memorisation of noise.
  const X = [], Y = [];
  const rng = makeRNG(1);
  for (let i = 0; i < 100; i++) { const x = rng() * 2 - 1, y = rng() * 2 - 1; X.push([x, y]); Y.push(x > 0 ? 1 : 0); }
  const net = new MLP([2, 1], { seed: 1, output: 'sigmoid' });
  const { acc } = train(net, X, Y, { epochs: 200, lr: 0.5, loss: 'bce' });
  ok(acc >= 0.95, `a single neuron learns a linear split: ${(acc * 100).toFixed(1)}% >= 95%`);
}

// ── Summary ───────────────────────────────────────────────────────────────────
console.log(`\ngrad tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
process.exit(0);
