# Cog — a stack-based bytecode virtual machine, from scratch

> Part of **AppIdeasAutomated**, an automated [Claude Code](https://claude.com/claude-code)
> routine. Source 4: [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x),
> the **“Build your own Virtual Machine”** category.

Cog is a tiny but complete toolchain for a made-up machine: an **assembler** that
turns human-readable assembly into a flat stream of bytes (real bytecode — one
opcode byte plus fixed-width little-endian operands), a **disassembler** that
turns those bytes back into assembly, and a **stack-based VM** that executes the
bytecode one instruction at a time on an operand stack with a call stack of
frames. It has **no dependencies, no `eval`, no `new Function`**, and the core
runs unchanged in Node and the browser (plain arrays + `DataView`).

Most "build a VM" tutorials stop at an array of opcodes and a `switch`. Cog goes
to the usual bar of this routine: a genuine byte-level encoding you can hex-dump,
labels, subroutines with their own local slots and a real call stack, a
disassembler that **round-trips byte-for-byte**, and a single-step debugger you
can watch move.

## Why this is objectively checkable

A stack machine is a perfect subject for an oracle: its output is **fully
determined** by its instruction semantics, so every program has one right answer
you can compute by hand. The suite anchors to those answers, never to Cog's own
behaviour:

- the **byte encoding** is asserted byte-for-byte (`PUSH 6` → `01 06 00 00 00`);
- `assemble(disassemble(code))` is checked to be **byte-identical** for every
  bundled program;
- every arithmetic / comparison / logic op is checked against plain JS, and
  **DIV/MOD are checked to truncate toward zero** (C semantics) including the
  four sign combinations;
- whole programs compute **hand-computed numbers**: `6×7 = 42`, `Σ1..100 = 5050`,
  `10! = 3628800`, `fib(20) = 6765`, `gcd(48,36) = 12`;
- local slots are checked to be **per-frame** (a callee can't clobber its
  caller's locals);
- malformed assembly and illegal runtime states (underflow, divide-by-zero,
  unknown opcode, runaway recursion, infinite loops) raise the right errors.

## The machine

- **Operand stack** — where all the work happens. Instructions pop their inputs
  and push their results.
- **Call stack** — a stack of frames. `CALL addr, argc` pops `argc` values into a
  fresh frame's local slots and jumps; `RET` pops the result, restores the
  caller's frame, and pushes the result back.
- **Locals** — per-frame slots addressed by index, via `LOAD i` / `STORE i`.
- **Values** — JS integers; `DIV`/`MOD` truncate toward zero.

### Instruction set

One opcode byte; operands are signed 32-bit little-endian. Instruction size is
`1 + 4 × (operand count)`.

| group | instructions |
| --- | --- |
| stack | `PUSH n` · `POP` · `DUP` · `SWAP` · `OVER` |
| arithmetic | `ADD` · `SUB` · `MUL` · `DIV` · `MOD` · `NEG` |
| compare | `EQ` · `NE` · `LT` · `LE` · `GT` · `GE` (push `1`/`0`) |
| logic | `AND` · `OR` · `NOT` (0 is false, non-zero is true) |
| control | `JMP a` · `JZ a` · `JNZ a` (absolute byte address) |
| locals | `LOAD i` · `STORE i` |
| calls | `CALL addr, argc` · `RET` |
| io / end | `PRINT` (emit top, leave it on the stack) · `HALT` |

### Assembly syntax

```asm
; comments start with a semicolon
      PUSH 10          ; decimal or 0x-hex operands
      CALL fact, 1     ; jump/call targets may be labels
      PRINT
      HALT
fact:                  ; a label resolves to a byte address
      LOAD 0
      PUSH 1
      LE
      JZ recurse
      PUSH 1
      RET
recurse:
      LOAD 0
      LOAD 0
      PUSH 1
      SUB
      CALL fact, 1
      MUL
      RET
```

## Run it

```bash
node cli.js --demo          # assemble & run every bundled program, checked
node cli.js run fib         # run an example (arith|sum|fact|fib|gcd) or a file
node cli.js trace gcd       # run, printing the stack after each instruction
node cli.js dis fact        # disassemble (with addresses)
node cli.js hex arith       # hex-dump the bytecode
node cli.js ops             # print the instruction set
node cli.js -e 'PUSH 6
PUSH 7
MUL
PRINT
HALT'                       # assemble & run assembly from the argument

node tests.js               # the full oracle-checked unit suite (81 assertions)
node e2e.js                 # drive the browser playground (Playwright; skips if absent)
```

Open [`index.html`](./index.html) for the **playground**: an editor you can type
assembly into, live disassembly and hex views, and a **single-step debugger**
that shows the operand stack, locals and output move instruction by instruction —
over an in-browser oracle badge that runs every bundled program and checks its
result.

## Files

| file | what it is |
| --- | --- |
| `cog-core.js` | the assembler, disassembler and VM (DOM/IO-free; CommonJS + `window.Cog`) |
| `examples.js` | the bundled programs with hand-computed expected outputs (shared by all three front-ends) |
| `cli.js` | the headless command-line front-end |
| `tests.js` | the oracle-checked unit suite |
| `e2e.js` | the Playwright end-to-end check |
| `index.html` / `style.css` / `script.js` | the browser playground + step debugger |

---

_Built automatically on 2027-01-02 by the AppIdeasAutomated Claude Code routine._
