'use strict';
/*
 * e2e.js — end-to-end check: drive the Sprig playground in a REAL browser
 * (Playwright/Chromium) and assert the interpreter behaves correctly in the DOM.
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

  async function runSrc(src) {
    await page.fill('#input', src);
    await page.evaluate(() => window.__run());
  }
  const state = () => page.evaluate(() => window.__state());

  // 1. default (counters) example runs on load
  let st = await state();
  ok(/ok/.test(st.status), `default example runs, status "${st.status}"`);
  ok(st.output.includes('c1: 1 2 3'), 'counters output shows 1 2 3');
  ok(st.output.includes('c2: 1'), 'second counter is independent');

  // 2. basic arithmetic result
  await runSrc('(+ 1 2 3 4)');
  st = await state();
  ok(st.result === '10', `(+ 1 2 3 4) = 10 (got ${st.result})`);

  // 3. a string result is shown readable (quoted)
  await runSrc('(string-append "foo" "bar")');
  st = await state();
  ok(st.result === '"foobar"', `string-append result quoted (got ${st.result})`);

  // 4. quicksort example
  await page.click('.example-buttons button:has-text("quicksort")');
  st = await state();
  ok(st.result === '(1 1 2 3 3 4 5 5 5 6 9)', `quicksort sorts (got ${st.result})`);

  // 5. fizzbuzz example produces a list of strings/numbers
  await page.click('.example-buttons button:has-text("fizzbuzz")');
  st = await state();
  ok(st.result.includes('"FizzBuzz"') && st.result.includes('"Fizz"'), 'fizzbuzz has Fizz/FizzBuzz');

  // 6. macro example (swap!) swaps the variables
  await page.click('.example-buttons button:has-text("macro")');
  st = await state();
  ok(st.output.includes('x = 2  y = 1'), `swap! macro swapped (output: "${st.output.split('\n')[0]}")`);
  ok(st.output.includes('my-and: ok'), 'my-and macro short-circuits to ok');

  // 7. quasiquote example
  await page.click('.example-buttons button:has-text("quasiquote")');
  st = await state();
  ok(st.output.includes('(hello world)'), 'quasiquote unquote');
  ok(st.output.includes('(before 1 2 3 after)'), 'quasiquote splicing');

  // 8. proper tail calls: a million-iteration loop completes with no overflow
  await page.click('.example-buttons button:has-text("tailcall")');
  st = await state();
  ok(st.result === '1000000', `tail-call loop reaches 1e6 (got ${st.result})`);
  ok(!/error/i.test(st.status), 'no stack overflow on the tail-call loop');

  // 9. higher-order example
  await page.click('.example-buttons button:has-text("higherorder")');
  st = await state();
  ok(st.output.includes('fold:   5050'), 'fold-left sums 1..100 to 5050');
  ok(st.output.includes('compose: 25'), 'compose (sqr . inc) of 4 = 25');

  // 10. the error example surfaces a precise error, no crash
  await page.click('.example-buttons button:has-text("error")');
  st = await state();
  ok(/unbound variable: g/.test(st.error), `error example names the unbound var (got "${st.error}")`);
  ok(/error/.test(st.status), 'status flips to error');

  // 11. recovers after a good program
  await runSrc('(* 6 7)');
  st = await state();
  ok(st.result === '42' && st.error === '', 'recovers to a clean result after an error');

  // 12. the REPL shares state with the editor buffer
  await runSrc('(define shared 99)');
  await page.evaluate(() => window.__repl('(* shared 2)'));
  const replText = await page.textContent('#repl-log');
  ok(replText.includes('198'), `REPL sees editor-defined var (log: "${replText.trim().slice(-30)}")`);

  // 13. REPL define then use across two entries
  await page.evaluate(() => window.__repl('(define (dbl x) (* x 2))'));
  await page.evaluate(() => window.__repl('(dbl 21)'));
  const replText2 = await page.textContent('#repl-log');
  ok(replText2.includes('42'), 'REPL state persists across entries');

  // 14. clear empties everything
  await page.click('#btn-clear');
  st = await state();
  ok(st.result === '' && st.output === '' && st.error === '', 'clear empties the panes');

  // 15. no uncaught page errors throughout
  ok(errors.length === 0, `no uncaught page errors (${errors.length})` + (errors.length ? ': ' + errors[0] : ''));

  await browser.close();

  console.log(`\nsprig e2e: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('e2e error:', e);
  process.exit(1);
});
