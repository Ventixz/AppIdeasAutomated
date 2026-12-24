'use strict';
/*
 * e2e.js — end-to-end check: drive the Lume playground in a REAL browser
 * (Playwright/Chromium) and assert the search engine behaves correctly in the
 * DOM — live typing, highlighting, options, re-indexing.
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
  await page.waitForFunction(() => window.__ready === true);

  // 1. Index built from the sample corpus.
  const stats = await page.evaluate(() => window.__stats());
  ok(stats.docs === 7, `sample corpus indexed (${stats.docs} docs)`);
  ok(stats.terms > 20 && stats.postings > stats.terms, 'index has a sensible term/posting count');

  // 2. Live typing produces ranked results in the DOM.
  await page.fill('#q', 'memory');
  await page.waitForFunction(() => window.__resultCount() > 0);
  let n = await page.evaluate(() => window.__resultCount());
  ok(n >= 3, `typing "memory" renders ${n} result cards`);
  ok((await page.evaluate(() => window.__markCount())) > 0, 'matches are highlighted with <mark>');

  // 3. The analyzed-terms chips and AST panel update.
  const astText = await page.textContent('#ast');
  ok(astText.includes('"term"'), 'parsed-query AST panel is populated');
  const chips = await page.textContent('#qterms');
  ok(chips.includes('memori') || chips.includes('memory'), 'analyzed query term chip shown (stemmed)');

  // 4. Boolean + phrase + field + prefix queries, verified via the DOM hooks.
  const idsFor = (q) => page.evaluate((qq) => window.__searchIds(qq), q);
  ok((await idsFor('rust OR go')).length === 2, 'OR query returns two docs');
  const mem = (await idsFor('memory')).length;
  const memNoPy = (await idsFor('memory AND NOT python')).length;
  ok(memNoPy >= 1 && memNoPy < mem, `AND NOT narrows results (${mem} → ${memNoPy})`);
  ok(JSON.stringify((await idsFor('"garbage collector"')).sort()).length > 0, 'phrase query runs');
  const phrase = await idsFor('"borrow checker"');
  ok(phrase.length === 1, 'phrase "borrow checker" matches exactly the Rust doc');
  ok((await idsFor('alloc*')).length >= 1, 'prefix query alloc* matches');
  ok((await idsFor('title:python')).length === 1, 'field-scoped query works in the browser');

  // 5. First result for "garbage collection" is the dedicated doc.
  await page.fill('#q', 'garbage collection');
  await page.waitForFunction(() => window.__resultCount() > 0);
  const first = await page.evaluate(() => window.__firstTitle());
  ok(/garbage collection/i.test(first), `top hit for "garbage collection" is the right doc (${first})`);

  // 6. Toggling stemming changes behaviour: "collects" only finds "collector" when stemming is on.
  await page.evaluate(() => window.__setOption('opt-stem', false));
  const noStem = await idsFor('collects');
  await page.evaluate(() => window.__setOption('opt-stem', true));
  const withStem = await idsFor('collects');
  ok(noStem.length === 0 && withStem.length >= 1, 'stemming toggle: "collects"→"collect" only matches with stemming on');

  // 7. Re-indexing a fresh corpus via the textarea.
  await page.evaluate(() => window.__setCorpus('Widgets\nThe blue widget spins fast.\n\nGadgets\nA red gadget blinks slowly.'));
  const st2 = await page.evaluate(() => window.__stats());
  ok(st2.docs === 2, 're-index picks up a new 2-doc corpus');
  ok((await idsFor('widget')).length === 1, 'search works against the re-indexed corpus');
  ok((await idsFor('rust')).length === 0, 'old corpus is gone after re-index');

  // 8. No uncaught page errors throughout.
  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\nlume e2e: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('e2e crashed:', e); process.exit(1); });
