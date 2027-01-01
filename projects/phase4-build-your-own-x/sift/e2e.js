'use strict';
/*
 * e2e.js — end-to-end check: drive the Sift playground in a REAL browser
 * (Playwright/Chromium) and assert the structures behave correctly through the
 * DOM — the in-browser guarantee oracle, the live Bloom / Count–Min / HLL /
 * MinHash widgets, and the no-false-negative and never-underestimate invariants.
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

  // 1. The guarantee oracle runs in-browser and is green.
  const oracle = await page.evaluate(() => window.__oracle);
  ok(oracle.bloomNoFalseNeg === true, 'oracle: Bloom has zero false negatives');
  ok(oracle.cmsNoUnderestimate === true, 'oracle: Count–Min never underestimates');
  ok(oracle.hllAccurate === true, 'oracle: HyperLogLog is within its error bound');
  ok(oracle.minhashAccurate === true, 'oracle: MinHash is within its error bound');
  const badgeClass = await page.getAttribute('#oracle-badge', 'class');
  ok(/\bok\b/.test(badgeClass), 'the guarantee badge renders as OK');

  // 2. Bloom widget: add a word, it reports present; an unadded one is absent.
  await page.fill('#bloom-add', 'zebra');
  await page.click('#bloom-add-btn');
  await page.fill('#bloom-query', 'zebra');
  await page.waitForTimeout(20);
  let res = await page.textContent('#bloom-result');
  ok(/present/.test(res), 'Bloom: an added word reports present');
  const reallyHas = await page.evaluate(() => window.__bloomHas('zebra'));
  ok(reallyHas === true, 'Bloom: the core agrees the word is present');
  await page.fill('#bloom-query', 'nonexistent-qqq-123');
  await page.waitForTimeout(20);
  res = await page.textContent('#bloom-result');
  ok(/absent/.test(res), 'Bloom: an unadded word reports absent');
  const litBits = await page.$$eval('#bloom-bits .bit.on', (els) => els.length);
  ok(litBits > 0, 'Bloom: adding words lights up bits in the visualiser');

  // 3. HLL widget: +10,000 distinct gives an estimate near 10,000.
  await page.click('[data-hll="10000"]');
  await page.waitForTimeout(20);
  let hllText = await page.textContent('#hll-stats');
  const estMatch = hllText.match(/HLL estimate\s*([\d,]+)/);
  const est = estMatch ? parseInt(estMatch[1].replace(/,/g, ''), 10) : 0;
  ok(Math.abs(est - 10000) / 10000 < 0.1, `HLL: estimate ${est} ≈ 10,000 after adding 10k distinct`);
  // Duplicates must not move the estimate.
  await page.click('[data-hll="dup"]');
  await page.waitForTimeout(20);
  hllText = await page.textContent('#hll-stats');
  const est2 = parseInt(hllText.match(/HLL estimate\s*([\d,]+)/)[1].replace(/,/g, ''), 10);
  ok(est2 === est, 'HLL: adding duplicates leaves the distinct-count estimate unchanged');

  // 4. Count–Min widget: add a word 4 times → estimate is at least 4.
  for (let i = 0; i < 4; i++) { await page.fill('#cms-add', 'widget'); await page.click('#cms-add-btn'); }
  await page.fill('#cms-query', 'widget');
  await page.waitForTimeout(20);
  res = await page.textContent('#cms-result');
  const cmsEst = parseInt((res.match(/est\s*(\d+)/) || [])[1] || '0', 10);
  ok(cmsEst >= 4, `Count–Min: "widget" added 4× estimates ≥ 4 (got ${cmsEst})`);
  const cmsStats = await page.textContent('#cms-stats');
  ok(/underestimates\s*0/.test(cmsStats.replace(/<[^>]+>/g, '')), 'Count–Min: zero underestimates reported');

  // 5. MinHash widget: identical boxes → estimate 1; editing updates live.
  await page.fill('#mh-a', 'alpha beta gamma delta');
  await page.fill('#mh-b', 'alpha beta gamma delta');
  await page.waitForTimeout(20);
  let mh = await page.textContent('#mh-stats');
  ok(/MinHash estimate\s*1\.000/.test(mh), 'MinHash: identical sets estimate similarity 1.000');

  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\n${failed === 0 ? '✓ all' : '✗'} ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
