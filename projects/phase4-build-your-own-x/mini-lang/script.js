'use strict';
/* Playground logic — pure DOM, no bundler. Drives mica-core.js. */

(function () {
  const Mica = window.Mica;
  const $ = (sel) => document.querySelector(sel);
  const codeEl = $('#code');
  const outEl = $('#output');
  const errEl = $('#error');
  const statusEl = $('#status');

  const EXAMPLES = {
    closure: `# A counter that keeps private state in a closure.
fn makeCounter(start) {
  let n = start;
  return fn() {
    n += 1;
    return n;
  };
}

let a = makeCounter(0);
let b = makeCounter(100);
print("a:", a(), a(), a());   # 1 2 3
print("b:", b(), b());        # 101 102
print("a and b are independent");`,

    fib: `# Recursion — the classic.
fn fib(n) {
  if (n < 2) return n;
  return fib(n - 1) + fib(n - 2);
}

for (let i = 0; i < 12; i += 1) {
  print("fib(" + i + ") = " + fib(i));
}`,

    fizzbuzz: `# FizzBuzz, 1 to 30.
for (let i = 1; i <= 30; i += 1) {
  if (i % 15 == 0)      print("FizzBuzz");
  else if (i % 3 == 0)  print("Fizz");
  else if (i % 5 == 0)  print("Buzz");
  else                  print(i);
}`,

    hof: `# Higher-order functions written in Mica itself.
fn map(a, f) {
  let out = [];
  for (let i = 0; i < len(a); i += 1) push(out, f(a[i]));
  return out;
}
fn filter(a, pred) {
  let out = [];
  for (let i = 0; i < len(a); i += 1) {
    if (pred(a[i])) push(out, a[i]);
  }
  return out;
}

let nums = range(1, 11);                        # [1..10]
let evens = filter(nums, fn(n) { return n % 2 == 0; });
let squared = map(evens, fn(n) { return n * n; });
print("evens:  ", evens);
print("squared:", squared);`,

    error: `# This program has a mistake — watch the error pane.
let x = 10;
let y = x + ;      # missing right-hand side
print(y);`,
  };

  function setStatus(text, cls) {
    statusEl.textContent = text;
    statusEl.className = 'status' + (cls ? ' ' + cls : '');
  }

  function showError(text) {
    errEl.textContent = text;
    errEl.classList.add('show');
  }
  function hideError() {
    errEl.textContent = '';
    errEl.classList.remove('show');
  }

  // Run the current program. Exposed as window.__run for the e2e harness.
  function run() {
    const src = codeEl.value;
    hideError();
    outEl.innerHTML = '';
    outEl.classList.remove('is-empty');

    const lines = [];
    let result, ran = false;
    try {
      const r = Mica.run(src, { print: (s) => lines.push(s) });
      result = r.result;
      ran = true;
    } catch (e) {
      // print whatever ran before the error, then the error itself.
      renderLines(lines);
      if (e instanceof Mica.MicaError) {
        showError(e.format(src));
        setStatus('error', 'bad');
      } else {
        showError(String(e && e.message ? e.message : e));
        setStatus('error', 'bad');
      }
      return;
    }

    renderLines(lines);
    // Show the program's final value (if it's meaningful) on its own line.
    if (ran && result !== null && result !== undefined) {
      const div = document.createElement('div');
      div.className = 'result-line';
      div.textContent = '⇒ ' + Mica.micaStr(result);
      outEl.appendChild(div);
    }
    if (!outEl.childNodes.length) outEl.classList.add('is-empty');
    setStatus(`ok — ${lines.length} line${lines.length === 1 ? '' : 's'} printed`, 'ok');
  }

  function renderLines(lines) {
    for (const line of lines) {
      const div = document.createElement('div');
      div.textContent = line === '' ? '\u00a0' : line;
      outEl.appendChild(div);
    }
  }

  function loadExample(name) {
    codeEl.value = EXAMPLES[name] || '';
    run();
  }

  // ── wiring ──
  $('#btn-run').addEventListener('click', run);
  $('#btn-clear').addEventListener('click', () => {
    outEl.innerHTML = '';
    outEl.classList.add('is-empty');
    hideError();
    setStatus('');
  });
  document.querySelectorAll('.example-buttons button').forEach((btn) => {
    btn.addEventListener('click', () => loadExample(btn.dataset.ex));
  });
  // Ctrl/Cmd+Enter runs.
  codeEl.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
  });

  // expose for e2e
  window.__run = run;
  window.__loadExample = loadExample;

  // start on the closure example
  loadExample('closure');
})();
