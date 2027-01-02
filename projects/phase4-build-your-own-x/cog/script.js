'use strict';
/*
 * script.js — the browser playground for Cog. Wires the same cog-core.js the CLI
 * and tests use to a live editor, disassembly/hex views, and a single-step
 * debugger that shows the operand stack, locals and output move instruction by
 * instruction. Runs the program oracle in-browser and exposes window hooks
 * (__ready, __oracle, __state…) for the e2e check.
 */

(function () {
  const C = window.Cog;
  const { EXAMPLES, byName } = window.CogExamples;
  const $ = (id) => document.getElementById(id);

  let vm = null;          // current VM (for stepping)
  let program = null;     // current assembled program
  let lineOffsets = [];   // disassembly: address of each listing line

  // ── assemble the editor contents, refreshing the views ──────────────────────
  function assembleCurrent() {
    const src = $('asm').value;
    try {
      program = C.assemble(src);
      $('asm-status').textContent = `${program.size} bytes`;
      $('asm-status').className = 'status ok';
      $('dis-status').textContent = '';
      renderDisassembly();
      renderHex();
      vm = new C.VM(program, { maxSteps: 5000000, maxDepth: 5000 });
      renderMachine(vm.snapshot());
      return true;
    } catch (e) {
      $('asm-status').textContent = e.message + (e.line ? ' (line ' + e.line + ')' : '');
      $('asm-status').className = 'status err';
      program = null; vm = null;
      return false;
    }
  }

  function renderDisassembly() {
    const el = $('dis');
    el.innerHTML = '';
    lineOffsets = [];
    const code = program.code;
    let ip = 0;
    while (ip < code.length) {
      const d = C.decodeAt(code, ip);
      const text = d.spec.name + (d.operands.length ? ' ' + d.operands.join(', ') : '');
      const line = document.createElement('div');
      line.textContent = `${String(ip).padStart(4, '0')}  ${text}`;
      line.dataset.ip = ip;
      el.appendChild(line);
      lineOffsets.push(ip);
      ip += d.size;
    }
  }

  function renderHex() { $('hex').textContent = C.hexDump(program); }

  function highlightIp(ip, halted) {
    const el = $('dis');
    for (const child of el.children) {
      child.className = (!halted && Number(child.dataset.ip) === ip) ? 'cur' : '';
    }
  }

  function renderMachine(s) {
    // stack
    const st = $('stack');
    st.innerHTML = '';
    if (s.stack.length === 0) {
      const e = document.createElement('div'); e.className = 'empty'; e.textContent = '(empty)'; st.appendChild(e);
    } else {
      s.stack.forEach((v, i) => {
        const cell = document.createElement('div');
        cell.className = 'cell' + (i === s.stack.length - 1 ? ' top' : '');
        cell.innerHTML = `<span class="idx">${i}${i === s.stack.length - 1 ? ' ← top' : ''}</span><span>${v}</span>`;
        st.appendChild(cell);
      });
    }
    // locals
    const loc = s.locals.map((v, i) => `<span class="k">l${i}</span>=${v === undefined ? 0 : v}`).join('  ');
    $('locals').innerHTML = 'locals (depth ' + s.depth + '): ' + (loc || '—');
    // output
    $('output').innerHTML = '<span class="lbl">output:</span> ' + (s.output.length ? s.output.join('  ') : '—');
    // status line
    const ipTxt = s.halted ? 'halted' : ('ip ' + s.ip + (s.next ? ' · ' + s.next.text : ''));
    $('ip-status').textContent = ipTxt + '  · ' + s.steps + ' steps';
    highlightIp(s.ip, s.halted);
  }

  // ── controls ─────────────────────────────────────────────────────────────
  function doRun() {
    if (!assembleCurrent()) return;
    try {
      const res = vm.run();
      renderMachine(vm.snapshot());
      $('dis-status').textContent = 'done → ' + res.result;
      $('dis-status').className = 'status ok';
    } catch (e) {
      $('dis-status').textContent = e.message;
      $('dis-status').className = 'status err';
    }
  }
  function doReset() { if (!program) { assembleCurrent(); return; } vm.reset(); renderMachine(vm.snapshot()); $('dis-status').textContent = ''; }
  function doStep() {
    if (!vm) { if (!assembleCurrent()) return; }
    if (vm.halted) return;
    try { const s = vm.step(); renderMachine(s); if (s.halted) { $('dis-status').textContent = 'halted'; $('dis-status').className = 'status ok'; } }
    catch (e) { $('dis-status').textContent = e.message; $('dis-status').className = 'status err'; }
  }

  $('run-btn').onclick = doRun;
  $('reset-btn').onclick = doReset;
  $('step-btn').onclick = doStep;
  $('asm').addEventListener('input', () => { assembleCurrent(); });
  document.querySelectorAll('[data-ex]').forEach((b) => {
    b.onclick = () => { $('asm').value = byName[b.dataset.ex].source; assembleCurrent(); };
  });

  // ── instruction-set reference ──────────────────────────────────────────────
  (function renderOpRef() {
    const el = $('opref');
    for (const [name, operands] of C.SPEC) {
      const code = C.NAME_TO_OP[name].code;
      const d = document.createElement('div');
      d.className = 'op';
      d.innerHTML = `<b>${name}</b><span class="cd">0x${code.toString(16).padStart(2, '0')}</span><span>${operands ? operands + ' op' : ''}</span>`;
      el.appendChild(d);
    }
  })();

  // ── the oracle: assemble & run every bundled program in-browser ─────────────
  function runOracle() {
    const results = { all: true, programs: {} };
    for (const ex of EXAMPLES) {
      let got = null, ok = false;
      try {
        const r = C.run(ex.source);
        got = r.output.length ? r.output[r.output.length - 1] : r.result;
        ok = got === ex.expect;
      } catch (e) { ok = false; got = 'error: ' + e.message; }
      results.programs[ex.name] = { got, expect: ex.expect, ok };
      results.all = results.all && ok;
    }
    return results;
  }

  const oracle = runOracle();
  const badge = $('oracle-badge');
  if (oracle.all) { badge.textContent = '✓ all programs compute their verified result'; badge.className = 'badge ok'; }
  else { badge.textContent = '✗ a program produced the wrong result'; badge.className = 'badge fail'; }

  // load the first example to start
  $('asm').value = byName.sum.source;
  assembleCurrent();

  // e2e hooks
  window.__oracle = oracle;
  window.__state = () => (vm ? vm.snapshot() : null);
  window.__runSource = (src) => C.run(src);
  window.__ready = true;
})();
