'use strict';
/* script.js — the browser playground. Uses the exact same engine (window.Perch)
 * and the exact same demo app (window.buildDemoApp) that back the Node server. */

(function () {
  const Perch = window.Perch;
  const router = window.buildDemoApp();

  const $ = (id) => document.getElementById(id);
  const raw = $('raw');

  const EXAMPLES = {
    get: 'GET /hello?name=world&loud=yes HTTP/1.1\nHost: example.com\nAccept: text/plain\nConnection: keep-alive\n\n',
    sum: 'POST /sum HTTP/1.1\nHost: example.com\nContent-Type: application/json\nContent-Length: 11\n\n[10,20,30]',
    chunked: 'POST /echo HTTP/1.1\nHost: example.com\nTransfer-Encoding: chunked\n\n4\r\nWiki\r\n5\r\npedia\r\n0\r\n\r\n',
    param: 'GET /users/42?tab=posts HTTP/1.1\nHost: example.com\n\n',
    pipeline: 'GET /a HTTP/1.1\nHost: x\n\nGET /hello?name=two HTTP/1.1\nHost: x\n\nGET /users/9 HTTP/1.1\nHost: x\n\n',
    notfound: 'GET /nowhere HTTP/1.1\nHost: example.com\n\n',
    method: 'DELETE /hello HTTP/1.1\nHost: example.com\n\n',
    bad: 'GET /oops HTTP/9.9\nHost: example.com\n\n',
  };
  // Fix the sum example's Content-Length to match its real body.
  EXAMPLES.sum = EXAMPLES.sum.replace('Content-Length: 11', 'Content-Length: ' + '[10,20,30]'.length);

  // The textarea uses \n for editing comfort; convert to real CRLF, except where
  // the author already typed \r\n (the chunked example) — normalise to CRLF.
  function toWire(text) { return text.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'); }

  function clearTable(t) { while (t.firstChild) t.removeChild(t.firstChild); }
  function row(table, k, v, cls) {
    const tr = document.createElement('tr');
    const tdk = document.createElement('td'); tdk.className = 'k'; tdk.textContent = k;
    const tdv = document.createElement('td'); tdv.className = 'v' + (cls ? ' ' + cls : ''); tdv.textContent = v;
    tr.appendChild(tdk); tr.appendChild(tdv); table.appendChild(tr);
  }

  function renderRequest(r) {
    const err = $('parse-error');
    const meta = $('req-meta'), query = $('req-query'), headers = $('req-headers');
    clearTable(meta); clearTable(query); clearTable(headers);
    $('req-body').textContent = '';

    if (r.error) {
      err.hidden = false;
      err.textContent = '✗ ' + r.status + ' ' + r.reason + ' — ' + r.message;
      $('query-count').textContent = ''; $('header-count').textContent = ''; $('body-len').textContent = '';
      return;
    }
    err.hidden = true;
    row(meta, 'method', r.method);
    row(meta, 'path', r.path);
    row(meta, 'version', 'HTTP/' + r.httpVersion);
    row(meta, 'keep-alive', String(Perch.shouldKeepAlive(r)));

    const qk = Object.keys(r.query);
    $('query-count').textContent = qk.length ? '(' + qk.length + ')' : '(none)';
    qk.forEach((k) => row(query, k, Array.isArray(r.query[k]) ? r.query[k].join(' , ') : r.query[k]));

    const ent = r.headers.entries();
    $('header-count').textContent = '(' + ent.length + ')';
    ent.forEach(([n, v]) => row(headers, n, v));

    $('body-len').textContent = '(' + r.body.length + ' bytes)';
    $('req-body').textContent = r.body === '' ? '(empty)' : r.body;
  }

  function run() {
    const wire = toWire(raw.value);
    const parser = new Perch.RequestParser();
    const items = parser.feed(wire);
    const note = $('pipeline-note');

    if (!items.length) {
      renderRequest({ error: true, status: 0, reason: 'incomplete', message: 'need more bytes (is there a blank line ending the headers?)' });
      $('response').textContent = '';
      $('resp-status').textContent = '';
      note.hidden = true;
      return;
    }

    // Render the first request in detail.
    renderRequest(items[0]);

    // Build responses for every (pipelined) request.
    const out = [];
    let lastStatus = '';
    for (const item of items) {
      if (item.error) {
        const res = new Perch.Response(item.status);
        res.type('text/plain; charset=utf-8'); res.send(item.reason);
        res.keepAlive = false;
        out.push(res.serialize()); lastStatus = item.status + ' ' + item.reason;
        break;
      }
      const res = Perch.handle(item, router);
      res.keepAlive = Perch.shouldKeepAlive(item);
      out.push(res.serialize({ head: item.method === 'HEAD' }));
      lastStatus = res.status + ' ' + Perch.reasonFor(res.status);
    }

    $('response').textContent = out.join('\n\n').replace(/\r\n/g, '\\r\\n\n');
    $('resp-status').textContent = '→ ' + lastStatus;
    if (items.length > 1) { note.hidden = false; note.textContent = items.length + ' requests parsed from one buffer (pipelining) — ' + out.length + ' responses shown.'; }
    else note.hidden = true;
  }

  // ---- the behaviour oracle: hand-computed HTTP/1.1 cases run in-browser ----
  function oracleCases() {
    const results = [];
    const P = Perch;
    function check(name, got, exp) { results.push({ name, ok: JSON.stringify(got) === JSON.stringify(exp), got, exp }); }

    // parse a GET
    let req = new P.RequestParser().feed('GET /a?x=1 HTTP/1.1\r\nHost: h\r\n\r\n')[0];
    check('GET path', req.path, '/a');
    check('GET query', req.query, { x: '1' });
    check('header ci', req.headers.get('HOST'), 'h');

    // content-length body
    req = new P.RequestParser().feed('POST /e HTTP/1.1\r\nContent-Length: 2\r\n\r\nhi')[0];
    check('CL body', req.body, 'hi');

    // chunked
    req = new P.RequestParser().feed('POST /e HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n0\r\n\r\n')[0];
    check('chunked body', req.body, 'abc');

    // pipelining
    const many = new P.RequestParser().feed('GET /a HTTP/1.1\r\nHost:x\r\n\r\nGET /b HTTP/1.1\r\nHost:x\r\n\r\n');
    check('pipeline count', many.length, 2);

    // keep-alive
    check('1.1 keep-alive', P.shouldKeepAlive(new P.RequestParser().feed('GET / HTTP/1.1\r\nHost:x\r\n\r\n')[0]), true);
    check('1.0 close', P.shouldKeepAlive(new P.RequestParser().feed('GET / HTTP/1.0\r\nHost:x\r\n\r\n')[0]), false);

    // malformed → 400
    check('bad method 400', new P.RequestParser().feed('get / HTTP/1.1\r\n\r\n')[0].status, 400);

    // response bytes
    const r = new P.Response(200); r.type('text/plain'); r.send('hi');
    check('response bytes', r.serialize(), 'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\n\r\nhi');

    // routing: 404 / 405 / param
    const rt = window.buildDemoApp();
    check('404', P.handle(new P.RequestParser().feed('GET /none HTTP/1.1\r\nHost:x\r\n\r\n')[0], rt).status, 404);
    const m405 = P.handle(new P.RequestParser().feed('DELETE /hello HTTP/1.1\r\nHost:x\r\n\r\n')[0], rt);
    check('405', m405.status, 405);
    check('405 Allow', m405.headers.get('allow'), 'GET');
    check('param route', P.handle(new P.RequestParser().feed('GET /users/7 HTTP/1.1\r\nHost:x\r\n\r\n')[0], rt).body, '{"path":"/users/7","user":"7"}');

    return results;
  }

  function runOracle() {
    const cases = oracleCases();
    const bad = cases.filter((c) => !c.ok);
    const badge = $('oracle-badge');
    if (bad.length === 0) {
      badge.className = 'badge ok';
      badge.textContent = '✓ HTTP/1.1 behaviour oracle — all ' + cases.length + ' checks pass';
    } else {
      badge.className = 'badge fail';
      badge.textContent = '✗ ' + bad.length + '/' + cases.length + ' oracle checks FAILED: ' + bad.map((b) => b.name).join(', ');
    }
    window.__oracleCases = cases;
    return bad.length === 0;
  }

  // wire up
  document.getElementById('examples').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    raw.value = EXAMPLES[b.dataset.ex].replace(/\r\n/g, '\n');
    run();
  });
  $('send').addEventListener('click', run);
  raw.addEventListener('input', run);

  // boot
  raw.value = EXAMPLES.get.replace(/\r\n/g, '\n');
  const oracleOK = runOracle();
  run();

  // e2e hooks
  window.__oracleOK = () => runOracle();
  window.__run = run;
  window.__setRaw = (t) => { raw.value = t; run(); };
  window.__ready = true;
  void oracleOK;
})();
