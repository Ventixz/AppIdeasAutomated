'use strict';
/* Browser playground for the from-scratch regex engine. Pure DOM, no bundler. */

(function () {
  const { Regex } = window.RegexEngine;

  const $ = (id) => document.getElementById(id);
  const patternEl = $('pattern');
  const flagsEl = $('flags');
  const subjectEl = $('subject');
  const highlightEl = $('highlight');
  const errorEl = $('error');
  const countEl = $('count');
  const groupsBody = $('groups').querySelector('tbody');
  const flagBoxes = Array.from(document.querySelectorAll('.flag-hints input[data-flag]'));

  const EXAMPLES = [
    { label: 'email', pattern: '(\\w+)@(\\w+\\.\\w+)', flags: 'g', subject: 'Contact me@example.com or sales@shop.io today.' },
    { label: 'dates', pattern: '(?<y>\\d{4})-(?<m>\\d{2})-(?<d>\\d{2})', flags: 'g', subject: 'From 2026-01-05 to 2026-12-17.' },
    { label: 'hex colors', pattern: '#[0-9a-f]{3,6}', flags: 'gi', subject: 'bg #FFF, accent #7c9cff, ink #191D33' },
    { label: 'words', pattern: '\\b\\w+\\b', flags: 'g', subject: 'The quick brown fox.' },
    { label: 'lazy tags', pattern: '<.+?>', flags: 'g', subject: '<b>bold</b> and <i>italic</i>' },
    { label: 'ReDoS (safe!)', pattern: '(a+)+$', flags: '', subject: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!' },
  ];

  function escapeHtml(s) {
    return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  }

  function currentFlags() {
    return flagsEl.value.trim();
  }

  function syncBoxesFromText() {
    const f = currentFlags();
    flagBoxes.forEach((b) => { b.checked = f.includes(b.dataset.flag); });
  }
  function syncTextFromBoxes() {
    let f = '';
    flagBoxes.forEach((b) => { if (b.checked) f += b.dataset.flag; });
    flagsEl.value = f;
  }

  function render() {
    const pattern = patternEl.value;
    const flags = currentFlags();
    errorEl.textContent = '';
    groupsBody.innerHTML = '';

    let re;
    try {
      re = new Regex(pattern, flags.includes('g') ? flags : flags + 'g');
    } catch (e) {
      errorEl.textContent = e.message;
      highlightEl.innerHTML = escapeHtml(subjectEl.value);
      countEl.textContent = '—';
      return;
    }

    const subject = subjectEl.value;
    let matches;
    try {
      matches = re.findAll(subject);
    } catch (e) {
      errorEl.textContent = e.message;
      return;
    }

    // Build highlighted output
    let html = '';
    let last = 0;
    matches.forEach((m, i) => {
      html += escapeHtml(subject.slice(last, m.index));
      const cls = i % 2 ? 'alt' : '';
      const text = subject.slice(m.index, m.index + m[0].length);
      html += `<mark class="${cls}">${escapeHtml(text) || '\u200b'}</mark>`;
      last = m.index + m[0].length;
    });
    html += escapeHtml(subject.slice(last));
    highlightEl.innerHTML = html || '\u200b';

    countEl.textContent = matches.length === 1 ? '1 match' : matches.length + ' matches';

    // Capture-group table
    matches.forEach((m, i) => {
      const tr = document.createElement('tr');
      const groups = [];
      for (let g = 1; g < m.length; g++) {
        const v = m[g];
        groups.push(v === undefined
          ? `<span class="empty">$${g}=∅</span>`
          : `<span class="g">$${g}</span>=${escapeHtml(JSON.stringify(v))}`);
      }
      if (m.groups) {
        for (const name in m.groups) {
          groups.push(`<span class="g">&lt;${escapeHtml(name)}&gt;</span>=${escapeHtml(JSON.stringify(m.groups[name] ?? null))}`);
        }
      }
      tr.innerHTML =
        `<td>${i}</td>` +
        `<td>${escapeHtml(JSON.stringify(m[0]))}</td>` +
        `<td>${m.index}</td>` +
        `<td>${groups.join('<br>') || '<span class="empty">none</span>'}</td>`;
      groupsBody.appendChild(tr);
    });
    if (matches.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="4"><span class="empty">no matches</span></td>';
      groupsBody.appendChild(tr);
    }
  }

  function loadExample(ex) {
    patternEl.value = ex.pattern;
    flagsEl.value = ex.flags;
    subjectEl.value = ex.subject;
    syncBoxesFromText();
    render();
  }

  // wire examples
  const exWrap = document.querySelector('.example-buttons');
  EXAMPLES.forEach((ex) => {
    const b = document.createElement('button');
    b.textContent = ex.label;
    b.addEventListener('click', () => loadExample(ex));
    exWrap.appendChild(b);
  });

  // events
  [patternEl, subjectEl].forEach((el) => el.addEventListener('input', render));
  flagsEl.addEventListener('input', () => { syncBoxesFromText(); render(); });
  flagBoxes.forEach((b) => b.addEventListener('change', () => { syncTextFromBoxes(); render(); }));

  // expose for e2e
  window.__render = render;

  syncBoxesFromText();
  render();
})();
