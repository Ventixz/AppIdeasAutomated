/*
 * script.js — wires the browser playground to the engine (window.Template).
 * Pure DOM, no dependencies. Re-renders live as you type.
 */
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const tplEl = $('tpl');
  const dataEl = $('data');
  const outEl = $('output');
  const previewEl = $('preview');
  const statusEl = $('status');
  const autoescapeEl = $('autoescape');

  const EXAMPLES = {
    users: {
      tpl: [
        '<h1>{{ title | upper }}</h1>',
        '{% if users | length %}',
        '<ul>',
        '{% for u in users %}',
        '  <li>{{ loop.index }}. {{ u.name }}{% if u.admin %} <b>(admin)</b>{% endif %}</li>',
        '{% endfor %}',
        '</ul>',
        '{% else %}',
        '<p>No users.</p>',
        '{% endif %}',
      ].join('\n'),
      data: {
        title: 'project team',
        users: [
          { name: 'Ada Lovelace', admin: true },
          { name: 'Grace Hopper', admin: false },
        ],
      },
    },
    filters: {
      tpl: [
        '{{ name | upper }}',
        '{{ name | capitalize }}',
        '{{ tags | join(", ") }}',
        '{{ tags | length }} tags, reversed: {{ tags | reverse | join("/") }}',
        '{{ price | round(2) }}',
        '{{ missing | default("n/a") }}',
      ].join('\n'),
      data: { name: 'ada lovelace', tags: ['math', 'code', 'poetry'], price: 3.14159 },
    },
    logic: {
      tpl: [
        '{% for n in nums %}',
        '{{ n }} is {% if n % 2 == 0 %}even{% else %}odd{% endif %}',
        '{%- if not loop.last %}, {% endif %}',
        '{% endfor %}',
        '',
        'Sum check: {% set total = 0 %}{% for n in nums %}{% set total = total + n %}{% endfor %}{{ total }}',
      ].join('\n'),
      data: { nums: [1, 2, 3, 4, 5] },
    },
    escape: {
      tpl: [
        'Escaped:   {{ snippet }}',
        'Raw:       {{{ snippet }}}',
        'Via filter:{{ snippet | safe }}',
      ].join('\n'),
      data: { snippet: '<img src=x onerror="alert(1)">' },
    },
  };

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle('error', !!isError);
  }

  function renderNow() {
    const src = tplEl.value;
    let context = {};
    const rawData = dataEl.value.trim();
    if (rawData) {
      try { context = JSON.parse(rawData); }
      catch (e) { setStatus('Invalid JSON: ' + e.message, true); return; }
    }
    try {
      const env = new window.Template.Environment({ autoescape: autoescapeEl.checked });
      const out = env.renderString(src, context);
      outEl.textContent = out;
      outEl.classList.remove('error');
      // Preview in the sandboxed iframe
      const doc = previewEl.contentDocument;
      doc.open();
      doc.write('<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;margin:10px;color:#111}</style>' + out);
      doc.close();
      setStatus('rendered ✓ (' + out.length + ' chars)', false);
    } catch (e) {
      outEl.textContent = e.message;
      outEl.classList.add('error');
      setStatus(e.name + ': ' + e.message, true);
    }
  }

  function loadExample(name) {
    const ex = EXAMPLES[name];
    if (!ex) return;
    tplEl.value = ex.tpl;
    dataEl.value = JSON.stringify(ex.data, null, 2);
    renderNow();
  }

  // Debounced live render
  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(renderNow, 120); };
  tplEl.addEventListener('input', schedule);
  dataEl.addEventListener('input', schedule);
  autoescapeEl.addEventListener('change', renderNow);

  document.querySelectorAll('.examples button').forEach((btn) => {
    btn.addEventListener('click', () => loadExample(btn.dataset.ex));
  });

  // Boot with the user-list example
  loadExample('users');

  // Expose for e2e hooks
  window.__playground = { renderNow, loadExample };
})();
