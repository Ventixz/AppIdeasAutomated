'use strict';
/*
 * script.js — the browser playground for Keg. Wires the from-scratch store in
 * keg-core.js to the DOM: the live CRC integrity oracle, the write console, the
 * keydir, a visual of the append-only log, raw bytes, recovery and compaction.
 *
 * It also exposes a handful of window.__* hooks so e2e.js can drive the real
 * page in a headless browser and assert on behaviour, not pixels.
 */
(function () {
  const { Keg, crc32, utf8 } = window.Keg;

  let db = new Keg();
  const $ = (sel) => document.querySelector(sel);

  // ── Integrity oracle: the from-scratch CRC vs. the world's published vectors ─
  const CRC_VECTORS = [
    { label: 'crc32("")', input: '', expect: 0x00000000 },
    { label: 'crc32("a")', input: 'a', expect: 0xe8b7be43 },
    { label: 'crc32("123456789")  ← the standard check value', input: '123456789', expect: 0xcbf43926 },
    { label: 'crc32("The quick brown fox jumps over the lazy dog")', input: 'The quick brown fox jumps over the lazy dog', expect: 0x414fa339 },
  ];
  function hex32(n) { return '0x' + (n >>> 0).toString(16).padStart(8, '0'); }
  function renderCRC() {
    const tbody = $('#crc-table tbody');
    tbody.innerHTML = '';
    let allOK = true;
    for (const v of CRC_VECTORS) {
      const got = crc32(utf8(v.input)) >>> 0;
      const good = got === (v.expect >>> 0);
      if (!good) allOK = false;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${v.label}</td><td class="val">${hex32(got)}</td>` +
        `<td class="mark ${good ? 'ok' : 'bad'}">${good ? '✓' : '✗'}</td>`;
      tbody.appendChild(tr);
    }
    const badge = $('#crc-badge');
    badge.textContent = allOK ? 'all CRC vectors match' : 'CRC MISMATCH';
    badge.className = 'badge ' + (allOK ? 'ok' : 'bad');
    return allOK;
  }

  function seed() {
    db = new Keg();
    db.put('lang', 'JavaScript');
    db.put('year', '1995');
    db.put('year', '1996');        // an overwrite, so there is visible garbage
    db.put('author', 'Brendan Eich');
  }

  // ── Rendering ────────────────────────────────────────────────────────────────
  function renderKeydir() {
    const tbody = $('#keydir tbody');
    tbody.innerHTML = '';
    const keys = db.keys();
    $('#keydir-count').textContent = keys.length + (keys.length === 1 ? ' key' : ' keys');
    if (!keys.length) {
      tbody.innerHTML = '<tr><td class="empty" colspan="4">(no live keys)</td></tr>';
      return;
    }
    for (const k of keys) {
      const e = db.keydir.get(k);
      const tr = document.createElement('tr');
      tr.innerHTML = `<td class="k">${esc(k)}</td><td>${esc(db.get(k))}</td>` +
        `<td class="off">${e.valPos}</td><td class="off">${e.valLen}</td>`;
      tbody.appendChild(tr);
    }
  }

  function renderLog() {
    const view = $('#log-view');
    view.innerHTML = '';
    const recs = db.scan();
    if (!recs.length) { view.innerHTML = '<span class="hint">(empty log)</span>'; }
    for (const r of recs) {
      const cls = r.tombstone ? 'tomb' : (r.live ? 'live' : 'dead');
      const tag = r.tombstone ? 'tombstone' : (r.live ? 'live' : 'dead');
      const div = document.createElement('div');
      div.className = 'rec ' + cls;
      const body = r.tombstone
        ? `<span class="key">${esc(r.key)}</span> ⌦`
        : `<span class="key">${esc(r.key)}</span> = ${esc(r.value)}`;
      div.innerHTML = `<span class="tag">${tag}</span>` +
        `<div class="off">@${r.recPos} · ${r.recLen}B · t${r.tstamp}</div>` +
        `<div class="kv">${body}</div>`;
      view.appendChild(div);
    }
    const s = db.stats();
    $('#log-stats').textContent = `${s.records} records · ${s.liveKeys} live · ${s.deadBytes}B dead · ${s.amplification}× amp`;
  }

  function renderHex() {
    const h = db.logHex();
    const pretty = h.replace(/(..)/g, '$1 ').replace(/((?:.. ){16})/g, '$1\n');
    $('#hex').textContent = pretty.trim() || '(empty)';
    $('#byte-count').textContent = db.stats().logBytes + ' B';
  }

  function renderAll() { renderKeydir(); renderLog(); renderHex(); }
  function esc(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }

  function note(msg) { $('#action-out').textContent = msg; }

  // ── Actions ───────────────────────────────────────────────────────────────────
  function doPut() {
    const k = $('#key').value, v = $('#val').value;
    db.put(k, v);
    $('#get-out').textContent = `put ${JSON.stringify(k)} → ${JSON.stringify(v)}`;
    note(`appended a record at offset ${db.keydir.get(k).recPos}`);
    renderAll();
  }
  function doGet() {
    const k = $('#key').value;
    const v = db.get(k);
    $('#get-out').textContent = v === undefined ? `get ${JSON.stringify(k)} → (no such key)` : `get ${JSON.stringify(k)} → ${JSON.stringify(v)}`;
  }
  function doDel() {
    const k = $('#key').value;
    const ok = db.delete(k);
    $('#get-out').textContent = ok ? `deleted ${JSON.stringify(k)} (tombstone appended)` : `delete ${JSON.stringify(k)} → (no such key)`;
    note(ok ? 'a tombstone now shadows the key' : '');
    renderAll();
  }
  function doRecover() {
    const before = db.keys().slice();
    const bytes = db.logBytes();
    db = Keg.recover(bytes);
    const same = JSON.stringify(before) === JSON.stringify(db.keys());
    note(`recovered keydir from ${bytes.length} raw bytes — ${same ? 'identical live state ✓' : 'state changed ✗'}`);
    renderAll();
  }
  function doCompact() {
    const before = db.stats().logBytes;
    const reclaimed = db.compact();
    note(`compacted: ${before}B → ${db.stats().logBytes}B (reclaimed ${reclaimed}B of garbage)`);
    renderAll();
  }
  function doReset() { seed(); note('reset to the seeded demo store'); renderAll(); }

  // ── Boot ───────────────────────────────────────────────────────────────────────
  function boot() {
    renderCRC();
    seed();
    renderAll();
    $('#put-btn').addEventListener('click', doPut);
    $('#get-btn').addEventListener('click', doGet);
    $('#del-btn').addEventListener('click', doDel);
    $('#recover-btn').addEventListener('click', doRecover);
    $('#compact-btn').addEventListener('click', doCompact);
    $('#reset-btn').addEventListener('click', doReset);
    $('#val').addEventListener('keydown', (e) => { if (e.key === 'Enter') doPut(); });

    // ── e2e hooks (behaviour, not pixels) ──
    window.__crcAnchorsOK = () => renderCRC();
    window.__put = (k, v) => { db.put(k, v); renderAll(); return db.get(k); };
    window.__get = (k) => db.get(k);
    window.__del = (k) => { const r = db.delete(k); renderAll(); return r; };
    window.__keys = () => db.keys();
    window.__stats = () => db.stats();
    window.__records = () => db.scan();
    window.__recover = () => { db = Keg.recover(db.logBytes()); renderAll(); return db.keys(); };
    window.__compact = () => { const r = db.compact(); renderAll(); return r; };
    window.__reset = () => { seed(); renderAll(); };
    window.__crc = (s) => crc32(utf8(s)) >>> 0;
    window.__ready = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
