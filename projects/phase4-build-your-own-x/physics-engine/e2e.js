'use strict';
/*
 * e2e.js — end-to-end check: drive the browser playground with a REAL browser
 * (Playwright/Chromium) and assert the physics engine behaves in the DOM/canvas.
 *
 * Skips cleanly (exit 0) if Playwright isn't installed.
 *
 *   node e2e.js
 */

var path = require('path');

var chromium;
try { ({ chromium } = require('playwright')); }
catch {
  try { ({ chromium } = require('playwright-core')); }
  catch {
    console.log('e2e: Playwright not installed — skipping browser checks (OK).');
    process.exit(0);
  }
}

var fileUrl = 'file://' + path.join(__dirname, 'index.html');

var passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ✓ ' + msg); }
  else { failed++; console.log('  ✗ ' + msg); }
}

(async () => {
  var launchOpts = { args: ['--no-sandbox'] };
  if (process.env.PW_CHROMIUM_PATH) launchOpts.executablePath = process.env.PW_CHROMIUM_PATH;
  var browser = await chromium.launch(launchOpts);
  var page = await browser.newPage();
  var errors = [];
  page.on('pageerror', function (e) { errors.push(e.message); });
  await page.goto(fileUrl);
  await page.waitForFunction(function () { return window.__ready === true && window.__api; });

  var state = function () { return page.evaluate(function () { return window.__api.state(); }); };
  var call = function (fn, a, b, c) {
    return page.evaluate(function (args) {
      return window.__api[args.fn](args.a, args.b, args.c);
    }, { fn: fn, a: a, b: b, c: c });
  };

  // 1. boots on the box-tower scene with bodies
  var s = await state();
  ok(s.scene === 'stack', 'boots on the "stack" scene');
  ok(s.bodyCount >= 6, 'stack scene has a floor + a column of boxes (' + s.bodyCount + ')');
  ok(s.dynamicCount >= 5, 'stack scene has dynamic boxes');

  // 2. canvas is actually drawn (non-blank pixels)
  var painted = await page.evaluate(function () {
    var c = document.querySelector('#stage');
    var d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (var i = 3; i < d.length; i += 4) if (d[i] !== 0) return true;
    return false;
  });
  ok(painted, 'canvas renders the scene (has painted pixels)');

  // 3. pause, then the tower settles under gravity and stays aligned
  await call('setPlaying', false);
  await call('reset');
  await call('step', 1500);
  s = await state();
  var dynamic = s.bodies.filter(function (b) { return !b.static; });
  var aligned = dynamic.every(function (b) { return Math.abs(b.x - s.constants.WORLD_W / 2) < 4; });
  ok(aligned, 'stack: tower settles roughly aligned (did not topple)');
  ok(s.energy < 60, 'stack: kinetic energy decays as the tower comes to rest (E=' + s.energy.toFixed(1) + ')');

  // 4. "bouncing balls": balls fall downward (+y) when stepped
  await call('loadScene', 'drop');
  await call('setPlaying', false);
  var y0 = (await state()).firstDynamicY;
  await call('step', 25);
  var y1 = (await state()).firstDynamicY;
  ok(y1 > y0, 'drop: a ball falls downward under gravity (y increased)');

  // 5. "elastic pair": momentum conserved and a collision actually happens.
  // (The contact is transient, so rely on the cumulative collision counter
  // rather than catching the exact step a manifold is live.)
  await call('loadScene', 'elastic');
  await call('setPlaying', false);
  var e0 = await state();
  var eMax = e0.energy;
  for (var k = 0; k < 60; k++) {
    await call('step', 6);
    var st = await state();
    if (st.energy > eMax) eMax = st.energy;
  }
  var eEnd = await state();
  ok(eEnd.collisions > 0, 'elastic: the two circles actually collide at some point');
  ok(Math.abs(eEnd.momentum.x) < 1e-3, 'elastic: horizontal momentum stays ~0 (conserved)');
  ok(eMax <= e0.energy * 1.02 + 1e-6, 'elastic: kinetic energy is never created (<= initial)');
  ok(eEnd.energy > 1, 'elastic: the pair is still moving (energy not lost to a dead stop)');

  // 6. clicking the canvas spawns a body
  await call('loadScene', 'drop');
  var before = (await state()).bodyCount;
  await page.evaluate(function () { window.__api.spawn('box', 38, 5); });
  var after = (await state()).bodyCount;
  ok(after === before + 1, 'spawn adds one body to the world');

  // 7. a real pointer click on the canvas also spawns
  var beforeClick = (await state()).bodyCount;
  await page.locator('#stage').click({ position: { x: 380, y: 120 } });
  var afterClick = (await state()).bodyCount;
  ok(afterClick === beforeClick + 1, 'a pointer click on the canvas spawns a body');

  // 8. reset restores the scene's body count (drops the spawned extras)
  await call('reset');
  var reset = await state();
  ok(reset.bodyCount < afterClick, 'reset rebuilds the scene (spawned bodies gone)');
  ok(reset.step === 0, 'reset returns the step counter to 0');

  // 9. pyramid scene loads with the expected triangular count (floor + 1+2+3+4+5)
  await call('loadScene', 'pyramid');
  s = await state();
  ok(s.bodyCount === 1 + 15, 'pyramid scene builds 15 boxes + a floor');

  // 10. Step button pauses the loop and advances exactly one step
  await call('loadScene', 'mixed');
  await page.click('#btn-play');          // ensure a known state, then
  await page.evaluate(function () { window.__api.setPlaying(false); });
  var pre = (await state()).step;
  await page.click('#btn-step');
  var post = (await state()).step;
  ok(post === pre + 1, 'Step button advances exactly one step while paused');

  // 11. mixed scene stays finite (no NaN explosions) after a long run
  await call('loadScene', 'mixed');
  await call('setPlaying', false);
  await call('step', 1200);
  s = await state();
  var finite = s.bodies.every(function (b) { return isFinite(b.x) && isFinite(b.y); });
  ok(finite, 'mixed: all body positions stay finite after 1200 steps');

  // 12. show-contacts toggle is wired and defaults on
  var toggled = await page.isChecked('#show-contacts');
  ok(toggled === true, 'show-contacts toggle defaults to on');

  // 13. no uncaught page errors throughout
  ok(errors.length === 0, 'no uncaught page errors (' + errors.length + ')' + (errors.length ? ': ' + errors[0] : ''));

  await browser.close();
  console.log('\nphysics-engine e2e: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch(function (e) { console.error('e2e error:', e); process.exit(1); });
