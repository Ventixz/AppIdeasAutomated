'use strict';
/*
 * script.js — the browser playground for Blip.
 *
 * Wires the dependency-free emulator core (blip-core.js) to a canvas display,
 * a clickable/keyboard hex keypad, an assembler editor and live register /
 * disassembly panels. A `requestAnimationFrame` loop runs a configurable number
 * of CPU cycles per frame and ticks the 60 Hz timers.
 *
 * Everything the end-to-end test drives is also exposed on `window.__*`.
 */

// blip-core.js declares `class CHIP8`, `function assemble`, `const Blip`, etc.
// at top level, which shares this classic script's global scope — so any
// top-level binding here that reuses one of those names would collide. Use a
// single short alias (`B`) and reference everything through it.
const B = window.Blip;
const VM = B.CHIP8;
const assembleSrc = B.assemble;
const disOp = B.disOne;

// ── example programs (CHIP-8 assembly) ───────────────────────────────────────
const EXAMPLES = {
  'Bouncing ball': `
  ; A 4x4 ball bounces around the screen (XOR draw: erase, move, redraw).
      LD V0, 8        ; x
      LD V1, 4        ; y
      LD V2, 1        ; vx (+1); 255 means -1
      LD V3, 1        ; vy
      LD I, ball
      DRW V0, V1, 4   ; initial draw
  loop:
      LD I, ball
      DRW V0, V1, 4   ; erase at current position
      ADD V0, V2      ; move x
      SNE V0, 0
      LD V2, 1        ; hit left wall -> go right
      SNE V0, 60
      LD V2, 255      ; hit right wall -> go left
      ADD V1, V3      ; move y
      SNE V1, 0
      LD V3, 1        ; hit top -> go down
      SNE V1, 28
      LD V3, 255      ; hit bottom -> go up
      LD I, ball
      DRW V0, V1, 4   ; draw at new position
      JP loop
  ball:
      .db 0xF0, 0xF0, 0xF0, 0xF0`,

  'BCD + font: "137"': `
  ; Decode 137 to BCD and render each digit with the built-in hex font.
      LD V0, 137
      LD I, scratch
      LD B, V0           ; scratch = 1,3,7
      LD V3, [I]         ; V0=1 V1=3 V2=7
      LD V6, 12          ; y
      LD F, V0
      LD V5, 18
      DRW V5, V6, 5
      LD F, V1
      LD V5, 28
      DRW V5, V6, 5
      LD F, V2
      LD V5, 38
      DRW V5, V6, 5
  halt:
      JP halt
  scratch:
      .db 0, 0, 0`,

  'Keypad echo': `
  ; Wait for a key, then draw that hex digit's glyph. Try the keypad!
  loop:
      CLS
      LD V0, K           ; block until a key, store it in V0
      LD F, V0           ; I -> font sprite for the digit
      LD V1, 28
      LD V2, 12
      DRW V1, V2, 5
      JP loop`,

  'Counter 0..F': `
  ; Count 0..F on screen, paced by the delay timer (~0.5s each).
      LD V0, 0
  loop:
      CLS
      LD F, V0
      LD V1, 28
      LD V2, 12
      DRW V1, V2, 5
      LD V3, 30          ; delay ~30/60 s
      LD DT, V3
  wait:
      LD V3, DT
      SE V3, 0
      JP wait
      ADD V0, 1
      LD V4, 0x10
      SNE V0, V4
      LD V0, 0           ; wrap F -> 0
      JP loop`,

  'Random snow': `
  ; XOR random pixels forever — a twinkling field.
  loop:
      RND V0, 63         ; x in 0..63
      RND V1, 31         ; y in 0..31
      LD I, dot
      DRW V0, V1, 1
      JP loop
  dot:
      .db 0x80`,

  'Sum 1..10 = 55': `
  ; A counted loop; watch V0 reach 55 (0x37) in the Registers panel.
      LD V0, 0           ; sum
      LD V1, 1           ; i
  loop:
      ADD V0, V1
      ADD V1, 1
      SE V1, 11
      JP loop
  halt:
      JP halt`,
};

// ── keypad layout (COSMAC VIP) ───────────────────────────────────────────────
// Screen order (row-major) of hex values, and the PC keyboard key that maps to each.
const PAD = [
  [0x1, '1'], [0x2, '2'], [0x3, '3'], [0xC, '4'],
  [0x4, 'q'], [0x5, 'w'], [0x6, 'e'], [0xD, 'r'],
  [0x7, 'a'], [0x8, 's'], [0x9, 'd'], [0xE, 'f'],
  [0xA, 'z'], [0x0, 'x'], [0xB, 'c'], [0xF, 'v'],
];
const KEY_FROM_KB = {};
for (const [hex, kb] of PAD) KEY_FROM_KB[kb] = hex;

