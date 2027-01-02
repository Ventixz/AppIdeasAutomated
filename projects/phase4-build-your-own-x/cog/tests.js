'use strict';
/*
 * tests.js — unit tests for Cog, the from-scratch stack-based bytecode VM.
 *
 * A VM is only trustworthy if its output is fully determined by its instruction
 * semantics, so every case here is anchored to an OBJECTIVE oracle, never to
 * Cog's own behaviour:
 *
 *   - the byte ENCODING is asserted byte-for-byte (opcode + little-endian int32);
 *   - assemble → disassemble → assemble ROUND-TRIPS to identical bytes;
 *   - each arithmetic / comparison / logic op is checked against plain JS;
 *   - DIV/MOD are checked to truncate toward zero (C semantics), incl. negatives;
 *   - whole programs compute HAND-COMPUTED numbers (42, 5050, 10!, fib(20), gcd);
 *   - malformed assembly and illegal runtime states raise the right errors.
 *
 *   node tests.js
 */

const C = require('./cog-core.js');
const { EXAMPLES, byName } = require('./examples.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); console.log('  ✗ ' + msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`); }
function group(name) { console.log('• ' + name); }
function throws(fn, rx, msg) {
  let e = null;
  try { fn(); } catch (err) { e = err; }
  ok(e != null && (!rx || rx.test(e.message)), `${msg} (got ${e ? e.message : 'no error'})`);
}

// ── 1. BYTE ENCODING — asserted against the spec, not the code ────────────────
group('encoding — opcode byte + little-endian int32 operands');
{
  const { code } = C.assemble('PUSH 6\nPUSH 7\nMUL\nPRINT\nHALT');
  // PUSH(5) PUSH(5) MUL(1) PRINT(1) HALT(1) = 13 bytes
  eq(code.length, 13, 'program assembles to the exact expected byte length');
  eq(code[0], C.NAME_TO_OP.PUSH.code, 'first byte is the PUSH opcode');
  eq(code[1], 6, 'low byte of the operand 6');
  eq(code[2], 0, 'operand is little-endian: next byte is 0');
  eq(code[3], 0, 'operand byte 2 is 0');
  eq(code[4], 0, 'operand byte 3 is 0');
  eq(code[5], C.NAME_TO_OP.PUSH.code, 'second instruction is PUSH again');
  eq(code[10], C.NAME_TO_OP.MUL.code, 'MUL opcode at offset 10');
  eq(code[12], C.NAME_TO_OP.HALT.code, 'HALT opcode at the end');
}
{
  // Negative operands encode as two's-complement little-endian.
  const { code } = C.assemble('PUSH -1\nHALT');
  eq(code[1], 0xff, 'PUSH -1 → 0xff ...');
  eq(code[2], 0xff, '... 0xff ...');
  eq(code[3], 0xff, '... 0xff ...');
  eq(code[4], 0xff, '... 0xff (all ones)');
}
{
  // Hex literals are accepted.
  const r = C.run('PUSH 0x2A\nPRINT\nHALT');
  eq(r.output[0], 42, '0x2A assembles and runs as 42');
}

// ── 2. LABELS resolve to byte addresses ───────────────────────────────────────
group('assembler — labels resolve to absolute byte offsets');
{
  const prog = C.assemble('start:\nJMP start\nHALT');
  eq(prog.labels.start, 0, 'a label at the top resolves to address 0');
  // JMP start → operand must be 0, little-endian
  eq(prog.code[0], C.NAME_TO_OP.JMP.code, 'first instruction is JMP');
  eq(prog.code[1], 0, 'JMP target operand is 0 (start)');
}
{
  const prog = C.assemble('PUSH 1\nPOP\ntarget:\nHALT');
  // PUSH(5) POP(1) → target at offset 6
  eq(prog.labels.target, 6, 'a label after PUSH;POP resolves to offset 6');
}

// ── 3. DISASSEMBLE ROUND-TRIP — byte-for-byte ────────────────────────────────
group('disassembler — assemble(disassemble(x)) is byte-identical');
for (const ex of EXAMPLES) {
  const a = C.assemble(ex.source);
  const text = C.toAssembly(a);           // numeric jump targets
  const b = C.assemble(text);
  let same = a.code.length === b.code.length;
  for (let i = 0; same && i < a.code.length; i++) same = a.code[i] === b.code[i];
  ok(same, `round-trip is byte-identical for "${ex.name}"`);
}

// ── 4. ARITHMETIC & STACK OPS — against plain JS ──────────────────────────────
group('arithmetic, comparison, logic and stack ops');
function top(src) { return C.run(src + '\nHALT').result; }
eq(top('PUSH 3\nPUSH 4\nADD'), 7, '3 + 4 = 7');
eq(top('PUSH 10\nPUSH 3\nSUB'), 7, '10 - 3 = 7 (operands in source order)');
eq(top('PUSH 6\nPUSH 7\nMUL'), 42, '6 * 7 = 42');
eq(top('PUSH 17\nPUSH 5\nDIV'), 3, '17 / 5 = 3 (integer)');
eq(top('PUSH 17\nPUSH 5\nMOD'), 2, '17 % 5 = 2');
eq(top('PUSH 5\nNEG'), -5, 'NEG negates the top');
// Truncation toward zero (C semantics), including negatives.
eq(top('PUSH -17\nPUSH 5\nDIV'), -3, '-17 / 5 truncates toward zero to -3');
eq(top('PUSH -17\nPUSH 5\nMOD'), -2, '-17 % 5 = -2 (sign of dividend)');
eq(top('PUSH 17\nPUSH -5\nDIV'), -3, '17 / -5 = -3');
eq(top('PUSH 17\nPUSH -5\nMOD'), 2, '17 % -5 = 2');
// Stack shuffles.
eq(top('PUSH 1\nPUSH 2\nSWAP\nSUB'), 1, 'SWAP then SUB: 2 - 1 = 1');
eq(top('PUSH 9\nDUP\nADD'), 18, 'DUP then ADD doubles the top');
eq(top('PUSH 5\nPUSH 2\nOVER\nADD'), 7, 'OVER copies the second item (5) above 2, then 2+5=7');
// Comparisons → 1/0.
eq(top('PUSH 3\nPUSH 4\nLT'), 1, '3 < 4 is 1');
eq(top('PUSH 4\nPUSH 4\nLT'), 0, '4 < 4 is 0');
eq(top('PUSH 4\nPUSH 4\nEQ'), 1, '4 == 4 is 1');
eq(top('PUSH 4\nPUSH 5\nNE'), 1, '4 != 5 is 1');
eq(top('PUSH 7\nPUSH 4\nGE'), 1, '7 >= 4 is 1');
// Logic treats non-zero as true.
eq(top('PUSH 0\nPUSH 5\nAND'), 0, '0 AND 5 is 0');
eq(top('PUSH 3\nPUSH 5\nAND'), 1, '3 AND 5 is 1');
eq(top('PUSH 0\nPUSH 0\nOR'), 0, '0 OR 0 is 0');
eq(top('PUSH 0\nNOT'), 1, 'NOT 0 is 1');
eq(top('PUSH 42\nNOT'), 0, 'NOT (non-zero) is 0');

// ── 5. CONTROL FLOW & SUBROUTINES — whole-program oracles ─────────────────────
group('whole programs compute hand-computed results');
for (const ex of EXAMPLES) {
  const r = C.run(ex.source);
  eq(r.output[0], ex.expect, `${ex.name} ("${ex.title}") prints ${ex.expect}`);
  eq(r.result, ex.expect, `${ex.name} also leaves ${ex.expect} on top of the stack`);
}
{
  // A conditional both ways through the same code.
  const absSrc = (n) => `PUSH ${n}\nDUP\nPUSH 0\nLT\nJZ pos\nNEG\npos:\nPRINT\nHALT`;
  eq(C.run(absSrc(-7)).output[0], 7, 'abs(-7) = 7 via a conditional NEG');
  eq(C.run(absSrc(7)).output[0], 7, 'abs(7) = 7 takes the other branch');
}
{
  // PRINT leaves its value on the stack, so several PRINTs accumulate output.
  const r = C.run('PUSH 1\nPRINT\nPUSH 2\nPRINT\nPUSH 3\nPRINT\nHALT');
  eq(JSON.stringify(r.output), '[1,2,3]', 'multiple PRINTs accumulate in order');
}

// ── 6. THE VM STEPS DETERMINISTICALLY ─────────────────────────────────────────
group('single-step execution and snapshots');
{
  const vm = new C.VM(C.assemble('PUSH 2\nPUSH 3\nADD\nHALT'));
  let s = vm.snapshot();
  eq(s.ip, 0, 'starts at ip 0');
  eq(s.stack.length, 0, 'starts with an empty stack');
  s = vm.step(); eq(JSON.stringify(s.stack), '[2]', 'after PUSH 2 the stack is [2]');
  s = vm.step(); eq(JSON.stringify(s.stack), '[2,3]', 'after PUSH 3 the stack is [2,3]');
  s = vm.step(); eq(JSON.stringify(s.stack), '[5]', 'after ADD the stack is [5]');
  s = vm.step(); eq(s.halted, true, 'after HALT the machine is halted');
  // Stepping a halted machine is a safe no-op.
  const before = vm.steps; vm.step();
  eq(vm.steps, before, 'stepping a halted machine does not advance');
}
{
  // Falling off the end of the code halts (no explicit HALT needed).
  const r = C.run('PUSH 99');
  eq(r.result, 99, 'running off the end halts cleanly, leaving the result');
}

// ── 7. ERRORS — malformed assembly and illegal runtime states ─────────────────
group('assembler errors');
throws(() => C.assemble('FOO 1'), /unknown instruction/, 'unknown mnemonic is rejected');
throws(() => C.assemble('PUSH'), /takes 1 operand/, 'PUSH with no operand is rejected');
throws(() => C.assemble('ADD 1'), /takes 0 operand/, 'ADD with an operand is rejected');
throws(() => C.assemble('JMP nowhere\nHALT'), /undefined label/, 'a jump to an undefined label is rejected');
throws(() => C.assemble('a:\na:\nHALT'), /duplicate label/, 'a duplicate label is rejected');
throws(() => C.assemble('PUSH 9999999999\nHALT'), /out of int32 range/, 'an out-of-range operand is rejected');

group('runtime errors');
throws(() => C.run('ADD\nHALT'), /stack underflow/, 'ADD on an empty stack underflows');
throws(() => C.run('PUSH 1\nPUSH 0\nDIV\nHALT'), /division by zero/, 'division by zero is caught');
throws(() => C.run('PUSH 1\nPUSH 0\nMOD\nHALT'), /modulo by zero/, 'modulo by zero is caught');
throws(() => C.run('RET\nHALT'), /no caller frame/, 'RET with no caller is caught');
throws(() => C.run('loop:\nJMP loop', { maxSteps: 1000 }), /step limit/, 'an infinite loop hits the step limit');
{
  // A bare opcode byte with no decode table entry is rejected at run time.
  const code = new Uint8Array([0xfe, 0x00]);
  throws(() => new C.VM({ code }).run(), /unknown opcode/, 'an unknown opcode byte is rejected');
}
{
  // CALL depth is bounded, so unbounded recursion fails safely.
  const runaway = 'CALL f, 0\nHALT\nf:\nCALL f, 0\nRET';
  throws(() => C.run(runaway, { maxDepth: 64 }), /call depth limit/, 'runaway recursion hits the depth limit');
}

// ── 8. LOCALS are per-frame, not global ───────────────────────────────────────
group('local slots are scoped to their call frame');
{
  // main stores 111 in local 0, calls f which stores 222 in *its* local 0,
  // returns, and main's local 0 must still be 111.
  const src = [
    '      PUSH 111',
    '      STORE 0',
    '      CALL f, 0',
    '      POP',
    '      LOAD 0',
    '      PRINT',
    '      HALT',
    'f:',
    '      PUSH 222',
    '      STORE 0',
    '      LOAD 0',
    '      RET',
  ].join('\n');
  const r = C.run(src);
  eq(r.output[0], 111, "a callee's locals do not clobber the caller's");
}

// ── summary ───────────────────────────────────────────────────────────────────
console.log(`\n${failed === 0 ? '✓ all' : '✗'} ${passed} passed, ${failed} failed`);
if (failed) { console.log('\nFailures:'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
