'use strict';

/*
 * e2e.js — a Playwright end-to-end check that the real browser page wires the
 * Breakout engine up correctly: it starts READY with the overlay up, Space
 * launches the ball, the paddle responds to keys, the canvas actually paints,
 * and the core→DOM contract (a brick hit scores, clearing the board wins) holds
 * in the page's own context. We drive the live `window.__breakout` the page
 * exposes so we exercise the glue without fighting frame timing.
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
    await page.waitForFunction(() => window.BreakoutCore && window.__breakout && document.getElementById('score'));

    // 1) Fresh board is READY with the overlay visible and the ball stuck.
    const ready = await page.evaluate(() => ({
      overlay: !document.getElementById('overlay').classList.contains('hidden'),
      stuck: window.__breakout.ball.stuck,
      status: window.__breakout.status,
    }));
    check(ready.overlay, 'overlay visible on a fresh READY board');
    check(ready.stuck, 'ball starts stuck to the paddle');

    // 2) Space launches the ball: it unsticks, moves upward, the overlay hides.
    await page.keyboard.press('Space');
    await page.waitForTimeout(80);
    const launched = await page.evaluate(() => ({
      stuck: window.__breakout.ball.stuck,
      vy: window.__breakout.ball.vy,
      status: window.__breakout.status,
      overlayHidden: document.getElementById('overlay').classList.contains('hidden'),
    }));
    check(!launched.stuck, 'Space launches the ball (unstuck)');
    check(launched.vy < 0, 'launched ball travels upward');
    check(launched.status === 'playing', 'status becomes playing after launch');
    check(launched.overlayHidden, 'overlay hides once the ball is in flight');

    // 3) The ball is actually moving frame to frame.
    const moved = await page.evaluate(async () => {
      const b1 = { x: window.__breakout.ball.x, y: window.__breakout.ball.y };
      await new Promise((r) => setTimeout(r, 160));
      const b2 = { x: window.__breakout.ball.x, y: window.__breakout.ball.y };
      return Math.abs(b1.x - b2.x) + Math.abs(b1.y - b2.y);
    });
    check(moved > 0, 'the ball advances over time');

    // 4) Holding a direction key moves the paddle.
    const paddleMoved = await page.evaluate(async () => {
      const g = window.__breakout;
      const before = g.paddle.cx;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      await new Promise((r) => setTimeout(r, 160));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' }));
      return g.paddle.cx - before;
    });
    check(paddleMoved > 0, 'holding ArrowRight moves the paddle right');

    // 5) The canvas renders something (non-background pixels).
    const painted = await page.evaluate(() => {
      const c = document.getElementById('board');
      const ctx = c.getContext('2d');
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 60 || data[i + 1] > 60 || data[i + 2] > 60) return true;
      }
      return false;
    });
    check(painted, 'canvas renders the board (non-blank)');

    // 6) Core→DOM contract: a brick hit scores and reflects (checked on the
    //    page's own BreakoutCore so the page and tests share one engine).
    const brick = await page.evaluate(() => {
      const { Breakout } = window.BreakoutCore;
      const g = new Breakout({ seed: 1, ballSpeed: 4 });
      g.status = 'playing';
      g.ball.stuck = false;
      const s = g.snapshot();
      const maxRow = Math.max(...s.bricks.map((k) => k.row));
      const target = s.bricks.find((k) => k.row === maxRow && k.col === 3);
      g.ball.x = target.x + target.w / 2;
      g.ball.y = target.y + target.h + g.ball.r + 1;
      g.ball.vx = 0; g.ball.vy = -4;
      const before = g.bricksRemaining;
      g.tick();
      return { destroyed: before - g.bricksRemaining, scored: g.score > 0, vyDown: g.ball.vy > 0 };
    });
    check(brick.destroyed === 1, 'hitting a brick destroys exactly one');
    check(brick.scored, 'destroying a brick scores points');
    check(brick.vyDown, 'ball reflects downward off the brick');

    // 7) Clearing the last brick wins.
    const won = await page.evaluate(() => {
      const { Breakout } = window.BreakoutCore;
      const g = new Breakout({ seed: 1, rows: 1, cols: 1, brickTop: 30, ballSpeed: 4 });
      g.status = 'playing';
      g.ball.stuck = false;
      const k = g.bricks[0];
      g.ball.x = k.x + k.w / 2;
      g.ball.y = k.y + k.h + g.ball.r + 0.5;
      g.ball.vx = 0; g.ball.vy = -4;
      g.tick();
      return { remaining: g.bricksRemaining, status: g.status };
    });
    check(won.remaining === 0, 'last brick cleared');
    check(won.status === 'won', 'status becomes won');
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? '✔' : '✗'} ${r.msg}`);
  console.log(`\nE2E: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
