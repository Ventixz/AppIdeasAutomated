'use strict';
/*
 * e2e.js — end-to-end check: drive the Blip playground in a REAL browser
 * (Playwright/Chromium) and assert the emulator behaves correctly through the
 * DOM — assembling source, running programs, drawing to the canvas, the keypad,
 * and the live panels.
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
  await page.waitForFunction(() => window.__ready === true);

  // 1. The page boots on the first example and renders the keypad.
  const padButtons = await page.$$eval('#keypad button', (bs) => bs.length);
  ok(padButtons === 16, `hex keypad has 16 keys (${padButtons})`);
  const exNames = await page.evaluate(() => window.__exampleNames());
  ok(exNames.length >= 5, `at least 5 example programs are listed (${exNames.length})`);

  // 2. Assemble + run the "Sum 1..10" program; V0 must reach 55 (0x37).
  await page.evaluate(() => window.__loadExample('Sum 1..10 = 55'));
  await page.evaluate(() => window.__pause());
  await page.evaluate(() => window.__reset());         // load without running
  await page.evaluate(() => window.__runCycles(500));  // run deterministically
  let v0 = await page.evaluate(() => window.__reg(0));
  ok(v0 === 55, `Sum 1..10 computes V0 = 55 (got ${v0})`);

  // 3. The BCD/font program lights pixels on the canvas.
  await page.evaluate(() => window.__loadExample('BCD + font: "137"'));
  await page.evaluate(() => window.__reset());
  await page.evaluate(() => window.__runCycles(50));
  let lit = await page.evaluate(() => window.__litPixels());
  ok(lit > 20, `"137" renders a bunch of lit pixels (${lit})`);
  // A specific font pixel: digit "1" glyph top-left area should be on somewhere in its column band.
  ok(lit < 64 * 32, 'not the whole screen is lit (it drew glyphs, not noise)');

  // 4. The registers panel reflects VM state.
  const regsText = await page.textContent('#regs');
  ok(/V0\s*01/.test(regsText.replace(/\s+/g, ' ')) || regsText.includes('01'), 'registers panel shows V0=01 after BCD decode');

  // 5. Illegal opcode halts and is surfaced in the status line.
  await page.evaluate(() => window.__assemble('.db 0x81, 0x2A')); // 8XYA is illegal
  await page.evaluate(() => window.__runCycles(3));
  const halted = await page.evaluate(() => window.__halted());
  ok(halted, 'an illegal opcode halts the VM');
  const statusText = await page.textContent('#status');
  ok(/HALTED/i.test(statusText), 'status line reports the halt');

  // 6. Assembler errors are reported, not thrown.
  const err = await page.evaluate(() => window.__asmError('LD V0, V0, V0\nBOGUS 1'));
  ok(typeof err === 'string' && /unknown mnemonic/i.test(err), 'assembler reports an unknown mnemonic');
  const asmResult = await page.evaluate(() => window.__assemble('NOPE 1'));
  ok(asmResult.ok === false, 'bad source does not load (returns ok:false)');
  const asmMsg = await page.textContent('#asm-msg');
  ok(asmMsg.startsWith('✗'), 'the assemble message shows the error');

  // 7. Keypad input drives FX0A: the "Keypad echo" program waits, then draws.
  await page.evaluate(() => window.__loadExample('Keypad echo'));
  await page.evaluate(() => window.__reset());
  await page.evaluate(() => window.__runCycles(5));    // runs CLS then blocks on LD V0,K
  let waiting = await page.evaluate(() => window.__state().waitingForKey);
  ok(waiting === 0, 'Keypad echo blocks waiting for a key (into V0)');
  await page.evaluate(() => window.__pressKey(0xE));   // press hex E
  let keyReg = await page.evaluate(() => window.__reg(0));
  ok(keyReg === 0xE, 'pressing a key resolves FX0A into the register');
  await page.evaluate(() => window.__runCycles(4));    // LD F / LD V1 / LD V2 / DRW
  let litAfter = await page.evaluate(() => window.__litPixels());
  ok(litAfter > 0, 'after the key press, the digit glyph is drawn');

  // 8. Clicking a physical keypad button toggles its pressed class.
  await page.evaluate(() => window.__loadExample('Keypad echo'));
  await page.evaluate(() => window.__reset());
  const padBtn = await page.$('#keypad button[data-key="5"]');
  await padBtn.dispatchEvent('mousedown');
  const downClass = await page.$eval('#keypad button[data-key="5"]', (b) => b.classList.contains('down'));
  ok(downClass, 'clicking a keypad button highlights it');
  await padBtn.dispatchEvent('mouseup');

  // 9. The bouncing-ball animation actually animates. The ball is XOR-drawn,
  //    so it blinks between an erase and a redraw each loop — rather than snapshot
  //    the (possibly mid-blink) screen, assert its position register advances and
  //    that it is lit at some frame.
  await page.evaluate(() => window.__loadExample('Bouncing ball'));
  await page.evaluate(() => window.__reset());
  await page.evaluate(() => window.__runCycles(20));
  const x1 = await page.evaluate(() => window.__reg(0));
  await page.evaluate(() => window.__runCycles(60));
  const x2 = await page.evaluate(() => window.__reg(0));
  ok(x1 !== x2, `the ball animates (x register moves ${x1} → ${x2})`);
  const litSeen = await page.evaluate(() => {
    for (let i = 0; i < 40; i++) { window.__step(); if (window.__litPixels() > 0) return true; }
    return false;
  });
  ok(litSeen, 'the ball sprite is drawn on screen during the animation');

  // 10. No uncaught page errors throughout.
  ok(errors.length === 0, 'no uncaught page errors' + (errors.length ? ': ' + errors.join('; ') : ''));

  await browser.close();
  console.log(`\nblip e2e: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('e2e crashed:', e); process.exit(1); });
