#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless command-line front-end for Blip, the CHIP-8 emulator.
 *
 *   node cli.js --demo                  assemble + run the built-in demo, show the screen
 *   node cli.js --run  rom.ch8          load a binary ROM and run it headless
 *   node cli.js --asm  prog.asm [-o x]  assemble source → a .ch8 binary (or hex to stdout)
 *   node cli.js --dis  rom.ch8          disassemble a ROM to mnemonics
 *   node cli.js --trace prog.asm        assemble + run, printing one line per instruction
 *
 * Options: --cycles N (step budget, default 2000), --seed N (deterministic RND).
 */

const fs = require('fs');
const path = require('path');
const { CHIP8, assemble, disassemble, disOne, makeRng, PROG_START } = require('./blip-core.js');

// ── argument parsing (tiny, dependency-free) ─────────────────────────────────
const argv = process.argv.slice(2);
function flag(name) { return argv.includes(name); }
function opt(name, def) { const i = argv.indexOf(name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; }
function positionalAfter(name) { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('-') ? argv[i + 1] : null; }

const CYCLES = parseInt(opt('--cycles', '2000'), 10);
const SEED   = opt('--seed', null);
function newVm() {
  return new CHIP8({ rng: SEED != null ? makeRng(parseInt(SEED, 10)) : undefined });
}

// A small built-in demo: bounce the digits of a BCD counter + draw a border box.
const DEMO = `
  ; Blip demo — draw "137" using the hex font, via BCD decode.
      LD V0, 137
      LD I, scratch
      LD B, V0            ; scratch[0..2] = 1,3,7
      LD V3, [I]          ; V0=1 V1=3 V2=7
      LD V6, 12           ; y position

      LD F, V0            ; hundreds glyph
      LD V5, 18
      DRW V5, V6, 5
      LD F, V1            ; tens glyph
      LD V5, 28
      DRW V5, V6, 5
      LD F, V2            ; units glyph
      LD V5, 38
      DRW V5, V6, 5
  halt:
      JP halt
  scratch:
      .db 0, 0, 0
`;

function renderScreen(vm) {
  const top = '┌' + '─'.repeat(vm.width) + '┐';
  const bot = '└' + '─'.repeat(vm.width) + '┘';
  const body = vm.toText('█', ' ').split('\n').map((r) => '│' + r + '│').join('\n');
  return [top, body, bot].join('\n');
}

function printState(vm) {
  const s = vm.state();
  const regs = s.V.map((v, i) => 'V' + i.toString(16).toUpperCase() + '=' + v.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  console.log(`PC=0x${s.pc.toString(16)}  I=0x${s.I.toString(16)}  SP=${s.sp}  DT=${s.delay}  ST=${s.sound}  cycles=${s.cycles}${s.halted ? '  [HALTED: ' + (vm.trapMessage || '') + ']' : ''}`);
  console.log(regs);
}

function readRom(file) {
  const buf = fs.readFileSync(file);
  return new Uint8Array(buf);
}

// ── commands ─────────────────────────────────────────────────────────────────

function cmdDemo() {
  const vm = newVm();
  vm.load(assemble(DEMO));
  vm.run(CYCLES);
  console.log('Blip demo — rendered "137" from a BCD decode + font sprites:\n');
  console.log(renderScreen(vm));
  console.log();
  printState(vm);
}

function cmdRun(file) {
  const vm = newVm();
  vm.load(readRom(file));
  vm.run(CYCLES);
  console.log(renderScreen(vm));
  console.log();
  printState(vm);
}

function cmdAsm(file) {
  const src = fs.readFileSync(file, 'utf8');
  const bytes = assemble(src);
  const out = opt('-o', null) || opt('--out', null);
  if (out) {
    fs.writeFileSync(out, Buffer.from(bytes));
    console.log(`assembled ${bytes.length} bytes → ${out}`);
  } else {
    // Print as hex rows.
    let line = '';
    for (let i = 0; i < bytes.length; i++) {
      line += bytes[i].toString(16).toUpperCase().padStart(2, '0') + ' ';
      if ((i + 1) % 16 === 0) { console.log(line.trim()); line = ''; }
    }
    if (line) console.log(line.trim());
    console.log(`\n(${bytes.length} bytes)`);
  }
}

function cmdDis(file) {
  const bytes = readRom(file);
  for (const { addr, opcode, text } of disassemble(bytes, PROG_START)) {
    console.log(`0x${addr.toString(16).padStart(3, '0')}: ${opcode.toString(16).toUpperCase().padStart(4, '0')}   ${text}`);
  }
}

function cmdTrace(file) {
  const src = fs.readFileSync(file, 'utf8');
  const vm = newVm();
  vm.load(assemble(src));
  let last = -1, repeat = 0;
  for (let i = 0; i < CYCLES; i++) {
    const pc = vm.pc;
    const opcode = (vm.memory[pc] << 8) | vm.memory[pc + 1];
    // Collapse a tight self-loop so the trace doesn't scroll forever.
    if (pc === last) { repeat++; if (repeat > 2) { if (repeat === 3) console.log('  … (spinning)'); if (!vm.step()) break; continue; } }
    else repeat = 0;
    last = pc;
    console.log(`0x${pc.toString(16).padStart(3, '0')}: ${disOne(opcode).padEnd(16)}  | ` +
      vm.V.map((v) => v.toString(16).toUpperCase().padStart(2, '0')).join(' '));
    if (!vm.step()) break;
  }
  console.log();
  printState(vm);
}

// ── dispatch ──────────────────────────────────────────────────────────────────
function main() {
  if (flag('--demo'))        return cmdDemo();
  if (flag('--run'))   { const f = positionalAfter('--run');   if (f) return cmdRun(f); }
  if (flag('--asm'))   { const f = positionalAfter('--asm');   if (f) return cmdAsm(f); }
  if (flag('--dis'))   { const f = positionalAfter('--dis');   if (f) return cmdDis(f); }
  if (flag('--trace')) { const f = positionalAfter('--trace'); if (f) return cmdTrace(f); }

  console.log(`Blip — a CHIP-8 emulator from scratch

Usage:
  node cli.js --demo                  assemble + run the built-in demo
  node cli.js --run  rom.ch8          run a binary ROM headless, show the screen
  node cli.js --asm  prog.asm -o x.ch8  assemble source to a binary (omit -o for hex)
  node cli.js --dis  rom.ch8          disassemble a ROM
  node cli.js --trace prog.asm        trace execution instruction-by-instruction

Options:
  --cycles N   step budget (default 2000)
  --seed N     deterministic RND via a seeded PRNG

Open index.html for the interactive browser playground.`);
}

main();
