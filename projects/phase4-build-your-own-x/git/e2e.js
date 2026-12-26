'use strict';
/*
 * e2e.js — end-to-end check: drive the Twig playground in a REAL browser
 * (Playwright/Chromium) and assert the VCS behaves correctly through the DOM —
 * the published-anchor badge, staging/committing real files, the object store,
 * branching, checkout restoring the tree, and a three-way merge.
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

  // 1. The published-anchor badge is green — the ids equal real git's.
  const anchorsOk = await page.evaluate(() => window.__anchorsOK());
  ok(anchorsOk === true, 'all published git anchors match (empty blob, empty tree, Pro Git blobs/trees)');
  const badgeClass = await page.getAttribute('#anchor-badge', 'class');
  ok(/\bok\b/.test(badgeClass), 'the anchor badge renders as OK');
  const anchorRows = await page.$$eval('#anchor-table tbody tr', (rs) => rs.length);
  ok(anchorRows === 5, `five anchors are shown (${anchorRows})`);

  // 2. The page seeds with a repo: an initial commit and some objects.
  const seededHead = await page.evaluate(() => window.__head());
  ok(typeof seededHead === 'string' && seededHead.length === 40, 'the playground seeds an initial commit (40-hex id)');
  const typeCounts = await page.evaluate(() => window.__objectTypes());
  ok(typeCounts.commit >= 1 && typeCounts.tree >= 1 && typeCounts.blob >= 1, `object store has blobs, trees and a commit (${JSON.stringify(typeCounts)})`);

  // 3. A blob id computed in the browser equals git's hash for "hello\n".
  const helloId = await page.evaluate(() => window.__blobId('hello\n'));
  ok(helloId === 'ce013625030ba8dba906f756967f9e9ca394464a', `blob "hello\\n" id is git-correct (${helloId.slice(0, 12)}…)`);

  // 4. Editing a file shows it as modified; staging + committing advances HEAD.
  await page.evaluate(() => window.__setFile('README.md', '# My project\nnow with a line\n'));
  let st = await page.evaluate(() => window.__status());
  ok(st.modified.includes('README.md'), 'editing a tracked file marks it modified');
  const headBefore = await page.evaluate(() => window.__head());
  await page.evaluate(() => window.__stageAll());
  st = await page.evaluate(() => window.__status());
  ok(st.staged.some((e) => e.path === 'README.md'), 'git add . stages the change');
  const headAfter = await page.evaluate(() => window.__commit('edit readme'));
  ok(headAfter !== headBefore && headAfter.length === 40, 'committing advances HEAD to a new commit');
  const logLen = await page.evaluate(() => window.__logLength());
  ok(logLen === 2, `the log now has two commits (${logLen})`);

  // 5. The new file appears as a <textarea> and a new object exists.
  await page.evaluate(() => window.__setFile('notes.txt', 'first note\n'));
  const hasNotes = await page.$$eval('.file', (cards) => cards.map((c) => c.dataset.file).includes('notes.txt'));
  ok(hasNotes, 'a newly-created file shows up as a card in the working directory');
  await page.evaluate(() => window.__stageAll());
  await page.evaluate(() => window.__commit('add notes'));

  // 6. Branch + checkout restores the tree (the feature-only file disappears on main).
  await page.evaluate(() => window.__makeBranch('feature'));
  const branches = await page.evaluate(() => window.__branches());
  ok(branches.includes('feature') && branches.includes('main'), `both branches exist (${branches.join(', ')})`);
  await page.evaluate(() => window.__checkout('feature'));
  await page.evaluate(() => window.__setFile('feature.txt', 'only on feature\n'));
  await page.evaluate(() => window.__stageAll());
  await page.evaluate(() => window.__commit('feature work'));
  ok(await page.evaluate(() => window.__hasFile('feature.txt')), 'the feature file exists on the feature branch');
  await page.evaluate(() => window.__checkout('main'));
  ok(!(await page.evaluate(() => window.__hasFile('feature.txt'))), 'checking out main removes the feature-only file');
  ok(await page.evaluate(() => window.__hasFile('notes.txt')), 'main still has notes.txt after the checkout');

  // 7. Merge the feature branch back; its file returns and the DAG shows a merge.
  await page.evaluate(() => window.__merge('feature'));
  ok(await page.evaluate(() => window.__hasFile('feature.txt')), 'merging feature brings its file into main');
  const headCommit = await page.textContent('.commit.head .cmsg');
  ok(headCommit && headCommit.length > 0, 'the commit graph highlights HEAD');

  // 8. Clicking an object in the store inspects it (cat-file).
  const firstObj = await page.$('.obj');
  await firstObj.click();
  const cat = await page.textContent('#catfile');
  ok(/^(blob|tree|commit)\s/.test(cat.trim()), 'clicking an object shows its cat-file dump');

  // 9. A conflicting merge writes conflict markers rather than losing data.
  await page.evaluate(() => window.__reset());
  await page.evaluate(() => { window.__setFile('c.txt', 'original\n'); window.__stageAll(); window.__commit('base'); });
  await page.evaluate(() => window.__makeBranch('other'));                 // 'other' points at base
  await page.evaluate(() => { window.__setFile('c.txt', 'ours line\n'); window.__stageAll(); window.__commit('ours'); });
  await page.evaluate(() => window.__checkout('other'));                   // back to base content
  await page.evaluate(() => { window.__setFile('c.txt', 'theirs line\n'); window.__stageAll(); window.__commit('theirs'); });
  await page.evaluate(() => window.__checkout('main'));
  await page.evaluate(() => window.__merge('other'));                      // same line changed both sides → conflict
  const conflicted = await page.evaluate(() => window.__fileContent('c.txt'));
  ok(conflicted.includes('<<<<<<< ours') && conflicted.includes('theirs line') && conflicted.includes('>>>>>>> theirs'),
     'a conflicting merge writes conflict markers into the file (no data lost)');
  const conflictMsg = await page.textContent('#commit-out');
  ok(/conflict/i.test(conflictMsg), 'the status message reports the conflict');

  // 10. No uncaught page errors throughout.
  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\ntwig e2e: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('e2e crashed:', e); process.exit(1); });
