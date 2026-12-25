'use strict';
/*
 * blip-core.js — Blip, a CHIP-8 emulator (virtual machine) written from scratch.
 *
 * Part of Source 4 — build-your-own-x — in the AppIdeasAutomated routine, built
 * from the "Build your own Emulator / Virtual Machine" category. CHIP-8 is the
 * canonical first emulator: an interpreted 8-bit virtual machine from the 1970s
 * (COSMAC VIP) with 35 instructions, 4K of memory, 16 registers, a 64×32
 * monochrome display and a 16-key hex keypad.
 *
 * This file is a self-contained, dependency-free implementation of three
 * pieces, with NO DOM and NO timers of its own (the host drives the clock):
 *
 *   • CHIP8      — the virtual machine: a fetch/decode/execute core that runs
 *                  every one of the 35 opcodes, with configurable "quirks" so
 *                  the famously-incompatible behaviours (shift, load/store,
 *                  jump) can match either the original COSMAC VIP or the later
 *                  CHIP-48/SCHIP interpreters.
 *   • assemble   — a tiny two-pass CHIP-8 assembler (labels, .org, .db) so you
 *                  can write programs in readable mnemonics instead of hex.
 *   • disassemble— the inverse, for tracing/debugging.
 *
 * Runs in Node (CommonJS) and the browser (window.Blip).
 */

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const MEM_SIZE    = 4096;   // 4 KiB of RAM
const PROG_START  = 0x200;  // programs load here (0x000–0x1FF is the interpreter)
const FONT_START  = 0x050;  // hex font sprites live here by convention
const DISPLAY_W   = 64;
const DISPLAY_H   = 32;
const STACK_SIZE  = 16;

// The 16 built-in 4×5 hex-digit sprites (0–F), 5 bytes each.
const FONTSET = [
  0xF0, 0x90, 0x90, 0x90, 0xF0, // 0
  0x20, 0x60, 0x20, 0x20, 0x70, // 1
  0xF0, 0x10, 0xF0, 0x80, 0xF0, // 2
  0xF0, 0x10, 0xF0, 0x10, 0xF0, // 3
  0x90, 0x90, 0xF0, 0x10, 0x10, // 4
  0xF0, 0x80, 0xF0, 0x10, 0xF0, // 5
  0xF0, 0x80, 0xF0, 0x90, 0xF0, // 6
  0xF0, 0x10, 0x20, 0x40, 0x40, // 7
  0xF0, 0x90, 0xF0, 0x90, 0xF0, // 8
  0xF0, 0x90, 0xF0, 0x10, 0xF0, // 9
  0xF0, 0x90, 0xF0, 0x90, 0x90, // A
  0xE0, 0x90, 0xE0, 0x90, 0xE0, // B
  0xF0, 0x80, 0x80, 0x80, 0xF0, // C
  0xE0, 0x90, 0x90, 0x90, 0xE0, // D
  0xF0, 0x80, 0xF0, 0x80, 0xF0, // E
  0xF0, 0x80, 0xF0, 0x80, 0x80, // F
];

// ─────────────────────────────────────────────────────────────────────────────
// The virtual machine
// ─────────────────────────────────────────────────────────────────────────────

class CHIP8 {
  /**
   * @param {object} [opts]
   * @param {object} [opts.quirks]  behavioural switches (see resetQuirks)
   * @param {function} [opts.rng]   returns an integer 0–255 (injectable for tests)
   */
  constructor(opts = {}) {
    this.memory  = new Uint8Array(MEM_SIZE);
    this.V       = new Uint8Array(16);        // V0–VF
    this.I       = 0;                         // index register (12-bit effective)
    this.pc      = PROG_START;                // program counter
    this.stack   = new Uint16Array(STACK_SIZE);
    this.sp      = 0;                         // stack pointer
    this.delay   = 0;                         // delay timer
    this.sound   = 0;                         // sound timer
    this.display = new Uint8Array(DISPLAY_W * DISPLAY_H); // 0/1 per pixel
    this.keys    = new Uint8Array(16);        // 1 = pressed
    this.width   = DISPLAY_W;
    this.height  = DISPLAY_H;

    this.waitingForKey = -1;  // register index awaiting a key, or -1
    this.halted = false;      // set when an illegal opcode traps
    this.drawFlag = false;    // host may use this to know when to repaint
    this.cycles = 0;          // instructions executed since reset

    this.rng = opts.rng || (() => (Math.random() * 256) | 0);

    this.quirks = {};
    this.resetQuirks(opts.quirks);
    this.reset();
  }

