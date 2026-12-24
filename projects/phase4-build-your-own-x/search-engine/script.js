'use strict';
/* script.js — wires the Lume engine (window.Lume) to the playground UI.
 * It also exposes window.__* hooks so e2e.js can drive it headlessly. */

(function () {
  const L = window.Lume;
  const $ = (id) => document.getElementById(id);

  const SAMPLE = [
    ['The Rust Programming Language',
      'Rust is a systems programming language focused on memory safety without a garbage collector. Ownership and borrowing are the core ideas, checked by the borrow checker at compile time.'],
    ['Python for Beginners',
      'Python is a high-level, dynamically typed language that is easy to read and write. It is great for scripting, data analysis, and automation. Memory is managed by a garbage collector.'],
    ['Go and Concurrency',
      'Go makes concurrency simple with goroutines and channels. It compiles fast, is memory safe at runtime, and ships a garbage collector tuned for low latency.'],
    ['Manual Memory Management in C',
      'In C you allocate and free memory by hand with malloc and free. There is no garbage collector, so ownership of each allocation is the programmer\u2019s responsibility.'],
    ['How Garbage Collection Works',
      'A garbage collector reclaims memory that a program can no longer reach. Tracing collectors mark live objects and sweep the rest; reference counting frees objects when their count hits zero.'],
    ['Sourdough Bread',
      'A sourdough starter is just flour and water left to ferment. Feed it daily, and in a week you can bake a crusty loaf. This has nothing to do with programming.'],
    ['Allocation Strategies',
      'Arena allocators, pool allocators, and bump allocators trade flexibility for speed. Allocating many small objects from a single arena avoids fragmentation and is very fast.'],
  ];

  function corpusToText(docs) { return docs.map(([t, b]) => t + '\n' + b).join('\n\n'); }

  function textToDocs(text) {
    const blocks = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    return blocks.map((block, i) => {
      const nl = block.indexOf('\n');
      const title = (nl < 0 ? block : block.slice(0, nl)).trim();
      const body = nl < 0 ? '' : block.slice(nl + 1).trim();
      return { id: i + 1, title, body };
    });
  }

  let engine;

  function buildEngine() {
    engine = new L.SearchEngine({
      fields: ['title', 'body'],
      stemming: $('opt-stem').checked,
      stopwords: $('opt-stop').checked,
      defaultOperator: $('opt-and').checked ? 'and' : 'or',
    });
    engine.addAll(textToDocs($('docs').value));
    renderStats();
  }

  function renderStats() {
    const s = engine.stats();
    $('stats').innerHTML =
      `<div>documents</div><div><b>${s.docs}</b></div>` +
      `<div>unique terms</div><div><b>${s.terms}</b></div>` +
      `<div>postings</div><div><b>${s.postings}</b></div>` +
      `<div>avg length</div><div><b>${s.avgdl.toFixed(1)}</b></div>`;
  }

  function renderAst(q) {
    if (!q.trim()) { $('ast').textContent = '—'; $('qterms').textContent = '—'; return; }
    const ast = L.parseQuery(q, { defaultOperator: engine.defaultOperator });
    $('ast').textContent = JSON.stringify(ast, null, 1);
    const terms = L.collectTerms(ast, engine.analyzerOpts);
    const chips = [...terms.stems].map((t) => `<span class="chip">${L.escapeHtml(t)}</span>`)
      .concat(terms.prefixes.map((p) => `<span class="chip">${L.escapeHtml(p)}*</span>`));
    $('qterms').innerHTML = chips.length ? chips.join('') : '<span class="empty">no positive terms</span>';
  }

  function render(q) {
    renderAst(q);
    const res = engine.search(q, { limit: 20, snippetLength: 200 });
    const meta = $('meta');
    const results = $('results');
    if (!q.trim()) {
      meta.textContent = `${engine.size} documents indexed — type a query above.`;
      results.innerHTML = '';
      return;
    }
    meta.textContent = `${res.total} result${res.total === 1 ? '' : 's'} for “${q}”`;
    if (!res.hits.length) { results.innerHTML = '<li class="empty">No documents matched.</li>'; return; }
    results.innerHTML = res.hits.map((h) => {
      const snip = L.highlightHtml(h.snippet || '', h.highlights || []);
      return `<li class="hit">
        <span class="score">${h.score.toFixed(3)}</span>
        <div class="title">${L.escapeHtml(h.doc.title || String(h.id))}</div>
        <div class="snippet">${snip}</div>
        <div class="idline">doc #${h.id}</div>
      </li>`;
    }).join('');
  }

  function rerun() { render($('q').value); }

  // ── init ──
  function init() {
    $('docs').value = corpusToText(SAMPLE);
    buildEngine();
    render('');

    $('q').addEventListener('input', rerun);
    for (const id of ['opt-stem', 'opt-stop', 'opt-and']) {
      $(id).addEventListener('change', () => { buildEngine(); rerun(); });
    }
    $('reindex').addEventListener('click', () => { buildEngine(); rerun(); });

    // ── headless test hooks ──
    window.__ready = true;
    window.__search = (q) => engine.search(q, { limit: 50, snippetLength: 200 });
    window.__searchIds = (q) => window.__search(q).hits.map((h) => h.id);
    window.__stats = () => engine.stats();
    window.__setCorpus = (text) => { $('docs').value = text; buildEngine(); rerun(); };
    window.__setOption = (name, val) => { $(name).checked = !!val; buildEngine(); rerun(); };
    window.__type = (q) => { $('q').value = q; rerun(); };
    window.__resultCount = () => $('results').querySelectorAll('.hit').length;
    window.__firstTitle = () => { const el = $('results').querySelector('.hit .title'); return el ? el.textContent : null; };
    window.__markCount = () => $('results').querySelectorAll('mark').length;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
