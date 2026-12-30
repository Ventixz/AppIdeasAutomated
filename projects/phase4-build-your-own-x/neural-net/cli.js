#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless command-line front-end for Grad, the from-scratch neural
 * network. Everything runs on an in-memory, seeded dataset, so it is completely
 * self-contained: no files, no network, fully reproducible.
 *
 *   node cli.js                         a self-contained guided walkthrough (--demo)
 *   node cli.js --demo
 *   node cli.js --gradcheck             run the numerical gradient-check oracle
 *   node cli.js --train <dataset>       train on xor|circle|moons|spiral and report
 *       [--epochs N] [--lr R] [--hidden "8,8"] [--loss bce|mse] [--seed S]
 *   node cli.js --expr                  differentiate a small sample expression
 *
 * Datasets: xor, circle, moons, spiral.
 */

const G = require('./grad-core.js');
const { Value, MLP, makeDataset, train, accuracy, gradCheck, mseLoss, bceLoss } = G;

function arg(args, name, dflt) {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : dflt;
}

function sparkline(xs) {
  const blocks = '▁▂▃▄▅▆▇█';
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const span = hi - lo || 1;
  return xs.map((x) => blocks[Math.min(7, Math.floor(((x - lo) / span) * 7.999))]).join('');
}

function demo() {
  console.log('Grad — a neural network from scratch (reverse-mode autodiff).\n');

  console.log('1. Autodiff: build an expression, then read off every gradient.');
  const a = new Value(2), b = new Value(-3), c = new Value(10);
  const e = a.mul(b);          // e = a*b
  const d = e.add(c);          // d = a*b + c
  const f = d.tanh();          // f = tanh(a*b + c)
  f.backward();
  console.log(`   f = tanh(a*b + c)  with a=2, b=-3, c=10`);
  console.log(`   f.data = ${f.data.toFixed(6)}`);
  console.log(`   df/da  = ${a.grad.toFixed(6)}   df/db = ${b.grad.toFixed(6)}   df/dc = ${c.grad.toFixed(6)}`);
  console.log('   (verified against finite differences in --gradcheck)\n');

  console.log('2. The oracle: analytic gradient vs numerical (central differences).');
  const fn = (p) => p[0].mul(p[1]).add(p[2]).tanh();
  const { maxRelErr } = gradCheck(fn, [new Value(2), new Value(-3), new Value(10)]);
  console.log(`   max relative error = ${maxRelErr.toExponential(3)}  → ${maxRelErr < 1e-5 ? 'MATCH ✓' : 'MISMATCH ✗'}\n`);

  console.log('3. Learning XOR — the problem a single neuron provably cannot solve.');
  const { X, Y } = makeDataset('xor', 200, 7);
  const net = new MLP([2, 8, 8, 1], { seed: 3, hidden: 'tanh', output: 'sigmoid' });
  const before = accuracy(net, X, Y);
  const { losses, acc } = train(net, X, Y, { epochs: 300, lr: 0.5, loss: 'bce' });
  const sample = losses.filter((_, i) => i % Math.ceil(losses.length / 40) === 0);
  console.log(`   network: 2 → 8 → 8 → 1  (tanh hidden, sigmoid out), BCE loss, SGD`);
  console.log(`   loss ${losses[0].toFixed(3)} → ${losses[losses.length - 1].toFixed(3)}  ${sparkline(sample)}`);
  console.log(`   accuracy ${(before * 100).toFixed(1)}% → ${(acc * 100).toFixed(1)}%\n`);

  console.log('   A few predictions (x, y) → P(class 1):');
  for (const pt of [[0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6]]) {
    const p = net.callScalar(pt).data;
    const want = (pt[0] > 0) !== (pt[1] > 0) ? 1 : 0;
    console.log(`     (${pt[0].toString().padStart(4)}, ${pt[1].toString().padStart(4)}) → ${p.toFixed(3)}  (target ${want}, ${(p >= 0.5 ? 1 : 0) === want ? 'correct' : 'WRONG'})`);
  }
  console.log('\nTry:  node cli.js --train moons --hidden "12,12" --epochs 300   (spiral is the hard one)');
}

