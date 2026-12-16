/*
 * e2e.js — end-to-end check of the browser playground with a real browser
 * (Playwright). Loads index.html over file://, drives the live matcher, the
 * preset buttons, the compiled-program view and the ReDoS race, and asserts the
 * engine's output and the green ✓ oracle line.
 *
 *   node e2e.js
 *
 * Needs Playwright's chromium. In this environment the pre-installed browser is
 * found automatically; elsewhere `npx playwright install chromium` provides it.
 */
'use strict';

const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) {
  console.error('Playwright not available — skipping browser e2e.');
  process.exit(0);
}

const fileUrl = (p) => 'file://' + path.resolve(__dirname, p);
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.error('  ✗ ' + msg); } };

async function run() {
  const launchOpts = { args: ['--no-sandbox'] };
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) launchOpts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  let browser;
  try { browser = await chromium.launch(launchOpts); }
  catch (e) {
    try { browser = await chromium.launch({ ...launchOpts, executablePath: '/opt/pw-browsers/chromium' }); }
    catch (e2) { console.error('Could not launch chromium:', e.message); process.exit(0); }
  }

  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(fileUrl('index.html'));

  // 1) Initial state: the default date pattern matches twice, verified green.
  await page.waitForSelector('#highlight .m0');
  let matchCount = await page.locator('#highlight .m0').count();
  ok(matchCount === 2, `default date pattern highlights 2 matches (got ${matchCount})`);
  let verified = await page.locator('#verified').textContent();
  ok(/✓ verified/.test(verified), 'green ✓ line agrees with native RegExp on load');
  ok(/agrees with native RegExp \(2 match/.test(verified), 'oracle reports 2 matches');

  // 2) Capture groups shown.
  const chips = await page.locator('#groups .group-chip').count();
  ok(chips === 3, `three capture-group chips shown (got ${chips})`);

  // 3) Compiled NFA program is rendered with instructions.
  const progText = await page.locator('#program').textContent();
  ok(/match/.test(progText) && /save/.test(progText), 'compiled NFA program lists save + match ops');

  // 4) Type a new pattern + subject and confirm it re-matches live, verified.
  await page.fill('#pattern', '(\\w+)@(\\w+)');
  await page.fill('#subject', 'ping me@host and you@there');
  await page.waitForTimeout(50);
  matchCount = await page.locator('#highlight .m0').count();
  ok(matchCount === 2, `email pattern highlights 2 matches (got ${matchCount})`);
  verified = await page.locator('#verified').textContent();
  ok(/✓ verified/.test(verified), 'green ✓ line still agrees after editing');

  // 5) An invalid pattern surfaces an error and clears the match.
  await page.fill('#pattern', '(unterminated');
  await page.waitForTimeout(50);
  const err = await page.locator('#error').textContent();
  ok(/error/i.test(err), 'invalid pattern shows an error message');

  // 6) A preset button loads a working example (backreference).
  await page.locator('#presets button', { hasText: 'backreference' }).click();
  await page.waitForTimeout(50);
  const bval = await page.inputValue('#pattern');
  ok(bval.includes('\\1'), 'backreference preset loaded');
  verified = await page.locator('#verified').textContent();
  ok(/✓ verified/.test(verified), 'backreference result agrees with native RegExp');

  // 7) The ReDoS race: at n=28, the backtracker must blow its budget while the
  //    Pike VM answers; the UI must show the catastrophic verdict.
  await page.locator('#presets button', { hasText: 'ReDoS' }).click();
  await page.waitForTimeout(30);
  await page.fill('#n-range', '28');
  await page.locator('#race-btn').click();
  await page.waitForSelector('.race-card', { timeout: 15000 });
  await page.waitForFunction(() => /catastrophic|steps/.test(document.querySelector('#race-out').textContent), null, { timeout: 15000 });
  const raceText = await page.locator('#race-out').textContent();
  ok(/linear, guaranteed/.test(raceText), 'race shows the Pike VM as linear');
  ok(/catastrophic/.test(raceText), 'race shows the backtracker as catastrophic at n=28');

  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\n${'='.repeat(50)}`);
  if (failed === 0) { console.log(`✓ e2e PASSED — ${passed} checks`); process.exit(0); }
  else { console.log(`✗ e2e: ${failed} failed, ${passed} passed`); process.exit(1); }
}

run().catch((e) => { console.error(e); process.exit(1); });
