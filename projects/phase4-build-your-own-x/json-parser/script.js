'use strict';
/* Browser playground for the from-scratch JSON engine. Pure DOM, no bundler. */

(function () {
  const J = window.JSONEngine;

  const $ = (id) => document.getElementById(id);
  const inputEl = $('input');
  const outputEl = $('output');
  const statusEl = $('status');
  const errorEl = $('error');
  const sortEl = $('sort');
  const indentEl = $('indent');
  const pointerEl = $('pointer');
  const pointerResultEl = $('pointer-result');
  const examplesEl = $('examples');

  const EXAMPLES = [
    {
      label: 'person',
      text: '{\n  "name": "Ada Lovelace",\n  "born": 1815,\n  "languages": ["Pascal", "Ada"],\n  "notable": true,\n  "nickname": null\n}',
      pointer: '/languages/1',
    },
    {
      label: 'nested',
      text: '{"a":{"b":{"c":[1,2,{"d":"deep"}]}}}',
      pointer: '/a/b/c/2/d',
    },
    {
      label: 'unicode',
      text: '{"greeting":"caf\\u00e9 \\u2603","emoji":"\\uD83D\\uDE00","tab":"a\\tb"}',
      pointer: '/emoji',
    },
    {
      label: 'array',
      text: '[\n  {"id": 1, "tags": ["x"]},\n  {"id": 2, "tags": ["y", "z"]}\n]',
      pointer: '/1/tags/0',
    },
    {
      label: 'broken (see error)',
      text: '{\n  "a": 1,\n  "b": [1, 2,],\n  "c": 3\n}',
      pointer: '',
    },
    {
      label: 'duplicate keys',
      text: '{"k": 1, "k": 2, "k": 3}',
      pointer: '/k',
    },
  ];

  function currentIndent() {
    const v = indentEl.value;
    if (v === 'tab') return '\t';
    return parseInt(v, 10) || 0;
  }

  // Core render: parse the input, then stringify back out with the chosen opts.
  function render(mode) {
    errorEl.textContent = '';
    outputEl.classList.remove('is-error');

    let value;
    try {
      value = J.parse(inputEl.value);
    } catch (e) {
      outputEl.textContent = e.message;
      outputEl.classList.add('is-error');
      errorEl.textContent = `✗ ${e.shortMessage || 'Parse error'} at line ${e.line}, column ${e.col}`;
      statusEl.textContent = '';
      return false;
    }

    const space = mode === 'minify' ? 0 : currentIndent();
    const out = J.stringify(value, null, space, { sortKeys: sortEl.checked });
    outputEl.textContent = out;

    const kind = Array.isArray(value) ? `array (${value.length} items)`
      : (value && typeof value === 'object') ? `object (${Object.keys(value).length} keys)`
        : typeof value;
    statusEl.textContent = `✓ valid JSON — ${kind}${sortEl.checked ? ', keys sorted' : ''}`;
    return true;
  }

  function resolvePointer() {
    pointerResultEl.classList.remove('is-error');
    let value;
    try { value = J.parse(inputEl.value); }
    catch { pointerResultEl.textContent = '(input is not valid JSON)'; pointerResultEl.classList.add('is-error'); return; }
    try {
      const result = J.resolvePointer(value, pointerEl.value);
      pointerResultEl.textContent = J.stringify(result, null, 2);
    } catch (e) {
      pointerResultEl.textContent = e.message;
      pointerResultEl.classList.add('is-error');
    }
  }

  // Wire up the toolbar.
  $('btn-format').addEventListener('click', () => render('format'));
  $('btn-minify').addEventListener('click', () => render('minify'));
  $('btn-get').addEventListener('click', resolvePointer);
  sortEl.addEventListener('change', () => render('format'));
  indentEl.addEventListener('change', () => render('format'));
  inputEl.addEventListener('input', () => render('format'));
  pointerEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') resolvePointer(); });

  // Example buttons.
  EXAMPLES.forEach((ex) => {
    const b = document.createElement('button');
    b.textContent = ex.label;
    b.addEventListener('click', () => {
      inputEl.value = ex.text;
      pointerEl.value = ex.pointer;
      render('format');
      if (ex.pointer) resolvePointer(); else pointerResultEl.textContent = '';
    });
    examplesEl.appendChild(b);
  });

  // Expose for the e2e harness and do a first render.
  window.__render = render;
  window.__resolvePointer = resolvePointer;
  render('format');
  resolvePointer();
})();
