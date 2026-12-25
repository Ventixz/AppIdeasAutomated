'use strict';
/*
 * tests.js — unit tests for Blip, the from-scratch CHIP-8 emulator.
 *
 * A CHIP-8 interpreter has an unusually objective oracle: every one of the 35
 * opcodes has precisely-specified semantics (registers, memory, flags, the
 * display), so the suite below computes the expected state BY HAND for each
 * instruction and asserts the VM matches. It also assembles known programs and
 * checks the exact bytes, round-trips the disassembler, and runs whole hand-
 * assembled programs to a known display / register result.
 *
 *   node tests.js
 */

const { CHIP8, assemble, disassemble, disOne, makeRng, FONT_START } = require('./blip-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; fails.push(msg); console.log('  ✗ ' + msg); }
}
function eq(a, b, msg) { ok(a === b, `${msg} (expected ${b}, got ${a})`); }
function group(name) { console.log('• ' + name); }

// A machine preloaded with a flat array of raw bytes and run `steps` times.
function withProgram(bytes, steps = 1, opts) {
  const vm = new CHIP8(opts);
  vm.load(bytes);
  for (let i = 0; i < steps; i++) vm.step();
  return vm;
}

// ── Load / fetch / reset ──────────────────────────────────────────────────────
group('machine setup');
{
  const vm = new CHIP8();
  eq(vm.pc, 0x200, 'PC starts at 0x200');
  eq(vm.I, 0, 'I starts at 0');
  eq(vm.sp, 0, 'SP starts at 0');
  // Font loaded at 0x50, digit "0" is F0 90 90 90 F0.
  eq(vm.memory[FONT_START], 0xF0, 'font byte 0 loaded');
  eq(vm.memory[FONT_START + 4], 0xF0, 'font byte 4 loaded');
  ok(vm.display.every((p) => p === 0), 'display starts blank');

  vm.load([0x12, 0x34]);
  eq(vm.memory[0x200], 0x12, 'program byte loaded at 0x200');
  eq(vm.memory[0x201], 0x34, 'program byte loaded at 0x201');
}

// ── 6XNN / 7XNN / ANNN — immediates ─────────────────────────────────────────
group('LD / ADD immediate, LD I');
{
  let vm = withProgram([0x6A, 0x2A], 1);       // LD VA, 0x2A
  eq(vm.V[0xA], 0x2A, '6XNN loads immediate');
  eq(vm.pc, 0x202, 'PC advanced by 2');

  vm = withProgram([0x60, 0xFF, 0x70, 0x02], 2); // LD V0,0xFF ; ADD V0,2
  eq(vm.V[0], 0x01, '7XNN wraps (0xFF + 2 = 0x01)');
  eq(vm.V[0xF], 0, '7XNN does NOT touch VF');

  vm = withProgram([0xA2, 0xF0], 1);           // LD I, 0x2F0
  eq(vm.I, 0x2F0, 'ANNN loads I');
}

