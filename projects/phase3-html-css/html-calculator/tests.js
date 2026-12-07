// tests.js — dependency-free test suite for calculator-core.js
// Run with:  node tests.js
//
// No framework, no dependencies: a tiny assert harness, then a lot of cases.

'use strict';

const C = require('./calculator-core.js');
const { Calculator, add, subtract, multiply, divide, compute, decimalPlaces, formatNumber } = C;

let passed = 0;
let failed = 0;
const failures = [];

function ok(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(msg);
  }
}

function eq(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  ok(a === e, `${msg} — expected ${e}, got ${a}`);
}

// Run a keystroke string on a fresh calculator and check the display.
function seq(keys, expected, opts) {
  const calc = new Calculator(opts);
  calc.sequence(keys);
  eq(calc.display, expected, `sequence "${keys}"`);
  return calc;
}

// ===========================================================================
// 1. Decimal-safe arithmetic helpers
// ===========================================================================

eq(add(0.1, 0.2), 0.3, 'add 0.1 + 0.2');
eq(add(0.2, 0.1), 0.3, 'add 0.2 + 0.1');
eq(subtract(0.3, 0.1), 0.2, 'subtract 0.3 - 0.1');
eq(subtract(0.3, 0.2), 0.1, 'subtract 0.3 - 0.2');
eq(multiply(0.1, 0.2), 0.02, 'multiply 0.1 * 0.2');
eq(multiply(1.1, 1.1), 1.21, 'multiply 1.1 * 1.1');
eq(divide(0.3, 0.1), 3, 'divide 0.3 / 0.1');
eq(divide(1, 3), 0.333333333333, 'divide 1 / 3 (scrubbed to 12 sig figs)');
eq(add(1, 2), 3, 'add integers');
eq(subtract(10, 4), 6, 'subtract integers');
eq(multiply(6, 7), 42, 'multiply integers');
eq(divide(84, 2), 42, 'divide integers');
eq(add(-5, 3), -2, 'add with negative');
eq(subtract(-5, -3), -2, 'subtract two negatives');
eq(multiply(-4, -3), 12, 'multiply two negatives');
eq(multiply(-4, 3), -12, 'multiply mixed sign');
eq(divide(-10, 2), -5, 'divide mixed sign');
eq(add(0.07, 0.01), 0.08, 'add small decimals');
eq(subtract(0, 0), 0, 'subtract zero from zero');
eq(multiply(0, 123.45), 0, 'multiply by zero');
eq(add(999999.999, 0.001), 1000000, 'add rolling over a whole number');
eq(multiply(0.3, 3), 0.9, 'multiply 0.3 * 3');
eq(add(1.005, 0), 1.005, 'add preserves 1.005');
eq(subtract(5.5, 2.2), 3.3, 'subtract 5.5 - 2.2');
eq(add(123456789, 987654321), 1111111110, 'add large integers');

// Division by zero throws
ok((() => { try { divide(1, 0); return false; } catch (e) { return e instanceof RangeError; } })(),
   'divide by zero throws RangeError');
ok((() => { try { compute(1, 0, '/'); return false; } catch (e) { return true; } })(),
   'compute 1 / 0 throws');

// compute dispatches correctly
eq(compute(2, 3, '+'), 5, 'compute +');
eq(compute(9, 4, '-'), 5, 'compute -');
eq(compute(6, 7, '*'), 42, 'compute *');
eq(compute(20, 5, '/'), 4, 'compute /');
ok((() => { try { compute(1, 1, '^'); return false; } catch (e) { return true; } })(),
   'compute with unknown operator throws');

// decimalPlaces
eq(decimalPlaces(1), 0, 'decimalPlaces(1)');
eq(decimalPlaces(1.5), 1, 'decimalPlaces(1.5)');
eq(decimalPlaces(1.25), 2, 'decimalPlaces(1.25)');
eq(decimalPlaces(0.001), 3, 'decimalPlaces(0.001)');
eq(decimalPlaces(100), 0, 'decimalPlaces(100)');

// ===========================================================================
// 2. Formatting
// ===========================================================================

eq(formatNumber(0), '0', 'format 0');
eq(formatNumber(5), '5', 'format 5');
eq(formatNumber(-5), '-5', 'format -5');
eq(formatNumber(3.14), '3.14', 'format 3.14');
eq(formatNumber(0.5), '0.5', 'format 0.5');
eq(formatNumber(1000000), '1000000', 'format one million');
eq(formatNumber(1 / 3), '0.333333333333', 'format 1/3 truncated to budget');
eq(formatNumber(2 / 3), '0.666666666667', 'format 2/3 rounds last digit');
ok(formatNumber(Infinity) === 'Error', 'format Infinity -> Error');
ok(formatNumber(-Infinity) === 'Error', 'format -Infinity -> Error');
ok(formatNumber(NaN) === 'Error', 'format NaN -> Error');
// Very large -> exponential, not a wall of digits
ok(/e/.test(formatNumber(1e20)), 'format 1e20 uses exponential');
ok(/e/.test(formatNumber(1e-15)), 'format 1e-15 uses exponential');
// No trailing zeros
eq(formatNumber(2.5), '2.5', 'format 2.5 (no trailing zero)');
eq(formatNumber(2.0), '2', 'format 2.0 strips to 2');