// ── DOM + canvas ──────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const canvas = $('screen');
const ctx = canvas.getContext('2d');
const COLS = 64, ROWS = 32;
const SCALE = canvas.width / COLS; // 10

const vm = new VM();
let running = false;
let cyclesPerFrame = 12;
let prevRegs = new Array(16).fill(0);

// ── rendering ──────────────────────────────────────────────────────────────────
const onColor = getComputedStyle(document.documentElement).getPropertyValue('--pixel-on').trim() || '#9dffcf';
const offColor = getComputedStyle(document.documentElement).getPropertyValue('--pixel-off').trim() || '#0a140f';

function draw() {
  ctx.fillStyle = offColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = onColor;
  const d = vm.display;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (d[y * COLS + x]) ctx.fillRect(x * SCALE, y * SCALE, SCALE, SCALE);
    }
  }
}

function renderRegs() {
  const el = $('regs');
  let html = '';
  for (let i = 0; i < 16; i++) {
    const changed = vm.V[i] !== prevRegs[i] ? ' changed' : '';
    html += `<span class="${changed.trim()}">V${i.toString(16).toUpperCase()} <b>${vm.V[i].toString(16).toUpperCase().padStart(2, '0')}</b></span>`;
  }
  html += `<span>I <b>${vm.I.toString(16).toUpperCase().padStart(3, '0')}</b></span>`;
  html += `<span>PC <b>${vm.pc.toString(16).toUpperCase().padStart(3, '0')}</b></span>`;
  html += `<span>SP <b>${vm.sp}</b></span>`;
  html += `<span>DT <b>${vm.delay}</b></span>`;
  el.innerHTML = html;
  prevRegs = Array.from(vm.V);
}

function renderDisasm() {
  const el = $('disasm');
  let html = '';
  const start = Math.max(0x200, vm.pc - 6);
  for (let a = start; a < start + 24 && a < vm.memory.length - 1; a += 2) {
    const op = (vm.memory[a] << 8) | vm.memory[a + 1];
    const text = `${a.toString(16).padStart(3, '0')}: ${disOp(op)}`;
    html += a === vm.pc ? `<span class="cur">${text}</span>\n` : text + '\n';
  }
  el.textContent = ''; // reset
  el.innerHTML = html;
}

function renderStatus(msg) {
  const s = vm.state();
  let txt = `cycles <b>${s.cycles}</b>   PC <b>0x${s.pc.toString(16)}</b>   I <b>0x${s.I.toString(16)}</b>   DT <b>${s.delay}</b>   ST <b>${s.sound}</b>`;
  if (s.waitingForKey >= 0) txt += `   <b>⌛ waiting for key → V${s.waitingForKey.toString(16).toUpperCase()}</b>`;
  if (s.halted) txt += `\n<span class="halt">HALTED: ${vm.trapMessage || 'done'}</span>`;
  if (msg) txt += `\n${msg}`;
  $('status').innerHTML = txt;
  $('beep').classList.toggle('on', vm.beeping);
}

function renderAll(msg) { draw(); renderRegs(); renderDisasm(); renderStatus(msg); }

// ── the run loop ────────────────────────────────────────────────────────────────
function frame() {
  if (!running) return;
  for (let i = 0; i < cyclesPerFrame; i++) {
    if (!vm.step()) break; // halted or blocked on a key
  }
  vm.tick60hz();
  renderAll();
  if (vm.halted) { running = false; }
  requestAnimationFrame(frame);
}

function start() { if (!running && !vm.halted) { running = true; requestAnimationFrame(frame); } }
function pause() { running = false; }
function stepOnce() { pause(); vm.step(); vm.tick60hz(); renderAll(); }

// ── assembling / loading ─────────────────────────────────────────────────────
let currentBytes = new Uint8Array(0);

function assembleAndLoad(src, { run = true } = {}) {
  pause();
  const msgEl = $('asm-msg');
  try {
    const bytes = assembleSrc(src);
    currentBytes = bytes;
    vm.load(bytes);
    prevRegs = new Array(16).fill(0);
    renderAll();
    msgEl.textContent = `✓ assembled ${bytes.length} bytes`;
    msgEl.className = 'asm-msg ok';
    if (run) start();
    return { ok: true, bytes };
  } catch (e) {
    msgEl.textContent = '✗ ' + e.message;
    msgEl.className = 'asm-msg err';
    return { ok: false, error: e.message };
  }
}

