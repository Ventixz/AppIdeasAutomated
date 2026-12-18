'use strict';
/*
 * e2e.js — end-to-end check: drive the browser playground with a REAL browser
 * (Playwright/Chromium) and assert the JSON engine behaves correctly in the DOM.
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

  async function setInput(text) {
    await page.fill('#input', text);
    await page.evaluate(() => window.__render('format'));
  }

  // 1. default input renders as valid, formatted JSON
  let status = await page.textContent('#status');
  ok(status.includes('valid JSON'), `default input is valid (status: "${status.trim()}")`);
  let output = await page.textContent('#output');
  ok(output.includes('"name"') && output.includes('\n'), 'default output is pretty-printed');

  // 2. unicode escapes are decoded in the output
  ok(output.includes('café') && output.includes('☃'), 'unicode escapes decoded in output');

  // 3. Minify collapses whitespace
  await page.click('#btn-minify');
  output = await page.textContent('#output');
  ok(!output.includes('\n'), 'minify removes newlines');
  ok(output.startsWith('{"name"'), 'minified output is compact');

  // 4. Format re-expands
  await page.click('#btn-format');
  output = await page.textContent('#output');
  ok(output.includes('\n  "name"'), 'format re-indents with 2 spaces');

  // 5. sort keys reorders
  await setInput('{"c":3,"a":1,"b":2}');
  await page.check('#sort');
  output = await page.textContent('#output');
  const aPos = output.indexOf('"a"'), bPos = output.indexOf('"b"'), cPos = output.indexOf('"c"');
  ok(aPos < bPos && bPos < cPos, 'sort keys orders a < b < c');
  await page.uncheck('#sort');

  // 6. indent select changes indentation
  await setInput('{"x":1}');
  await page.selectOption('#indent', '4');
  await page.evaluate(() => window.__render('format'));
  output = await page.textContent('#output');
  ok(output.includes('\n    "x"'), 'indent=4 produces four-space indent');
  await page.selectOption('#indent', '2');

  // 7. invalid JSON shows a precise error with line/column
  await setInput('{\n  "a": 1,\n  "b": ,\n}');
  const errText = await page.textContent('#error');
  ok(errText.includes('line') && errText.includes('column'), `error reports line & column ("${errText.trim().slice(0, 40)}")`);
  const outClass = await page.getAttribute('#output', 'class');
  ok(outClass.includes('is-error'), 'output pane flagged as error');

  // 8. recovers after fixing the JSON
  await setInput('{"ok":true}');
  status = await page.textContent('#status');
  ok(status.includes('valid JSON'), 'recovers to valid after fix');

  // 9. JSON Pointer resolves into the document
  await setInput('{"users":[{"name":"Ada"},{"name":"Grace"}]}');
  await page.fill('#pointer', '/users/1/name');
  await page.click('#btn-get');
  let ptr = await page.textContent('#pointer-result');
  ok(ptr.includes('Grace'), `pointer /users/1/name resolves to Grace (got "${ptr.trim()}")`);

  // 10. out-of-range pointer shows an error, no crash
  await page.fill('#pointer', '/users/9');
  await page.click('#btn-get');
  ptr = await page.textContent('#pointer-result');
  const ptrClass = await page.getAttribute('#pointer-result', 'class');
  ok(ptrClass.includes('is-error') && ptr.length > 0, 'out-of-range pointer shows an error');

  // 11. example buttons load their payloads
  await page.click('.example-buttons button:has-text("nested")');
  output = await page.textContent('#output');
  ok(output.includes('deep'), 'nested example loads and renders');
  ptr = await page.textContent('#pointer-result');
  ok(ptr.includes('deep'), 'nested example auto-resolves its pointer to "deep"');

  // 12. the "broken" example surfaces a parse error
  await page.click('.example-buttons button:has-text("broken")');
  const brokenErr = await page.textContent('#error');
  ok(brokenErr.length > 0, 'broken example surfaces a parse error');

  // 13. duplicate-keys example: last value wins
  await page.click('.example-buttons button:has-text("duplicate")');
  ptr = await page.textContent('#pointer-result');
  ok(ptr.trim() === '3', `duplicate keys resolve to last value 3 (got "${ptr.trim()}")`);

  // 14. no uncaught page errors throughout
  ok(errors.length === 0, `no uncaught page errors (${errors.length})` + (errors.length ? ': ' + errors[0] : ''));

  await browser.close();

  console.log(`\njson-parser e2e: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('e2e error:', e);
  process.exit(1);
});
