'use strict';
/*
 * cog-core.js — Cog, a stack-based bytecode virtual machine, from scratch.
 *
 * Three pieces, no dependencies, no `eval`, no `new Function`:
 *
 *   1. an ASSEMBLER that turns human-readable assembly text into a flat byte
 *      stream (real bytecode: one opcode byte + fixed-width little-endian
 *      operands), resolving labels in a classic two pass;
 *   2. a DISASSEMBLER that turns that byte stream back into assembly (numeric
 *      jump targets), so `assemble(disassemble(code))` is byte-for-byte identical;
 *   3. a VM that executes the bytecode on an operand stack with a call stack of
 *      frames (local slots + subroutines), one instruction at a time, so it can
 *      be single-stepped.
 *
 * The oracle is objective: a stack machine's output is fully determined by its
 * instruction semantics, so every program here computes a hand-verifiable
 * number (6×7=42, Σ1..100=5050, 10!=3628800, fib(20)=6765, gcd(48,36)=12).
 *
 * Runs unchanged in Node (CommonJS) and the browser (window.Cog). Integer
 * semantics throughout: DIV/MOD truncate toward zero, like C.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Cog = api;
})(typeof self !== 'undefined' ? self : this, function () {

  // ── The instruction set ─────────────────────────────────────────────────────
  // Each opcode is one byte; `operands` is how many int32 operands follow it
  // (little-endian, signed). Instruction size = 1 + 4*operands bytes.
  const SPEC = [
    ['HALT',  0],            // stop the machine
    ['PUSH',  1],            // push the literal operand
    ['POP',   0],            // discard top
    ['DUP',   0],            // push a copy of top
    ['SWAP',  0],            // swap the top two
    ['OVER',  0],            // push a copy of the second item
    ['ADD',   0], ['SUB', 0], ['MUL', 0], ['DIV', 0], ['MOD', 0], ['NEG', 0],
    ['EQ',    0], ['NE',  0], ['LT',  0], ['LE',  0], ['GT',  0], ['GE',  0],
    ['AND',   0], ['OR',  0], ['NOT', 0],   // logical (0 is false, non-zero is true)
    ['JMP',   1], ['JZ',  1], ['JNZ', 1],   // operand = absolute byte address
    ['LOAD',  1], ['STORE', 1],             // operand = local slot index
    ['CALL',  2],                           // operands = target address, argc
    ['RET',   0],                           // pop result, pop frame, push result
    ['PRINT', 0],                           // emit top to the output buffer
  ];

  const NAME_TO_OP = {};   // mnemonic → { code, operands, name }
  const OP_TO_SPEC = {};   // byte      → { code, operands, name }
  SPEC.forEach(([name, operands], i) => {
    const entry = { name, code: i, operands };
    NAME_TO_OP[name] = entry;
    OP_TO_SPEC[i] = entry;
  });

  const INT32_MIN = -2147483648, INT32_MAX = 2147483647;

  // ── Errors ──────────────────────────────────────────────────────────────────
  class AssembleError extends Error { constructor(m, line) { super(m); this.name = 'AssembleError'; this.line = line; } }
  class VMError extends Error { constructor(m) { super(m); this.name = 'VMError'; } }

  // ── Assembler ─────────────────────────────────────────────────────────────
  // Grammar (one statement per line):
  //   [label:] [MNEMONIC [operand[, operand]...]]   ; comment
  // Operands are decimal/hex integers, or — for jump/call targets — label names.
  function parseInt32(tok, line) {
    let s = tok.trim(), neg = false;
    if (/^[+-]/.test(s)) { neg = s[0] === '-'; s = s.slice(1); }
    let n;
    if (/^0x[0-9a-f]+$/i.test(s)) n = parseInt(s, 16);
    else if (/^[0-9]+$/.test(s)) n = parseInt(s, 10);
    else throw new AssembleError(`not an integer: "${tok}"`, line);
    if (neg) n = -n;
    if (n < INT32_MIN || n > INT32_MAX) throw new AssembleError(`operand ${n} out of int32 range`, line);
    return n | 0;
  }

  function tokenizeLine(raw) {
    // strip a `;` comment, then split off a leading `label:`
    const noComment = raw.replace(/;.*$/, '').trim();
    if (!noComment) return null;
    let label = null, rest = noComment;
    const m = /^([A-Za-z_.][A-Za-z0-9_.]*):\s*(.*)$/.exec(noComment);
    if (m) { label = m[1]; rest = m[2].trim(); }
    if (!rest) return { label, mnemonic: null, operands: [] };
    const parts = rest.split(/\s+/);
    const mnemonic = parts.shift().toUpperCase();
    // operands: everything after the mnemonic, split on commas/whitespace
    const operands = parts.join(' ').split(/[\s,]+/).filter(Boolean);
    return { label, mnemonic, operands };
  }

  function assemble(source) {
    const lines = String(source).split(/\r?\n/);
    const stmts = [];
    const labels = Object.create(null);

    // Pass 1 — lay out instructions, record label addresses.
    let addr = 0;
    lines.forEach((raw, i) => {
      const lineNo = i + 1;
      const t = tokenizeLine(raw);
      if (!t) return;
      if (t.label != null) {
        if (t.label in labels) throw new AssembleError(`duplicate label "${t.label}"`, lineNo);
        labels[t.label] = addr;
      }
      if (!t.mnemonic) return;
      const op = NAME_TO_OP[t.mnemonic];
      if (!op) throw new AssembleError(`unknown instruction "${t.mnemonic}"`, lineNo);
      if (t.operands.length !== op.operands)
        throw new AssembleError(`${t.mnemonic} takes ${op.operands} operand(s), got ${t.operands.length}`, lineNo);
      stmts.push({ op, operands: t.operands, lineNo, addr });
      addr += 1 + 4 * op.operands;
    });

    // Pass 2 — emit bytes, resolving label references.
    const bytes = new Uint8Array(addr);
    const view = new DataView(bytes.buffer);
    for (const s of stmts) {
      let p = s.addr;
      bytes[p++] = s.op.code;
      for (let k = 0; k < s.op.operands; k++) {
        const tok = s.operands[k];
        // a jump/call *target* (operand 0 of JMP/JZ/JNZ/CALL) may be a label
        const isTarget = (k === 0) && /^(JMP|JZ|JNZ|CALL)$/.test(s.op.name);
        let val;
        if (isTarget && tok in labels) val = labels[tok];
        else if (isTarget && /^[A-Za-z_.]/.test(tok)) throw new AssembleError(`undefined label "${tok}"`, s.lineNo);
        else val = parseInt32(tok, s.lineNo);
        view.setInt32(p, val | 0, true); // little-endian
        p += 4;
      }
    }
    return { code: bytes, labels, size: addr };
  }

  // ── Disassembler ────────────────────────────────────────────────────────────
  // Produces assembly with numeric (absolute) jump targets, so it round-trips.
  function decodeAt(code, ip) {
    if (ip < 0 || ip >= code.length) throw new VMError(`instruction pointer ${ip} out of range`);
    const spec = OP_TO_SPEC[code[ip]];
    if (!spec) throw new VMError(`unknown opcode 0x${code[ip].toString(16)} at ${ip}`);
    const view = new DataView(code.buffer, code.byteOffset, code.byteLength);
    const operands = [];
    for (let k = 0; k < spec.operands; k++) {
      if (ip + 1 + 4 * k + 4 > code.length) throw new VMError(`truncated operand for ${spec.name} at ${ip}`);
      operands.push(view.getInt32(ip + 1 + 4 * k, true));
    }
    return { spec, operands, size: 1 + 4 * spec.operands };
  }

  function disassemble(program, { addresses = true } = {}) {
    const code = program.code || program;
    const out = [];
    let ip = 0;
    while (ip < code.length) {
      const { spec, operands, size } = decodeAt(code, ip);
      const text = spec.name + (operands.length ? ' ' + operands.join(', ') : '');
      out.push(addresses ? `${String(ip).padStart(4, '0')}  ${text}` : text);
      ip += size;
    }
    return out.join('\n');
  }

  // A plain-instruction listing (no addresses), suitable for re-assembly.
  function toAssembly(program) { return disassemble(program, { addresses: false }); }

  // ── The virtual machine ─────────────────────────────────────────────────────
  class VM {
    constructor(program, opts = {}) {
      this.maxSteps = opts.maxSteps || 10000000;
      this.maxDepth = opts.maxDepth || 10000;
      this.load(program);
    }
    load(program) {
      this.code = program.code || program;
      this.view = new DataView(this.code.buffer, this.code.byteOffset, this.code.byteLength);
      this.reset();
    }
    reset() {
      this.ip = 0;
      this.stack = [];                       // operand (data) stack
      this.frames = [{ ret: -1, locals: [] }]; // call stack; base frame
      this.output = [];
      this.halted = false;
      this.steps = 0;
    }
    get frame() { return this.frames[this.frames.length - 1]; }

    _pop() { if (this.stack.length === 0) throw new VMError('stack underflow'); return this.stack.pop(); }
    _push(v) { this.stack.push(v); }

    // Snapshot for the debugger / UI (never exposes internal arrays by reference).
    snapshot() {
      let next = null;
      if (!this.halted && this.ip < this.code.length) {
        try { const d = decodeAt(this.code, this.ip); next = { ip: this.ip, text: d.spec.name + (d.operands.length ? ' ' + d.operands.join(', ') : '') }; }
        catch { next = null; }
      }
      return {
        ip: this.ip,
        halted: this.halted,
        steps: this.steps,
        stack: this.stack.slice(),
        locals: this.frame.locals.slice(),
        depth: this.frames.length,
        output: this.output.slice(),
        next,
      };
    }

    // Execute exactly one instruction. Returns a snapshot of the new state.
    step() {
      if (this.halted) return this.snapshot();
      if (this.steps >= this.maxSteps) throw new VMError(`step limit (${this.maxSteps}) exceeded — runaway program?`);
      const { spec, operands, size } = decodeAt(this.code, this.ip);
      let jumped = false;
      const a = operands[0], b = operands[1];

      switch (spec.name) {
        case 'HALT': this.halted = true; break;
        case 'PUSH': this._push(a); break;
        case 'POP': this._pop(); break;
        case 'DUP': { const x = this._pop(); this._push(x); this._push(x); break; }
        case 'SWAP': { const y = this._pop(), x = this._pop(); this._push(y); this._push(x); break; }
        case 'OVER': { const y = this._pop(), x = this._pop(); this._push(x); this._push(y); this._push(x); break; }

        case 'ADD': { const y = this._pop(), x = this._pop(); this._push(x + y); break; }
        case 'SUB': { const y = this._pop(), x = this._pop(); this._push(x - y); break; }
        case 'MUL': { const y = this._pop(), x = this._pop(); this._push(x * y); break; }
        case 'DIV': { const y = this._pop(), x = this._pop(); if (y === 0) throw new VMError('division by zero'); this._push(Math.trunc(x / y)); break; }
        case 'MOD': { const y = this._pop(), x = this._pop(); if (y === 0) throw new VMError('modulo by zero'); this._push(x - Math.trunc(x / y) * y); break; }
        case 'NEG': { this._push(-this._pop()); break; }

        case 'EQ': { const y = this._pop(), x = this._pop(); this._push(x === y ? 1 : 0); break; }
        case 'NE': { const y = this._pop(), x = this._pop(); this._push(x !== y ? 1 : 0); break; }
        case 'LT': { const y = this._pop(), x = this._pop(); this._push(x < y ? 1 : 0); break; }
        case 'LE': { const y = this._pop(), x = this._pop(); this._push(x <= y ? 1 : 0); break; }
        case 'GT': { const y = this._pop(), x = this._pop(); this._push(x > y ? 1 : 0); break; }
        case 'GE': { const y = this._pop(), x = this._pop(); this._push(x >= y ? 1 : 0); break; }

        case 'AND': { const y = this._pop(), x = this._pop(); this._push((x !== 0 && y !== 0) ? 1 : 0); break; }
        case 'OR': { const y = this._pop(), x = this._pop(); this._push((x !== 0 || y !== 0) ? 1 : 0); break; }
        case 'NOT': { this._push(this._pop() === 0 ? 1 : 0); break; }

        case 'JMP': this.ip = a; jumped = true; break;
        case 'JZ': { if (this._pop() === 0) { this.ip = a; jumped = true; } break; }
        case 'JNZ': { if (this._pop() !== 0) { this.ip = a; jumped = true; } break; }

        case 'LOAD': { const v = this.frame.locals[a]; this._push(v === undefined ? 0 : v); break; }
        case 'STORE': { this.frame.locals[a] = this._pop(); break; }

        case 'CALL': {
          if (this.frames.length >= this.maxDepth) throw new VMError(`call depth limit (${this.maxDepth}) exceeded`);
          const argc = b;
          if (argc < 0) throw new VMError('negative argument count');
          const locals = new Array(argc);
          for (let i = argc - 1; i >= 0; i--) locals[i] = this._pop();
          this.frames.push({ ret: this.ip + size, locals });
          this.ip = a; jumped = true;
          break;
        }
        case 'RET': {
          if (this.frames.length <= 1) throw new VMError('RET with no caller frame');
          const result = this._pop();
          const frame = this.frames.pop();
          this._push(result);
          this.ip = frame.ret; jumped = true;
          break;
        }

        case 'PRINT': { const x = this._pop(); this.output.push(x); this._push(x); break; }

        default: throw new VMError(`unimplemented opcode ${spec.name}`);
      }

      if (!jumped) this.ip += size;
      if (this.ip >= this.code.length && !this.halted) this.halted = true; // fell off the end
      this.steps++;
      return this.snapshot();
    }

    // Run to completion (or the step limit). Returns { output, result, steps }.
    run() {
      while (!this.halted) this.step();
      return {
        output: this.output.slice(),
        result: this.stack.length ? this.stack[this.stack.length - 1] : null,
        stack: this.stack.slice(),
        steps: this.steps,
      };
    }
  }

  // Convenience: assemble + run a source string in one call.
  function run(source, opts) {
    const program = assemble(source);
    const vm = new VM(program, opts);
    const res = vm.run();
    res.program = program;
    return res;
  }

  // Hex dump of a byte stream (for the UI / debugging).
  function hexDump(program, perRow = 16) {
    const code = program.code || program;
    const rows = [];
    for (let i = 0; i < code.length; i += perRow) {
      const slice = Array.from(code.slice(i, i + perRow));
      const hex = slice.map((b) => b.toString(16).padStart(2, '0')).join(' ');
      rows.push(`${String(i).padStart(4, '0')}  ${hex}`);
    }
    return rows.join('\n');
  }

  return {
    assemble, disassemble, toAssembly, hexDump, decodeAt, run,
    VM, VMError, AssembleError,
    SPEC, NAME_TO_OP, OP_TO_SPEC,
    INT32_MIN, INT32_MAX,
  };
});
