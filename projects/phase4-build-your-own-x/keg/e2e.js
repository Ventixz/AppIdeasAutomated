'use strict';
/*
 * e2e.js — end-to-end check: drive the Keg playground in a REAL browser
 * (Playwright/Chromium) and assert the store behaves correctly through the DOM
 * — the live CRC integrity oracle, put/get/last-write-wins, deletes +
 * tombstones, the keydir and log rendering, crash recovery and compaction.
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

  // 1. The CRC integrity oracle is green — the from-scratch CRC matches the world.
  const crcOK = await page.evaluate(() => window.__crcAnchorsOK());
  ok(crcOK === true, 'all published CRC-32 vectors match the from-scratch CRC');
  const badgeClass = await page.getAttribute('#crc-badge', 'class');
  ok(/\bok\b/.test(badgeClass), 'the CRC badge renders as OK');
  const crcRows = await page.$$eval('#crc-table tbody tr', (rs) => rs.length);
  ok(crcRows === 4, `four CRC vectors are shown (${crcRows})`);
  const check = await page.evaluate(() => window.__crc('123456789'));
  ok(check === 0xcbf43926, `the standard CRC check value is correct in-browser (0x${check.toString(16)})`);

  // 2. The page seeds with a store (an overwrite leaves visible garbage).
  const seeded = await page.evaluate(() => window.__keys());
  ok(JSON.stringify(seeded) === JSON.stringify(['author', 'lang', 'year']), `seeded keys are author/lang/year (${seeded.join(',')})`);
  const seededStats = await page.evaluate(() => window.__stats());
  ok(seededStats.records > seededStats.liveKeys, 'the log holds more records than live keys (the overwrite is garbage)');
  ok(seededStats.deadBytes > 0, 'the seeded overwrite is counted as dead bytes');

  // 3. put / get round-trip through the DOM.
  const got = await page.evaluate(() => window.__put('city', 'Dublin'));
  ok(got === 'Dublin', 'put then get returns the value');
  const keydirRows = await page.$$eval('#keydir tbody tr', (rs) => rs.length);
  ok(keydirRows === 4, `the keydir table now shows four keys (${keydirRows})`);

  // 4. Last write wins; an overwrite adds a dead record, not a live key.
  const before = await page.evaluate(() => window.__stats());
  const ov = await page.evaluate(() => window.__put('city', 'Cork'));
  ok(ov === 'Cork', 'overwrite returns the new value (last write wins)');
  const after = await page.evaluate(() => window.__stats());
  ok(after.liveKeys === before.liveKeys, 'overwrite does not add a live key');
  ok(after.records === before.records + 1 && after.logBytes > before.logBytes, 'overwrite appends one more record (log grows)');

  // 5. A live record is rendered; an overwritten one is marked dead.
  const recClasses = await page.$$eval('#log-view .rec', (els) => els.map((e) => e.className));
  ok(recClasses.some((c) => c.includes('live')) && recClasses.some((c) => c.includes('dead')), 'the log view shows both live and dead records');

  // 6. Delete appends a tombstone and removes the key.
  const delOK = await page.evaluate(() => window.__del('lang'));
  ok(delOK === true, 'delete of a present key returns true');
  const afterDel = await page.evaluate(() => window.__keys());
  ok(!afterDel.includes('lang'), 'the deleted key leaves the keydir');
  const hasTomb = await page.$$eval('#log-view .rec', (els) => els.some((e) => e.className.includes('tomb')));
  ok(hasTomb, 'a tombstone record is rendered for the delete');

  // 7. Crash & recover: rebuild purely from the raw bytes, identical live state.
  const liveBefore = await page.evaluate(() => window.__keys());
  const readsBefore = await page.evaluate((ks) => ks.map((k) => window.__get(k)), liveBefore);
  const recovered = await page.evaluate(() => window.__recover());
  ok(JSON.stringify(recovered) === JSON.stringify(liveBefore), 'recover() rebuilds the exact same live key set from the log bytes');
  const readsAfter = await page.evaluate((ks) => ks.map((k) => window.__get(k)), recovered);
  ok(JSON.stringify(readsAfter) === JSON.stringify(readsBefore), 'every value survives recovery');

  // 8. Compaction shrinks the log, drops dead bytes, preserves every live value.
  const preCompact = await page.evaluate(() => window.__stats());
  const reads0 = await page.evaluate(() => window.__keys().map((k) => window.__get(k)));
  const reclaimed = await page.evaluate(() => window.__compact());
  const postCompact = await page.evaluate(() => window.__stats());
  ok(reclaimed > 0, `compaction reclaimed garbage (${reclaimed}B)`);
  ok(postCompact.logBytes < preCompact.logBytes, 'the compacted log is smaller');
  ok(postCompact.deadBytes === 0, 'no dead bytes remain after compaction');
  ok(postCompact.records === postCompact.liveKeys, 'one record per live key after compaction');
  const reads1 = await page.evaluate(() => window.__keys().map((k) => window.__get(k)));
  ok(JSON.stringify(reads1) === JSON.stringify(reads0), 'every live value is identical after compaction');

  // 9. A missing key reads as absent through the DOM console.
  await page.fill('#key', 'does-not-exist');
  await page.click('#get-btn');
  const out = await page.textContent('#get-out');
  ok(/no such key/i.test(out), 'getting an absent key reports it clearly');

  // 10. No uncaught page errors throughout.
  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\nkeg e2e: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('e2e crashed:', e); process.exit(1); });
