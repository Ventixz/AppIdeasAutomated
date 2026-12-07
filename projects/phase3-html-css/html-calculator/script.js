// script.js — wires the DOM to CalculatorCore. No math lives here; this file
// only translates clicks and keystrokes into core.press(...) calls and paints
// the result back onto the screen.

(function () {
  'use strict';

  const { Calculator } = window.CalculatorCore;
  const calc = new Calculator({ maxDigits: 12 });

  const screen = document.getElementById('screen');
  const history = document.getElementById('history');
  const keys = document.getElementById('keys');

  const OP_SYMBOLS = { '+': '+', '-': '−', '*': '×', '/': '÷' };

  function render() {
    const text = calc.display;
    screen.textContent = text;
    screen.classList.toggle('is-error', calc.error);

    // Scale the font down for long numbers so they never overflow.
    screen.classList.toggle('is-long', text.length > 9 && text.length <= 13);
    screen.classList.toggle('is-xlong', text.length > 13);

    // Show the running operation above the live value.
    if (calc.error) {
      history.textContent = '';
    } else if (calc.pendingOperator !== null && calc.accumulator !== null) {
      history.textContent =
        trimForHistory(calc.accumulator) + ' ' + OP_SYMBOLS[calc.pendingOperator];
    } else {
      history.textContent = '';
    }

    // Highlight the pending operator key.
    for (const btn of keys.querySelectorAll('.key--op')) {
      const isPending = calc.pendingOperator === btn.dataset.key && calc.waitingForOperand;
      btn.classList.toggle('is-pending', isPending);
    }
  }

  function trimForHistory(n) {
    const s = String(n);
    return s.length > 14 ? Number(n).toPrecision(8) : s;
  }

  function flash(btn) {
    if (!btn) return;
    btn.classList.add('is-flash');
    setTimeout(() => btn.classList.remove('is-flash'), 90);
  }

  function handleKey(key, sourceBtn) {
    try {
      calc.press(key);
    } catch (e) {
      // Unknown keys are simply ignored at the UI layer.
      return;
    }
    render();
    flash(sourceBtn || keys.querySelector('[data-key="' + cssEscape(key) + '"]'));
  }

  // Minimal attribute-selector escape for the handful of symbols we use.
  function cssEscape(key) {
    return key.replace(/[^a-zA-Z0-9]/g, function (ch) {
      return '\\' + ch;
    });
  }

  // --- Click handling (event delegation) ---------------------------------
  keys.addEventListener('click', function (event) {
    const btn = event.target.closest('.key');
    if (!btn) return;
    handleKey(btn.dataset.key, btn);
  });

  // --- Keyboard handling --------------------------------------------------
  const KEY_MAP = {
    'Enter': '=',
    '=': '=',
    'Escape': 'c',
    'Backspace': '<',
    'Delete': 'e',
    '%': '%',
    '+': '+',
    '-': '-',
    '*': '*',
    'x': '*',
    'X': '*',
    '/': '/',
    '.': '.',
    ',': '.',
  };

  document.addEventListener('keydown', function (event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    let key = null;

    if (/^[0-9]$/.test(event.key)) {
      key = event.key;
    } else if (Object.prototype.hasOwnProperty.call(KEY_MAP, event.key)) {
      key = KEY_MAP[event.key];
    } else if (event.key === '_' || event.key === '~') {
      key = 'n'; // negate
    }

    if (key === null) return;
    event.preventDefault();

    const btn = keys.querySelector('[data-key="' + cssEscape(key) + '"]');
    handleKey(key, btn);
  });

  render();

  // Expose for the Playwright end-to-end check.
  window.__calc = calc;
})();