// ── 8XY_ ALU, with hand-computed flags ──────────────────────────────────────
group('8XY_ ALU and flags');
{
  // OR / AND / XOR
  let vm = withProgram([0x60, 0b1100, 0x61, 0b1010, 0x80, 0x11], 3); // V0|=V1
  eq(vm.V[0], 0b1110, '8XY1 OR');
  vm = withProgram([0x60, 0b1100, 0x61, 0b1010, 0x80, 0x12], 3);
  eq(vm.V[0], 0b1000, '8XY2 AND');
  vm = withProgram([0x60, 0b1100, 0x61, 0b1010, 0x80, 0x13], 3);
  eq(vm.V[0], 0b0110, '8XY3 XOR');

  // ADD with carry
  vm = withProgram([0x60, 200, 0x61, 100, 0x80, 0x14], 3);
  eq(vm.V[0], (300 & 0xFF), '8XY4 ADD result wraps to 44');
  eq(vm.V[0xF], 1, '8XY4 sets VF=1 on carry');
  vm = withProgram([0x60, 10, 0x61, 20, 0x80, 0x14], 3);
  eq(vm.V[0], 30, '8XY4 no carry result');
  eq(vm.V[0xF], 0, '8XY4 VF=0 without carry');

  // SUB (VF = NOT borrow)
  vm = withProgram([0x60, 20, 0x61, 5, 0x80, 0x15], 3);
  eq(vm.V[0], 15, '8XY5 SUB result');
  eq(vm.V[0xF], 1, '8XY5 VF=1 when Vx>=Vy (no borrow)');
  vm = withProgram([0x60, 5, 0x61, 20, 0x80, 0x15], 3);
  eq(vm.V[0], (5 - 20) & 0xFF, '8XY5 SUB underflow wraps (241)');
  eq(vm.V[0xF], 0, '8XY5 VF=0 on borrow');

  // SUBN (Vx = Vy - Vx)
  vm = withProgram([0x60, 5, 0x61, 20, 0x80, 0x17], 3);
  eq(vm.V[0], 15, '8XY7 SUBN result (20-5)');
  eq(vm.V[0xF], 1, '8XY7 VF=1 when Vy>=Vx');

  // SHR / SHL — with the original VIP quirk (operates on Vy, writes Vx).
  vm = withProgram([0x61, 0b0000_0101, 0x80, 0x16], 2, { quirks: { shiftUsesVy: true } });
  eq(vm.V[0], 0b0000_0010, '8XY6 SHR (VIP): Vx = Vy>>1');
  eq(vm.V[0xF], 1, '8XY6 SHR VF = shifted-out LSB');
  vm = withProgram([0x61, 0b1000_0001, 0x80, 0x1E], 2, { quirks: { shiftUsesVy: true } });
  eq(vm.V[0], 0b0000_0010, '8XYE SHL (VIP): Vx = Vy<<1 (wraps)');
  eq(vm.V[0xF], 1, '8XYE SHL VF = shifted-out MSB');

  // SHR without the quirk (modern CHIP-48): shifts Vx in place.
  vm = withProgram([0x60, 0b0000_0101, 0x80, 0x16], 2, { quirks: { shiftUsesVy: false } });
  eq(vm.V[0], 0b0000_0010, '8XY6 SHR (modern): Vx = Vx>>1');
  eq(vm.V[0xF], 1, '8XY6 modern VF correct');

  // VF-as-destination edge case: when x === F the flag wins, not the result.
  vm = withProgram([0x6F, 10, 0x61, 20, 0x8F, 0x14], 3); // ADD VF, V1 (10+20=30, no carry)
  eq(vm.V[0xF], 0, '8XY4 with x=F: VF holds the carry flag, not the sum');
}

// ── 3/4/5/9 — skips ─────────────────────────────────────────────────────────
group('skip instructions');
{
  let vm = withProgram([0x60, 0x42, 0x30, 0x42], 2); // LD V0,0x42 ; SE V0,0x42
  eq(vm.pc, 0x206, '3XNN skips when equal');
  vm = withProgram([0x60, 0x42, 0x30, 0x43], 2);
  eq(vm.pc, 0x204, '3XNN does not skip when unequal');
  vm = withProgram([0x60, 0x42, 0x40, 0x43], 2); // SNE
  eq(vm.pc, 0x206, '4XNN skips when unequal');
  vm = withProgram([0x60, 1, 0x61, 1, 0x50, 0x10], 3); // SE V0,V1
  eq(vm.pc, 0x208, '5XY0 skips when Vx==Vy');
  vm = withProgram([0x60, 1, 0x61, 2, 0x90, 0x10], 3); // SNE V0,V1
  eq(vm.pc, 0x208, '9XY0 skips when Vx!=Vy');
}

// ── 1/2/00EE — jumps, calls, stack ───────────────────────────────────────────
group('jumps, calls, stack');
{
  let vm = withProgram([0x12, 0x08], 1); // JP 0x208
  eq(vm.pc, 0x208, '1NNN jumps');

  // CALL then RET.
  vm = new CHIP8();
  vm.load([
    0x22, 0x06,  // 0x200: CALL 0x206
    0x00, 0x00,  // 0x202: (return target region)
    0x12, 0x02,  // 0x204: JP 0x202
    0x00, 0xEE,  // 0x206: RET
  ]);
  vm.step();                       // CALL
  eq(vm.pc, 0x206, 'CALL jumps to target');
  eq(vm.sp, 1, 'CALL pushes return address');
  eq(vm.stack[0], 0x202, 'return address is instruction after CALL');
  vm.step();                       // RET
  eq(vm.pc, 0x202, 'RET pops and returns');
  eq(vm.sp, 0, 'RET pops the stack');

  // BNNN jump with V0.
  vm = withProgram([0x60, 0x04, 0xB2, 0x00], 2); // LD V0,4 ; JP V0,0x200
  eq(vm.pc, 0x204, 'BNNN adds V0 to the address');

  // Stack underflow traps rather than crashing.
  vm = withProgram([0x00, 0xEE], 1);
  ok(vm.halted, 'RET with empty stack traps (halts)');
}