// ===========================================================================
// 3. Basic entry
// ===========================================================================

seq('', '0');                 // fresh calculator shows 0
seq('5', '5');
seq('42', '42');
seq('007', '7');              // leading zeros collapse
seq('0', '0');
seq('100', '100');
seq('3.14', '3.14');
seq('.5', '0.5');             // bare decimal gets a leading zero
seq('0.5', '0.5');
seq('1.2.3', '1.23');         // only the first decimal point counts
seq('5.', '5.');             // trailing point is allowed while typing

// ===========================================================================
// 4. Four-function arithmetic
// ===========================================================================

seq('1+2=', '3');
seq('9-4=', '5');
seq('6*7=', '42');
seq('20/5=', '4');
seq('2+3*4=', '20');          // immediate execution: (2+3)*4
seq('100-50-25=', '25');      // left-to-right chaining
seq('2*3*4=', '24');
seq('10/2/5=', '1');
seq('1+1+1+1+1=', '5');
seq('0.1+0.2=', '0.3');       // the headline case
seq('0.3-0.1=', '0.2');
seq('1/3=', '0.333333333333');

// Operator shown value updates mid-chain (result appears when next op pressed)
(() => {
  const calc = new Calculator();
  calc.sequence('2+3');
  calc.chooseOperator('*');
  eq(calc.display, '5', 'chained op evaluates pending (2+3 -> 5)');
  calc.sequence('4=');
  eq(calc.display, '20', 'then *4 -> 20');
})();

// ===========================================================================
// 5. Repeated equals
// ===========================================================================

seq('2+3==', '8');            // 5, then +3 again
seq('2+3===', '11');
seq('10-1===', '7');          // 9, 8, 7
seq('2*3==', '18');           // 6, then *3 -> 18
seq('100/10==', '1');         // 10, then /10 -> 1
seq('5=', '5');               // equals with no pending op is a no-op-ish
seq('7==', '7');              // nothing to repeat

// ===========================================================================
// 6. Operator replacement
// ===========================================================================

(() => {
  const calc = new Calculator();
  calc.sequence('5');
  calc.chooseOperator('+');
  calc.chooseOperator('-');     // swap + for - before typing operand
  calc.sequence('2=');
  eq(calc.display, '3', 'operator swap: 5 (+ then -) 2 = 3');
})();

(() => {
  const calc = new Calculator();
  calc.sequence('8');
  calc.chooseOperator('*');
  calc.chooseOperator('/');
  calc.sequence('2=');
  eq(calc.display, '4', 'operator swap: 8 (* then /) 2 = 4');
})();

// ===========================================================================
// 7. Clear / clear entry / backspace
// ===========================================================================

(() => {
  const calc = new Calculator();
  calc.sequence('123');
  calc.clear();
  eq(calc.display, '0', 'clear resets display');
  ok(calc.accumulator === null && calc.pendingOperator === null, 'clear resets state');
})();

(() => {
  const calc = new Calculator();
  calc.sequence('5+9');
  calc.clearEntry();
  eq(calc.display, '0', 'clearEntry wipes current entry');
  calc.sequence('3=');
  eq(calc.display, '8', 'after clearEntry the pending op survives: 5+3=8');
})();

seq('123<', '12');            // backspace
seq('123<<', '1');
seq('123<<<', '0');
seq('123<<<<', '0');          // backspacing past empty stays 0
seq('5<', '0');
seq('1.5<', '1.');            // backspace removes the 5, leaves "1."
(() => {
  const calc = new Calculator();
  calc.sequence('7');
  calc.toggleSign();
  calc.backspace();
  eq(calc.display, '0', 'backspace a single negative digit -> 0');
})();

// Backspace does nothing while waiting for an operand
(() => {
  const calc = new Calculator();
  calc.sequence('5+');
  calc.backspace();
  eq(calc.display, '5', 'backspace is a no-op right after an operator');
})();

// ===========================================================================
// 8. Sign toggle
// ===========================================================================