  /**
   * CHIP-8 interpreters disagree on a handful of instructions. These switches
   * pick which behaviour to emulate. Defaults follow the original COSMAC VIP,
   * which is what the classic reference programs assume.
   */
  resetQuirks(q = {}) {
    this.quirks = {
      // 8XY6/8XYE: original VIP sets Vx = Vy shifted; CHIP-48/SCHIP shift Vx in place.
      shiftUsesVy:     q.shiftUsesVy     !== undefined ? !!q.shiftUsesVy     : true,
      // FX55/FX65: original VIP increments I by X+1; SCHIP leaves I unchanged.
      loadStoreIncrI:  q.loadStoreIncrI  !== undefined ? !!q.loadStoreIncrI  : true,
      // BNNN vs BXNN: original VIP uses V0; CHIP-48 uses Vx.
      jumpUsesVx:      q.jumpUsesVx      !== undefined ? !!q.jumpUsesVx      : false,
      // FX1E: some interpreters set VF when I overflows past 0x0FFF.
      addISetsVF:      q.addISetsVF      !== undefined ? !!q.addISetsVF      : false,
      // DXYN: clip sprites at the screen edge (true) or wrap them (false).
      clipSprites:     q.clipSprites     !== undefined ? !!q.clipSprites     : true,
    };
    return this.quirks;
  }

  /** Clear all state and reload the font. Keeps any already-loaded program? No — wipes RAM. */
  reset() {
    this.memory.fill(0);
    this.V.fill(0);
    this.I = 0;
    this.pc = PROG_START;
    this.stack.fill(0);
    this.sp = 0;
    this.delay = 0;
    this.sound = 0;
    this.display.fill(0);
    this.keys.fill(0);
    this.waitingForKey = -1;
    this.halted = false;
    this.drawFlag = false;
    this.cycles = 0;
    // Load the font sprites.
    for (let i = 0; i < FONTSET.length; i++) this.memory[FONT_START + i] = FONTSET[i];
    return this;
  }

  /** Load a program (array / Uint8Array of bytes) at 0x200 and reset first. */
  load(bytes, addr = PROG_START) {
    this.reset();
    for (let i = 0; i < bytes.length; i++) {
      if (addr + i >= MEM_SIZE) throw new Error('program too large for memory');
      this.memory[addr + i] = bytes[i] & 0xFF;
    }
    this.pc = addr;
    return this;
  }

  // ── input ──────────────────────────────────────────────────────────────────

  keyDown(k) {
    if (k < 0 || k > 15) return;
    this.keys[k] = 1;
    // FX0A resolves on a key press.
    if (this.waitingForKey >= 0) {
      this.V[this.waitingForKey] = k;
      this.waitingForKey = -1;
    }
  }
  keyUp(k) { if (k >= 0 && k <= 15) this.keys[k] = 0; }

  // ── timers (host calls this at 60 Hz) ────────────────────────────────────────

  tick60hz() {
    if (this.delay > 0) this.delay--;
    if (this.sound > 0) this.sound--;
  }
  get beeping() { return this.sound > 0; }

  // ── the fetch/decode/execute core ────────────────────────────────────────────

