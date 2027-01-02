#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless front-end for Cog, the stack-based bytecode VM.
 *
 *   node cli.js --demo                 run every bundled example, output + check
 *   node cli.js run   [name|file]      assemble & run an example or a .cog file
 *   node cli.js dis   [name|file]      disassemble (with addresses)
 *   node cli.js hex   [name|file]      hex-dump the bytecode
 *   node cli.js trace [name|file]      run, printing the stack after each step
 *   node cli.js ops                    print the instruction set
 *   node cli.js -e '<asm>'             assemble & run assembly from the argument
 *
 * "name" is one of: arith sum fact fib gcd. A path ending in something other
 * than a bare name is read as an assembly source file.
 */

const fs = require('fs');
const C = require('./cog-core.js');
const { EXAMPLES, byName } = require('./examples.js');

function sourceFor(arg) {
  if (!arg) return byName.arith.source;
  if (byName[arg]) return byName[arg].source;
  if (fs.existsSync(arg)) return fs.readFileSync(arg, 'utf8');
  throw new Error(`no example named "${arg}" and no such file`);
}

function cmdRun(arg) {
  const src = sourceFor(arg);
  const r = C.run(src);
  if (r.output.length) console.log('output: ' + r.output.join(' '));
  console.log('result: ' + r.result + '   (' + r.steps + ' steps, ' + r.program.size + ' bytes)');
}

function cmdDis(arg) { console.log(C.disassemble(C.assemble(sourceFor(arg)))); }
function cmdHex(arg) { console.log(C.hexDump(C.assemble(sourceFor(arg)))); }

function cmdTrace(arg) {
  const vm = new C.VM(C.assemble(sourceFor(arg)));
  console.log('  ip  instruction        stack');
  console.log('  ──  ─────────────────  ─────────────────');
  let guard = 0;
  while (!vm.halted && guard++ < 2000) {
    const s = vm.snapshot();
    const instr = s.next ? s.next.text : '(halt)';
    console.log(`  ${String(s.ip).padStart(2)}  ${instr.padEnd(17)}  [${s.stack.join(', ')}]`);
    vm.step();
  }
  const f = vm.snapshot();
  console.log(`  ${String(f.ip).padStart(2)}  ${'(halted)'.padEnd(17)}  [${f.stack.join(', ')}]`);
  if (f.output.length) console.log('\noutput: ' + f.output.join(' '));
}

function cmdOps() {
  console.log('Cog instruction set — opcode byte + int32 operand(s):\n');
  for (const [name, operands] of C.SPEC) {
    const code = C.NAME_TO_OP[name].code;
    const size = 1 + 4 * operands;
    console.log(`  0x${code.toString(16).padStart(2, '0')}  ${name.padEnd(6)} ${operands} operand(s), ${size} byte(s)`);
  }
}

function demo() {
  console.log('════════════════════════════════════════════════════════════════');
  console.log(' Cog — a stack-based bytecode VM. Assemble → bytes → execute.');
  console.log(' Every program computes a hand-verifiable number.');
  console.log('════════════════════════════════════════════════════════════════\n');
  let allOk = true;
  for (const ex of EXAMPLES) {
    const a = C.assemble(ex.source);
    const r = new C.VM(a).run();
    const got = r.output.length ? r.output[r.output.length - 1] : r.result;
    const pass = got === ex.expect;
    allOk = allOk && pass;
    console.log(`${pass ? '✓' : '✗'} ${ex.name.padEnd(6)} ${ex.title.padEnd(20)} = ${got}  (expected ${ex.expect}, ${a.size} bytes, ${r.steps} steps)`);
  }
  console.log('\nTry:  node cli.js trace sum   |   node cli.js dis fact   |   node cli.js hex gcd');
  console.log('Run `node tests.js` for the full oracle-checked suite.');
  if (!allOk) process.exit(1);
}

function main(argv) {
  const args = argv.slice(2);
  const cmd = args[0];
  try {
    switch (cmd) {
      case undefined:
      case '--demo': return demo();
      case 'run': return cmdRun(args[1]);
      case 'dis': return cmdDis(args[1]);
      case 'hex': return cmdHex(args[1]);
      case 'trace': return cmdTrace(args[1]);
      case 'ops': return cmdOps();
      case '-e': {
        if (args[1] == null) throw new Error('-e needs an assembly string');
        const r = C.run(args[1]);
        if (r.output.length) console.log('output: ' + r.output.join(' '));
        console.log('result: ' + r.result);
        return;
      }
      default:
        console.log('unknown command: ' + cmd);
        console.log('try: --demo | run | dis | hex | trace | ops | -e');
        process.exit(2);
    }
  } catch (e) {
    console.error(e.name + ': ' + e.message + (e.line ? ' (line ' + e.line + ')' : ''));
    process.exit(1);
  }
}

main(process.argv);
