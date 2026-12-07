// calculator-core.js
// ---------------------------------------------------------------------------
// The engine behind the calculator: a pure, DOM-free state machine that models
// how a real pocket calculator behaves (the "immediate execution" model), plus
// decimal-safe arithmetic so that 0.1 + 0.2 shows 0.3 and not 0.30000000000004.
//
// Nothing here touches the DOM, the clock, or the network, so the same code
// runs unchanged in the browser demo (script.js), the terminal REPL (cli.js)
// and the test suite (tests.js). Works as a CommonJS module in Node and as a
// plain global in the browser.
// ---------------------------------------------------------------------------

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.CalculatorCore = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // --- Decimal-safe arithmetic --------------------------------------------
  //
  // JavaScript numbers are IEEE-754 doubles, so 0.1 + 0.2 === 0.30000000000000004.
  // A calculator must not show that. The trick: scale both operands up to whole
  // numbers by the larger of their decimal-place counts, do the op in integer
  // space, then scale back. We still round the final result to kill any residue
  // the scaling itself introduces (scaling by 10^n is itself a float multiply).

  function decimalPlaces(n) {
    if (!isFinite(n)) return 0;
    const s = String(n);
    if (s.indexOf('e') !== -1 || s.indexOf('E') !== -1) {
      // Exponential form, e.g. 1e-7 — fall back to a parsed estimate.
      const match = s.match(/(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/);
      const frac = match && match[1] ? match[1].length : 0;
      const exp = match && match[2] ? parseInt(match[2], 10) : 0;
      return Math.max(0, frac - exp);
    }
    const dot = s.indexOf('.');
    return dot === -1 ? 0 : s.length - dot - 1;
  }

  // Round away floating-point fuzz while preserving genuine precision. We keep
  // up to 12 significant decimal digits, which is well inside a double's ~15–17
  // digits of reliable precision, so real results survive and only the noise
  // in the last couple of ulps is trimmed.
  function scrub(n) {
    if (!isFinite(n)) return n;
    if (n === 0) return 0;
    return parseFloat(n.toPrecision(12));
  }

  function add(a, b) {
    const p = Math.pow(10, Math.max(decimalPlaces(a), decimalPlaces(b)));
    return scrub((Math.round(a * p) + Math.round(b * p)) / p);
  }

  function subtract(a, b) {
    const p = Math.pow(10, Math.max(decimalPlaces(a), decimalPlaces(b)));
    return scrub((Math.round(a * p) - Math.round(b * p)) / p);
  }

  function multiply(a, b) {
    const da = decimalPlaces(a);
    const db = decimalPlaces(b);
    const pa = Math.pow(10, da);
    const pb = Math.pow(10, db);
    return scrub((Math.round(a * pa) * Math.round(b * pb)) / (pa * pb));
  }

  function divide(a, b) {
    if (b === 0) throw new RangeError('Division by zero');
    // Line both numerators up over a common integer scale, then the division
    // of the two integers is as exact as the double can represent.
    const p = Math.pow(10, Math.max(decimalPlaces(a), decimalPlaces(b)));
    return scrub(Math.round(a * p) / Math.round(b * p));
  }

  const OPERATORS = {
    '+': add,
    '-': subtract,
    '*': multiply,
    '/': divide,
  };

  function compute(a, b, op) {
    const fn = OPERATORS[op];
    if (!fn) throw new Error('Unknown operator: ' + op);
    const result = fn(a, b);
    if (!isFinite(result)) throw new RangeError('Result is not finite');
    return result;
  }

  // --- Formatting ----------------------------------------------------------
  //
  // Turn a number into the string a narrow calculator display would show:
  // trimmed trailing zeros, a cap on total digits, and a switch to exponential
  // notation for values too large or too small to render in fixed form.

  const DEFAULT_MAX_DIGITS = 12;

  function formatNumber(n, maxDigits) {
    maxDigits = maxDigits || DEFAULT_MAX_DIGITS;
    if (typeof n !== 'number' || Number.isNaN(n)) return 'Error';
    if (!isFinite(n)) return 'Error';
    if (n === 0) return '0';

    const abs = Math.abs(n);
    // Values that cannot fit in fixed notation within the digit budget use
    // exponential notation instead of overflowing the display.
    if (abs >= Math.pow(10, maxDigits) || abs < Math.pow(10, -(maxDigits - 1))) {
      // toExponential with a modest mantissa, trailing zeros stripped.
      let s = n.toExponential(Math.min(6, maxDigits - 1));
      s = s.replace(/\.?0+e/, 'e').replace(/e\+?/, 'e');
      return s;
    }

    // Fixed notation: figure out how many fraction digits still fit once the
    // integer part has taken its share of the budget. For values below 1 the
    // leading "0" is not a significant digit, so the fraction gets the whole
    // budget (toFixed's leading fractional zeros aren't significant either).
    const intDigits = Math.floor(abs) === 0 ? 0 : Math.floor(Math.log10(Math.floor(abs))) + 1;
    const fracBudget = Math.max(0, maxDigits - intDigits);
    let s = n.toFixed(fracBudget);
    // Strip trailing zeros and a dangling decimal point.
    if (s.indexOf('.') !== -1) {
      s = s.replace(/0+$/, '').replace(/\.$/, '');
    }
    return s;
  }

  // --- The calculator state machine ---------------------------------------
  //
  // A faithful "immediate execution" calculator: pressing an operator evaluates
  // whatever is pending, so `2 + 3 * 4 =` is `(2 + 3) * 4 = 20`, exactly like a
  // four-function pocket calculator (not like an expression parser).

  class Calculator {
    constructor(options) {
      options = options || {};
      this.maxDigits = options.maxDigits || DEFAULT_MAX_DIGITS;
      this.reset();
    }

    reset() {
      this.display = '0';       // the string currently shown
      this.accumulator = null;  // the stored running value, or null
      this.pendingOperator = null;
      this.waitingForOperand = false; // true right after an operator key
      this.lastOperator = null;       // for repeated "=" presses
      this.lastOperand = null;
      this.error = false;
      return this;
    }

    // Alias used by many physical calculators' "AC" key.
    clear() {
      return this.reset();
    }

    // "CE" — clear just the current entry, keep the pending operation.
    clearEntry() {
      if (this.error) return this.reset();
      this.display = '0';
      this.waitingForOperand = false;
      return this;
    }

    _value() {
      return parseFloat(this.display);
    }

    _setResult(n) {
      const text = formatNumber(n, this.maxDigits);
      if (text === 'Error') {
        this._fail();
      } else {
        this.display = text;
      }
    }

    _fail() {
      this.display = 'Error';
      this.accumulator = null;
      this.pendingOperator = null;
      this.lastOperator = null;
      this.lastOperand = null;
      this.waitingForOperand = false;
      this.error = true;
    }

    inputDigit(d) {
      d = String(d);
      if (!/^[0-9]$/.test(d)) throw new Error('inputDigit expects a single 0-9 digit');
      if (this.error) this.reset();

      if (this.waitingForOperand) {
        this.display = d;
        this.waitingForOperand = false;
      } else {
        // Guard against runaway entry beyond what the display can show.
        const digitsSoFar = this.display.replace(/[^0-9]/g, '').length;
        if (digitsSoFar >= this.maxDigits) return this;
        this.display = this.display === '0' ? d : this.display + d;
      }
      return this;
    }

    inputDecimal() {
      if (this.error) this.reset();
      if (this.waitingForOperand) {
        this.display = '0.';
        this.waitingForOperand = false;
      } else if (this.display.indexOf('.') === -1) {
        this.display += '.';
      }
      return this;
    }

    chooseOperator(op) {
      if (!OPERATORS[op]) throw new Error('Unknown operator: ' + op);
      if (this.error) return this;

      const value = this._value();

      if (this.pendingOperator !== null && !this.waitingForOperand) {
        // Chain: evaluate the pending op before starting the next one.
        try {
          const result = compute(this.accumulator, value, this.pendingOperator);
          this.accumulator = result;
          this._setResult(result);
          if (this.error) return this;
        } catch (e) {
          this._fail();
          return this;
        }
      } else if (this.pendingOperator === null) {
        this.accumulator = value;
      }
      // If we were already waitingForOperand, the user is just swapping the
      // operator (e.g. "5 + -" means "5 -"); accumulator stays put.

      this.pendingOperator = op;
      this.waitingForOperand = true;
      this.lastOperator = null; // a fresh operation cancels repeated "="
      this.lastOperand = null;
      return this;
    }

    equals() {
      if (this.error) return this;

      if (this.pendingOperator !== null) {
        const value = this._value();
        try {
          const result = compute(this.accumulator, value, this.pendingOperator);
          this.lastOperator = this.pendingOperator;
          this.lastOperand = value;
          this.accumulator = result;
          this._setResult(result);
        } catch (e) {
          this._fail();
          return this;
        }
        this.pendingOperator = null;
        this.waitingForOperand = true;
      } else if (this.lastOperator !== null) {
        // Repeated "=": apply the last operator and operand again.
        try {
          const result = compute(this._value(), this.lastOperand, this.lastOperator);
          this.accumulator = result;
          this._setResult(result);
        } catch (e) {
          this._fail();
          return this;
        }
        this.waitingForOperand = true;
      }
      return this;
    }

    // Contextual percent, matching the behaviour of most desktop calculators:
    //   200 + 10 %  ->  200 + 20  (10% *of* 200)
    //   50 %        ->  0.5       (bare percent is "divide by 100")
    percent() {
      if (this.error) return this;
      const value = this._value();
      let result;
      if (this.pendingOperator !== null && this.accumulator !== null) {
        result = multiply(this.accumulator, divide(value, 100));
      } else {
        result = divide(value, 100);
      }
      this._setResult(result);
      return this;
    }

    toggleSign() {
      if (this.error) return this;
      if (this.display === '0' || this.display === '0.') return this;
      if (this.display.charAt(0) === '-') {
        this.display = this.display.slice(1);
      } else {
        this.display = '-' + this.display;
      }
      return this;
    }

    backspace() {
      if (this.error) return this.reset();
      if (this.waitingForOperand) return this; // nothing in the live entry yet
      let s = this.display;
      if (s.length <= 1 || (s.length === 2 && s.charAt(0) === '-')) {
        this.display = '0';
      } else {
        this.display = s.slice(0, -1);
        if (this.display === '-') this.display = '0';
      }
      return this;
    }

    // A single keystroke-level entry point, handy for the CLI and tests.
    // Accepts: 0-9, ".", "+", "-", "*", "/", "=", "%", "n" (negate),
    // "c" (clear), "e" (clear entry), and Backspace ("<").
    press(key) {
      if (/^[0-9]$/.test(key)) return this.inputDigit(key);
      switch (key) {
        case '.': return this.inputDecimal();
        case '+':
        case '-':
        case '*':
        case '/': return this.chooseOperator(key);
        case '=': return this.equals();
        case '%': return this.percent();
        case 'n': return this.toggleSign();
        case 'c': return this.clear();
        case 'e': return this.clearEntry();
        case '<': return this.backspace();
        default: throw new Error('Unknown key: ' + key);
      }
    }

    // Feed a whole string of keystrokes, e.g. "12+3=". Useful in tests.
    sequence(keys) {
      for (const k of String(keys)) this.press(k);
      return this;
    }
  }

  return {
    Calculator,
    // Arithmetic helpers, exported so they can be tested in isolation.
    add,
    subtract,
    multiply,
    divide,
    compute,
    decimalPlaces,
    scrub,
    formatNumber,
    OPERATORS,
  };
});
