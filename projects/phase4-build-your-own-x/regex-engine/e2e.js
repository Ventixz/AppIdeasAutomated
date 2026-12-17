'use strict';
/*
 * e2e.js — end-to-end check: drive the browser playground with a REAL browser
 * (Playwright/Chromium) and assert the engine behaves correctly in the DOM.
 *
 * Skips cleanly (exit 0) if Playwright isn't installed, so the suite stays
 * dependency-free for environments without it.
 *
 *   node e2e.js
 */

const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  try { ({ chromium } = require('playwright-core')); }
  catch {
    console.log('e2e: Playwright not installed — skipping browser checks (OK).');
    process.exit(0);
  }
}

const fileUrl = 'file://' + path.join(__dirname, 'index.html');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.log('  ✗ ' + msg); }
}

(async () => {
  const launchOpts = { args: ['--no-sandbox'] };
  if (process.env.PW_CHROMIUM_PATH) launchOpts.executablePath = process.env.PW_CHROMIUM_PATH;
  const browser = await chromium.launch(launchOpts);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(fileUrl);
  await page.waitForFunction(() => typeof window.__render === 'function');

  // helper to set inputs and re-render
  async function run(pattern, flags, subject) {
    await page.fill('#pattern', pattern);
    await page.fill('#flags', flags);
    await page.fill('#subject', subject);
    await page.evaluate(() => window.__render());
  }

  // 1. default example renders with marks
  const defaultMarks = await page.$$eval('.highlight mark', (els) => els.map((e) => e.textContent));
  ok(defaultMarks.length >= 2, `default pattern highlights email matches (${defaultMarks.length})`);

  // 2. count text updates
  await run('\\d+', 'g', 'a12 b3 c456');
  const count = await page.textContent('#count');
  ok(count.includes('3'), `count shows 3 matches for \\d+ (got "${count}")`);
  const marks = await page.$$eval('.highlight mark', (els) => els.map((e) => e.textContent));
  ok(JSON.stringify(marks) === JSON.stringify(['12', '3', '456']), 'highlighted substrings correct');

  // 3. capture groups appear in the table
  await run('(\\w+)@(\\w+)', 'g', 'me@host you@site');
  const firstRow = await page.$$eval('#groups tbody tr td', (tds) => tds.map((t) => t.textContent));
  ok(firstRow.some((t) => t.includes('me') || t.includes('"me@host"')), 'capture table shows first match');
  const groupCells = await page.textContent('#groups');
  ok(groupCells.includes('$1') && groupCells.includes('$2'), 'group table lists $1 and $2');

  // 4. named groups show up
  await run('(?<y>\\d{4})', 'g', 'year 2026 and 1999');
  const named = await page.textContent('#groups');
  ok(named.includes('y'), 'named group y shown in table');

  // 5. flag checkboxes drive matching (case-insensitive)
  await run('abc', '', 'xxABCyy');
  let cnt = await page.textContent('#count');
  ok(cnt.includes('0') || cnt === '—' || !cnt.includes('1'), 'abc without i does not match ABC');
  await page.check('.flag-hints input[data-flag="i"]');
  await page.evaluate(() => window.__render());
  cnt = await page.textContent('#count');
  ok(cnt.includes('1'), 'checking the i box makes ABC match');

  // 6. invalid pattern surfaces an error, no crash
  await run('(', 'g', 'anything');
  const err = await page.textContent('#error');
  ok(err.trim().length > 0, `invalid pattern shows error ("${err.trim().slice(0, 30)}…")`);

  // 7. recover from error
  await run('a', 'g', 'banana');
  const recoverCount = await page.textContent('#count');
  ok(recoverCount.includes('3'), 'recovers after error (3 a\'s in banana)');

  // 8. ReDoS example button is safe & fast in the browser
  await page.click('.example-buttons button:has-text("ReDoS")');
  const t0 = Date.now();
  await page.evaluate(() => window.__render());
  const dt = Date.now() - t0;
  ok(dt < 1000, `ReDoS example renders in linear time (${dt}ms)`);
  const redosCount = await page.textContent('#count');
  ok(redosCount.includes('0'), 'ReDoS pattern correctly finds no match');

  // 9. example buttons load patterns
  await page.click('.example-buttons button:has-text("hex colors")');
  const hexPattern = await page.inputValue('#pattern');
  ok(hexPattern.includes('#'), 'hex colors example loads its pattern');

  // 10. lazy example highlights each tag separately
  await page.click('.example-buttons button:has-text("lazy tags")');
  await page.evaluate(() => window.__render());
  const tagMarks = await page.$$eval('.highlight mark', (els) => els.map((e) => e.textContent));
  ok(tagMarks.length >= 4, `lazy <.+?> splits into ${tagMarks.length} tags (expected >=4)`);

  // 11. no uncaught page errors throughout
  ok(errors.length === 0, `no uncaught page errors (${errors.length})` + (errors.length ? ': ' + errors[0] : ''));

  await browser.close();

  console.log(`\nregex-engine e2e: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('e2e error:', e);
  process.exit(1);
});
