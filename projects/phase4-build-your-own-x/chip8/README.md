# Blip — a CHIP-8 emulator from scratch (build-your-own-x)

**Blip** is a small but complete **CHIP-8 emulator written from scratch** in one
dependency-free JavaScript file: a fetch/decode/execute core that runs all **35
opcodes**, a **64×32 XOR sprite display** with collision detection, the hex
font, BCD, delay/sound timers, a 16-key keypad, and the famous interpreter
**"quirks"** (shift / load-store / jump) made switchable. It ships with a
**two-pass assembler** and a disassembler so you can write programs in readable
mnemonics. This is a project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **Build your own Emulator /
Virtual Machine** category.

CHIP-8 is the canonical first emulator: an interpreted 8-bit virtual machine
from the 1970s (the COSMAC VIP). Most tutorials implement a dozen opcodes and
call it done. Blip goes to the routine's usual bar instead:

- **No dependencies, no `eval`, no `new Function`.** The CPU, the assembler and
  the disassembler are all written by hand.
- **All 35 opcodes, exactly specified.** Including the subtle ones — `8XY4`
  carry, `8XY5/8XY7` borrow semantics, the `VF`-as-destination edge case, `DXYN`
  XOR drawing with the collision flag, `FX33` BCD, `FX29` font lookup, and
  `FX0A` blocking on a key press.
- **An objective oracle.** Every opcode has precise, documented semantics, so
  the test suite computes the expected register/memory/display state **by hand**
  and asserts the VM matches — no fuzzy "looks right" checks.
- **The quirks are switchable.** CHIP-8 interpreters famously disagree on a
  handful of instructions; Blip can emulate either the original VIP or the later
  CHIP-48/SCHIP behaviour for shift, load/store, jump and `FX1E`.

## The machine

```
  memory[4096]      V0..VF (8-bit) + VF flag      I (12-bit index)
  ┌──────────────┐  ┌───────────────────────┐    PC, SP, stack[16]
  │ 0x000 font   │  │  general registers     │    delay timer, sound timer (60 Hz)
  │ 0x200 program│  └───────────────────────┘
  │   …   data   │        64 × 32 monochrome display (XOR sprites, VF = collision)
  └──────────────┘        16-key hex keypad (0–F)

  step():  opcode = mem[PC]<<8 | mem[PC+1];  PC += 2;  decode on the top nibble
```

## Opcodes

All 35, grouped: `00E0` CLS · `00EE` RET · `1NNN` JP · `2NNN` CALL · `3/4/5/9`
skips · `6XNN` LD · `7XNN` ADD · `8XY0-E` ALU (LD/OR/AND/XOR/ADD/SUB/SHR/SUBN/SHL)
· `ANNN` LD I · `BNNN` JP V0 · `CXNN` RND · `DXYN` DRW · `EX9E/EXA1` key skips ·
`FX07/15/18` timers · `FX0A` wait-key · `FX1E` ADD I · `FX29` font · `FX33` BCD ·
`FX55/FX65` register store/load.

## Run it

```bash
node cli.js --demo                   # assemble + run a built-in demo, show the screen
node cli.js --trace prog.asm         # run, printing one line per instruction
node cli.js --asm prog.asm -o rom.ch8  # assemble source to a .ch8 binary
node cli.js --asm prog.asm           # ...or print the assembled hex
node cli.js --dis rom.ch8            # disassemble a ROM to mnemonics
node cli.js --run rom.ch8            # run a binary ROM headless
```

`node cli.js --demo` decodes 137 to BCD and renders each digit with the hex
font:

```
│                    █       ████      ████                      │
│                   ██          █         █                      │
│                    █       ████        █                       │
│                    █          █       █                        │
│                   ███      ████       █                        │
```

Open [`index.html`](./index.html) for the **browser playground**: a scaled
canvas display, a clickable/keyboard hex keypad, an assembler editor with six
example programs (a bouncing ball, keypad echo, a BCD/font render, a counter,
random snow, a counted loop), and live **registers** and **disassembly** panels
that follow the program counter.

### Library

```js
const { CHIP8, assemble } = require('./blip-core.js');
const vm = new CHIP8();                       // default quirks = original COSMAC VIP
vm.load(assemble('LD V0, 5\nLD V1, 3\nADD V0, V1\nhalt: JP halt'));
vm.run(100);
vm.V[0];        // → 8
vm.toText();    // ASCII render of the 64×32 display
```

## The assembler

A tiny two-pass assembler: labels (`name:`), `.org NNN`, `.db b,b,…` for raw
data/sprites, `;` comments, and every standard mnemonic. Operands may be
registers (`V0`–`VF`), numbers (`42`, `0x2A`, `0b1010`), or labels for
addresses. Pass 1 assigns addresses and collects labels; pass 2 emits bytes.

```asm
    LD V0, 137
    LD I, scratch
    LD B, V0           ; BCD-decode into scratch[0..2]
    LD V3, [I]         ; load them into V0,V1,V2
    LD F, V0           ; I -> font glyph for the digit
    DRW V5, V6, 5
halt:
    JP halt
scratch:
    .db 0, 0, 0
```

## Tests

```bash
node tests.js   # 105 assertions: every opcode's register/memory/flag effect
                # computed by hand, the VF-as-destination edge case, XOR draw +
                # collision + clipping, BCD, timers, FX0A, the assembler's exact
                # bytes for all 35 mnemonic forms, labels/.org/.db, the
                # disassembler round-trip, and whole-program integration runs.
node e2e.js     # 18 Playwright checks driving the playground in a real browser.
```

A CHIP-8 interpreter has an unusually clean oracle — the opcodes are precisely
specified — so the suite leans on **hand-computed expected state** per
instruction, **exact assembler output** checked against the opcode encoding, and
**known-answer programs** (a loop that sums 1..10 to 55, a BCD render of 137).

---

_Part of [AppIdeasAutomated](https://github.com/Ventixz/AppIdeasAutomated) — an
automated Claude Code routine that builds one project a day._
