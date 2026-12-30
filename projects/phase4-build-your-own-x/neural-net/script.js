'use strict';
/*
 * script.js — the browser playground for Grad. Builds a network from the
 * controls, trains it live, and paints the decision boundary (the background
 * heat) plus the data points on a canvas. The same grad-core.js that the Node
 * tests use drives everything here — nothing is reimplemented for the browser.
 *
 * Test hooks (used by e2e.js): window.__ready, window.__oracleOK(),
 * window.__state(), window.__trainSteps(n), window.__rebuild().
 */

// grad-core.js is loaded as a classic script, so its top-level class/function
// declarations (Value, MLP, SGD, …) are already in scope here AND on window.Grad.
// Reference them through a single alias to avoid re-declaration clashes.
const GL = window.Grad;

const board = document.getElementById('board');
const ctx = board.getContext('2d');
const lossCanvas = document.getElementById('losscurve');
const lctx = lossCanvas.getContext('2d');
const W = board.width, H = board.height;

const el = (id) => document.getElementById(id);
const $dataset = el('dataset'), $arch = el('arch'), $act = el('act'), $lr = el('lr');
const $epoch = el('epoch'), $loss = el('loss'), $acc = el('acc'), $nparams = el('nparams');
const $play = el('play-btn'), $step = el('step-btn'), $reset = el('reset-btn'), $status = el('status');

let net, opt, data, epoch, lossHist, playing = false, rafId = null;
const DATASET_N = 120;

// ── Coordinate mapping: data space [-1.15,1.15]^2 ↔ canvas pixels ────────────
const R = 1.15;
const toPx = (x, y) => [((x + R) / (2 * R)) * W, (1 - (y + R) / (2 * R)) * H];
const toData = (px, py) => [(px / W) * 2 * R - R, (1 - py / H) * 2 * R - R];

// ── Build (or rebuild) the network from the current control values ───────────
function build() {
  const hidden = $arch.value === '' ? [] : $arch.value.split(',').map((s) => parseInt(s, 10));
  const sizes = [2, ...hidden, 1];
  net = new GL.MLP(sizes, { seed: 1, hidden: $act.value, output: 'sigmoid' });
  opt = new GL.SGD(net.parameters(), { lr: parseFloat($lr.value) });
  data = GL.makeDataset($dataset.value, DATASET_N, 7);
  epoch = 0;
  lossHist = [];
  $nparams.textContent = net.parameters().length;
  draw();
  updateReadouts(null);
}

// ── One training epoch (full batch) ──────────────────────────────────────────
function trainEpoch() {
  const preds = data.X.map((x) => net.callScalar(x));
  const loss = GL.bceLoss(preds, data.Y);
  opt.zeroGrad();
  loss.backward();
  opt.step();
  epoch++;
  lossHist.push(loss.data);
  if (lossHist.length > 400) lossHist.shift();
  return loss.data;
}

// ── Rendering ────────────────────────────────────────────────────────────────
// Background heat: evaluate P(class 1) on a coarse grid and fill cells.
function drawBoundary() {
  const cell = 12;
  for (let py = 0; py < H; py += cell) {
    for (let px = 0; px < W; px += cell) {
      const [dx, dy] = toData(px + cell / 2, py + cell / 2);
      const p = net.callScalar([dx, dy]).data; // 0..1
      // Blend green (class 0) ↔ pink (class 1), muted so points stay readable.
      const r = Math.round(0x3f + (0xf7 - 0x3f) * p);
      const g = Math.round(0xb9 + (0x78 - 0xb9) * p);
      const b = Math.round(0x50 + (0xba - 0x50) * p);
      const a = 0.30 + 0.30 * Math.abs(p - 0.5) * 2; // more opaque where confident
      ctx.fillStyle = `rgba(${r},${g},${b},${a})`;
      ctx.fillRect(px, py, cell, cell);
    }
  }
}