seq('5n', '-5');
seq('5nn', '5');              // toggle twice returns
seq('n', '0');               // can't negate zero
(() => {
  const calc = new Calculator();
  calc.sequence('3.5');
  calc.toggleSign();
  eq(calc.display, '-3.5', 'toggle sign of a decimal');
})();
(() => {
  const calc = new Calculator();
  calc.sequence('5');
  calc.toggleSign();
  calc.chooseOperator('+');
  calc.sequence('10=');
  eq(calc.display, '5', '-5 + 10 = 5');
})();

// ===========================================================================
// 9. Percent
// ===========================================================================

seq('50%', '0.5');            // bare percent: divide by 100
seq('200%', '2');
(() => {
  const calc = new Calculator();
  calc.sequence('200+10');
  calc.percent();               // 10% of 200 = 20
  eq(calc.display, '20', 'contextual percent: 200 + 10% -> 20');
  calc.sequence('=');
  eq(calc.display, '220', '200 + 10% = 220');
})();
(() => {
  const calc = new Calculator();
  calc.sequence('80-25');
  calc.percent();               // 25% of 80 = 20
  eq(calc.display, '20', '80 - 25% -> 20');
  calc.sequence('=');
  eq(calc.display, '60', '80 - 25% = 60');
})();

// ===========================================================================
// 10. Error handling (division by zero and recovery)
// ===========================================================================

(() => {
  const calc = new Calculator();
  calc.sequence('5/0=');
  eq(calc.display, 'Error', '5 / 0 shows Error');
  ok(calc.error === true, 'error flag set');
})();

(() => {
  const calc = new Calculator();
  calc.sequence('5/0=');
  // Any digit after an error starts fresh
  calc.sequence('7');
  eq(calc.display, '7', 'typing after Error starts a new entry');
  ok(calc.error === false, 'error flag cleared on new entry');
})();

(() => {
  const calc = new Calculator();
  calc.sequence('5/0=');
  calc.chooseOperator('+');     // operators are ignored while in error
  eq(calc.display, 'Error', 'operator ignored while in Error');
  calc.clear();
  eq(calc.display, '0', 'clear recovers from Error');
})();

(() => {
  const calc = new Calculator();
  calc.sequence('1/0=');
  calc.backspace();
  eq(calc.display, '0', 'backspace recovers from Error');
})();

// ===========================================================================
// 11. Chained real-world calculations
// ===========================================================================

seq('15+4*2/4=', '9.5');      // ((15+4)*2)/4 = 9.5
seq('100*2+50=', '250');
seq('7-2*3=', '15');          // (7-2)*3
seq('12.5*4=', '50');
seq('3.3+3.3+3.4=', '10');
seq('999999*999999=', '999998000001');     // 12-digit product fits in fixed form
seq('1000000*1000000=', '1e12');           // 10^12 is 13 digits -> exponential
// 9999999*9999999 overflows 12 digits -> exponential, not garbage
(() => {
  const calc = new Calculator();
  calc.sequence('9999999*9999999=');
  ok(/e/.test(calc.display) || calc.display === 'Error', 'huge product renders as exp/Error, not noise: ' + calc.display);
})();

// ===========================================================================
// 12. Input guards and immutability-ish behaviour
// ===========================================================================

ok((() => { try { new Calculator().inputDigit('a'); return false; } catch (e) { return true; } })(),
   'inputDigit rejects non-digits');
ok((() => { try { new Calculator().chooseOperator('x'); return false; } catch (e) { return true; } })(),
   'chooseOperator rejects unknown ops');
ok((() => { try { new Calculator().press('Z'); return false; } catch (e) { return true; } })(),
   'press rejects unknown keys');

// Digit cap: can't type more than maxDigits significant digits
(() => {
  const calc = new Calculator({ maxDigits: 5 });
  calc.sequence('1234567');
  eq(calc.display, '12345', 'maxDigits caps entry length');
})();

// press() returns the calculator for chaining
(() => {
  const calc = new Calculator();
  ok(calc.press('5') === calc, 'press returns the instance');
  ok(calc.inputDigit('5') === calc, 'inputDigit returns the instance');
})();

// A started-fresh calculator after equals: typing replaces the result
(() => {
  const calc = new Calculator();
  calc.sequence('2+3=');       // 5
  calc.sequence('7');          // typing a digit starts fresh after =
  eq(calc.display, '7', 'digit after = starts a new number');
})();

// After "=", pressing an operator continues from the result
(() => {
  const calc = new Calculator();
  calc.sequence('2+3=');       // 5
  calc.sequence('*2=');        // 5 * 2 = 10
  eq(calc.display, '10', 'operator after = continues from the result');
})();

// ===========================================================================
// Summary
// ===========================================================================

console.log('');
console.log(`calculator-core — ${passed} passed, ${failed} failed  (${passed + failed} checks)`);
if (failed > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('All checks passed. ✓');
}
