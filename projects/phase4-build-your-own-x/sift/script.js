'use strict';
/*
 * script.js — the browser playground for Sift. Wires the same sift-core.js the
 * CLI and tests use to live widgets, and runs the guarantee oracle in-browser.
 * Exposes a few window hooks (__ready, __oracleOK, __bloom…) for the e2e check.
 */

(function () {
  const { BloomFilter, CountMinSketch, HyperLogLog, MinHash } = window.Sift;
  const $ = (id) => document.getElementById(id);

  // ── Bloom filter widget ──────────────────────────────────────────────────
  const bloom = new BloomFilter({ bits: 256, hashes: 4 });
  const bitsEl = $('bloom-bits');
  const bitDivs = [];
  for (let i = 0; i < bloom.m; i++) {
    const d = document.createElement('div');
    d.className = 'bit';
    bitsEl.appendChild(d);
    bitDivs.push(d);
  }
  function renderBloomBits(hit) {
    const hitSet = new Set(hit || []);
    for (let i = 0; i < bloom.m; i++) {
      bitDivs[i].className = 'bit' + (bloom.bits[i] ? ' on' : '') + (hitSet.has(i) ? ' hit' : '');
    }
  }
  function renderBloomStats() {
    const x = bloom.popcount();
    $('bloom-stats').innerHTML = row('items added', bloom.added)
      + row('bits set', `${x} / ${bloom.m}`)
      + row('false-positive rate now', pct(bloom.currentFalsePositiveRate()))
      + row('distinct-count estimate', bloom.estimateCount().toFixed(1));
  }
  function bloomAdd(word) {
    if (!word) return;
    bloom.add(word);
    renderBloomBits();
    renderBloomStats();
  }
  function bloomQuery(word) {
    const res = $('bloom-result');
    if (!word) { res.textContent = ''; res.className = 'result'; renderBloomBits(); return; }
    const present = bloom.has(word);
    res.textContent = present ? 'present ✓' : 'absent ✗';
    res.className = 'result ' + (present ? 'present' : 'absent');
  }
  $('bloom-add-btn').onclick = () => { bloomAdd($('bloom-add').value.trim()); $('bloom-add').value = ''; $('bloom-add').focus(); };
  $('bloom-add').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('bloom-add-btn').click(); });
  $('bloom-query').addEventListener('input', () => bloomQuery($('bloom-query').value.trim()));
  ['lorem', 'ipsum', 'dolor', 'sit', 'amet'].forEach((w) => bloom.add(w));
  renderBloomBits(); renderBloomStats();

  // ── HyperLogLog widget ───────────────────────────────────────────────────
  let hll = new HyperLogLog({ precision: 10 });
  let hllTrue = new Set();
  function renderHll() {
    const est = hll.count();
    const t = hllTrue.size;
    const err = t === 0 ? 0 : Math.abs(est - t) / t;
    $('hll-stats').innerHTML = row('true distinct', t.toLocaleString())
      + row('HLL estimate', est.toLocaleString())
      + row('error', `<span class="${err < 0.05 ? 'good' : ''}">${pct(err)}</span> (standard ≈ ${pct(hll.relativeError())})`)
      + row('memory', `${hll.m} bytes, fixed`);
  }
  let hllCounter = 0;
  document.querySelectorAll('[data-hll]').forEach((btn) => {
    btn.onclick = () => {
      const kind = btn.getAttribute('data-hll');
      if (kind === 'dup') {
        // re-add items already seen → estimate must not move
        const existing = [...hllTrue].slice(0, 5000);
        for (const v of existing) hll.add(v);
      } else {
        const n = parseInt(kind, 10);
        for (let i = 0; i < n; i++) { const v = 'h' + (hllCounter++); hll.add(v); hllTrue.add(v); }
      }
      renderHll();
    };
  });
  $('hll-reset').onclick = () => { hll = new HyperLogLog({ precision: 10 }); hllTrue = new Set(); hllCounter = 0; renderHll(); };
  renderHll();

  // ── Count–Min sketch widget ──────────────────────────────────────────────
  const cms = new CountMinSketch({ width: 64, depth: 4 });
  const cmsTrue = new Map();
  function renderCms() {
    let under = 0;
    for (const [k, t] of cmsTrue) if (cms.count(k) < t) under++;
    const top = [...cmsTrue.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([k, t]) => `${k}: est ${cms.count(k)} / true ${t}`).join('  ·  ') || '—';
    $('cms-stats').innerHTML = row('grid', `${cms.w} × ${cms.d} counters`)
      + row('total added', cms.total)
      + row('underestimates', `<span class="${under === 0 ? 'good' : ''}">${under}</span> (guaranteed 0)`)
      + row('top items', top);
  }
  function cmsAdd(word) {
    if (!word) return;
    cms.add(word);
    cmsTrue.set(word, (cmsTrue.get(word) || 0) + 1);
    renderCms();
  }
  function cmsQuery(word) {
    const res = $('cms-result');
    if (!word) { res.textContent = ''; return; }
    res.textContent = `est ${cms.count(word)} (true ${cmsTrue.get(word) || 0})`;
    res.className = 'result';
  }
  $('cms-add-btn').onclick = () => { cmsAdd($('cms-add').value.trim()); $('cms-add').value = ''; $('cms-add').focus(); };
  $('cms-add').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('cms-add-btn').click(); });
  $('cms-query').addEventListener('input', () => cmsQuery($('cms-query').value.trim()));
  ['the', 'the', 'the', 'cat', 'cat', 'sat'].forEach(cmsAdd);
  renderCms();

  // ── MinHash widget ───────────────────────────────────────────────────────
  function tokens(s) { return s.trim().split(/\s+/).filter(Boolean); }
  function renderMinhash() {
    const A = new Set(tokens($('mh-a').value));
    const B = new Set(tokens($('mh-b').value));
    const k = 128;
    const ma = new MinHash({ hashes: k }).addAll(A);
    const mb = new MinHash({ hashes: k }).addAll(B);
    const est = ma.similarity(mb);
    const exact = MinHash.jaccardExact(A, B);
    $('mh-stats').innerHTML = row('set A / B size', `${A.size} / ${B.size}`)
      + row('exact Jaccard', exact.toFixed(3))
      + row('MinHash estimate', `${est.toFixed(3)} (k=${k}, standard ≈ ${pct(1 / Math.sqrt(k))})`)
      + row('error', pct(Math.abs(est - exact)));
  }
  $('mh-a').addEventListener('input', renderMinhash);
  $('mh-b').addEventListener('input', renderMinhash);
  renderMinhash();

  // ── helpers ──────────────────────────────────────────────────────────────
  function row(label, value) { return `<div class="row"><span>${label}</span><span>${value}</span></div>`; }
  function pct(x) { return (x * 100).toFixed(2) + '%'; }

  // ── the guarantee oracle: run each structure's invariant in the browser ───
  function runOracle() {
    const results = {};
    // Bloom: no false negatives over 2000 items.
    const b = new BloomFilter({ capacity: 2000, errorRate: 0.01 });
    for (let i = 0; i < 2000; i++) b.add('m' + i);
    let fn = 0; for (let i = 0; i < 2000; i++) if (!b.has('m' + i)) fn++;
    results.bloomNoFalseNeg = fn === 0;
    // Count–Min: never underestimates.
    const cm = new CountMinSketch({ epsilon: 0.01, delta: 0.01 });
    const truth = new Map();
    for (let i = 0; i < 5000; i++) { const k = 'k' + (i % 100); cm.add(k); truth.set(k, (truth.get(k) || 0) + 1); }
    let under = 0; for (const [k, t] of truth) if (cm.count(k) < t) under++;
    results.cmsNoUnderestimate = under === 0;
    // HLL: within a few standard errors of 20000 distinct.
    const h = new HyperLogLog({ precision: 12 });
    for (let i = 0; i < 20000; i++) h.add('d' + i);
    results.hllAccurate = Math.abs(h.count() - 20000) / 20000 < 0.05;
    // MinHash: close to an exact Jaccard of 1/3.
    const A = new Set(), B = new Set();
    for (let i = 0; i < 300; i++) A.add('x' + i);
    for (let i = 150; i < 450; i++) B.add('x' + i); // J = 150/450 = 1/3
    const est = new MinHash({ hashes: 256 }).addAll(A).similarity(new MinHash({ hashes: 256 }).addAll(B));
    results.minhashAccurate = Math.abs(est - 1 / 3) < 0.1;
    results.all = results.bloomNoFalseNeg && results.cmsNoUnderestimate && results.hllAccurate && results.minhashAccurate;
    return results;
  }

  const oracle = runOracle();
  const badge = $('oracle-badge');
  if (oracle.all) { badge.textContent = '✓ all guarantees hold in-browser'; badge.className = 'badge ok'; }
  else { badge.textContent = '✗ a guarantee failed'; badge.className = 'badge fail'; }

  // e2e hooks
  window.__oracle = oracle;
  window.__oracleOK = () => oracle.all === true;
  window.__bloomHas = (w) => bloom.has(w);
  window.__ready = true;
})();