// ── timers, DT/ST, FX0A ───────────────────────────────────────────────────────
group('timers and key wait');
{
  let vm = withProgram([0x60, 0x05, 0xF0, 0x15], 2); // LD V0,5 ; LD DT,V0
  eq(vm.delay, 5, 'FX15 sets the delay timer');
  vm.tick60hz(); vm.tick60hz();
  eq(vm.delay, 3, 'tick60hz decrements the delay timer');
  // FX07 reads it back.
  vm.load([0xF1, 0x07]); vm.delay = 9; vm.step();
  eq(vm.V[1], 9, 'FX07 reads the delay timer');

  vm = withProgram([0x60, 7, 0xF0, 0x18], 2); // LD ST,V0
  eq(vm.sound, 7, 'FX18 sets the sound timer');
  ok(vm.beeping, 'beeping is true while sound timer > 0');

  // FX0A blocks until a key, then stores it.
  vm = withProgram([0xF3, 0x0A], 1);
  eq(vm.waitingForKey, 3, 'FX0A sets waiting-for-key register');
  ok(vm.step() === false, 'VM is blocked while waiting for a key');
  vm.keyDown(0xC);
  eq(vm.V[3], 0xC, 'FX0A stores the pressed key');
  eq(vm.waitingForKey, -1, 'FX0A clears the wait after a press');
}

// ── EX9E / EXA1 — keyboard skips ──────────────────────────────────────────────
group('keyboard skip');
{
  let vm = new CHIP8();
  vm.load([0x60, 0x0A, 0xE0, 0x9E, 0x00, 0x00]); // LD V0,0xA ; SKP V0
  vm.step();
  vm.keyDown(0xA);
  vm.step();
  eq(vm.pc, 0x206, 'EX9E skips when the key is down');

  vm = new CHIP8();
  vm.load([0x60, 0x0A, 0xE0, 0xA1]); // SKNP V0, key not pressed
  vm.step(); vm.step();
  eq(vm.pc, 0x206, 'EXA1 skips when the key is up');
}

// ── FX1E / FX29 / FX33 — I ops, font, BCD ─────────────────────────────────────
group('I arithmetic, font, BCD');
{
  let vm = withProgram([0xA3, 0x00, 0x60, 0x10, 0xF0, 0x1E], 3); // LD I,0x300 ; LD V0,16 ; ADD I,V0
  eq(vm.I, 0x310, 'FX1E adds Vx to I');

  // FX29: I points at the font sprite for the digit.
  vm = withProgram([0x60, 0x0B, 0xF0, 0x29], 2); // digit B → FONT_START + 11*5
  eq(vm.I, FONT_START + 0xB * 5, 'FX29 points I at the right font glyph');

  // FX33: BCD of 234 → [2,3,4] at I, I+1, I+2.
  vm = new CHIP8();
  vm.load([0xA4, 0x00, 0x60, 234, 0xF0, 0x33]); // LD I,0x400 ; LD V0,234 ; LD B,V0
  vm.step(); vm.step(); vm.step();
  eq(vm.memory[0x400], 2, 'BCD hundreds digit');
  eq(vm.memory[0x401], 3, 'BCD tens digit');
  eq(vm.memory[0x402], 4, 'BCD units digit');
}

