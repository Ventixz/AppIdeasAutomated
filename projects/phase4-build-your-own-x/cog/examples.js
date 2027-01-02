'use strict';
/*
 * examples.js — a set of Cog assembly programs with hand-computed expected
 * outputs, shared by the CLI, the test suite and the browser playground so all
 * three agree on exactly the same oracle. Runs in Node (CommonJS) and the
 * browser (window.CogExamples).
 */

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CogExamples = api;
})(typeof self !== 'undefined' ? self : this, function () {

  const EXAMPLES = [
    {
      name: 'arith',
      title: '6 × 7',
      expect: 42,
      source: [
        '; multiply two literals and print the result',
        'PUSH 6',
        'PUSH 7',
        'MUL',
        'PRINT',
        'HALT',
      ].join('\n'),
    },
    {
      name: 'sum',
      title: 'Σ 1..100',
      expect: 5050,
      source: [
        '; sum the integers 1..100 with a counted loop',
        '      PUSH 0',
        '      STORE 1        ; local 1 = sum = 0',
        '      PUSH 1',
        '      STORE 0        ; local 0 = i   = 1',
        'loop:',
        '      LOAD 0',
        '      PUSH 100',
        '      GT             ; i > 100 ?',
        '      JNZ end',
        '      LOAD 1',
        '      LOAD 0',
        '      ADD',
        '      STORE 1        ; sum += i',
        '      LOAD 0',
        '      PUSH 1',
        '      ADD',
        '      STORE 0        ; i += 1',
        '      JMP loop',
        'end:',
        '      LOAD 1',
        '      PRINT',
        '      HALT',
      ].join('\n'),
    },
    {
      name: 'fact',
      title: '10!  (recursive)',
      expect: 3628800,
      source: [
        '; recursive factorial: fact(n) = n<=1 ? 1 : n*fact(n-1)',
        '      PUSH 10',
        '      CALL fact, 1',
        '      PRINT',
        '      HALT',
        'fact:',
        '      LOAD 0',
        '      PUSH 1',
        '      LE             ; n <= 1 ?',
        '      JZ recurse',
        '      PUSH 1',
        '      RET            ; base case',
        'recurse:',
        '      LOAD 0         ; n',
        '      LOAD 0',
        '      PUSH 1',
        '      SUB            ; n-1',
        '      CALL fact, 1   ; fact(n-1)',
        '      MUL            ; n * fact(n-1)',
        '      RET',
      ].join('\n'),
    },
    {
      name: 'fib',
      title: 'fib(20)  (recursive)',
      expect: 6765,
      source: [
        '; naive recursive Fibonacci: fib(n) = n<2 ? n : fib(n-1)+fib(n-2)',
        '      PUSH 20',
        '      CALL fib, 1',
        '      PRINT',
        '      HALT',
        'fib:',
        '      LOAD 0',
        '      PUSH 2',
        '      LT             ; n < 2 ?',
        '      JZ rec',
        '      LOAD 0',
        '      RET',
        'rec:',
        '      LOAD 0',
        '      PUSH 1',
        '      SUB',
        '      CALL fib, 1    ; fib(n-1)',
        '      LOAD 0',
        '      PUSH 2',
        '      SUB',
        '      CALL fib, 1    ; fib(n-2)',
        '      ADD',
        '      RET',
      ].join('\n'),
    },
    {
      name: 'gcd',
      title: 'gcd(48, 36)',
      expect: 12,
      source: [
        '; Euclid: while b != 0: (a, b) = (b, a mod b)',
        '      PUSH 48',
        '      STORE 0        ; a',
        '      PUSH 36',
        '      STORE 1        ; b',
        'gloop:',
        '      LOAD 1',
        '      JZ gdone       ; b == 0 ?',
        '      LOAD 0',
        '      LOAD 1',
        '      MOD            ; t = a mod b',
        '      LOAD 1',
        '      STORE 0        ; a = b',
        '      STORE 1        ; b = t',
        '      JMP gloop',
        'gdone:',
        '      LOAD 0',
        '      PRINT',
        '      HALT',
      ].join('\n'),
    },
  ];

  const byName = {};
  for (const e of EXAMPLES) byName[e.name] = e;

  return { EXAMPLES, byName };
});
