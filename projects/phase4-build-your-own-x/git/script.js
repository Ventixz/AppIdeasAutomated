'use strict';
/* script.js — the Twig browser playground. Drives a single in-memory Repo and
 * re-renders the panels. All the git logic lives in twig-core.js (window.Twig);
 * this file is only DOM glue. e2e.js drives the window.__* hooks at the bottom. */

(function () {
  const {
    Repo, hashObject, utf8, frameObject, fromUtf8, KNOWN,
  } = window.Twig;

  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  let repo = new Repo();
  // A fixed identity + clock so the playground is deterministic and shareable.
  let clock = 1700000000;
  function author() { return { name: 'You', email: 'you@twig', time: (clock += 60), tz: '+0000' }; }

  // Seed with the Pro Git scenario so the anchors light up immediately.
  repo.writeFile('README.md', '# My project\n');
  repo.writeFile('src/main.js', 'console.log("hello");\n');
  repo.add('.');
  repo.commit('initial commit', author());

  // ── anchors: live proof the ids equal real git ──────────────────────────────
  const ANCHORS = [
    ['blob ""', () => hashObject('blob', ''), KNOWN.EMPTY_BLOB],
    ['blob "version 1\\n"', () => hashObject('blob', 'version 1\n'), KNOWN.VERSION_1_BLOB],
    ['blob "new file\\n"', () => hashObject('blob', 'new file\n'), KNOWN.NEW_FILE_BLOB],
    ['empty tree', () => hashObject('tree', new Uint8Array(0)), KNOWN.EMPTY_TREE],
    ['tree {test.txt→v1}', () => hashObject('tree', window.Twig.encodeTree([{ mode: '100644', name: 'test.txt', hash: KNOWN.VERSION_1_BLOB }])), KNOWN.TREE_V1],
  ];
  function renderAnchors() {
    const tb = $('#anchor-table tbody');
    tb.innerHTML = '';
    let allOk = true;
    for (const [label, fn, want] of ANCHORS) {
      const got = fn();
      const good = got === want;
      allOk = allOk && good;
      const tr = el('tr');
      tr.appendChild(el('td', '', label));
      tr.appendChild(el('td', 'id', got));
      const m = el('td', 'mark ' + (good ? 'ok' : 'bad'), good ? '✓' : '✗');
      tr.appendChild(m);
      tb.appendChild(tr);
    }
    const badge = $('#anchor-badge');
    badge.textContent = allOk ? 'all match real git ✓' : 'MISMATCH';
    badge.className = 'badge ' + (allOk ? 'ok' : 'bad');
    return allOk;
  }

  // ── working directory ───────────────────────────────────────────────────────
  function renderFiles() {
    const box = $('#files');
    box.innerHTML = '';
    const names = [...repo.work.keys()].sort();
    if (names.length === 0) box.appendChild(el('p', 'hint', '(no files — add one below)'));
    for (const name of names) {
      const card = el('div', 'file');
      card.dataset.file = name;
      const head = el('div', 'file-head');
      const nameIn = el('input'); nameIn.value = name; nameIn.readOnly = true;
      const del = el('button', 'del', '✕'); del.title = 'remove';
      del.onclick = () => { repo.removeFile(name); repo.index.delete(name); renderAll(); };
      head.appendChild(nameIn); head.appendChild(del);
      const ta = el('textarea'); ta.value = repo.work.get(name);
      ta.oninput = () => { repo.writeFile(name, ta.value); updateBlobId(card, name); renderStatus(); };
      const blobid = el('div', 'blobid');
      card.appendChild(head); card.appendChild(ta); card.appendChild(blobid);
      box.appendChild(card);
      updateBlobId(card, name);
    }
  }
  function updateBlobId(card, name) {
    const id = hashObject('blob', utf8(repo.work.get(name) || ''));
    const staged = repo.index.get(name) && repo.index.get(name).hash === id;
    card.querySelector('.blobid').textContent = `blob ${id.slice(0, 12)}…  ${staged ? '(staged)' : '(unstaged)'}`;
  }

  // ── status ──────────────────────────────────────────────────────────────────
  function renderStatus() {
    const s = repo.status();
    $('#branch-pill').textContent = s.branch ? 'on ' + s.branch : '(detached)';
    const out = [];
    for (const e of s.staged) out.push(`<span class="new">staged:    ${e.kind.padEnd(8)} ${esc(e.path)}</span>`);
    for (const p of s.modified) out.push(`<span class="mod">modified:  ${esc(p)}</span>`);
    for (const p of s.deleted) out.push(`<span class="mod">deleted:   ${esc(p)}</span>`);
    for (const p of s.untracked) out.push(`<span class="unt">untracked: ${esc(p)}</span>`);
    if (out.length === 0) out.push('nothing to commit, working tree clean');
    $('#status').innerHTML = out.join('\n');
  }
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  // ── commit graph ──────────────────────────────────────────────────────────────
  function renderLog() {
    const box = $('#log');
    box.innerHTML = '';
    const head = repo.headCommit();
    const commits = repo.log();
    if (commits.length === 0) { box.appendChild(el('p', 'hint', 'no commits yet')); return; }
    // which branches point at which commit
    const refsAt = {};
    for (const b of repo.branches()) { const id = repo.refs.get('refs/heads/' + b); (refsAt[id] = refsAt[id] || []).push(b); }
    for (const c of commits) {
      const row = el('div', 'commit' + (c.id === head ? ' head' : ''));
      const cid = el('span', 'cid', c.id.slice(0, 7));
      const msg = el('span', 'cmsg'); msg.textContent = c.message.trim();
      for (const b of (refsAt[c.id] || [])) { const t = el('span', 'reftag' + (b === repo.currentBranch() ? ' head' : ''), b); msg.appendChild(t); }
      const meta = el('span', 'cmeta', `${c.author.name} · ${c.parents.length ? 'parent ' + c.parents.map((p) => p.slice(0, 7)).join(', ') : 'root'}`);
      row.appendChild(cid); row.appendChild(msg); row.appendChild(meta);
      box.appendChild(row);
    }
  }

  // ── object store ────────────────────────────────────────────────────────────
  function renderObjects() {
    const box = $('#objects');
    box.innerHTML = '';
    $('#obj-count').textContent = repo.objects.size + ' objects';
    for (const [id, o] of repo.objects) {
      const chip = el('div', 'obj');
      chip.innerHTML = `<span class="t-${o.type}">${o.type}</span> ${id.slice(0, 8)} · ${o.content.length}b`;
      chip.title = id;
      chip.onclick = () => showObject(id);
      box.appendChild(chip);
    }
  }
  function showObject(id) {
    const o = repo.read(id);
    let body;
    if (o.type === 'tree') body = repo.catTree(id).map((e) => `${e.mode} ${e.mode === '40000' ? 'tree' : 'blob'} ${e.hash}  ${e.name}`).join('\n');
    else if (o.type === 'commit') { const c = repo.catCommit(id); body = `tree ${c.tree}\n${c.parents.map((p) => 'parent ' + p).join('\n')}${c.parents.length ? '\n' : ''}author ${c.author.name} <${c.author.email}> ${c.author.time} ${c.author.tz}\n\n${c.message}`; }
    else body = fromUtf8(o.content);
    $('#catfile').textContent = `${o.type} ${o.content.length}  ${id}\n` + '─'.repeat(20) + '\n' + body;
  }

  // ── selects ───────────────────────────────────────────────────────────────────
  function renderSelects() {
    for (const sel of ['#checkout-sel', '#merge-sel']) {
      const s = $(sel); const prev = s.value; s.innerHTML = '';
      for (const b of repo.branches()) { const o = el('option', '', b); o.value = b; s.appendChild(o); }
      if ([...s.options].some((o) => o.value === prev)) s.value = prev;
    }
  }

  function renderAll() { renderAnchors(); renderFiles(); renderStatus(); renderLog(); renderObjects(); renderSelects(); }

  function msg(sel, text, kind) { const e = $(sel); e.textContent = text; e.className = 'msg ' + (kind || ''); }

  // ── actions ───────────────────────────────────────────────────────────────────
  $('#add-file').onclick = () => {
    const name = $('#new-name').value.trim();
    if (!name) { msg('#work-msg', 'enter a file path first', 'err'); return; }
    if (repo.work.has(name)) { msg('#work-msg', 'that file already exists', 'err'); return; }
    repo.writeFile(name, '');
    $('#new-name').value = '';
    renderAll(); msg('#work-msg', `created ${name}`, 'ok');
  };
  $('#stage-all').onclick = () => {
    repo.add('.');
    renderAll(); msg('#work-msg', `staged ${repo.index.size} path(s)`, 'ok');
  };
  $('#commit-btn').onclick = () => {
    const m = $('#commit-msg').value.trim();
    if (!m) { msg('#commit-out', 'commit needs a message', 'err'); return; }
    const s = repo.status();
    if (s.staged.length === 0 && repo.headCommit()) { msg('#commit-out', 'nothing staged — click "git add ." first', 'err'); return; }
    const id = repo.commit(m, author());
    renderAll(); msg('#commit-out', `[${repo.currentBranch()} ${id.slice(0, 7)}] ${m}`, 'ok');
  };
  $('#branch-btn').onclick = () => {
    const name = $('#branch-name').value.trim();
    if (!name) { msg('#commit-out', 'enter a branch name', 'err'); return; }
    try { repo.branch(name); $('#branch-name').value = ''; renderAll(); msg('#commit-out', `created branch ${name}`, 'ok'); }
    catch (e) { msg('#commit-out', e.message, 'err'); }
  };
  $('#checkout-btn').onclick = () => {
    const name = $('#checkout-sel').value;
    if (!name) return;
    try { repo.checkout(name); renderAll(); msg('#commit-out', `switched to ${name}`, 'ok'); }
    catch (e) { msg('#commit-out', e.message, 'err'); }
  };
  $('#merge-btn').onclick = () => {
    const name = $('#merge-sel').value;
    if (!name) return;
    try {
      const res = repo.merge(name, { ...author(), message: `Merge branch '${name}'`, commitOnConflict: false });
      renderAll();
      if (res.type === 'conflict') msg('#commit-out', `merge: ${res.conflicts} conflict(s) — markers written into the files`, 'err');
      else msg('#commit-out', `merge: ${res.type}${res.commit ? ' → ' + res.commit.slice(0, 7) : ''}`, 'ok');
    } catch (e) { msg('#commit-out', e.message, 'err'); }
  };

  renderAll();

  // ── e2e hooks ───────────────────────────────────────────────────────────────
  window.__ready = true;
  window.__anchorsOK = () => renderAnchors();
  window.__blobId = (s) => hashObject('blob', utf8(s));
  window.__objectCount = () => repo.objects.size;
  window.__objectTypes = () => { const t = {}; for (const [, o] of repo.objects) t[o.type] = (t[o.type] || 0) + 1; return t; };
  window.__head = () => repo.headCommit();
  window.__branch = () => repo.currentBranch();
  window.__branches = () => repo.branches();
  window.__logLength = () => repo.log().length;
  window.__status = () => repo.status();
  window.__setFile = (name, content) => {
    if (!repo.work.has(name)) { repo.writeFile(name, content); } else { repo.writeFile(name, content); }
    renderAll();
  };
  window.__fileContent = (name) => repo.work.get(name);
  window.__hasFile = (name) => repo.work.has(name);
  window.__stageAll = () => { $('#stage-all').click(); };
  window.__commit = (m) => { $('#commit-msg').value = m; $('#commit-btn').click(); return repo.headCommit(); };
  window.__makeBranch = (name) => { $('#branch-name').value = name; $('#branch-btn').click(); };
  window.__checkout = (name) => { $('#checkout-sel').value = name; $('#checkout-btn').click(); };
  window.__merge = (name) => { $('#merge-sel').value = name; $('#merge-btn').click(); return repo.headCommit(); };
  window.__catBlob = (id) => repo.catBlob(id);
  window.__reset = () => { repo = new Repo(); clock = 1700000000; renderAll(); };
})();
