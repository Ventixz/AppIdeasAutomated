'use strict';
/*
 * e2e.js — end-to-end check: drive the Grad playground in a REAL browser
 * (Playwright/Chromium) and assert the network actually learns through the DOM
 * — the gradient-check oracle badge, live training that lowers loss and raises
 * accuracy, the decision-boundary canvas actually painting, dataset/architecture
 * switching, and the "linear net can't solve XOR" guarantee.
 *
 * Skips cleanly (exit 0) if Playwright isn't installed.
 *
 *   node e2e.js
 */

const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  try { ({ chromium } = require('playwright-core')); }
  catch { console.log('e2e: Playwright not installed — skipping browser checks (OK).'); process.exit(0); }
}

const fileUrl = 'file://' + path.join(__dirname, 'index.html');
let passed = 0, failed = 0;
function ok(cond, msg) { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } }

(async () => {
  const launchOpts = { args: ['--no-sandbox'] };
  if (process.env.PW_CHROMIUM_PATH) launchOpts.executablePath = process.env.PW_CHROMIUM_PATH;
  const browser = await chromium.launch(launchOpts);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(fileUrl);
  await page.waitForFunction(() => window.__ready === true);

  // 1. The gradient-check oracle is green — backprop matches finite differences.
  const oracleOK = await page.evaluate(() => window.__oracleOK());
  ok(oracleOK === true, 'gradient-check oracle passes (analytic == numerical)');
  const badgeClass = await page.getAttribute('#oracle-badge', 'class');
  ok(/\bok\b/.test(badgeClass), 'the oracle badge renders as OK');

  // 2. Initial state: moons dataset, a 2-param-count network, epoch 0.
  const s0 = await page.evaluate(() => window.__state());
  ok(s0.epoch === 0, 'starts at epoch 0');
  ok(s0.nparams > 0, `network has parameters (${s0.nparams})`);
  ok(s0.dataset === 'moons', 'default dataset is moons');

  // 3. Training lowers the loss and raises accuracy.
  const before = await page.evaluate(() => window.__state());
  const after = await page.evaluate(() => window.__trainSteps(250));
  ok(after.epoch === 250, 'ran 250 epochs');
  ok(after.loss < before.loss || before.loss === null, `loss dropped (→ ${after.loss.toFixed(3)})`);
  ok(after.acc >= 0.9, `accuracy reached ${(after.acc * 100).toFixed(1)}% (>= 90%)`);

  // 4. The decision-boundary canvas is actually painted (not blank).
  const painted = await page.evaluate(() => {
    const c = document.getElementById('board');
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let nonBlack = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) nonBlack++;
    return nonBlack;
  });
  ok(painted > 1000, 'the canvas shows a painted decision boundary + points');

  // 5. The loss curve has data and the readouts updated.
  const lossText = await page.textContent('#loss');
  ok(/\d/.test(lossText) && lossText !== '—', 'loss readout shows a number');
  const accText = await page.textContent('#acc');
  ok(/%/.test(accText), 'accuracy readout shows a percentage');

  // 6. Switching dataset rebuilds and resets to epoch 0.
  await page.selectOption('#dataset', 'xor');
  await page.waitForTimeout(20);
  const sx = await page.evaluate(() => window.__state());
  ok(sx.dataset === 'xor' && sx.epoch === 0, 'switching dataset to XOR resets to epoch 0');

  // 7. XOR learns too once trained (needs the hidden layers).
  const xorTrained = await page.evaluate(() => window.__trainSteps(300));
  ok(xorTrained.acc >= 0.9, `XOR reaches ${(xorTrained.acc * 100).toFixed(1)}% with hidden layers`);

  // 8. The "none (linear)" architecture CANNOT solve XOR — the whole point.
  await page.selectOption('#dataset', 'xor');
  await page.selectOption('#arch', '');
  await page.waitForTimeout(20);
  const linState = await page.evaluate(() => window.__state());
  ok(linState.arch === '', 'architecture set to linear (no hidden layer)');
  const linTrained = await page.evaluate(() => window.__trainSteps(300));
  ok(linTrained.acc < 0.75, `linear net stuck on XOR at ${(linTrained.acc * 100).toFixed(1)}% (< 75%, as theory predicts)`);

  // 9. The Play/Pause button toggles training.
  await page.selectOption('#arch', '8,8');
  await page.waitForTimeout(20);
  await page.click('#play-btn');
  const playLabel = await page.textContent('#play-btn');
  ok(/Pause/.test(playLabel), 'Train button becomes Pause while running');
  await page.waitForTimeout(250);
  const running = await page.evaluate(() => window.__state());
  ok(running.epoch > 0, 'live training advanced the epoch counter');
  await page.click('#play-btn');
  const pauseLabel = await page.textContent('#play-btn');
  ok(/Train/.test(pauseLabel), 'clicking again pauses (button back to Train)');

  // 10. Reset returns to epoch 0.
  await page.click('#reset-btn');
  await page.waitForTimeout(20);
  const reset = await page.evaluate(() => window.__state());
  ok(reset.epoch === 0, 'Reset returns to epoch 0');

  // 11. No uncaught page errors throughout.
  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\ngrad e2e: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('e2e crashed:', e); process.exit(1); });
