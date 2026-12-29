'use strict';
/*
 * e2e.js — end-to-end check: drive the Husk playground in a REAL browser
 * (Playwright/Chromium) and assert the shell behaves correctly through the DOM
 * — the POSIX behaviour oracle, the live token/AST inspectors, pipelines,
 * redirection reshaping the filesystem tree, control operators, cd/pwd and the
 * command history.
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

  // 1. The POSIX behaviour oracle is green — Husk behaves like a real shell.
  const oracleOK = await page.evaluate(() => window.__oracleOK());
  ok(oracleOK === true, 'all POSIX behaviour cases pass');
  const badgeClass = await page.getAttribute('#oracle-badge', 'class');
  ok(/\bok\b/.test(badgeClass), 'the oracle badge renders as OK');

  // 2. Typing a line lights up the lexer and parser inspectors live.
  await page.fill('#cmd', 'echo "a b" | rev');
  await page.waitForTimeout(30);
  const tokText = await page.textContent('#tokens');
  ok(/echo/.test(tokText) && /a b/.test(tokText), 'the token view shows the words');
  const astText = await page.textContent('#ast');
  ok(/pipeline|cmd\[0\]/.test(astText), 'the AST view shows a pipeline');

  // 3. A pipeline runs and prints the right thing in the terminal.
  await page.fill('#cmd', 'echo hello | rev');
  await page.click('#run-btn');
  await page.waitForTimeout(30);
  let term = await page.evaluate(() => window.__termText());
  ok(/olleh/.test(term), 'echo hello | rev prints "olleh" in the terminal');

  // 4. Redirection reshapes the in-memory filesystem (shown in the tree).
  await page.evaluate(() => window.__run('echo saved > out.txt'));
  const state1 = await page.evaluate(() => window.__state());
  ok(state1.files.some((f) => /\/out\.txt$/.test(f)), 'redirection created out.txt in the VFS');
  await page.evaluate(() => window.__run('cat out.txt'));
  term = await page.evaluate(() => window.__termText());
  ok(/saved/.test(term), 'cat reads the redirected file back');

  // 5. cd changes the prompt / cwd.
  await page.evaluate(() => window.__run('mkdir -p a/b; cd a/b'));
  const state2 = await page.evaluate(() => window.__state());
  ok(state2.cwd === '/home/user/a/b', 'cd descended into a/b');
  const promptText = await page.textContent('#prompt');
  ok(/a\/b/.test(promptText), 'the prompt reflects the new cwd');

  // 6. Control operators short-circuit on exit status.
  const r1 = await page.evaluate(() => window.__exec('false || echo rescued'));
  ok(r1.stdout === 'rescued\n', '|| runs the RHS after a failure');
  const r2 = await page.evaluate(() => window.__exec('true && echo ok'));
  ok(r2.stdout === 'ok\n', '&& runs the RHS after a success');

  // 7. Variables render in the environment panel.
  await page.evaluate(() => window.__run('colour=green'));
  const varsText = await page.textContent('#vars');
  ok(/colour/.test(varsText) && /green/.test(varsText), 'a new variable appears in the env panel');

  // 8. The seeded demo pipeline (sort | uniq -c) works end to end.
  const r3 = await page.evaluate(() => window.__exec('cat /home/user/fruits.txt | sort | uniq'));
  ok(r3.stdout === 'apple\nbanana\ncherry\ndate\n', 'sort | uniq over the seeded file');

  // 9. An unknown command reports command-not-found and exits 127.
  const r4 = await page.evaluate(() => window.__exec('definitely-not-a-command'));
  ok(r4.status === 127 && /not found/.test(r4.stderr), 'unknown command → 127 + message');

  // 10. Reset clears the terminal and restores the seeded session.
  await page.click('#reset-btn');
  await page.waitForTimeout(20);
  term = await page.evaluate(() => window.__termText());
  ok(!/olleh/.test(term), 'reset clears prior output');

  // 11. No uncaught page errors throughout.
  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\nhusk e2e: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('e2e crashed:', e); process.exit(1); });