// ── FX55 / FX65 — register store/load, with the I-increment quirk ────────────
group('register store / load');
{
  // Store V0..V3, then load them back into V4..V7 to confirm memory round-trips.
  let vm = new CHIP8();
  vm.load([
    0x60, 0xDE, 0x61, 0xAD, 0x62, 0xBE, 0x63, 0xEF, // V0..V3 = DE AD BE EF
    0xA5, 0x00,                                     // LD I, 0x500
    0xF3, 0x55,                                     // LD [I], V3  (store V0..V3)
  ]);
  for (let i = 0; i < 6; i++) vm.step();
  eq(vm.memory[0x500], 0xDE, 'FX55 stores V0');
  eq(vm.memory[0x503], 0xEF, 'FX55 stores V3');
  eq(vm.I, 0x504, 'FX55 (VIP quirk) increments I by X+1');

  // Load them back. (Write memory AFTER load() — load() resets RAM.)
  vm = new CHIP8();
  vm.load(assemble('LD I, 0x600\nLD V2, [I]'));
  vm.memory[0x600] = 0x11; vm.memory[0x601] = 0x22; vm.memory[0x602] = 0x33;
  vm.step(); vm.step();
  eq(vm.V[0], 0x11, 'FX65 loads V0');
  eq(vm.V[2], 0x33, 'FX65 loads V2');

  // SCHIP behaviour: I unchanged.
  vm = new CHIP8({ quirks: { loadStoreIncrI: false } });
  vm.load(assemble('LD V0, 0xAA\nLD I, 0x500\nLD [I], V0'));
  vm.step(); vm.step(); vm.step();
  eq(vm.I, 0x500, 'FX55 with loadStoreIncrI=false leaves I unchanged');
}

// ── DXYN — drawing, XOR, collision, wrap/clip ────────────────────────────────
group('display: DRW, collision, clipping');
{
  // Draw the "0" font glyph at (0,0); it should light exactly its set bits.
  let vm = new CHIP8();
  vm.load(assemble('LD V0, 0\nLD I, 0x50\nDRW V0, V0, 5')); // font 0 at (0,0)
  vm.step(); vm.step(); vm.step();
  // font "0" = F0 90 90 90 F0 → top row 11110000.
  eq(vm.display[0], 1, 'DRW lights sprite pixel (0,0)');
  eq(vm.display[3], 1, 'DRW lights sprite pixel (3,0)');
  eq(vm.display[4], 0, 'DRW leaves unset bit (4,0) dark');
  eq(vm.V[0xF], 0, 'DRW sets VF=0 when nothing was already lit');

  // Draw the same sprite again at the same place → full collision, screen clears.
  vm.load(assemble('LD V0, 0\nLD I, 0x50\nDRW V0, V0, 5\nDRW V0, V0, 5'));
  vm.step(); vm.step(); vm.step(); vm.step();
  eq(vm.V[0xF], 1, 'DRW sets VF=1 on collision (overdrawn sprite)');
  ok(vm.display.every((p) => p === 0), 'XOR drawing the same sprite twice clears it');

  // Count lit pixels of the "0" glyph: F0,90,90,90,F0 = 4+2+2+2+4 = 14.
  vm = new CHIP8();
  vm.load(assemble('LD V0, 0\nLD I, 0x50\nDRW V0, V0, 5'));
  vm.run(10);
  let lit = 0; for (const p of vm.display) lit += p;
  eq(lit, 14, 'font "0" lights exactly 14 pixels');

  // Clipping: a sprite starting at x=62 clips its right half (does not wrap).
  vm = new CHIP8({ quirks: { clipSprites: true } });
  vm.load(assemble('LD V0, 62\nLD V1, 0\nLD I, 0x300\nDRW V0, V1, 1'));
  vm.memory[0x300] = 0xFF; // a full 8-pixel row (set AFTER load, which resets RAM)
  vm.run(10);
  eq(vm.display[0 * 64 + 62], 1, 'clip: pixel at x=62 drawn');
  eq(vm.display[0 * 64 + 63], 1, 'clip: pixel at x=63 drawn');
  eq(vm.display[0 * 64 + 0], 0, 'clip: pixel does NOT wrap to x=0');

  // 00E0 CLS blanks everything.
  vm.load(assemble('LD V0, 0\nLD I, 0x50\nDRW V0, V0, 5\nCLS'));
  vm.run(10);
  ok(vm.display.every((p) => p === 0), '00E0 CLS clears the display');
}