  /** Execute a single instruction. Returns false if the CPU is halted/waiting. */
  step() {
    if (this.halted) return false;
    if (this.waitingForKey >= 0) return false; // blocked on FX0A

    const pc = this.pc;
    const opcode = (this.memory[pc] << 8) | this.memory[pc + 1];
    this.pc = (this.pc + 2) & 0xFFFF;
    this.cycles++;

    // Common nibble decodings.
    const x   = (opcode & 0x0F00) >> 8;
    const y   = (opcode & 0x00F0) >> 4;
    const n   =  opcode & 0x000F;
    const nn  =  opcode & 0x00FF;
    const nnn =  opcode & 0x0FFF;
    const V = this.V;

    switch (opcode & 0xF000) {
      case 0x0000:
        if (opcode === 0x00E0) {            // CLS
          this.display.fill(0);
          this.drawFlag = true;
        } else if (opcode === 0x00EE) {     // RET
          if (this.sp === 0) return this._trap('stack underflow (RET)');
          this.pc = this.stack[--this.sp];
        } else {
          // 0NNN (SYS addr) — call to machine code; a no-op on modern interpreters.
          if (opcode !== 0x0000) { /* ignore */ }
          else return this._trap('executed 0x0000 (uninitialised memory)');
        }
        break;

      case 0x1000: this.pc = nnn; break;    // 1NNN JP addr

      case 0x2000:                          // 2NNN CALL addr
        if (this.sp >= STACK_SIZE) return this._trap('stack overflow (CALL)');
        this.stack[this.sp++] = this.pc;
        this.pc = nnn;
        break;

      case 0x3000: if (V[x] === nn)    this.pc += 2; break; // 3XNN SE Vx, byte
      case 0x4000: if (V[x] !== nn)    this.pc += 2; break; // 4XNN SNE Vx, byte
      case 0x5000:                                          // 5XY0 SE Vx, Vy
        if (n !== 0) return this._trap('unknown opcode ' + hex4(opcode));
        if (V[x] === V[y]) this.pc += 2;
        break;

      case 0x6000: V[x] = nn; break;                        // 6XNN LD Vx, byte
      case 0x7000: V[x] = (V[x] + nn) & 0xFF; break;        // 7XNN ADD Vx, byte

      case 0x8000: this._arith(x, y, n); break;             // 8XY_ ALU

      case 0x9000:                                          // 9XY0 SNE Vx, Vy
        if (n !== 0) return this._trap('unknown opcode ' + hex4(opcode));
        if (V[x] !== V[y]) this.pc += 2;
        break;

      case 0xA000: this.I = nnn; break;                     // ANNN LD I, addr
      case 0xB000:                                          // BNNN JP V0, addr
        this.pc = (nnn + (this.quirks.jumpUsesVx ? V[x] : V[0])) & 0xFFFF;
        break;
      case 0xC000: V[x] = this.rng() & nn; break;           // CXNN RND Vx, byte
      case 0xD000: this._draw(V[x], V[y], n); break;        // DXYN DRW

      case 0xE000:
        if (nn === 0x9E)      { if (this.keys[V[x] & 0xF]) this.pc += 2; }  // EX9E SKP
        else if (nn === 0xA1) { if (!this.keys[V[x] & 0xF]) this.pc += 2; } // EXA1 SKNP
        else return this._trap('unknown opcode ' + hex4(opcode));
        break;

      case 0xF000: this._misc(x, nn); break;

      default: return this._trap('unknown opcode ' + hex4(opcode));
    }
    return !this.halted;
  }

  _arith(x, y, n) {
    const V = this.V;
    switch (n) {
      case 0x0: V[x] = V[y]; break;                 // LD Vx, Vy
      case 0x1: V[x] = V[x] | V[y]; break;          // OR
      case 0x2: V[x] = V[x] & V[y]; break;          // AND
      case 0x3: V[x] = V[x] ^ V[y]; break;          // XOR
      case 0x4: {                                   // ADD Vx, Vy  (VF = carry)
        const sum = V[x] + V[y];
        V[x] = sum & 0xFF;
        V[0xF] = sum > 0xFF ? 1 : 0;
        break;
      }
      case 0x5: {                                   // SUB Vx, Vy  (VF = NOT borrow)
        const noBorrow = V[x] >= V[y] ? 1 : 0;
        V[x] = (V[x] - V[y]) & 0xFF;
        V[0xF] = noBorrow;
        break;
      }
      case 0x6: {                                   // SHR
        const src = this.quirks.shiftUsesVy ? V[y] : V[x];
        const lsb = src & 0x1;
        V[x] = (src >> 1) & 0xFF;
        V[0xF] = lsb;
        break;
      }
      case 0x7: {                                   // SUBN Vx, Vy  (Vx = Vy - Vx)
        const noBorrow = V[y] >= V[x] ? 1 : 0;
        V[x] = (V[y] - V[x]) & 0xFF;
        V[0xF] = noBorrow;
        break;
      }
      case 0xE: {                                   // SHL
        const src = this.quirks.shiftUsesVy ? V[y] : V[x];
        const msb = (src & 0x80) ? 1 : 0;
        V[x] = (src << 1) & 0xFF;
        V[0xF] = msb;
        break;
      }
      default: this._trap('unknown 8XY opcode nibble ' + n);
    }
    // Note: the carry/borrow/shift flags above intentionally write VF *after*
    // the result, which matters when x === 0xF (the result is then discarded
    // and VF holds the flag) — this matches real hardware.
  }

