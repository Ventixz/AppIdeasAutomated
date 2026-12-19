'use strict';
/*
 * e2e.js — end-to-end check: drive the browser playground with a REAL browser
 * (Playwright/Chromium) and assert the Mica interpreter behaves in the DOM.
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
  await page.waitForFunction(() => typeof window.__run === 'function');

  async function runProgram(src) {
    await page.fill('#code', src);
    await page.evaluate(() => window.__run());
  }
  const outputText = () => page.textContent('#output');
  const statusText = () => page.textContent('#status');
  const errorText = () => page.textContent('#error');

  // 1. default (closure) example loads and runs on page load
  let out = await outputText();
  ok(out.includes('a: 1 2 3'), `closure example auto-runs (output has "a: 1 2 3")`);
  ok(out.includes('b: 101 102'), 'closure example shows independent second counter');

  // 2. status reports success
  let status = await statusText();
  ok(status.includes('ok'), `status shows ok ("${status.trim()}")`);

  // 3. run a fresh arithmetic program and see the final-value line
  await runProgram('let x = 6; let y = 7; x * y;');
  out = await outputText();
  ok(out.includes('⇒ 42'), `final value shown ("${out.trim().slice(-12)}")`);

  // 4. print output appears line by line
  await runProgram('for (let i = 1; i <= 3; i += 1) print("line " + i);');
  out = await outputText();
  ok(out.includes('line 1') && out.includes('line 2') && out.includes('line 3'), 'loop prints each line');

  // 5. recursion works in the browser
  await runProgram('fn fact(n) { if (n <= 1) return 1; return n * fact(n-1); } fact(6);');
  out = await outputText();
  ok(out.includes('⇒ 720'), 'recursive factorial returns 720');

  // 6. closures keep private state across calls
  await runProgram('fn mk(){ let n=0; return fn(){ n+=1; return n; }; } let c=mk(); print(c()); print(c()); print(c());');
  out = await outputText();
  ok(out.includes('1') && out.includes('2') && out.includes('3'), 'closure counter prints 1,2,3');

  // 7. arrays and builtins
  await runProgram('let a=[3,1,2]; push(a,9); print(a); print(len(a));');
  out = await outputText();
  ok(out.includes('[3, 1, 2, 9]'), 'array prints with push applied');
  ok(out.includes('4'), 'len reflects pushed element');

  // 8. a runtime error surfaces in the error pane with line/column
  await runProgram('let x = 1;\nlet y = x / 0;\nprint(y);');
  let errTxt = await errorText();
  ok(errTxt.includes('division by zero') && errTxt.includes('line 2'), `runtime error reports line ("${errTxt.trim().slice(0, 40)}")`);
  status = await statusText();
  ok(status.includes('error'), 'status flips to error');
  const errShown = await page.getAttribute('#error', 'class');
  ok(errShown.includes('show'), 'error pane is visible');

  // 9. output before the error is still shown
  await runProgram('print("before");\nlet z = nope;\nprint("after");');
  out = await outputText();
  errTxt = await errorText();
  ok(out.includes('before') && !out.includes('after'), 'output before error is kept, after is not');
  ok(errTxt.includes('undefined') && errTxt.includes('^'), 'error pane shows caret for undefined var');

  // 10. recovering after fixing the program clears the error
  await runProgram('print("all good");');
  errTxt = await errorText();
  const errClass = await page.getAttribute('#error', 'class');
  ok(!errClass.includes('show'), 'error pane hidden after a clean run');
  status = await statusText();
  ok(status.includes('ok'), 'status back to ok after fix');

  // 11. the "fibonacci" example button loads and runs
  await page.click('.example-buttons button:has-text("fibonacci")');
  out = await outputText();
  ok(out.includes('fib(0) = 0') && out.includes('fib(11) = 89'), 'fibonacci example runs to fib(11)=89');

  // 12. the "fizzbuzz" example button
  await page.click('.example-buttons button:has-text("fizzbuzz")');
  out = await outputText();
  ok(out.includes('FizzBuzz') && out.includes('Fizz') && out.includes('Buzz'), 'fizzbuzz example produces Fizz/Buzz/FizzBuzz');

  // 13. the "map / filter" example button
  await page.click('.example-buttons button:has-text("map / filter")');
  out = await outputText();
  ok(out.includes('evens:') && out.includes('[2, 4, 6, 8, 10]'), 'map/filter example lists evens');
  ok(out.includes('[4, 16, 36, 64, 100]'), 'map/filter example lists squared evens');

  // 14. the deliberate-error example surfaces a syntax error
  await page.click('.example-buttons button:has-text("a syntax error")');
  errTxt = await errorText();
  ok(errTxt.length > 0 && errTxt.includes('line'), 'syntax-error example surfaces a parse error with a line');

  // 15. Clear output button empties the pane
  await runProgram('print("x");');
  await page.click('#btn-clear');
  out = await outputText();
  ok(out.trim() === '', 'clear output empties the pane');

  // 16. Ctrl+Enter runs the program
  await page.fill('#code', 'print("via keyboard");');
  await page.focus('#code');
  await page.keyboard.press('Control+Enter');
  out = await outputText();
  ok(out.includes('via keyboard'), 'Ctrl+Enter runs the program');

  // 17. string builtins round-trip
  await runProgram('print(join(["a","b","c"], "-")); print(upper("hi")); print(len("hello"));');
  out = await outputText();
  ok(out.includes('a-b-c') && out.includes('HI') && out.includes('5'), 'string builtins work in browser');

  // 18. no uncaught page errors throughout
  ok(errors.length === 0, `no uncaught page errors (${errors.length})` + (errors.length ? ': ' + errors[0] : ''));

  await browser.close();
  console.log(`\nmini-lang e2e: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('e2e error:', e);
  process.exit(1);
});
