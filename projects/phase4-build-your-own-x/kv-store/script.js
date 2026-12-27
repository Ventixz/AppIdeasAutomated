'use strict';
/* script.js — wires the Cask engine to the browser playground. DOM only; all
 * storage logic lives in cask-core.js. */

const { Store: CaskStore } = window.Cask;

// small segments so the log and compaction are visible with only a few writes
let store = new CaskStore({ maxSegmentBytes: 160 });

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function msg(el, text, kind) {
  el.textContent = text;
  el.className = 'msg' + (kind ? ' ' + kind : '');
}

function renderIndex() {
  const tb = $('index-table').querySelector('tbody');
  tb.innerHTML = '';
  const keys = store.keys();
  $('idx-count').textContent = keys.length + ' key' + (keys.length === 1 ? '' : 's');
  for (const k of keys) {
    const e = store._keydir.get(k);
    const v = store.get(k);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="k">${esc(k)}</td>` +
      `<td class="loc">seg${e.segId} @ ${e.valuePos} · ${e.valueSize}B</td>` +
      `<td class="v">${esc(v.length > 40 ? v.slice(0, 40) + '…' : v)}</td>`;
    tb.appendChild(tr);
  }
}

function renderStats() {
  const st = store.stats();
  $('stat-pill').textContent =
    `${st.segments} segment${st.segments === 1 ? '' : 's'} · ${st.writes} record${st.writes === 1 ? '' : 's'} · ${st.totalBytes}B`;
  const total = st.totalBytes || 1;
  $('live-bar').style.width = (100 * st.liveBytes / total) + '%';
  $('dead-bar').style.width = (100 * st.deadBytes / total) + '%';
  $('live-bar').title = st.liveBytes + ' live bytes';
  $('dead-bar').title = st.deadBytes + ' dead bytes';
}

function renderLog() {
  const box = $('log');
  box.innerHTML = '';
  const recs = store.scan();
  if (!recs.length) { box.innerHTML = '<div class="hint">the log is empty — write a key above</div>'; return; }
  for (const r of recs) {
    const cls = !r.crcOk ? 'bad' : r.tombstone ? 'tomb' : r.live ? 'live' : 'dead';
    const tag = !r.crcOk ? '<span class="tag dead">CRC!</span>'
      : r.tombstone ? '<span class="tag tomb">tombstone</span>'
        : r.live ? '<span class="tag live">live</span>' : '<span class="tag dead">dead</span>';
    const div = document.createElement('div');
    div.className = 'rec ' + cls;
    const body = r.tombstone ? `<b>${esc(r.key)}</b> ✕ deleted`
      : `<b>${esc(r.key)}</b> = ${esc(r.value)}`;
    div.innerHTML = `<span class="addr">seg${r.segId} @ ${r.offset}</span>${tag}<span class="kv">${body}</span>`;
    box.appendChild(div);
  }
  box.scrollTop = box.scrollHeight;
}

function render() { renderIndex(); renderStats(); renderLog(); }

// ── actions ─────────────────────────────────────────────────────────────────
$('put-btn').addEventListener('click', () => {
  const k = $('key').value.trim();
  if (!k) { msg($('write-msg'), 'a key is required', 'bad'); return; }
  store.put(k, $('val').value);
  msg($('write-msg'), `put ${k} — appended one record`, 'good');
  render();
});

$('del-btn').addEventListener('click', () => {
  const k = $('key').value.trim();
  const existed = store.delete(k);
  msg($('write-msg'), existed ? `deleted ${k} — wrote a tombstone` : `${k} not present`, existed ? 'good' : 'bad');
  render();
});

$('rand-btn').addEventListener('click', () => {
  const keys = ['user:1', 'user:2', 'user:3', 'lang', 'city', 'score'];
  const vals = ['Ada', 'Linus', 'Grace', 'js', 'rust', 'go', 'Oslo', 'Paris', '42', '99'];
  for (let i = 0; i < 8; i++) {
    const k = keys[Math.floor(Math.random() * keys.length)];
    if (Math.random() < 0.2 && store.has(k)) store.delete(k);
    else store.put(k, vals[Math.floor(Math.random() * vals.length)]);
  }
  msg($('write-msg'), 'wrote 8 random records — watch dead space accumulate', 'good');
  render();
});

$('get-btn').addEventListener('click', () => {
  const k = $('get-key').value.trim();
  const v = store.get(k);
  $('get-out').textContent = v === undefined ? `(key "${k}" not found)` : v;
});

$('compact-btn').addEventListener('click', () => {
  const m = store.compact();
  msg($('stats-msg'), `compaction reclaimed ${m.reclaimed} bytes — only the ${m.keys} live records remain`, 'good');
  render();
});

// "crash & reopen": snapshot to bytes, throw the store (and its index) away, and
// rebuild everything by scanning the durable log — proving nothing was lost.
$('recover-btn').addEventListener('click', () => {
  const before = store.keys().sort().join(',');
  const snap = store.snapshot();
  store = CaskStore.load(snap, { maxSegmentBytes: 160 });
  const after = store.keys().sort().join(',');
  msg($('stats-msg'),
    before === after
      ? `recovered ${store.size} keys from the log alone — index rebuilt, nothing lost`
      : `MISMATCH after recovery! (${before} → ${after})`,
    before === after ? 'good' : 'bad');
  render();
});

// a little starting state so the page isn't empty
store.put('user:1', 'Ada');
store.put('user:2', 'Linus');
store.put('lang', 'js');
store.put('lang', 'rust');
store.delete('user:2');
render();