  _misc(x, nn) {
    const V = this.V;
    switch (nn) {
      case 0x07: V[x] = this.delay; break;                       // LD Vx, DT
      case 0x0A: this.waitingForKey = x; break;                  // LD Vx, K (block)
      case 0x15: this.delay = V[x]; break;                       // LD DT, Vx
      case 0x18: this.sound = V[x]; break;                       // LD ST, Vx
      case 0x1E: {                                               // ADD I, Vx
        const sum = this.I + V[x];
        if (this.quirks.addISetsVF) V[0xF] = sum > 0x0FFF ? 1 : 0;
        this.I = sum & 0xFFFF;
        break;
      }
      case 0x29: this.I = FONT_START + (V[x] & 0xF) * 5; break;  // LD F, Vx
      case 0x33: {                                               // LD B, Vx (BCD)
        const v = V[x];
        this.memory[this.I]     = Math.floor(v / 100) % 10;
        this.memory[this.I + 1] = Math.floor(v / 10) % 10;
        this.memory[this.I + 2] = v % 10;
        break;
      }
      case 0x55:                                                 // LD [I], Vx
        for (let i = 0; i <= x; i++) this.memory[(this.I + i) & 0xFFF] = V[i];
        if (this.quirks.loadStoreIncrI) this.I = (this.I + x + 1) & 0xFFFF;
        break;
      case 0x65:                                                 // LD Vx, [I]
        for (let i = 0; i <= x; i++) V[i] = this.memory[(this.I + i) & 0xFFF];
        if (this.quirks.loadStoreIncrI) this.I = (this.I + x + 1) & 0xFFFF;
        break;
      default: this._trap('unknown FX opcode ' + hex2(nn));
    }
  }

  /**
   * DXYN — draw an N-byte sprite from memory[I] at (vx, vy). Each set bit is
   * XORed into the display; VF is set to 1 if any lit pixel was turned off
   * (a collision). The starting position wraps modulo the screen; individual
   * pixels either clip or wrap at the edge depending on the quirk.
   */
  _draw(vx, vy, height) {
    const V = this.V, W = this.width, H = this.height;
    const baseX = vx % W, baseY = vy % H;
    let collision = 0;
    for (let row = 0; row < height; row++) {
      const spriteByte = this.memory[(this.I + row) & 0xFFF];
      const py = baseY + row;
      if (this.quirks.clipSprites && py >= H) break;
      const wy = py % H;
      for (let col = 0; col < 8; col++) {
        if ((spriteByte & (0x80 >> col)) === 0) continue;
        const px = baseX + col;
        if (this.quirks.clipSprites && px >= W) continue;
        const wx = px % W;
        const idx = wy * W + wx;
        if (this.display[idx]) collision = 1;
        this.display[idx] ^= 1;
      }
    }
    V[0xF] = collision;
    this.drawFlag = true;
  }

  _trap(msg) {
    this.halted = true;
    this.trapMessage = msg;
    return false;
  }

  // ── convenience ──────────────────────────────────────────────────────────────

  /** Run up to `max` instructions, stopping early if halted/blocked. */
  run(max = 1000) {
    let i = 0;
    for (; i < max; i++) if (!this.step()) break;
    return i;
  }

  /** Render the display as text (█ and spaces), handy for CLI / tests. */
  toText(on = '█', off = ' ') {
    const rows = [];
    for (let y = 0; y < this.height; y++) {
      let r = '';
      for (let x = 0; x < this.width; x++) r += this.display[y * this.width + x] ? on : off;
      rows.push(r);
    }
    return rows.join('\n');
  }

