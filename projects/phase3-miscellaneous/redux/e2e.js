'use strict';

/*
 * e2e.js — a Playwright end-to-end check that the real browser page is wired to
 * the from-scratch Redux store correctly: clicking the counter buttons changes
 * the rendered count AND the live state tree, the todo form dispatches an
 * ADD_TODO that shows up in the list and in getState(), toggling/removing works
 * through the DOM, the filter buttons change what's shown without losing state,
 * and the async thunk eventually bumps the count. We assert against both the
 * DOM and window.__store.getState() so we're testing the glue, not a mock.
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
    await page.waitForFunction(() => window.Redux && window.__store && document.getElementById('count'));

    const state = () => page.evaluate(() => window.__store.getState());

    // 1) Fresh page: count 0, empty todos.
    let s = await state();
    check(s.counter === 0, 'store starts at counter 0');
    check(Array.isArray(s.todos) && s.todos.length === 0, 'store starts with no todos');
    check((await page.textContent('[data-testid="count"]')).trim() === '0', 'DOM shows 0');

    // 2) Counter buttons dispatch and re-render.
    await page.click('#inc');
    await page.click('#inc');
    await page.click('#add5');
    await page.click('#dec');
    s = await state();
    check(s.counter === 6, 'inc inc +5 dec => 6 in state');
    check((await page.textContent('[data-testid="count"]')).trim() === '6', 'DOM shows 6');

    await page.click('#reset');
    check((await state()).counter === 0, 'reset returns count to 0');

    // 3) Async thunk eventually increments.
    await page.click('#incAsync');
    await page.waitForFunction(() => window.__store.getState().counter === 1);
    check((await state()).counter === 1, 'async thunk bumped the count after a tick');

    // 4) Todo form dispatches ADD_TODO.
    await page.fill('#todoText', 'write the e2e');
    await page.click('#todoForm button[type="submit"]');
    await page.fill('#todoText', 'ship redux');
    await page.press('#todoText', 'Enter');
    s = await state();
    check(s.todos.length === 2, 'two todos in state after adding');
    check(s.todos[0].text === 'write the e2e', 'first todo text in state');
    const liCount = await page.locator('[data-testid="list"] li').count();
    check(liCount === 2, 'two <li> rendered');

    // 5) Toggle by clicking the text.
    await page.locator('[data-testid="list"] li .txt').first().click();
    s = await state();
    check(s.todos[0].done === true, 'clicking a todo toggled it done in state');
    const firstClass = await page.locator('[data-testid="list"] li').first().getAttribute('class');
    check((firstClass || '').includes('done'), 'done todo got the done class');

    // 6) Filter: show only active — the done one should disappear from the DOM
    //    but remain in state.
    await page.click('#filters button[data-filter="active"]');
    const activeVisible = await page.locator('[data-testid="list"] li').count();
    check(activeVisible === 1, 'active filter hides the done todo');
    check((await state()).todos.length === 2, 'filtering did not drop any todo from state');
    check((await state()).filter === 'active', 'filter slice updated to active');

    // back to all
    await page.click('#filters button[data-filter="all"]');
    check((await page.locator('[data-testid="list"] li').count()) === 2, 'all filter shows both again');

    // 7) Remove a todo through the × button.
    await page.locator('[data-testid="list"] li .del').first().click();
    s = await state();
    check(s.todos.length === 1, 'remove dropped a todo from state');
    check((await page.locator('[data-testid="list"] li').count()) === 1, 'one <li> left');

    // 8) The live state view reflects the store (DOM is a function of state).
    const stateText = await page.textContent('[data-testid="state"]');
    check(stateText.includes('ship redux'), 'live state view shows the remaining todo');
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