function gradcheckCmd() {
  console.log('Numerical gradient check — the ML gold standard.\n');
  // A full MLP + BCE loss, checked param-by-param.
  const net = new MLP([2, 5, 3, 1], { seed: 5 });
  const X = [[0.5, -0.2], [-0.3, 0.8], [0.1, 0.1]];
  const Y = [1, 0, 1];
  const fn = () => bceLoss(X.map((x) => net.callScalar(x)), Y);
  const { maxRelErr, maxAbsErr, analytic, numeric } = gradCheck(fn, net.parameters(), 1e-5);
  console.log(`   network 2→5→3→1, ${net.parameters().length} parameters, BCE loss`);
  console.log('   param   analytic        numerical       |diff|');
  for (let i = 0; i < Math.min(8, analytic.length); i++) {
    console.log(`   #${String(i).padStart(2)}    ${analytic[i].toExponential(5).padStart(14)}  ${numeric[i].toExponential(5).padStart(14)}  ${Math.abs(analytic[i] - numeric[i]).toExponential(2)}`);
  }
  console.log(`   ... (${analytic.length} params total)`);
  console.log(`\n   max |diff|            = ${maxAbsErr.toExponential(3)}`);
  console.log(`   max relative error    = ${maxRelErr.toExponential(3)}`);
  console.log(`   verdict               = ${maxRelErr < 1e-4 ? 'BACKPROP CORRECT ✓' : 'MISMATCH ✗'}`);
  process.exit(maxRelErr < 1e-4 ? 0 : 1);
}

function trainCmd(args) {
  const dataset = args[0] && !args[0].startsWith('--') ? args[0] : 'xor';
  const epochs = parseInt(arg(args, '--epochs', '300'), 10);
  const lr = parseFloat(arg(args, '--lr', '0.5'));
  const seed = parseInt(arg(args, '--seed', '3'), 10);
  const loss = arg(args, '--loss', 'bce');
  const hidden = arg(args, '--hidden', '8,8').split(',').map((s) => parseInt(s, 10)).filter((n) => n > 0);
  const sizes = [2, ...hidden, 1];

  const { X, Y } = makeDataset(dataset, 200, 7);
  const net = new MLP(sizes, { seed, hidden: 'tanh', output: 'sigmoid' });
  console.log(`Training on "${dataset}"  (${X.length} points)`);
  console.log(`  architecture: ${sizes.join(' → ')}   loss: ${loss}   lr: ${lr}   epochs: ${epochs}\n`);
  const t0 = Date.now();
  const { losses, acc } = train(net, X, Y, { epochs, lr, loss });
  const sample = losses.filter((_, i) => i % Math.ceil(losses.length / 50) === 0);
  console.log(`  loss ${losses[0].toFixed(4)} → ${losses[losses.length - 1].toFixed(4)}`);
  console.log(`  ${sparkline(sample)}`);
  console.log(`  final accuracy: ${(acc * 100).toFixed(1)}%   (${(Date.now() - t0)} ms)`);
}

function exprCmd() {
  console.log('Differentiating  L = (w1*x1 + w2*x2 + b - y)^2  at a point:\n');
  const x1 = 1.5, x2 = -2.0, y = 1.0;
  const w1 = new Value(0.3), w2 = new Value(-0.8), b = new Value(0.1);
  const pred = w1.mul(x1).add(w2.mul(x2)).add(b);
  const L = pred.sub(y).pow(2);
  L.backward();
  console.log(`  prediction = ${pred.data.toFixed(4)}   target = ${y}   loss = ${L.data.toFixed(4)}`);
  console.log(`  dL/dw1 = ${w1.grad.toFixed(4)}   dL/dw2 = ${w2.grad.toFixed(4)}   dL/db = ${b.grad.toFixed(4)}`);
  console.log(`  (closed form: dL/dw_i = 2*(pred-y)*x_i, dL/db = 2*(pred-y))`);
  const r = 2 * (pred.data - y);
  console.log(`  check:  2*(pred-y)*x1 = ${(r * x1).toFixed(4)}   *x2 = ${(r * x2).toFixed(4)}   *1 = ${r.toFixed(4)}`);
}

function main(argv) {
  const args = argv.slice(2);
  if (args.includes('--gradcheck')) return gradcheckCmd();
  if (args.includes('--expr')) return exprCmd();
  if (args.includes('--train')) return trainCmd(args.slice(args.indexOf('--train') + 1));
  return demo(); // default (and --demo)
}

main(process.argv);
