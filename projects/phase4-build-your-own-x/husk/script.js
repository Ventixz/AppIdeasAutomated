'use strict';
/*
 * script.js — the browser playground for Husk. Wires the from-scratch shell in
 * husk-core.js to the DOM: an interactive terminal, a live token view, the parse
 * tree, the in-memory filesystem and the environment, plus the POSIX behaviour
 * oracle badge.
 *
 * It also exposes window.__* hooks so e2e.js can drive the real page in a
 * headless browser and assert on behaviour, not pixels.
 */
(function () {
  const { Shell, tokenize, parse } = window.Husk;
  const $ = (sel) => document.querySelector(sel);

  let sh = new Shell({ seedDemo: true });
  const history = [];
  let histIdx = -1;

  // ── POSIX behaviour oracle ─────────────────────────────────────────────────
  // Each case runs a line in a throwaway shell and checks exact output/status.
  const ORACLE = [
    { label: 'quoting: single quotes are literal', line: "echo '$HOME'", expect: '$HOME\n' },
    { label: 'expansion: $x splits, "$x" does not', line: 'x="a b"; echo $x | wc -w', expect: '2\n' },
    { label: 'pipeline: stdout → stdin', line: 'echo abc | rev', expect: 'cba\n' },
    { label: 'exit status: false; echo $?', line: 'false; echo $?', expect: '1\n' },
    { label: '&& short-circuits on success', line: 'true && echo ok', expect: 'ok\n' },
    { label: '|| short-circuits on failure', line: 'false || echo rescued', expect: 'rescued\n' },
    { label: 'redirection round-trips a file', line: 'echo hi > /tmp.txt; cat /tmp.txt', expect: 'hi\n' },
    { label: 'globbing sorts matches', line: 'mkdir /g; cd /g; touch b a; echo *', expect: 'a b\n' },
  ];
  function runOracle() {
    const tbody = $('#oracle-table tbody');
    tbody.innerHTML = '';
    let allOK = true;
    for (const c of ORACLE) {
      let got, good;
      try { got = new Shell({ seedDemo: true }).run(c.line).stdout; good = got === c.expect; }
      catch (e) { got = 'threw: ' + e.message; good = false; }
      if (!good) allOK = false;
      const tr = document.createElement('tr');
      tr.innerHTML =
        `<td>${esc(c.label)}</td>` +
        `<td class="code">${esc(c.line)}</td>` +
        `<td class="mark ${good ? 'ok' : 'bad'}">${good ? '✓' : '✗'}</td>`;
      tbody.appendChild(tr);
    }
    const badge = $('#oracle-badge');
    badge.textContent = allOK ? 'all POSIX cases pass' : 'BEHAVIOUR MISMATCH';
    badge.className = 'badge ' + (allOK ? 'ok' : 'bad');
    return allOK;
  }

  // ── Terminal ────────────────────────────────────────────────────────────────
  function shortCwd() { return sh.cwd.replace(sh.getVar('HOME'), '~') || '/'; }
  function writeLine(cls, text) {
    const div = document.createElement('div');
    div.className = 'tline ' + cls;
    div.textContent = text;
    $('#term').appendChild(div);
  }
  function execute(line) {
    writeLine('cmd-echo', `husk:${shortCwd()}$ ${line}`);
    let r;
    try { r = sh.run(line); }
    catch (e) { writeLine('stderr', String(e.message || e)); return; }
    if (r.stdout) writeLine('stdout', r.stdout.replace(/\n$/, ''));
    if (r.stderr) writeLine('stderr', r.stderr.replace(/\n$/, ''));
    const term = $('#term');
    term.scrollTop = term.scrollHeight;
    refresh();
  }

  function submit() {
    const input = $('#cmd');
    const line = input.value;
    if (line.trim() === '') return;
    history.push(line); histIdx = history.length;
    execute(line);
    input.value = '';
    renderInspectors('');
  }

  // ── Inspectors: tokens, AST, filesystem, variables ──────────────────────────
  function renderTokens(line) {
    const box = $('#tokens');
    box.innerHTML = '';
    let tks;
    try { tks = tokenize(line); } catch (e) { box.innerHTML = `<span class="tok err">${esc(e.message)}</span>`; $('#tok-count').textContent = '!'; return; }
    $('#tok-count').textContent = tks.length + ' tok';
    for (const t of tks) {
      if (t.type === 'op') {
        const s = document.createElement('span'); s.className = 'tok op'; s.textContent = t.value; box.appendChild(s);
      } else {
        const wrap = document.createElement('span'); wrap.className = 'tok word';
        for (const f of t.frags) {
          const seg = document.createElement('span');
          seg.className = 'seg ' + f.mode;
          seg.textContent = f.text;
          seg.title = { bare: 'unquoted', dq: 'double-quoted', sq: 'single-quoted' }[f.mode];
          wrap.appendChild(seg);
        }
        box.appendChild(wrap);
      }
    }
  }

  function renderAST(line) {
    const pre = $('#ast');
    if (line.trim() === '') { pre.textContent = '—'; return; }
    try {
      const ast = parse(tokenize(line));
      pre.textContent = astText(ast);
    } catch (e) { pre.textContent = e.message; }
  }
  function astText(ast) {
    const out = [];
    const sep = { ';': 'list' };
    ast.items.forEach((item, i) => {
      out.push(`• item ${i + 1}`);
      out.push(nodeText(item, 1));
    });
    return out.join('\n');
  }
  function nodeText(node, d) {
    const pad = '  '.repeat(d);
    if (node.type === 'andor') {
      return `${pad}and-or (${node.op})\n${nodeText(node.left, d + 1)}\n${nodeText(node.right, d + 1)}`;
    }
    if (node.type === 'pipeline') {
      return node.commands.map((c, i) => `${pad}cmd[${i}]: ${cmdText(c)}`).join('\n');
    }
    return pad + JSON.stringify(node);
  }
  function cmdText(c) {
    const words = c.words.map((w) => w.map((f) => f.text).join('')).join(' ');
    const asg = c.assigns.map((a) => a.name + '=…').join(' ');
    const rd = c.redirs.map((r) => r.op + (r.target.map((f) => f.text).join(''))).join(' ');
    return [asg, words, rd].filter(Boolean).join('  ');
  }

  function renderInspectors(line) { renderTokens(line); renderAST(line); }

  function renderFS() {
    const pre = $('#fstree');
    const lines = [];
    let count = 0;
    function walk(node, path, depth) {
      const names = [...node.children.keys()].sort();
      for (const nm of names) {
        const child = node.children.get(nm);
        const isd = child.type === 'dir';
        count++;
        lines.push('  '.repeat(depth) + (isd ? '📁 ' : '📄 ') + nm + (isd ? '/' : ''));
        if (isd) walk(child, path + '/' + nm, depth + 1);
      }
    }
    walk(sh.fs.root, '', 0);
    pre.textContent = lines.length ? lines.join('\n') : '(empty)';
    $('#fs-count').textContent = count + ' node' + (count === 1 ? '' : 's');
  }

  function renderVars() {
    const tbody = $('#vars tbody');
    tbody.innerHTML = '';
    const names = Object.keys(sh.vars).sort();
    for (const nm of names) {
      const tr = document.createElement('tr');
      const exp = sh.exported.has(nm);
      tr.innerHTML = `<td class="k">${esc(nm)}</td><td class="v">${esc(sh.vars[nm])}</td>` +
        `<td class="x">${exp ? '<span class="chip exp">export</span>' : ''}</td>`;
      tbody.appendChild(tr);
    }
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="k">$?</td><td class="v">${sh.status}</td><td class="x"></td>`;
    tbody.appendChild(tr);
    $('#var-count').textContent = names.length + ' var' + (names.length === 1 ? '' : 's');
  }

  function refresh() {
    $('#term-cwd').textContent = shortCwd();
    $('#prompt').textContent = `husk:${shortCwd()}$`;
    renderFS();
    renderVars();
  }

  // ── Examples ────────────────────────────────────────────────────────────────
  const EXAMPLES = [
    'seq 1 5 | rev',
    'cat fruits.txt | sort | uniq -c',
    'echo "home is $HOME"',
    'x="a b c"; echo $x | wc -w',
    'ls *.txt',
    'grep apple fruits.txt | wc -l',
    'false || echo rescued; echo $?',
    'mkdir -p a/b; cd a/b; pwd',
    'echo saved > note.txt; cat note.txt',
    'help',
  ];
  function renderExamples() {
    const box = $('#examples');
    box.innerHTML = '';
    for (const ex of EXAMPLES) {
      const b = document.createElement('button');
      b.className = 'example';
      b.textContent = ex;
      b.addEventListener('click', () => { $('#cmd').value = ex; renderInspectors(ex); $('#cmd').focus(); });
      box.appendChild(b);
    }
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ── Boot ─────────────────────────────────────────────────────────────────────
  function reset() {
    sh = new Shell({ seedDemo: true });
    $('#term').innerHTML = '';
    writeLine('note', 'husk — a shell built from scratch. Type a command, or click an example. `help` lists builtins.');
    refresh();
    renderInspectors('');
  }

  window.addEventListener('DOMContentLoaded', () => {
    runOracle();
    renderExamples();
    reset();

    $('#cmd').addEventListener('input', (e) => renderInspectors(e.target.value));
    $('#cmd').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (histIdx > 0) { histIdx--; $('#cmd').value = history[histIdx]; renderInspectors($('#cmd').value); } }
      else if (e.key === 'ArrowDown') { e.preventDefault(); if (histIdx < history.length - 1) { histIdx++; $('#cmd').value = history[histIdx]; } else { histIdx = history.length; $('#cmd').value = ''; } renderInspectors($('#cmd').value); }
    });
    $('#run-btn').addEventListener('click', submit);
    $('#reset-btn').addEventListener('click', reset);

    // e2e hooks.
    window.__ready = true;
    window.__oracleOK = runOracle;
    window.__run = (line) => { $('#cmd').value = line; submit(); };
    window.__exec = (line) => sh.run(line);          // run without touching the DOM input
    window.__state = () => ({ cwd: sh.cwd, status: sh.status, vars: { ...sh.vars }, files: fsFlat() });
    window.__termText = () => $('#term').textContent;
    window.__tokens = (line) => tokenize(line);
    window.__reset = reset;
  });

  function fsFlat() {
    const out = [];
    (function walk(node, path) {
      for (const nm of [...node.children.keys()].sort()) {
        const child = node.children.get(nm);
        const p = path + '/' + nm;
        out.push(child.type === 'dir' ? p + '/' : p);
        if (child.type === 'dir') walk(child, p);
      }
    })(sh.fs.root, '');
    return out;
  }
})();
