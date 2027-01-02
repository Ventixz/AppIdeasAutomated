'use strict';
/*
 * e2e.js — end-to-end check: drive the Cog playground in a REAL browser
 * (Playwright/Chromium) and assert the VM behaves correctly through the DOM —
 * the in-browser program oracle, assembling & running from the editor, and the
 * single-step debugger moving the operand stack instruction by instruction.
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

  // 1. The program oracle runs in-browser and is green.
  const oracle = await page.evaluate(() => window.__oracle);
  ok(oracle.all === true, 'oracle: every bundled program computes its verified result');
  for (const name of ['arith', 'sum', 'fact', 'fib', 'gcd']) {
    const p = oracle.programs[name];
    ok(p && p.ok === true, `oracle: ${name} = ${p ? p.got : '?'} (expected ${p ? p.expect : '?'})`);
  }
  const badgeClass = await page.getAttribute('#oracle-badge', 'class');
  ok(/\bok\b/.test(badgeClass), 'the oracle badge renders as OK');

  // 2. Load the factorial example and run it → output 3628800.
  await page.click('[data-ex="fact"]');
  await page.click('#run-btn');
  await page.waitForTimeout(40);
  let out = await page.textContent('#output');
  ok(/3628800/.test(out), 'running the factorial example prints 3628800');
  let disStatus = await page.textContent('#dis-status');
  ok(/3628800/.test(disStatus), 'the result line shows 3628800');

  // 3. Edit the assembly by hand and run it.
  await page.fill('#asm', 'PUSH 8\nPUSH 9\nMUL\nPRINT\nHALT');
  await page.waitForTimeout(20);
  const asmStatusClass = await page.getAttribute('#asm-status', 'class');
  ok(/\bok\b/.test(asmStatusClass), 'hand-typed assembly reports OK (assembled)');
  await page.click('#run-btn');
  await page.waitForTimeout(20);
  out = await page.textContent('#output');
  ok(/72/.test(out), 'the hand-typed program prints 8×9 = 72');

  // 4. The single-step debugger moves the stack one instruction at a time.
  await page.fill('#asm', 'PUSH 2\nPUSH 3\nADD\nHALT');
  await page.waitForTimeout(20);
  await page.click('#reset-btn');
  await page.click('#step-btn'); // PUSH 2
  let st = await page.evaluate(() => window.__state());
  ok(JSON.stringify(st.stack) === '[2]', 'after one step the stack is [2]');
  await page.click('#step-btn'); // PUSH 3
  st = await page.evaluate(() => window.__state());
  ok(JSON.stringify(st.stack) === '[2,3]', 'after two steps the stack is [2,3]');
  await page.click('#step-btn'); // ADD
  st = await page.evaluate(() => window.__state());
  ok(JSON.stringify(st.stack) === '[5]', 'after ADD the stack is [5]');
  const curText = await page.textContent('#dis .cur');
  ok(/HALT/.test(curText), 'the next-instruction highlight now points at HALT');

  // 5. A bad program surfaces an assembler error in the UI.
  await page.fill('#asm', 'PUSH\nHALT');
  await page.waitForTimeout(20);
  const errClass = await page.getAttribute('#asm-status', 'class');
  const errText = await page.textContent('#asm-status');
  ok(/\berr\b/.test(errClass) && /operand/.test(errText), 'a malformed instruction shows an assembler error');

  // 6. The VM core is reachable and correct through the page, too.
  const gcd = await page.evaluate(() => window.__runSource('PUSH 48\nSTORE 0\nPUSH 36\nSTORE 1\ng:\nLOAD 1\nJZ d\nLOAD 0\nLOAD 1\nMOD\nLOAD 1\nSTORE 0\nSTORE 1\nJMP g\nd:\nLOAD 0\nPRINT\nHALT').output[0]);
  ok(gcd === 12, 'a gcd program assembled & run via the page returns 12');

  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\n${failed === 0 ? '✓ all' : '✗'} ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
