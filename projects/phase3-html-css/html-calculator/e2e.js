// e2e.js — a Playwright end-to-end check of the browser calculator.
// Confirms clicking keys and typing on the keyboard both drive the core and
// paint the right result onto the display. Run with:  node e2e.js
//
// Uses the environment's pre-installed Chromium (no install step needed).

'use strict';

const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const url = 'file://' + path.join(__dirname, 'index.html');
  await page.goto(url);

  let pass = 0, fail = 0;
  const problems = [];
  async function expectScreen(expected, label) {
    const text = (await page.textContent('#screen')).trim();
    if (text === expected) { pass++; }
    else { fail++; problems.push(`${label}: expected "${expected}", got "${text}"`); }
  }

  const click = async (key) => {
    await page.click(`.key[data-key="${key.replace(/([^a-z0-9])/gi, '\\$1')}"]`);
  };
  const clickAll = async (keys) => { for (const k of keys) await click(k); };

  // 1. Click-driven: 12 + 3 * 4 = 60  (immediate execution)
  await clickAll(['1', '2', '+', '3', '*', '4', '=']);
  await expectScreen('60', 'click 12+3*4=');

  // 2. All-clear resets
  await click('c');
  await expectScreen('0', 'AC resets');

  // 3. The floating-point headline case via clicks
  await clickAll(['0', '.', '1', '+', '0', '.', '2', '=']);
  await expectScreen('0.3', 'click 0.1+0.2=');

  // 4. Keyboard-driven: 7 * 8 Enter -> 56
  await click('c');
  await page.keyboard.type('7*8');
  await page.keyboard.press('Enter');
  await expectScreen('56', 'keyboard 7*8 Enter');

  // 5. Division by zero shows Error, with the error style applied
  await click('c');
  await page.keyboard.type('5/0');
  await page.keyboard.press('Enter');
  await expectScreen('Error', 'keyboard 5/0 Enter');
  const isError = await page.evaluate(() =>
    document.getElementById('screen').classList.contains('is-error'));
  if (isError) pass++; else { fail++; problems.push('Error state should add is-error class'); }

  // 6. Recovers after error by typing a new number
  await page.keyboard.type('9');
  await expectScreen('9', 'typing after Error starts fresh');

  // 7. Escape clears from the keyboard
  await page.keyboard.press('Escape');
  await expectScreen('0', 'Escape clears');

  // 8. Backspace edits the live entry
  await page.keyboard.type('123');
  await page.keyboard.press('Backspace');
  await expectScreen('12', 'Backspace trims entry');

  await browser.close();

  console.log(`\ncalculator e2e — ${pass} passed, ${fail} failed`);
  if (fail > 0) {
    for (const p of problems) console.log('  ✗ ' + p);
    process.exit(1);
  }
  console.log('Browser calculator works end-to-end. ✓');
})().catch((err) => {
  console.error('e2e run failed:', err);
  process.exit(1);
});
