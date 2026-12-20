'use strict';
/* script.js — wires the msh core to the browser terminal playground. */

(function () {
  const { Shell, demoShell, BUILTINS } = window.MSH;

  const outputEl = document.getElementById('output');
  const inputEl = document.getElementById('cmdline');
  const promptEl = document.getElementById('prompt');
  const terminalEl = document.getElementById('terminal');
  const examplesEl = document.getElementById('examples');
  const builtinsEl = document.getElementById('builtins');
  const resetBtn = document.getElementById('reset');

  let sh = demoShell();
  const history = [];
  let histPos = 0;

  function updatePrompt() { promptEl.textContent = 'msh:' + sh.vfs.cwd + '$'; }

  function append(text, cls) {
    if (!text) return;
    const span = document.createElement('span');
    span.className = cls;
    span.textContent = text;
    outputEl.appendChild(span);
  }

  function echoCommand(line) {
    const div = document.createElement('div');
    div.className = 'line-cmd';
    const ps = document.createElement('span');
    ps.className = 'ps';
    ps.textContent = 'msh:' + sh.vfs.cwd + '$ ';
    div.appendChild(ps);
    div.appendChild(document.createTextNode(line));
    outputEl.appendChild(div);
  }

  function runLine(line) {
    echoCommand(line);
    const trimmed = line.trim();
    if (trimmed === 'clear') {
      outputEl.innerHTML = '';
    } else if (trimmed.length) {
      const r = sh.run(line);
      if (r.stdout && r.stdout.includes('\x1b[2J')) { outputEl.innerHTML = ''; }
      else {
        append(r.stdout, 'line-out');
        append(r.stderr, 'line-err');
      }
    }
    updatePrompt();
    terminalEl.scrollTop = terminalEl.scrollHeight;
  }

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const line = inputEl.value;
      if (line.trim()) { history.push(line); }
      histPos = history.length;
      inputEl.value = '';
      runLine(line);
    } else if (e.key === 'ArrowUp') {
      if (histPos > 0) { histPos--; inputEl.value = history[histPos] || ''; }
      e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      if (histPos < history.length) { histPos++; inputEl.value = history[histPos] || ''; }
      e.preventDefault();
    }
  });

  terminalEl.addEventListener('click', () => inputEl.focus());

  // Example buttons.
  const EXAMPLES = [
    'ls',
    'cat data/fruits.txt | sort | uniq -c | sort -rn',
    'echo "hi from $(echo msh)" | rev',
    'mkdir -p app/src && echo "x" > app/src/main.js && ls app/src',
    'grep -n banana data/fruits.txt',
    'echo *.txt',
    'seq 1 10 | tail -3',
    'X=5; [ $X -gt 3 ] && echo big || echo small',
    'cat notes/todo.md | wc -l',
  ];
  for (const ex of EXAMPLES) {
    const b = document.createElement('button');
    b.textContent = ex;
    b.addEventListener('click', () => { inputEl.value = ''; runLine(ex); inputEl.focus(); });
    examplesEl.appendChild(b);
  }

  builtinsEl.textContent = Object.keys(BUILTINS).filter((n) => n !== '[').sort().join('  ');

  resetBtn.addEventListener('click', () => {
    sh = demoShell();
    outputEl.innerHTML = '';
    append('filesystem reset.\n', 'line-out');
    updatePrompt();
    inputEl.focus();
  });

  // Banner + initial prompt.
  append('msh — a from-scratch shell. In-memory sandbox; your real files are untouched.\n', 'line-out');
  append('Type a command and press Enter, or click an example. Up/Down for history.\n\n', 'line-out');
  updatePrompt();
  inputEl.focus();

  // ---- test hook for the Playwright e2e: run a line and return captured text.
  window.__run = function (line) {
    const r = sh.run(line);
    return { stdout: r.stdout, stderr: r.stderr, code: r.code, cwd: sh.vfs.cwd };
  };
  window.__reset = function () { sh = demoShell(); };
})();