function drawPoints() {
  for (let i = 0; i < data.X.length; i++) {
    const [px, py] = toPx(data.X[i][0], data.X[i][1]);
    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = data.Y[i] === 1 ? '#f778ba' : '#3fb950';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(13,17,23,.8)';
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  drawBoundary();
  drawPoints();
}

function drawLossCurve() {
  const w = lossCanvas.width, h = lossCanvas.height;
  lctx.clearRect(0, 0, w, h);
  if (lossHist.length < 2) return;
  const lo = Math.min(...lossHist), hi = Math.max(...lossHist);
  const span = hi - lo || 1;
  lctx.beginPath();
  for (let i = 0; i < lossHist.length; i++) {
    const x = (i / (lossHist.length - 1)) * w;
    const y = h - ((lossHist[i] - lo) / span) * (h - 6) - 3;
    i === 0 ? lctx.moveTo(x, y) : lctx.lineTo(x, y);
  }
  lctx.strokeStyle = '#58a6ff';
  lctx.lineWidth = 1.5;
  lctx.stroke();
}

function updateReadouts(lossVal) {
  $epoch.textContent = epoch;
  $loss.textContent = lossVal == null ? '—' : lossVal.toFixed(4);
  $acc.textContent = lossVal == null ? '—' : (GL.accuracy(net, data.X, data.Y) * 100).toFixed(1) + '%';
  drawLossCurve();
}

// ── Train loop (animated) ────────────────────────────────────────────────────
function tick() {
  if (!playing) return;
  let last = 0;
  for (let k = 0; k < 2; k++) last = trainEpoch(); // a couple of epochs per frame
  draw();
  updateReadouts(last);
  if (epoch >= 600) { stop(); $status.textContent = 'reached 600 epochs'; return; }
  rafId = requestAnimationFrame(tick);
}
function play() {
  if (playing) return stop();
  playing = true; $play.textContent = '❚❚ Pause'; $status.textContent = 'training…';
  rafId = requestAnimationFrame(tick);
}
function stop() {
  playing = false; $play.textContent = '▶ Train';
  if (rafId) cancelAnimationFrame(rafId);
  if (!/epochs/.test($status.textContent)) $status.textContent = epoch ? 'paused' : '';
}

// Run n epochs synchronously (deterministic — used by tests and the Step button).
function trainSteps(n) {
  let last = 0;
  for (let i = 0; i < n; i++) last = trainEpoch();
  draw();
  updateReadouts(last);
  return { epoch, loss: last, acc: GL.accuracy(net, data.X, data.Y) };
}

// ── The gradient-check oracle (sets the badge) ───────────────────────────────
function runOracle() {
  const badge = el('oracle-badge');
  try {
    const n2 = new GL.MLP([2, 5, 3, 1], { seed: 5 });
    const X = [[0.5, -0.2], [-0.3, 0.8], [0.1, 0.1]];
    const Y = [1, 0, 1];
    const fn = () => GL.bceLoss(X.map((x) => n2.callScalar(x)), Y);
    const { maxRelErr } = GL.gradCheck(fn, n2.parameters(), 1e-5);
    const okFlag = maxRelErr < 1e-4;
    badge.textContent = okFlag ? `∂ gradients verified (err ${maxRelErr.toExponential(1)})` : `gradient MISMATCH ${maxRelErr.toExponential(1)}`;
    badge.className = 'badge ' + (okFlag ? 'ok' : 'bad');
    return { okFlag, maxRelErr };
  } catch (e) {
    badge.textContent = 'gradient check crashed';
    badge.className = 'badge bad';
    return { okFlag: false, maxRelErr: Infinity };
  }
}
let oracleResult = { okFlag: false, maxRelErr: Infinity };

// ── Wire up controls ─────────────────────────────────────────────────────────
$play.addEventListener('click', play);
$step.addEventListener('click', () => { stop(); trainSteps(10); $status.textContent = 'stepped +10'; });
$reset.addEventListener('click', () => { stop(); build(); $status.textContent = 'reset'; });
for (const sel of [$dataset, $arch, $act, $lr]) {
  sel.addEventListener('change', () => { stop(); build(); $status.textContent = 'rebuilt'; });
}

// ── Test hooks ───────────────────────────────────────────────────────────────
window.__oracleOK = () => oracleResult.okFlag;
window.__state = () => ({
  epoch, loss: lossHist.length ? lossHist[lossHist.length - 1] : null,
  acc: GL.accuracy(net, data.X, data.Y), nparams: net.parameters().length,
  dataset: $dataset.value, arch: $arch.value,
});
window.__trainSteps = (n) => trainSteps(n);
window.__rebuild = () => build();

// ── Boot ─────────────────────────────────────────────────────────────────────
build();
oracleResult = runOracle();
window.__ready = true;