  /** A snapshot of the programmer-visible registers, for tracing. */
  state() {
    return {
      pc: this.pc, I: this.I, sp: this.sp, delay: this.delay, sound: this.sound,
      V: Array.from(this.V), cycles: this.cycles, halted: this.halted,
      waitingForKey: this.waitingForKey,
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Assembler — a tiny two-pass assembler for CHIP-8 mnemonics
// ─────────────────────────────────────────────────────────────────────────────

const REG = /^V([0-9A-Fa-f])$/;

function parseReg(tok) {
  const m = REG.exec(tok);
  if (!m) return null;
  return parseInt(m[1], 16);
}

// Parse a numeric literal: 0x.. / 0b.. / decimal.
function parseNum(tok) {
  if (/^0x[0-9A-Fa-f]+$/.test(tok)) return parseInt(tok.slice(2), 16);
  if (/^0b[01]+$/.test(tok))        return parseInt(tok.slice(2), 2);
  if (/^-?\d+$/.test(tok))          return parseInt(tok, 10);
  return null;
}

/**
 * Assemble CHIP-8 source into a Uint8Array.
 *
 * Supports: labels (`name:`), `.org NNN`, `.db b,b,...` (raw data / sprites),
 * `;` line comments, and every standard mnemonic. Operands may be registers
 * (V0–VF), numbers (decimal / 0x.. / 0b..), or labels (for addresses).
 */
function assemble(source) {
  const rawLines = String(source).split(/\r?\n/);

  // Tokenise each line into { label, op, args } with the comment stripped.
  const lines = [];
  for (let ln = 0; ln < rawLines.length; ln++) {
    let line = rawLines[ln].replace(/;.*$/, '').trim();
    if (!line) continue;
    let label = null;
    const lm = /^([A-Za-z_][\w]*)\s*:\s*(.*)$/.exec(line);
    if (lm) { label = lm[1]; line = lm[2].trim(); }
    let op = null, args = [];
    if (line) {
      const sp = line.indexOf(' ');
      if (sp < 0) { op = line; }
      else { op = line.slice(0, sp); args = line.slice(sp + 1).split(',').map((s) => s.trim()).filter(Boolean); }
    }
    lines.push({ label, op, args, lineNo: ln + 1 });
  }

  // Pass 1 — assign addresses and collect labels.
  const labels = Object.create(null);
  let addr = PROG_START;
  const sized = [];
  for (const L of lines) {
    if (L.label) {
      if (L.label in labels) throw new Error(`duplicate label "${L.label}" (line ${L.lineNo})`);
      labels[L.label] = addr;
    }
    if (!L.op) continue;
    const op = L.op.toLowerCase();
    if (op === '.org') {
      const a = parseNum(L.args[0]);
      if (a == null) throw new Error(`.org needs a number (line ${L.lineNo})`);
      addr = a; labels[L.label] = addr; // (label before .org points at new addr)
      continue;
    }
    if (op === '.db') {
      sized.push({ ...L, addr, size: L.args.length });
      addr += L.args.length;
      continue;
    }
    sized.push({ ...L, addr, size: 2 });
    addr += 2;
  }

  // Pass 2 — emit bytes.
  const resolve = (tok) => {
    const n = parseNum(tok);
    if (n != null) return n;
    if (tok in labels) return labels[tok];
    throw new Error(`unknown symbol "${tok}"`);
  };

  // Figure out the span so .org gaps become zero-filled.
  let lo = Infinity, hi = 0;
  for (const S of sized) { lo = Math.min(lo, S.addr); hi = Math.max(hi, S.addr + S.size); }
  if (!isFinite(lo)) return new Uint8Array(0);
  const out = new Uint8Array(hi - lo);
  const put16 = (a, w) => { out[a - lo] = (w >> 8) & 0xFF; out[a - lo + 1] = w & 0xFF; };

  for (const S of sized) {
    const op = S.op.toLowerCase();
    const a = S.args;
    const where = `(line ${S.lineNo})`;
    const needReg = (t) => { const r = parseReg(t); if (r == null) throw new Error(`expected register, got "${t}" ${where}`); return r; };

    if (op === '.db') {
      for (let i = 0; i < a.length; i++) out[S.addr - lo + i] = resolve(a[i]) & 0xFF;
      continue;
    }

    let word;
    switch (op) {
      case 'cls':  word = 0x00E0; break;
      case 'ret':  word = 0x00EE; break;
      case 'sys':  word = 0x0000 | (resolve(a[0]) & 0xFFF); break;
      case 'jp':
        if (parseReg(a[0]) === 0 && a.length === 2)      // JP V0, addr
          word = 0xB000 | (resolve(a[1]) & 0xFFF);
        else                                             // JP addr
          word = 0x1000 | (resolve(a[0]) & 0xFFF);
        break;
      case 'call': word = 0x2000 | (resolve(a[0]) & 0xFFF); break;
      case 'se':
        if (parseReg(a[1]) != null) word = 0x5000 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4);
        else                        word = 0x3000 | (needReg(a[0]) << 8) | (resolve(a[1]) & 0xFF);
        break;
      case 'sne':
        if (parseReg(a[1]) != null) word = 0x9000 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4);
        else                        word = 0x4000 | (needReg(a[0]) << 8) | (resolve(a[1]) & 0xFF);
        break;
      case 'ld': {
        // Many addressing forms share the LD mnemonic.
        const d = a[0], s = a[1];
        if (/^I$/i.test(d))        word = 0xA000 | (resolve(s) & 0xFFF);       // LD I, addr
        else if (/^DT$/i.test(d))  word = 0xF015 | (needReg(s) << 8);          // LD DT, Vx
        else if (/^ST$/i.test(d))  word = 0xF018 | (needReg(s) << 8);          // LD ST, Vx
        else if (/^F$/i.test(d))   word = 0xF029 | (needReg(s) << 8);          // LD F, Vx
        else if (/^B$/i.test(d))   word = 0xF033 | (needReg(s) << 8);          // LD B, Vx
        else if (/^\[I\]$/i.test(d)) word = 0xF055 | (needReg(s) << 8);        // LD [I], Vx
        else {
          const dr = needReg(d);
          if (/^DT$/i.test(s))      word = 0xF007 | (dr << 8);                 // LD Vx, DT
          else if (/^K$/i.test(s))  word = 0xF00A | (dr << 8);                 // LD Vx, K
          else if (/^\[I\]$/i.test(s)) word = 0xF065 | (dr << 8);             // LD Vx, [I]
          else if (parseReg(s) != null) word = 0x8000 | (dr << 8) | (parseReg(s) << 4); // LD Vx, Vy
          else                      word = 0x6000 | (dr << 8) | (resolve(s) & 0xFF);    // LD Vx, byte
        }
        break;
      }
      case 'add':
        if (/^I$/i.test(a[0]))          word = 0xF01E | (needReg(a[1]) << 8);  // ADD I, Vx
        else if (parseReg(a[1]) != null) word = 0x8004 | (needReg(a[0]) << 8) | (parseReg(a[1]) << 4); // ADD Vx, Vy
        else                            word = 0x7000 | (needReg(a[0]) << 8) | (resolve(a[1]) & 0xFF); // ADD Vx, byte
        break;
      case 'or':   word = 0x8001 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4); break;
      case 'and':  word = 0x8002 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4); break;
      case 'xor':  word = 0x8003 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4); break;
      case 'sub':  word = 0x8005 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4); break;
      case 'subn': word = 0x8007 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4); break;
      case 'shr':  word = 0x8006 | (needReg(a[0]) << 8) | ((a[1] != null ? needReg(a[1]) : needReg(a[0])) << 4); break;
      case 'shl':  word = 0x800E | (needReg(a[0]) << 8) | ((a[1] != null ? needReg(a[1]) : needReg(a[0])) << 4); break;
      case 'rnd':  word = 0xC000 | (needReg(a[0]) << 8) | (resolve(a[1]) & 0xFF); break;
      case 'drw':  word = 0xD000 | (needReg(a[0]) << 8) | (needReg(a[1]) << 4) | (resolve(a[2]) & 0xF); break;
      case 'skp':  word = 0xE09E | (needReg(a[0]) << 8); break;
      case 'sknp': word = 0xE0A1 | (needReg(a[0]) << 8); break;
      default: throw new Error(`unknown mnemonic "${S.op}" ${where}`);
    }
    put16(S.addr, word);
  }

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Disassembler
// ─────────────────────────────────────────────────────────────────────────────

