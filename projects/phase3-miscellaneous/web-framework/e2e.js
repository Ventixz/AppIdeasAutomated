'use strict';

/*
 * e2e.js — a Playwright end-to-end check that the framework serves a real page
 * and a real JSON API that a browser can drive. We boot the demo server on an
 * ephemeral port, open the notes page in Chromium, add a note through the form,
 * confirm it renders and survives a reload (so it really hit the API), then
 * delete it through the UI.
 *
 *   node e2e.js
 *
 * Needs Playwright + a Chromium (preinstalled in this environment). If
 * Playwright is unavailable the test skips cleanly with exit code 0.
 */

const http = require('http');
const { buildApp } = require('./server.js');

async function run() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (_) {
    console.error('Playwright not available — skipping e2e. (npm i -D playwright)');
    process.exit(0);
  }

  const server = http.createServer(buildApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  const checks = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(base + '/', { waitUntil: 'networkidle' });

    // the seeded note should be present
    const seeded = await page.locator('#list li').count();
    checks.push(['page loads with the seeded note', seeded >= 1]);

    // add a note through the form
    const text = 'playwright note ' + Date.now();
    await page.fill('#t', text);
    await page.click('#f button');
    await page.waitForFunction(
      (t) => Array.from(document.querySelectorAll('#list li span')).some((s) => s.textContent === t),
      text
    );
    const afterAdd = await page.locator('#list li').count();
    checks.push(['adding a note via the form renders it', afterAdd === seeded + 1]);

    // it must survive a reload → it was really persisted through the API
    await page.reload({ waitUntil: 'networkidle' });
    const present = await page
      .locator('#list li span')
      .evaluateAll((els, t) => els.some((e) => e.textContent === t), text);
    checks.push(['the note survives a reload (hit the real API)', present]);

    // delete the note we just added
    const countBefore = await page.locator('#list li').count();
    await page
      .locator('#list li', { hasText: text })
      .locator('button.del')
      .click();
    await page.waitForFunction((n) => document.querySelectorAll('#list li').length === n, countBefore - 1);
    const countAfter = await page.locator('#list li').count();
    checks.push(['deleting a note via the UI removes it', countAfter === countBefore - 1]);

    // direct API hit from the page context, to confirm JSON shape
    const health = await page.evaluate(async (b) => (await fetch(b + '/health')).json(), base);
    checks.push(['GET /health returns ok JSON', health && health.ok === true]);
  } finally {
    await browser.close();
    server.close();
  }

  let allPass = true;
  console.log('\nWeb framework e2e (Playwright)');
  console.log('------------------------------');
  for (const [name, pass] of checks) {
    console.log((pass ? '  ✓ ' : '  ✗ ') + name);
    if (!pass) allPass = false;
  }
  if (!allPass) {
    console.log('\ne2e FAILED');
    process.exit(1);
  }
  console.log('\nAll e2e checks passed. ✓');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