// ── CXNN — deterministic RNG via injection ───────────────────────────────────
group('RND with injected PRNG');
{
  const rng = makeRng(12345);
  const first = rng();                  // peek the first value this seed yields
  const vm = new CHIP8({ rng: makeRng(12345) });
  vm.load(assemble('RND V0, 0xFF'));
  vm.step();
  eq(vm.V[0], first, 'CXNN returns rng() & NN (deterministic with a seed)');

  const vm2 = new CHIP8({ rng: () => 0xAB });
  vm2.load(assemble('RND V1, 0x0F'));
  vm2.step();
  eq(vm2.V[1], 0x0B, 'CXNN masks the random byte with NN');
}

// ── assembler: exact byte output ──────────────────────────────────────────────
group('assembler → exact bytes');
{
  const cases = [
    ['CLS',             [0x00, 0xE0]],
    ['RET',             [0x00, 0xEE]],
    ['JP 0x234',        [0x12, 0x34]],
    ['CALL 0x234',      [0x22, 0x34]],
    ['SE V1, 0x20',     [0x31, 0x20]],
    ['SNE VA, 0xFF',    [0x4A, 0xFF]],
    ['SE V1, V2',       [0x51, 0x20]],
    ['LD V3, 0x2A',     [0x63, 0x2A]],
    ['ADD V3, 0x01',    [0x73, 0x01]],
    ['LD V1, V2',       [0x81, 0x20]],
    ['OR V1, V2',       [0x81, 0x21]],
    ['AND V1, V2',      [0x81, 0x22]],
    ['XOR V1, V2',      [0x81, 0x23]],
    ['ADD V1, V2',      [0x81, 0x24]],
    ['SUB V1, V2',      [0x81, 0x25]],
    ['SHR V1',          [0x81, 0x16]],
    ['SUBN V1, V2',     [0x81, 0x27]],
    ['SHL V1',          [0x81, 0x1E]],
    ['SNE V1, V2',      [0x91, 0x20]],
    ['LD I, 0x300',     [0xA3, 0x00]],
    ['JP V0, 0x300',    [0xB3, 0x00]],
    ['RND V5, 0xF0',    [0xC5, 0xF0]],
    ['DRW V1, V2, 5',   [0xD1, 0x25]],
    ['SKP VE',          [0xEE, 0x9E]],
    ['SKNP VE',         [0xEE, 0xA1]],
    ['LD V7, DT',       [0xF7, 0x07]],
    ['LD V7, K',        [0xF7, 0x0A]],
    ['LD DT, V7',       [0xF7, 0x15]],
    ['LD ST, V7',       [0xF7, 0x18]],
    ['ADD I, V7',       [0xF7, 0x1E]],
    ['LD F, V7',        [0xF7, 0x29]],
    ['LD B, V7',        [0xF7, 0x33]],
    ['LD [I], V7',      [0xF7, 0x55]],
    ['LD V7, [I]',      [0xF7, 0x65]],
  ];
  let allExact = true;
  for (const [src, bytes] of cases) {
    const out = assemble(src);
    const got = Array.from(out);
    const good = got.length === bytes.length && got.every((b, i) => b === bytes[i]);
    if (!good) { allExact = false; console.log(`    ✗ "${src}" → ${got.map((b)=>b.toString(16))} ≠ ${bytes.map((b)=>b.toString(16))}`); }
  }
  ok(allExact, `assembler emits exact bytes for all ${cases.length} mnemonic forms`);
}

// ── assembler: labels, .org, .db ──────────────────────────────────────────────
group('assembler: labels, .org, .db');
{
  const out = assemble(`
      JP start        ; 0x200
    data:
      .db 0xDE, 0xAD   ; 0x202..0x203
    start:
      LD I, data       ; 0x204
  `);
  // JP start → start is at 0x204 → 0x12 0x04.
  eq(out[0], 0x12, 'label forward-ref: JP high byte');
  eq(out[1], 0x04, 'label resolves to 0x204');
  eq(out[2], 0xDE, '.db emits raw byte 0xDE');
  eq(out[3], 0xAD, '.db emits raw byte 0xAD');
  // LD I, data → data at 0x202 → 0xA2 0x02.
  eq(out[4], 0xA2, 'LD I,label high byte');
  eq(out[5], 0x02, 'LD I,label resolves to 0x202');

  const org = assemble('.org 0x300\nCLS');
  eq(org.length, 2, '.org with a single instruction emits 2 bytes');
  eq(org[0], 0x00, '.org then CLS');
}