/** Disassemble one 16-bit opcode to a mnemonic string. */
function disOne(opcode) {
  const x = (opcode & 0x0F00) >> 8, y = (opcode & 0x00F0) >> 4;
  const n = opcode & 0xF, nn = opcode & 0xFF, nnn = opcode & 0xFFF;
  const Vx = 'V' + x.toString(16).toUpperCase(), Vy = 'V' + y.toString(16).toUpperCase();
  const a = '0x' + nnn.toString(16).toUpperCase().padStart(3, '0');
  const b = '0x' + nn.toString(16).toUpperCase().padStart(2, '0');
  switch (opcode & 0xF000) {
    case 0x0000:
      if (opcode === 0x00E0) return 'CLS';
      if (opcode === 0x00EE) return 'RET';
      return 'SYS ' + a;
    case 0x1000: return 'JP ' + a;
    case 0x2000: return 'CALL ' + a;
    case 0x3000: return `SE ${Vx}, ${b}`;
    case 0x4000: return `SNE ${Vx}, ${b}`;
    case 0x5000: return `SE ${Vx}, ${Vy}`;
    case 0x6000: return `LD ${Vx}, ${b}`;
    case 0x7000: return `ADD ${Vx}, ${b}`;
    case 0x8000:
      switch (n) {
        case 0x0: return `LD ${Vx}, ${Vy}`;
        case 0x1: return `OR ${Vx}, ${Vy}`;
        case 0x2: return `AND ${Vx}, ${Vy}`;
        case 0x3: return `XOR ${Vx}, ${Vy}`;
        case 0x4: return `ADD ${Vx}, ${Vy}`;
        case 0x5: return `SUB ${Vx}, ${Vy}`;
        case 0x6: return `SHR ${Vx}, ${Vy}`;
        case 0x7: return `SUBN ${Vx}, ${Vy}`;
        case 0xE: return `SHL ${Vx}, ${Vy}`;
        default:  return '.db ' + hex4(opcode);
      }
    case 0x9000: return `SNE ${Vx}, ${Vy}`;
    case 0xA000: return 'LD I, ' + a;
    case 0xB000: return 'JP V0, ' + a;
    case 0xC000: return `RND ${Vx}, ${b}`;
    case 0xD000: return `DRW ${Vx}, ${Vy}, ${n}`;
    case 0xE000:
      if (nn === 0x9E) return 'SKP ' + Vx;
      if (nn === 0xA1) return 'SKNP ' + Vx;
      return '.db ' + hex4(opcode);
    case 0xF000:
      switch (nn) {
        case 0x07: return `LD ${Vx}, DT`;
        case 0x0A: return `LD ${Vx}, K`;
        case 0x15: return `LD DT, ${Vx}`;
        case 0x18: return `LD ST, ${Vx}`;
        case 0x1E: return `ADD I, ${Vx}`;
        case 0x29: return `LD F, ${Vx}`;
        case 0x33: return `LD B, ${Vx}`;
        case 0x55: return `LD [I], ${Vx}`;
        case 0x65: return `LD ${Vx}, [I]`;
        default:   return '.db ' + hex4(opcode);
      }
    default: return '.db ' + hex4(opcode);
  }
}

/** Disassemble a byte array into [{ addr, opcode, text }]. */
function disassemble(bytes, start = PROG_START) {
  const out = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const opcode = (bytes[i] << 8) | bytes[i + 1];
    out.push({ addr: start + i, opcode, text: disOne(opcode) });
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// helpers
// ─────────────────────────────────────────────────────────────────────────────

function hex2(n) { return '0x' + (n & 0xFF).toString(16).toUpperCase().padStart(2, '0'); }
function hex4(n) { return '0x' + (n & 0xFFFF).toString(16).toUpperCase().padStart(4, '0'); }

// A seedable PRNG (mulberry32) so tests/demos can be deterministic.
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) & 0xFF;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// exports
// ─────────────────────────────────────────────────────────────────────────────

const Blip = {
  CHIP8, assemble, disassemble, disOne, makeRng,
  FONTSET, FONT_START, PROG_START, MEM_SIZE, DISPLAY_W, DISPLAY_H,
};

if (typeof module !== 'undefined' && module.exports) module.exports = Blip;
if (typeof window !== 'undefined') window.Blip = Blip;