function loadExample(name) {
  const src = EXAMPLES[name];
  if (src == null) return false;
  $('src').value = src.replace(/^\n/, '');
  $('examples').value = name;
  assembleAndLoad($('src').value, { run: true });
  return true;
}

// ── keypad ─────────────────────────────────────────────────────────────────────
function buildKeypad() {
  const pad = $('keypad');
  pad.innerHTML = '';
  for (const [hex, kb] of PAD) {
    const b = document.createElement('button');
    b.dataset.key = hex;
    b.innerHTML = `${hex.toString(16).toUpperCase()}<span class="kb">${kb.toUpperCase()}</span>`;
    b.addEventListener('mousedown', (e) => { e.preventDefault(); pressKey(hex); });
    b.addEventListener('mouseup', () => releaseKey(hex));
    b.addEventListener('mouseleave', () => releaseKey(hex));
    b.addEventListener('touchstart', (e) => { e.preventDefault(); pressKey(hex); }, { passive: false });
    b.addEventListener('touchend', (e) => { e.preventDefault(); releaseKey(hex); });
    pad.appendChild(b);
  }
}
function padButton(hex) { return $('keypad').querySelector(`[data-key="${hex}"]`); }
function pressKey(hex) { vm.keyDown(hex); const b = padButton(hex); if (b) b.classList.add('down'); if (!running && !vm.halted) renderAll(); }
function releaseKey(hex) { vm.keyUp(hex); const b = padButton(hex); if (b) b.classList.remove('down'); }

window.addEventListener('keydown', (e) => {
  const hex = KEY_FROM_KB[e.key.toLowerCase()];
  if (hex !== undefined && !e.repeat) { e.preventDefault(); pressKey(hex); }
});
window.addEventListener('keyup', (e) => {
  const hex = KEY_FROM_KB[e.key.toLowerCase()];
  if (hex !== undefined) { e.preventDefault(); releaseKey(hex); }
});

// ── wire up controls ─────────────────────────────────────────────────────────
function init() {
  // examples dropdown
  const sel = $('examples');
  for (const name of Object.keys(EXAMPLES)) {
    const o = document.createElement('option');
    o.value = name; o.textContent = name; sel.appendChild(o);
  }
  sel.addEventListener('change', () => loadExample(sel.value));

  buildKeypad();

  $('btn-run').addEventListener('click', start);
  $('btn-pause').addEventListener('click', pause);
  $('btn-step').addEventListener('click', stepOnce);
  $('btn-reset').addEventListener('click', () => { assembleAndLoad($('src').value, { run: false }); });
  $('btn-assemble').addEventListener('click', () => assembleAndLoad($('src').value, { run: true }));

  const speed = $('speed');
  speed.addEventListener('input', () => { cyclesPerFrame = +speed.value; $('speed-val').textContent = speed.value; });

  // start on the first example
  loadExample(Object.keys(EXAMPLES)[0]);

  window.__ready = true;
}

// ── e2e hooks (used by e2e.js; harmless in normal use) ───────────────────────
window.__assemble     = (src) => assembleAndLoad(src, { run: false });
window.__loadExample  = (name) => loadExample(name);
window.__run          = () => start();
window.__pause        = () => pause();
window.__step         = () => { vm.step(); renderAll(); };
window.__reset        = () => assembleAndLoad($('src').value, { run: false });
window.__runCycles    = (n) => { for (let i = 0; i < n; i++) if (!vm.step()) break; vm.tick60hz(); renderAll(); };
window.__litPixels    = () => { let c = 0; for (const p of vm.display) c += p; return c; };
window.__pixel        = (x, y) => vm.display[y * COLS + x];
window.__regs         = () => Array.from(vm.V);
window.__reg          = (i) => vm.V[i];
window.__state        = () => vm.state();
window.__halted       = () => vm.halted;
window.__trap         = () => vm.trapMessage || null;
window.__pressKey     = (k) => pressKey(k);
window.__releaseKey   = (k) => releaseKey(k);
window.__exampleNames = () => Object.keys(EXAMPLES);
window.__asmError     = (src) => { try { assembleSrc(src); return null; } catch (e) { return e.message; } };

init();
