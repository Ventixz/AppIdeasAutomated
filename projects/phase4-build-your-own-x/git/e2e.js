'use strict';
/*
 * e2e.js — end-to-end check: drive the Twig playground in a REAL browser
 * (Playwright/Chromium) and assert the VCS behaves correctly in the DOM.
 *
 * Skips cleanly (exit 0) if Playwright isn't installed.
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

  const run = (line) => page.evaluate((l) => window.__run(l), line);
  const write = (n, b) => page.evaluate(([n2, b2]) => window.__writeFile(n2, b2), [n, b]);
  const reset = () => page.evaluate(() => window.__reset());
  const state = () => page.evaluate(() => window.__state());
  const resolve = (id) => page.evaluate((i) => window.__state().resolve(i), id);
  const blobId = (n) => page.evaluate((nm) => window.__state().blobId(nm), n);

  // 1. page loads without errors; seeded working tree present
  let s = await state();
  ok(s.files.includes('src/app.js') && s.files.includes('README.md'), 'playground seeds a working tree');
  ok(!s.initialized, 'repo not initialised until `init`');

  // 2. init
  await run('init');
  s = await state();
  ok(s.initialized, 'init creates a repo');
  ok(s.branch === 'main', 'default branch is main');
  ok(s.head === null, 'HEAD is unborn before the first commit');

  // 3. blob id is byte-identical to real git for a known string
  await write('hello.txt', 'hello\n');
  ok((await blobId('hello.txt')) === 'ce013625030ba8dba906f756967f9e9ca394464a', 'blob id matches real git in-browser');

  // 4. add + status
  await run('add .');
  s = await state();
  ok(s.objects >= 3, 'adding writes blob objects to the store');
  ok(s.status.staged.added.includes('src/app.js'), 'status shows src/app.js staged');
  ok(s.status.untracked.length === 0, 'nothing untracked after add .');

  // 5. commit → HEAD advances, history grows
  await run('commit -m "first commit"');
  s = await state();
  ok(s.head && /^[0-9a-f]{40}$/.test(s.head), 'commit produces a 40-hex HEAD');
  ok(s.log.length === 1 && s.log[0].message === 'first commit', 'log has the first commit');
  const c1 = s.head;

  // 6. edit a file → diff + unstaged modified
  await write('src/app.js', 'console.log("hello from Twig v2");\n');
  s = await state();
  ok(s.status.unstaged.modified.includes('src/app.js'), 'working-tree edit shows unstaged');
  await run('diff src/app.js');
  ok((await state()).lastOutput.includes('+console.log("hello from Twig v2");'), 'diff shows the added line');

  // 7. second commit; tree changes, history = 2
  await run('add .');
  await run('commit -m "bump app"');
  s = await state();
  ok(s.log.length === 2, 'two commits in history');
  ok(s.log[0].tree !== s.log[1].tree, 'edit produced a different tree');
  const c2 = s.head;
  ok(s.log[0].parents[0] === c1, 'second commit parents the first');

  // 8. branch + checkout snaps the working tree back
  const readFile = (n) => page.evaluate((nm) => window.__readFile(nm), n);
  await run('branch feature');
  s = await state();
  ok(s.branches.includes('feature') && s.branches.includes('main'), 'branch created');
  ok((await readFile('src/app.js')).includes('v2'), 'working file is v2 before checkout');
  await run('checkout ' + c1);                   // detached checkout of the first commit
  s = await state();
  ok(s.branch === null, 'checking out a sha detaches HEAD');
  ok((await readFile('src/app.js')) === 'console.log("hello from Twig");\n', 'detached checkout restored the c1 content');

  // 9. back to main → latest content returns
  await run('checkout main');
  s = await state();
  ok(s.branch === 'main' && s.head === c2, 'checkout main returns to the tip');

  // 10. cat-file -p HEAD shows the commit's tree line
  await run('cat-file -t ' + c2);
  ok((await state()).lastOutput.trim() === 'commit', 'cat-file -t reports a commit');

  // 11. write-tree prints a 40-hex id
  await run('write-tree');
  ok(/^[0-9a-f]{40}$/.test((await state()).lastOutput.trim()), 'write-tree prints a tree id');

  // 12. ls-tree HEAD lists entries
  await run('ls-tree HEAD');
  ok((await state()).lastOutput.includes('src'), 'ls-tree HEAD lists the src subtree');

  // 13. unknown command is reported, not thrown
  await run('frobnicate');
  ok((await state()).lastOutput.includes('unknown command'), 'unknown command handled gracefully');

  // 14. reset clears everything
  await reset();
  s = await state();
  ok(!s.initialized && s.objects === 0, 'reset clears the repo');

  // 15. a from-scratch nested commit yields a git-identical tree id
  await run('init');
  await write('a.txt', 'hello\n');
  await write('sub/b.txt', 'world\n');
  await run('add .');
  await run('write-tree');
  ok((await state()).lastOutput.trim() === '9e88965abc343b1b9e4683455d321eaccdbf9919', 'in-browser tree id == real git');

  // no uncaught page errors throughout
  ok(errors.length === 0, 'no uncaught page errors (' + errors.join('; ') + ')');

  await browser.close();
  console.log(`\ntwig e2e: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
