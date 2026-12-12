'use strict';

/*
 * e2e.js — a Playwright end-to-end check that the real browser page is driven
 * by the from-scratch virtual DOM correctly: the counter buttons change the
 * rendered count AND live state, the async button bumps it after a tick, the
 * todo form dispatches through the view, toggling/removing/filtering all work
 * through keyed children, and — crucially — the diff REUSES DOM nodes rather
 * than rebuilding them (the whole reason a virtual DOM exists). We assert
 * against the DOM, against window.__store.getState(), and against node identity.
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
    await page.waitForFunction(
      () => window.VDOM && window.__store && document.querySelector('[data-testid="count"]')
    );

    const state = () => page.evaluate(() => window.__store.getState());

    // 1) Fresh page.
    let s = await state();
    check(s.count === 0, 'store starts at count 0');
    check(Array.isArray(s.todos) && s.todos.length === 2, 'store seeded with 2 todos');
    check((await page.textContent('[data-testid="count"]')).trim() === '0', 'DOM shows 0');

    // 2) Counter buttons patch count AND the count <span> node is REUSED
    //    (vdom diffed it in place rather than recreating the element).
    await page.evaluate(() => {
      const span = document.querySelector('[data-testid="count"]');
      span.__stamp = 'original-node';
    });
    await page.click('#inc');
    await page.click('#inc');
    await page.click('#inc');
    await page.click('#dec');
    s = await state();
    check(s.count === 2, 'inc×3 dec×1 => 2 in state');
    check((await page.textContent('[data-testid="count"]')).trim() === '2', 'DOM shows 2');
    const stampSurvived = await page.evaluate(
      () => document.querySelector('[data-testid="count"]').__stamp === 'original-node'
    );
    check(stampSurvived, 'count <span> node reused across renders (diff worked, not rebuilt)');

    await page.click('#reset');
    check((await state()).count === 0, 'reset returns count to 0');

    // 3) Async button bumps the count after a tick.
    await page.click('#incAsync');
    await page.waitForFunction(() => window.__store.getState().count === 1);
    check((await state()).count === 1, 'async button bumped the count after a tick');

    // 4) The DOM-op counter proves the render was cheap (a handful of ops, not
    //    a full rebuild of the whole tree).
    const opsText = await page.textContent('[data-testid="ops"]');
    const ops = parseInt(opsText, 10);
    check(!Number.isNaN(ops) && ops >= 0 && ops < 10, `last render touched few DOM nodes (${opsText})`);

    // 5) Todo form adds via the view function.
    await page.fill('#todoText', 'write the e2e');
    await page.click('#todoForm button[type="submit"]');
    await page.fill('#todoText', 'ship vdom');
    await page.press('#todoText', 'Enter');
    s = await state();
    check(s.todos.length === 4, 'two todos added => 4 total');
    check(s.todos[s.todos.length - 1].text === 'ship vdom', 'last todo text in state');
    let liCount = await page.locator('[data-testid="list"] li').count();
    check(liCount === 4, 'four <li> rendered');

    // 6) Stamp a todo <li>, then toggle a DIFFERENT todo. The stamped node must
    //    survive (keyed reconciliation reused it).
    await page.evaluate(() => {
      const items = document.querySelectorAll('[data-testid="list"] li');
      items[items.length - 1].__keepme = 'yes';
    });
    await page.locator('[data-testid="list"] li .txt').first().click();
    s = await state();
    const firstDone = s.todos.find((t) => t.text === 'Describe UI as plain objects').done;
    check(firstDone === false, 'clicking first todo toggled its done state');
    const keptSurvived = await page.evaluate(() => {
      const items = document.querySelectorAll('[data-testid="list"] li');
      return items[items.length - 1].__keepme === 'yes';
    });
    check(keptSurvived, 'untouched keyed <li> reused after a sibling toggled');

    // 7) Filter: active hides done items but keeps them in state. Expected
    //    counts are derived from live state so the check is robust to which
    //    todos are done.
    s = await state();
    const doneCount = s.todos.filter((t) => t.done).length;
    const activeCount = s.todos.length - doneCount;

    await page.click('#filters button[data-filter="active"]');
    check((await state()).filter === 'active', 'filter slice is active');
    check(
      (await page.locator('[data-testid="list"] li').count()) === activeCount,
      `active filter shows the ${activeCount} active todos`
    );
    check((await state()).todos.length === 4, 'filtering dropped nothing from state');

    await page.click('#filters button[data-filter="done"]');
    check(
      (await page.locator('[data-testid="list"] li').count()) === doneCount,
      `done filter shows the ${doneCount} done todos`
    );

    await page.click('#filters button[data-filter="all"]');
    check((await page.locator('[data-testid="list"] li').count()) === 4, 'all filter shows every todo again');

    // 8) Remove a todo via the × button.
    await page.locator('[data-testid="list"] li .del').first().click();
    s = await state();
    check(s.todos.length === 3, 'remove dropped a todo from state');
    check((await page.locator('[data-testid="list"] li').count()) === 3, 'three <li> left');

    // 9) The live state view reflects the store.
    const stateText = await page.textContent('[data-testid="state"]');
    check(stateText.includes('ship vdom'), 'live state view shows a remaining todo');

    // 10) "remaining" pill tracks undone count.
    const remaining = await page.textContent('[data-testid="remaining"]');
    check(/\d+ left/.test(remaining), 'remaining pill shows a count');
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
