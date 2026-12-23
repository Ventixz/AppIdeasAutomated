'use strict';
/*
 * script.js — the Twig browser playground. Drives the dependency-free core
 * (window.Twig) against an in-memory working tree, with a small `twig`
 * command interpreter wired to a terminal view. e2e hooks live at the bottom.
 */
(function () {
  const T = window.Twig;
  const $ = (id) => document.getElementById(id);

  // one in-memory filesystem + repo for the whole session
  let fs = new T.MemFS();
  let repo = new T.Repo(fs, '', '.twig');

  const termEl = $('term');
  const cmdEl = $('cmd');
  const fnameEl = $('fname');
  const fbodyEl = $('fbody');

  let lastOutput = '';

  /* ---------- terminal rendering ---------- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function writeBlock(cmdline, lines) {
    const block = document.createElement('div');
    block.className = 'block';
    const c = document.createElement('div');
    c.className = 'cmd';
    c.textContent = 'twig $ ' + cmdline;
    block.appendChild(c);
    for (const ln of lines) {
      const d = document.createElement('div');
      d.className = ln.cls || 'out';
      d.innerHTML = ln.html != null ? ln.html : esc(ln.text != null ? ln.text : ln);
      block.appendChild(d);
    }
    termEl.appendChild(block);
    termEl.scrollTop = termEl.scrollHeight;
    lastOutput = lines.map((l) => (l.text != null ? l.text : (l.html ? l.html.replace(/<[^>]+>/g, '') : String(l)))).join('\n');
  }

  /* ---------- a small `twig` command interpreter ---------- */
  // Split a command line honouring double quotes (for commit -m "a b").
  function tokenize(line) {
    const out = []; let i = 0;
    while (i < line.length) {
      while (line[i] === ' ') i++;
      if (i >= line.length) break;
      if (line[i] === '"') {
        let s = ++i;
        while (i < line.length && line[i] !== '"') i++;
        out.push(line.slice(s, i)); i++;
      } else {
        let s = i;
        while (i < line.length && line[i] !== ' ') i++;
        out.push(line.slice(s, i));
      }
    }
    return out;
  }

  const AUTHOR = { name: 'Playground User', email: 'you@twig.dev' };
  let clock = 1700000000;

  function run(line) {
    line = (line || '').trim();
    if (!line) return;
    let argv = tokenize(line);
    if (argv[0] === 'twig') argv = argv.slice(1);        // allow a leading "twig"
    const cmd = argv[0];
    const rest = argv.slice(1);
    const lines = [];
    const emit = (text, cls) => lines.push({ text, cls });
    const html = (h, cls) => lines.push({ html: h, cls });

    try {
      switch (cmd) {
        case 'init':
          emit(repo.init() ? 'initialised empty Twig repository (.twig/)' : 'already a twig repository', 'muted');
          break;
        case 'add': {
          const r = repo.add(rest[0] || '.');
          emit('staged ' + r.staged + ' file(s): ' + r.files.join(', '), 'muted');
          break;
        }
        case 'status': {
          const st = repo.status();
          emit(st.detached ? 'HEAD detached at ' + (st.head ? st.head.slice(0, 7) : '-') : 'On branch ' + st.branch);
          const grp = (label, items, cls) => { if (items.length) { emit(label); for (const f of items) emit('    ' + f, cls); } };
          grp('Changes staged for commit:', [
            ...st.staged.added.map((f) => 'new file:   ' + f),
            ...st.staged.modified.map((f) => 'modified:   ' + f),
            ...st.staged.deleted.map((f) => 'deleted:    ' + f),
          ], 'add');
          grp('Changes not staged for commit:', [
            ...st.unstaged.modified.map((f) => 'modified:   ' + f),
            ...st.unstaged.deleted.map((f) => 'deleted:    ' + f),
          ], 'del');
          grp('Untracked files:', st.untracked, 'muted');
          if (st.clean) emit('nothing to commit, working tree clean', 'muted');
          break;
        }
        case 'commit': {
          const i = rest.indexOf('-m');
          if (i < 0 || rest[i + 1] == null) throw new T.TwigError('use: commit -m "message"');
          const sha = repo.commit(rest[i + 1], { author: AUTHOR, date: { ts: clock++, tz: '+0000' } });
          html('[' + esc(repo.currentBranch() || 'detached') + ' <span class="sha">' + sha.slice(0, 7) + '</span>] ' + esc(rest[i + 1]));
          break;
        }
        case 'log': {
          const hist = repo.log();
          if (!hist.length) { emit('(no commits yet)', 'muted'); break; }
          for (const c of hist) {
            html('<span class="sha">' + c.sha + '</span> ' + esc(c.message));
          }
          break;
        }
        case 'write-tree':
          html('<span class="sha">' + repo.writeTree() + '</span>');
          break;
        case 'hash-object': {
          const file = rest.filter((a) => a !== '-w').pop();
          if (!file || !fs.exists(T.normPath(file))) throw new T.TwigError('no such file: ' + file);
          const sha = repo.hashBlob(fs.readFile(T.normPath(file)), rest.includes('-w'));
          html('<span class="sha">' + sha + '</span>');
          break;
        }
        case 'cat-file': {
          const flag = rest.find((a) => a.startsWith('-')) || '-p';
          let id = rest.find((a) => !a.startsWith('-'));
          id = repo.resolve(id) || id;
          const { type, body } = repo.readObject(id);
          if (flag === '-t') emit(type);
          else if (flag === '-s') emit(String(body.length));
          else if (type === 'tree') {
            for (const e of repo.readTree(id)) {
              const m = e.mode === T.TREE_MODE ? '040000' : e.mode;
              html(m + ' <span class="' + (e.type === 'tree' ? 'tree' : 'out') + '">' + e.type + '</span> <span class="sha">' + e.sha + '</span>\t' + esc(e.name));
            }
          } else emit(T.dec(body));
          break;
        }
        case 'ls-tree': {
          let id = rest[0];
          const resolved = repo.resolve(id);
          if (resolved) id = repo.readCommit(resolved).tree;
          for (const e of repo.readTree(id)) {
            const m = e.mode === T.TREE_MODE ? '040000' : e.mode;
            html(m + ' <span class="' + (e.type === 'tree' ? 'tree' : 'out') + '">' + e.type + '</span> <span class="sha">' + e.sha + '</span>\t' + esc(e.name));
          }
          break;
        }
        case 'branch': {
          if (rest[0]) { repo.branch(rest[0]); emit('created branch ' + rest[0], 'muted'); }
          else {
            const cur = repo.currentBranch();
            for (const b of repo.listBranches()) emit((b === cur ? '* ' : '  ') + b);
          }
          break;
        }
        case 'checkout': {
          if (!rest[0]) throw new T.TwigError('checkout: need a branch or sha');
          const r = repo.checkout(rest[0]);
          emit('switched to ' + rest[0] + ' (' + r.commit.slice(0, 7) + ')', 'muted');
          break;
        }
        case 'diff': {
          const headSha = repo.resolveHEAD();
          const headTree = headSha ? repo.treeToFlat(repo.readCommit(headSha).tree) : new Map();
          const files = rest[0] ? [T.normPath(rest[0])] : repo.workingFiles();
          let any = false;
          for (const p of files) {
            const old = headTree.has(p) ? T.dec(repo.readObject(headTree.get(p).sha).body) : '';
            const cur = fs.exists(p) ? fs.readText(p) : '';
            if (old === cur) continue;
            any = true;
            emit('--- a/' + p); emit('+++ b/' + p);
            for (const row of T.diffLines(old, cur)) {
              const cls = row.tag === '+' ? 'add' : row.tag === '-' ? 'del' : 'muted';
              emit(row.tag + row.line, cls);
            }
          }
          if (!any) emit('(no changes)', 'muted');
          break;
        }
        case 'help':
          emit('commands: init · add <path|.> · status · commit -m "msg" · log · write-tree');
          emit('          hash-object [-w] <file> · cat-file [-t|-s|-p] <id> · ls-tree <id|HEAD>');
          emit('          branch [name] · checkout <branch|sha> · diff [path]');
          break;
        default:
          throw new T.TwigError('unknown command: ' + (cmd || '') + '  (type `help`)');
      }
    } catch (e) {
      emit('twig: ' + (e && e.message ? e.message : String(e)), 'err');
    }
    writeBlock(line, lines);
    renderFiles();
    renderState();
  }

  /* ---------- working-tree editor ---------- */
  function writeFile() {
    const name = fnameEl.value.trim();
    if (!name) return;
    fs.writeFile(name, fbodyEl.value);
    renderFiles();
    renderState();
  }
  function delFile() {
    const name = fnameEl.value.trim();
    if (name && fs.isFile(T.normPath(name))) { fs.rm(name); renderFiles(); renderState(); }
  }
  function renderFiles() {
    const list = $('filelist');
    list.innerHTML = '';
    const index = repo.initialized() ? repo.readIndex() : new Map();
    const files = fs.walk('', '.twig');
    if (!files.length) { const li = document.createElement('li'); li.className = 'fmark'; li.textContent = '(empty working tree)'; list.appendChild(li); return; }
    for (const p of files) {
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.className = 'fpath'; span.textContent = p;
      span.onclick = () => { fnameEl.value = p; fbodyEl.value = fs.readText(p); };
      const mark = document.createElement('span');
      mark.className = 'fmark';
      const staged = index.has(p);
      const changed = staged && index.get(p).sha !== repo.hashBlob(fs.readFile(p), false);
      mark.textContent = !staged ? 'untracked' : changed ? 'modified' : 'staged';
      li.appendChild(span); li.appendChild(mark);
      list.appendChild(li);
    }
  }
  function renderState() {
    const el = $('state');
    if (!repo.initialized()) { el.innerHTML = '<div class="row"><span class="v">not a twig repo yet — run <b>init</b></span></div>'; return; }
    const st = repo.status();
    const head = repo.resolveHEAD();
    const objCount = countObjects();
    let h = '';
    h += `<div class="row"><span class="k">branch</span><span class="v">${st.detached ? '(detached)' : esc(st.branch)}</span></div>`;
    h += `<div class="row"><span class="k">HEAD</span><span class="v">${head ? '<span class="sha">' + head.slice(0, 10) + '</span>' : '(unborn)'}</span></div>`;
    h += `<div class="row"><span class="k">objects</span><span class="v">${objCount}</span></div>`;
    h += `<div class="row"><span class="k">branches</span><span class="v">${esc(repo.listBranches().join(', ') || '(none)')}</span></div>`;
    const hist = repo.log();
    if (hist.length) {
      h += '<h3>History</h3><ul class="loglist">';
      for (const c of hist) h += `<li><span class="sha">${c.sha.slice(0, 7)}</span> ${esc(c.message)}</li>`;
      h += '</ul>';
    }
    el.innerHTML = h;
  }
  function countObjects() {
    let n = 0;
    const base = '.twig/objects';
    if (!fs.exists(base)) return 0;
    for (const sub of fs.readdir(base)) {
      if (sub.length === 2) n += fs.readdir(base + '/' + sub).length;
    }
    return n;
  }

  /* ---------- examples ---------- */
  const EXAMPLES = [
    'init',
    'add .',
    'status',
    'commit -m "first commit"',
    'log',
    'cat-file -p HEAD',
    'write-tree',
  ];
  function renderExamples() {
    const box = $('examples');
    for (const ex of EXAMPLES) {
      const b = document.createElement('button');
      b.textContent = ex;
      b.onclick = () => { cmdEl.value = ex; run(ex); cmdEl.value = ''; };
      box.appendChild(b);
    }
  }

  /* ---------- seed a starter working tree ---------- */
  function seed() {
    fs.writeFile('README.md', '# My project\n\nBuilt with Twig.\n');
    fs.writeFile('src/app.js', 'console.log("hello from Twig");\n');
    fnameEl.value = 'src/app.js';
    fbodyEl.value = fs.readText('src/app.js');
  }

  /* ---------- wire up ---------- */
  $('btn-run').addEventListener('click', () => { run(cmdEl.value); cmdEl.value = ''; });
  cmdEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { run(cmdEl.value); cmdEl.value = ''; } });
  $('btn-write').addEventListener('click', writeFile);
  $('btn-del').addEventListener('click', delFile);

  seed();
  renderExamples();
  renderFiles();
  renderState();
  writeBlock('help', [{ text: 'Welcome to Twig. Edit files on the left, then run twig commands here.' },
                      { text: 'Start with: init → add . → commit -m "first commit" → log', cls: 'muted' }]);

  /* ---------- e2e hooks ---------- */
  window.__run = (line) => run(line);
  window.__writeFile = (name, body) => { fs.writeFile(name, body); renderFiles(); renderState(); };
  window.__readFile = (name) => (fs.exists(T.normPath(name)) ? fs.readText(name) : null);
  window.__rmFile = (name) => { fs.rm(name); renderFiles(); renderState(); };
  window.__reset = () => { fs = new T.MemFS(); repo = new T.Repo(fs, '', '.twig'); termEl.innerHTML = ''; clock = 1700000000; renderFiles(); renderState(); };
  window.__state = () => {
    const ready = repo.initialized();
    const st = ready ? repo.status() : null;
    return {
      initialized: ready,
      branch: ready ? repo.currentBranch() : null,
      head: ready ? repo.resolveHEAD() : null,
      objects: countObjects(),
      branches: ready ? repo.listBranches() : [],
      log: ready ? repo.log().map((c) => ({ sha: c.sha, message: c.message, tree: c.tree, parents: c.parents })) : [],
      files: fs.walk('', '.twig'),
      status: st,
      lastOutput,
      resolve: (id) => (ready ? repo.resolve(id) : null),
      blobId: (name) => (fs.exists(T.normPath(name)) ? repo.hashBlob(fs.readFile(T.normPath(name)), false) : null),
    };
  };
})();
