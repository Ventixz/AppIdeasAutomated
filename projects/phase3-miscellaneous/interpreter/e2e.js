'use strict';

/*
 * e2e.js — Playwright end-to-end check that the real browser playground is
 * driven by the from-scratch interpreter correctly: the editor runs a program,
 * output and final globals render, the examples load and run, the AST/token
 * inspectors populate, and a deliberately broken program surfaces a typed
 * error rather than crashing. We assert against the DOM and against
 * window.__interp (the last run's structured result).
 *
 *   node e2e.js
 *
 * Needs Playwright + a Chromium (preinstalled in this environment).
 */

const path = require('path');

async function run() {
  let chromium;
  try {
    ({ chromium } = require('playwright'));
  } catch (_) {
    console.error('Playwright not available — skipping e2e. (npm i -D playwright)');
    process.exit(0);
  }

  const url = 'file://' + path.join(__dirname, 'index.html');
  const browser = await chromium.launch();
  const page = await browser.newPage();

  const results = [];
  const check = (cond, msg) => results.push({ ok: !!cond, msg });

  try {
    await page.goto(url);
    await page.waitForFunction(() => window.Interp && window.__interp && document.querySelector('#output'));

    const last = () => page.evaluate(() => window.__interp);

    // 1) Fresh page auto-ran the factorial example.
    let s = await last();
    check(s && s.ok === true, 'initial run succeeded');
    let out = (await page.textContent('#output')).trim();
    check(out.includes('10! = 3628800'), 'factorial output present on load');
    check(s.result.outputLines.length === 10, 'ten output lines for factorial 1..10');

    // 2) Status shows ok.
    check((await page.textContent('#status')).includes('ok'), 'status reads ok');

    // 3) Run a custom program through the editor; globals and output update.
    await page.fill('#source', [
      'PROGRAM e2e;',
      'VAR a, b, s: INTEGER;',
      'BEGIN',
      '  a := 6; b := 7;',
      '  s := a * b;',
      "  writeln('product = ', s)",
      'END.',
    ].join('\n'));
    await page.click('#run');
    out = (await page.textContent('#output')).trim();
    check(out === 'product = 42', 'custom program output is "product = 42"');
    s = await last();
    check(s.ok && s.result.globals.s === '42', 'globals.s === "42" in structured result');

    // 4) Globals tab lists the final memory.
    await page.click('.tabs button[data-tab="globals"]');
    const globalsText = await page.textContent('#globals');
    check(/a = 6/.test(globalsText) && /b = 7/.test(globalsText) && /s = 42/.test(globalsText), 'globals tab shows a, b, s');

    // 5) AST tab populates with recognizable structure.
    await page.click('.tabs button[data-tab="ast"]');
    const astText = await page.textContent('#ast');
    check(astText.includes('Program e2e'), 'AST shows Program node');
    check(astText.includes('BinOp *'), 'AST shows the multiplication BinOp');

    // 6) Tokens tab populates.
    await page.click('.tabs button[data-tab="tokens"]');
    const tokText = await page.textContent('#tokens');
    check(tokText.includes('PROGRAM') && tokText.includes('ASSIGN') && tokText.includes('MUL'), 'tokens tab lists token types');

    // 7) Ctrl+Enter in the editor runs.
    await page.click('.tabs button[data-tab="output"]');
    await page.fill('#source', "PROGRAM k; BEGIN writeln('via keyboard') END.");
    await page.focus('#source');
    await page.keyboard.press('Control+Enter');
    out = (await page.textContent('#output')).trim();
    check(out === 'via keyboard', 'Ctrl+Enter ran the program');

    // 8) A broken program surfaces a typed error, not a crash.
    await page.fill('#source', 'PROGRAM bad; BEGIN undeclared := 1 END.');
    await page.click('#run');
    s = await last();
    check(s.ok === false, 'broken program reports ok:false');
    check(s.error && s.error.kind === 'Semantic', 'undeclared variable is a Semantic error');
    check((await page.getAttribute('#output', 'class') || '').includes('error'), 'output panel marked as error');
    out = await page.textContent('#output');
    check(/Semantic/.test(out) && /undeclared/i.test(out), 'error text names the problem');

    // 9) Runtime error (division by zero) is caught too.
    await page.fill('#source', 'PROGRAM dz; VAR x: INTEGER; BEGIN x := 1 DIV 0 END.');
    await page.click('#run');
    s = await last();
    check(s.ok === false && s.error.kind === 'Runtime', 'division by zero is a Runtime error');

    // 10) Loading an example via the selector runs it.
    await page.selectOption('#examples', 'FizzBuzz');
    out = (await page.textContent('#output')).trim();
    check(out.split('\n').includes('FizzBuzz'), 'FizzBuzz example loaded and ran');
    check(out.split('\n')[2] === 'Fizz', 'third FizzBuzz line is Fizz');
    s = await last();
    check(s.ok === true, 'example run reports ok');

    // 11) A recursive example (primes) produces the expected set.
    await page.selectOption('#examples', 'Primes (boolean function)');
    out = (await page.textContent('#output')).trim();
    check(out === '2 3 5 7 11 13 17 19 23 29 31 37 41 43 47', 'primes below 50 correct');
  } catch (err) {
    check(false, 'threw: ' + err.message);
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  results.forEach((r) => console.log((r.ok ? '  ✓ ' : '  ✗ ') + r.msg));
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed.');
  if (failed.length) {
    console.error('E2E FAILED');
    process.exit(1);
  }
  console.log('E2E OK');
}

run();
