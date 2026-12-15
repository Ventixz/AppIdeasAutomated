/*
 * e2e.js — end-to-end check of the browser playground with a real browser
 * (Playwright). Loads index.html over file://, drives the live-render flow, and
 * asserts both the rendered-source panel and the sandboxed preview iframe.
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
  console.error('Install with: npm i -D playwright && npx playwright install chromium');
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

  // --- Boot: the user-list example renders on load ---------------------
  await page.waitForFunction(() => {
    const o = document.getElementById('output');
    return o && o.textContent.includes('Ada Lovelace');
  }, { timeout: 5000 });
  let out = await page.textContent('#output');
  ok(out.includes('<h1>PROJECT TEAM</h1>'), 'boot: title filter (upper) applied in output');
  ok(out.includes('1. Ada Lovelace <b>(admin)</b>'), 'boot: loop index + admin conditional');
  ok(out.includes('2. Grace Hopper') && !out.includes('Grace Hopper <b>'), 'boot: non-admin has no admin tag');

  const status = await page.textContent('#status');
  ok(/rendered ✓/.test(status), 'boot: status reports a successful render');

  // --- Preview iframe reflects the rendered HTML -----------------------
  const previewText = await page.frameLocator('#preview').locator('body').textContent();
  ok(previewText.includes('Ada Lovelace'), 'preview iframe shows rendered content');

  // --- Live edit: change template, expect live re-render ---------------
  await page.fill('#tpl', 'Hello {{ who | upper }}! {{ 2 + 40 }}');
  await page.fill('#data', '{"who":"world"}');
  await page.waitForFunction(() => document.getElementById('output').textContent.includes('Hello WORLD'), { timeout: 5000 });
  out = await page.textContent('#output');
  ok(out.trim() === 'Hello WORLD! 42', 'live edit: filter + arithmetic re-rendered');

  // --- Autoescaping toggle --------------------------------------------
  await page.fill('#tpl', '{{ s }}');
  await page.fill('#data', '{"s":"<script>x</' + 'script>"}');
  await page.waitForFunction(() => document.getElementById('output').textContent.includes('&lt;script&gt;'), { timeout: 5000 });
  out = await page.textContent('#output');
  ok(out.includes('&lt;script&gt;'), 'autoescape on: angle brackets escaped');

  await page.uncheck('#autoescape');
  await page.waitForFunction(() => document.getElementById('output').textContent.includes('<script>x'), { timeout: 5000 });
  out = await page.textContent('#output');
  ok(out.includes('<script>x'), 'autoescape off: raw HTML emitted');
  await page.check('#autoescape');

  // --- Invalid JSON surfaces an error ----------------------------------
  await page.fill('#data', '{ not valid json ');
  await page.waitForFunction(() => /Invalid JSON/.test(document.getElementById('status').textContent), { timeout: 5000 });
  const errStatus = await page.textContent('#status');
  ok(/Invalid JSON/.test(errStatus), 'invalid JSON data reported in status');

  // --- Template error surfaces -----------------------------------------
  await page.fill('#data', '{}');
  await page.fill('#tpl', '{% if x %}no end');
  await page.waitForFunction(() => document.getElementById('output').classList.contains('error'), { timeout: 5000 });
  const errOut = await page.textContent('#output');
  ok(/endif/.test(errOut), 'template error (missing endif) shown in output');

  // --- Example buttons -------------------------------------------------
  await page.click('.examples button[data-ex="escape"]');
  await page.waitForFunction(() => document.getElementById('output').textContent.includes('Raw:'), { timeout: 5000 });
  out = await page.textContent('#output');
  ok(out.includes('&lt;img') && out.includes('<img src=x'), 'escape example: escaped line and raw line both present');

  ok(errors.length === 0, 'no uncaught page errors (' + errors.join('; ') + ')');

  await browser.close();

  console.log(`\n${'='.repeat(60)}`);
  if (failed === 0) { console.log(`✓ E2E PASSED — ${passed} checks`); process.exit(0); }
  else { console.log(`✗ ${failed} E2E FAILED, ${passed} passed`); process.exit(1); }
}

run().catch((e) => { console.error(e); process.exit(1); });
