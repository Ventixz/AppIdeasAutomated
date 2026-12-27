'use strict';
/*
 * e2e.js — end-to-end check: drive the Cask playground in a REAL browser
 * (Playwright/Chromium) and assert the store behaves correctly through the DOM —
 * writing records, newest-write-wins reads, tombstones, dead-space accounting,
 * compaction reclaiming space, and the "crash & reopen" recovery rebuilding the
 * index from the log alone.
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
  page.on('pageerror', (e) => { console.log('  ✗ page error: ' + e.message); failed++; });

  await page.goto(fileUrl);

  const setVal = async (id, v) => { await page.fill('#' + id, v); };
  const text = (sel) => page.$eval(sel, (el) => el.textContent.trim());
  const rowCount = () => page.$$eval('#index-table tbody tr', (r) => r.length);
  const liveLogCount = () => page.$$eval('#log .rec.live', (r) => r.length);
  const deadLogCount = () => page.$$eval('#log .rec.dead', (r) => r.length);
  const tombCount = () => page.$$eval('#log .rec.tomb', (r) => r.length);

  // ── initial state (seeded: user:1=Ada, lang=rust live, user:2 deleted, lang js dead)
  ok((await text('#idx-count')).startsWith('2'), 'seeded index shows 2 live keys');
  ok((await rowCount()) === 2, 'index table has 2 rows');
  ok((await tombCount()) === 1, 'there is one tombstone in the log (deleted user:2)');
  ok((await deadLogCount()) >= 1, 'there is at least one dead record (superseded lang)');

  // ── read: newest write wins
  await setVal('get-key', 'lang');
  await page.click('#get-btn');
  ok((await text('#get-out')) === 'rust', 'get lang → "rust" (newest write wins, not "js")');

  await setVal('get-key', 'user:2');
  await page.click('#get-btn');
  ok((await text('#get-out')).includes('not found'), 'get a deleted key → not found');

  // ── put a new key appends a record and grows the index
  await setVal('key', 'city'); await setVal('val', 'Oslo');
  await page.click('#put-btn');
  ok((await rowCount()) === 3, 'putting a new key adds an index row');
  await setVal('get-key', 'city'); await page.click('#get-btn');
  ok((await text('#get-out')) === 'Oslo', 'the new key reads back its value');
  ok((await text('#write-msg')).includes('appended'), 'the write message reports an append');

  // ── overwrite marks the old record dead but keeps one live
  const deadBefore = await deadLogCount();
  await setVal('key', 'city'); await setVal('val', 'Bergen');
  await page.click('#put-btn');
  ok((await rowCount()) === 3, 'overwriting does not add an index row');
  await setVal('get-key', 'city'); await page.click('#get-btn');
  ok((await text('#get-out')) === 'Bergen', 'overwrite returns the newest value');
  ok((await deadLogCount()) === deadBefore + 1, 'the superseded record is now counted dead');

  // ── delete writes a tombstone and drops the key from the index
  const tombBefore = await tombCount();
  await setVal('key', 'city');
  await page.click('#del-btn');
  ok((await rowCount()) === 2, 'deleting drops the key from the index');
  ok((await tombCount()) === tombBefore + 1, 'a tombstone record was appended');
  ok((await text('#write-msg')).includes('tombstone'), 'the delete message mentions a tombstone');

  // ── dead space exists, then compaction reclaims it
  const statPill = await text('#stat-pill');
  ok(/\d+B$/.test(statPill), 'the storage pill reports a byte total');
  const deadWidthBefore = await page.$eval('#dead-bar', (el) => parseFloat(el.style.width) || 0);
  ok(deadWidthBefore > 0, 'the dead-space bar is non-zero before compaction');

  await page.click('#compact-btn');
  ok((await text('#stats-msg')).includes('reclaimed'), 'compaction reports reclaimed bytes');
  const deadWidthAfter = await page.$eval('#dead-bar', (el) => parseFloat(el.style.width) || 0);
  ok(deadWidthAfter === 0, 'the dead-space bar is empty after compaction');
  ok((await deadLogCount()) === 0, 'no dead records remain in the log after compaction');
  ok((await tombCount()) === 0, 'no tombstones remain after compaction');
  ok((await liveLogCount()) === (await rowCount()), 'every log record is live and matches the index');

  // ── values still correct after compaction
  const keysNow = await rowCount();
  await setVal('get-key', 'lang'); await page.click('#get-btn');
  ok((await text('#get-out')) === 'rust', 'lang still reads "rust" after compaction');

  // ── crash & reopen rebuilds the index from the log alone
  await page.click('#recover-btn');
  ok((await text('#stats-msg')).includes('recovered'), 'recovery reports success');
  ok((await rowCount()) === keysNow, 'the key count is unchanged after crash & reopen');
  await setVal('get-key', 'user:1'); await page.click('#get-btn');
  ok((await text('#get-out')) === 'Ada', 'a value survives crash & reopen (index rebuilt from the log)');

  // ── random writes produce dead space again (store keeps working)
  await page.click('#rand-btn');
  ok((await page.$$eval('#log .rec', (r) => r.length)) >= keysNow, 'random writes append more records');

  await browser.close();
  console.log(`\ncask e2e: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