// ── disassembler round-trip ───────────────────────────────────────────────────
group('disassembler');
{
  eq(disOne(0x00E0), 'CLS', 'dis 00E0');
  eq(disOne(0xD125), 'DRW V1, V2, 5', 'dis DXYN');
  eq(disOne(0xF765), 'LD V7, [I]', 'dis FX65');
  eq(disOne(0xA300), 'LD I, 0x300', 'dis ANNN');
  // Reassembling a disassembled instruction yields the same opcode.
  let roundOk = true;
  for (const op of [0x00E0, 0x1234, 0x6A2A, 0x8125, 0xD125, 0xA300, 0xF733]) {
    const text = disOne(op);
    const re = assemble(text);
    const back = (re[0] << 8) | re[1];
    if (back !== op) { roundOk = false; console.log(`    ✗ 0x${op.toString(16)} → "${text}" → 0x${back.toString(16)}`); }
  }
  ok(roundOk, 'disassemble → assemble round-trips to the same opcode');
}

// ── whole-program integration: a loop that sums 1..10 ────────────────────────
group('integration: sum 1..10 with a loop');
{
  // V0 = running sum, V1 = counter 1..10. Loop while V1 != 11.
  const vm = new CHIP8();
  vm.load(assemble(`
      LD V0, 0          ; sum = 0
      LD V1, 1          ; i = 1
    loop:
      ADD V0, V1        ; sum += i
      ADD V1, 1         ; i++
      SE V1, 11         ; if i == 11 skip the jump (exit)
      JP loop
      LD V2, 0xEE       ; sentinel so we can see we exited
    halt:
      JP halt           ; spin forever (CHIP-8 idiom for "done")
  `));
  vm.run(1000);
  eq(vm.V[0], 55, 'loop computes 1+2+...+10 = 55');
  eq(vm.V[2], 0xEE, 'program reaches the exit sentinel');
  ok(!vm.halted, 'program ran without trapping');
}

// ── integration: draw the digits of 137 via BCD + font sprites ───────────────
group('integration: BCD + font rendering');
{
  // Compute BCD of 137, then DRW each digit's font glyph side by side.
  const vm = new CHIP8();
  vm.load(assemble(`
      LD V0, 137
      LD I, 0x400
      LD B, V0           ; mem[0x400..0x402] = 1,3,7
      LD V3, [I]         ; V0=1, V1=3, V2=7  (loadStore loads V0..V3; V3=mem[0x403]=0)
      ; draw digit 0 (hundreds) at x=0
      LD F, V0
      LD V5, 0           ; x
      LD V6, 0           ; y
      DRW V5, V6, 5
      ; draw digit 1 (tens) at x=5
      LD F, V1
      LD V5, 5
      DRW V5, V6, 5
      ; draw digit 2 (units) at x=10
      LD F, V2
      LD V5, 10
      DRW V5, V6, 5
    halt:
      JP halt
  `));
  vm.run(1000);
  eq(vm.V[0], 1, 'BCD hundreds -> V0 = 1');
  eq(vm.V[1], 3, 'BCD tens -> V1 = 3');
  eq(vm.V[2], 7, 'BCD units -> V2 = 7');
  // The "1" glyph (0x20,0x60,0x20,0x20,0x70) lights 1+2+1+1+3 = 8 pixels.
  let lit = 0; for (const p of vm.display) lit += p;
  ok(lit > 0, 'something was drawn to the display');
  ok(!vm.halted, 'BCD+font program ran without trapping');
}

// ── trap handling ─────────────────────────────────────────────────────────────
group('illegal opcode trapping');
{
  const vm = new CHIP8();
  vm.load([0x81, 0x2A]); // 8XYA is not a valid ALU op
  vm.step();
  ok(vm.halted, 'illegal ALU nibble traps');
  const vm2 = new CHIP8();
  vm2.load([0xF0, 0x99]); // bogus FX opcode
  vm2.step();
  ok(vm2.halted, 'illegal FX opcode traps');
}

// ── summary ───────────────────────────────────────────────────────────────────
console.log(`\nblip tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) { console.log('FAILURES:\n  - ' + fails.join('\n  - ')); process.exit(1); }
process.exit(0);
