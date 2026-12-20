'use strict';
/*
 * e2e.js — end-to-end check: drive the browser playground with a REAL browser
 * (Playwright/Chromium) and assert the msh shell behaves in the DOM.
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
  if (cond) { passed++; console.log('  \u2713 ' + msg); }
  else { failed++; console.log('  \u2717 ' + msg); }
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

  const run = (line) => page.evaluate((l) => window.__run(l), line);

  // Core behaviours through the browser-loaded msh core.
  let r = await run('echo hello world');
  ok(r.stdout === 'hello world\n', 'browser: echo');

  r = await run('echo hi | rev');
  ok(r.stdout === 'ih\n', 'browser: pipe into rev');

  r = await run('cat data/fruits.txt | sort | uniq -c | sort -rn | head -1');
  ok(r.stdout.trim() === '3 apple', 'browser: word-frequency pipeline');

  r = await run('echo "from $(echo msh)"');
  ok(r.stdout === 'from msh\n', 'browser: command substitution');

  r = await run('X=7; echo $X');
  ok(r.stdout === '7\n', 'browser: variable assignment');

  r = await run('[ 5 -gt 3 ] && echo big || echo small');
  ok(r.stdout === 'big\n', 'browser: test + conditional');

  r = await run('echo *.txt');
  ok(r.stdout.trim() === 'readme.txt', 'browser: globbing in cwd');

  r = await run('mkdir -p a/b && echo z > a/b/f && cat a/b/f');
  ok(r.stdout === 'z\n', 'browser: mkdir + redirect + cat');

  r = await run('cd data');
  const r2 = await run('pwd');
  ok(r2.stdout === '/home/user/data\n', 'browser: cd changes cwd across calls');

  r = await run('nosuchcommand');
  ok(r.code === 127 && r.stderr.includes('not found'), 'browser: command not found exit 127');

  // Now exercise the actual DOM input path (not just window.__run).
  await page.evaluate(() => window.__reset());
  const input = await page.$('#cmdline');
  await input.click();
  await input.type('echo typed-into-the-terminal');
  await page.keyboard.press('Enter');
  await input.type('seq 1 3');
  await page.keyboard.press('Enter');
  const outText = await page.$eval('#output', (el) => el.textContent);
  ok(outText.includes('typed-into-the-terminal'), 'browser: DOM input echoes command output');
  ok(outText.includes('1\n2\n3') || /1\s*2\s*3/.test(outText), 'browser: DOM input seq output rendered');

  // Prompt reflects cwd after a cd typed into the DOM.
  await input.type('cd notes');
  await page.keyboard.press('Enter');
  const promptText = await page.$eval('#prompt', (el) => el.textContent);
  ok(promptText.includes('/home/user/notes'), 'browser: prompt updates with cwd');

  // Example button runs a command.
  await page.evaluate(() => window.__reset());
  const buttons = await page.$$('.examples button');
  ok(buttons.length >= 5, 'browser: example buttons rendered');
  await buttons[0].click();
  const afterBtn = await page.$eval('#output', (el) => el.textContent);
  ok(afterBtn.includes('readme.txt') || afterBtn.includes('data'), 'browser: example button executes (ls)');

  // Reset button clears output.
  await page.$eval('#reset', (el) => el.click());
  const afterReset = await page.$eval('#output', (el) => el.textContent);
  ok(afterReset.includes('filesystem reset'), 'browser: reset button works');

  ok(errors.length === 0, 'browser: no uncaught page errors (' + errors.join('; ') + ')');

  await browser.close();
  console.log('');
  console.log('shell (msh) e2e: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
