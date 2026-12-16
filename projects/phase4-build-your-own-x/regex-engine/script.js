/*
 * script.js — wires the browser playground to regex-core.js.
 *
 * It drives our own engine for every result, and separately runs the browser's
 * native RegExp on the same inputs purely as an independent oracle for the
 * green ✓ line (comparing match verdict, index and extent — the guarantees our
 * engine makes against JS).
 */
'use strict';

(function () {
  const { Regex, tokenize, parse, compile } = window.RegexEngine;

  const $ = (id) => document.getElementById(id);
  const patternEl = $('pattern');
  const flagsEl = $('flags');
  const subjectEl = $('subject');
  const fI = $('f-i'), fS = $('f-s'), fM = $('f-m'), fG = $('f-g');
  const highlightEl = $('highlight');
  const groupsEl = $('groups');
  const errorEl = $('error');
  const programEl = $('program');
  const verifiedEl = $('verified');

  const PRESETS = [
    { label: 'date', pat: '(\\d{4})-(\\d{2})-(\\d{2})', flags: 'g', str: 'from 2026-12-16 to 2027-01-02' },
    { label: 'email', pat: '(\\w+)@(\\w+\\.\\w+)', flags: 'g', str: 'a@x.io, b@y.com; not @nope' },
    { label: 'greedy vs lazy', pat: '<.+?>', flags: 'g', str: '<a><b><c>' },
    { label: 'word boundary', pat: '\\bcat\\b', flags: 'g', str: 'cat scatter cat category cat' },
    { label: 'backreference', pat: '(\\w+) \\1', flags: 'g', str: 'the the end of of time' },
    { label: 'hex color', pat: '#[0-9a-f]{6}\\b', flags: 'gi', str: 'bg #0F1220 and #5EE0B0!' },
    { label: 'ReDoS', pat: '(a+)+$', flags: '', str: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa!' },
  ];

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  // Render a piece of text with visible whitespace markers for newlines/tabs.
  function renderText(s) {
    return escapeHtml(s)
      .replace(/\n/g, '<span class="ws">¶</span>\n')
      .replace(/\t/g, '<span class="ws">→</span>');
  }

  function getFlags() {
    return (fI.checked ? 'i' : '') + (fS.checked ? 's' : '') + (fM.checked ? 'm' : '') + (fG.checked ? 'g' : '');
  }
  function getEngine() {
    const r = document.querySelector('input[name="engine"]:checked');
    return r ? r.value : 'nfa';
  }

  // Build highlighted HTML from the subject and a list of {index, length} spans.
  function highlightSpans(str, spans) {
    if (spans.length === 0) {
      return `<span class="nomatch">${renderText(str) || '(empty string — no match)'}</span>`;
    }
    let html = '', last = 0;
    spans.forEach((sp, i) => {
      html += renderText(str.slice(last, sp.index));
      const piece = str.slice(sp.index, sp.index + sp.length);
      const cls = i % 2 === 0 ? 'm m0' : 'm m0 m1';
      html += `<span class="${cls}" title="match ${i + 1}">${sp.length === 0 ? '∅' : renderText(piece)}</span>`;
      last = sp.index + sp.length;
    });
    html += renderText(str.slice(last));
    return html;
  }

  function renderGroups(m) {
    if (!m || m.length <= 1) { groupsEl.innerHTML = ''; return; }
    let html = '';
    for (let g = 1; g < m.length; g++) {
      const v = m[g];
      html += `<span class="group-chip"><span class="gi">$${g}</span> = ` +
        (v === undefined ? '<span class="unset">unset</span>' : `<span class="gv">${escapeHtml(JSON.stringify(v))}</span>`) +
        '</span>';
    }
    groupsEl.innerHTML = html;
  }

  function renderProgram(pattern, flags) {
    try {
      const { ast, groupCount } = parse(tokenize(pattern), flags);
      const prog = compile(ast, groupCount, flags);
      let html = '';
      prog.forEach((inst, i) => {
        let op = inst.op, arg = '';
        if (inst.op === 'char') arg = inst.label;
        else if (inst.op === 'split') arg = `${inst.x}, ${inst.y}`;
        else if (inst.op === 'jmp') arg = `${inst.x}`;
        else if (inst.op === 'save') arg = `slot ${inst.slot} (${inst.slot % 2 === 0 ? 'open' : 'close'} grp ${Math.floor(inst.slot / 2)})`;
        else if (inst.op === 'assert') arg = inst.kind;
        html += `<span class="idx">${String(i).padStart(3)}</span>  <span class="op">${op.padEnd(6)}</span> <span class="arg">${escapeHtml(arg)}</span>\n`;
      });
      programEl.innerHTML = html || '(empty program)';
    } catch (e) {
      programEl.textContent = '(cannot compile: ' + e.message + ')\n\n' +
        'Patterns with backreferences have no NFA program — they run on the backtracking engine.';
    }
  }

  // Our engine returns match arrays with index + group strings but not group
  // positions; for highlighting we re-derive each match's extent from index and
  // match[0].length, which is all we need.
  function runOurs(re, str, engine, global) {
    if (global) {
      const ms = re.matchAll(str, engine);
      return ms.map((m) => ({ index: m.index, length: m[0].length, m }));
    }
    const m = re.exec(str, 0, engine);
    return m ? [{ index: m.index, length: m[0].length, m }] : [];
  }

  // Native RegExp oracle: list of {index, length} for the same scan.
  function runNative(pattern, flags, str, global) {
    try {
      const re = new RegExp(pattern, flags.replace(/[^gimsy]/g, ''));
      if (global) {
        const out = [];
        const g = new RegExp(pattern, flags.includes('g') ? flags.replace(/[^gimsy]/g, '') : (flags.replace(/[^imsy]/g, '') + 'g'));
        let m; let guard = 0;
        while ((m = g.exec(str)) && guard++ < 100000) {
          out.push({ index: m.index, length: m[0].length });
          if (m[0].length === 0) g.lastIndex++;
        }
        return out;
      }
      const m = re.exec(str);
      return m ? [{ index: m.index, length: m[0].length }] : [];
    } catch (e) {
      return null; // native couldn't compile (e.g. a construct it rejects)
    }
  }

  function setVerified(ours, native) {
    if (native === null) {
      verifiedEl.textContent = '(native RegExp declined this pattern — nothing to compare)';
      verifiedEl.className = 'verified';
      return;
    }
    const a = ours.map((s) => [s.index, s.length]);
    const b = native.map((s) => [s.index, s.length]);
    const same = JSON.stringify(a) === JSON.stringify(b);
    if (same) {
      verifiedEl.textContent = `✓ verified — agrees with native RegExp (${a.length} match${a.length === 1 ? '' : 'es'})`;
      verifiedEl.className = 'verified good';
    } else {
      verifiedEl.textContent = '✗ differs from native RegExp (this would be a bug)';
      verifiedEl.className = 'verified bad';
    }
  }

  function update() {
    const pattern = patternEl.value;
    const flags = getFlags();
    flagsEl.value = flags;
    const engine = getEngine();
    const str = subjectEl.value;
    const global = flags.includes('g');

    errorEl.textContent = '';
    renderProgram(pattern, flags);

    let re;
    try { re = new Regex(pattern, flags); }
    catch (e) {
      errorEl.textContent = 'Pattern error: ' + e.message;
      highlightEl.innerHTML = '';
      groupsEl.innerHTML = '';
      verifiedEl.textContent = '';
      verifiedEl.className = 'verified';
      return;
    }

    const spans = runOurs(re, str, engine, global);
    highlightEl.innerHTML = highlightSpans(str, spans);
    renderGroups(spans.length ? spans[0].m : null);

    const native = runNative(pattern, flags, str, global);
    setVerified(spans, native);
  }

  // ---- the ReDoS race -----------------------------------------------------
  const nRange = $('n-range');
  const nLabel = $('n-label');
  const raceBtn = $('race-btn');
  const raceOut = $('race-out');

  nRange.addEventListener('input', () => { nLabel.textContent = nRange.value; });

  raceBtn.addEventListener('click', () => {
    const n = parseInt(nRange.value, 10);
    const str = 'a'.repeat(n) + '!';
    const re = new Regex('(a+)+$');
    raceBtn.disabled = true;
    raceOut.innerHTML = '<div class="metric">racing…</div>';
    // Defer so the "racing…" paint lands before a possibly-slow backtrack.
    setTimeout(() => {
      const res = re.race(str, 500000);
      const nfa = res.nfa, bt = res.backtrack;
      let html = '';
      html += `<div class="race-card win"><h4>Pike VM (Thompson NFA)</h4>` +
        `<div class="metric">matched: <strong>${nfa.matched}</strong></div>` +
        `<div class="metric">time: ${nfa.ms.toFixed(3)} ms</div>` +
        `<div class="metric">work ≤ ${nfa.bound} state-steps — <span class="verdict-ok">linear, guaranteed</span></div></div>`;
      if (bt.exceeded) {
        html += `<div class="race-card lose"><h4>Backtracking engine</h4>` +
          `<div class="metric">matched: — (gave up)</div>` +
          `<div class="metric">time: ${bt.ms.toFixed(1)} ms</div>` +
          `<div class="metric">exceeded the ${(500000).toLocaleString()}-step budget — <span class="verdict-bad">catastrophic</span></div>` +
          `<div class="metric">this is the ReDoS that would freeze the tab with native <code>RegExp</code></div></div>`;
      } else {
        html += `<div class="race-card"><h4>Backtracking engine</h4>` +
          `<div class="metric">matched: <strong>${bt.matched}</strong></div>` +
          `<div class="metric">time: ${bt.ms.toFixed(3)} ms</div>` +
          `<div class="metric">work: ${bt.steps.toLocaleString()} steps</div></div>`;
      }
      raceOut.innerHTML = html;
      raceBtn.disabled = false;
    }, 30);
  });

  // ---- presets & wiring ---------------------------------------------------
  const presetsEl = $('presets');
  PRESETS.forEach((p) => {
    const b = document.createElement('button');
    b.textContent = p.label;
    b.addEventListener('click', () => {
      patternEl.value = p.pat;
      subjectEl.value = p.str;
      fI.checked = p.flags.includes('i');
      fS.checked = p.flags.includes('s');
      fM.checked = p.flags.includes('m');
      fG.checked = p.flags.includes('g');
      update();
    });
    presetsEl.appendChild(b);
  });

  [patternEl, subjectEl].forEach((el) => el.addEventListener('input', update));
  [fI, fS, fM, fG].forEach((el) => el.addEventListener('change', update));
  document.querySelectorAll('input[name="engine"]').forEach((el) => el.addEventListener('change', update));

  // Initial state.
  patternEl.value = '(\\d{4})-(\\d{2})-(\\d{2})';
  subjectEl.value = 'from 2026-12-16 to 2027-01-02';
  update();
})();
