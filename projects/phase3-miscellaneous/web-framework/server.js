#!/usr/bin/env node
'use strict';

/*
 * server.js — a real HTTP server built on the framework, to prove the engine
 * drives Node's http module and not just a fake res in the tests. It's a tiny
 * in-memory "notes" JSON API plus a one-page HTML client, exercising routes,
 * route params, query strings, a JSON body parser written as middleware,
 * a logger, a mounted sub-router and an error handler.
 *
 *   node server.js               # listen on :3000
 *   node server.js --port 8080
 *   node server.js --smoke       # start, hit itself over real HTTP, print, exit
 *
 * Try (in another terminal):
 *   curl localhost:3000/api/notes
 *   curl -X POST localhost:3000/api/notes -H 'content-type: application/json' -d '{"text":"hi"}'
 *   curl localhost:3000/api/notes/1
 *   curl -X DELETE localhost:3000/api/notes/1
 */

const http = require('http');
const { createApp, Router, createError } = require('./framework-core.js');

function parseArgs(argv) {
  const o = { port: 3000, smoke: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--smoke') o.smoke = true;
    else if (a === '--port') o.port = parseInt(argv[++i], 10);
  }
  return o;
}

// --- a JSON body parser, written as framework middleware -------------------
function jsonBody() {
  return function (req, res, next) {
    const ct = (req.headers['content-type'] || '').toLowerCase();
    if (req.method === 'GET' || req.method === 'HEAD' || ct.indexOf('application/json') === -1) {
      req.body = undefined;
      return next();
    }
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) req.destroy(); // basic flood guard
    });
    req.on('end', () => {
      if (data === '') {
        req.body = {};
        return next();
      }
      try {
        req.body = JSON.parse(data);
      } catch (_) {
        return next(createError(400, 'Invalid JSON body'));
      }
      next();
    });
    req.on('error', next);
  };
}

// --- the demo app ----------------------------------------------------------
function buildApp() {
  const app = createApp();

  // request logger
  app.use((req, res, next) => {
    const start = Date.now();
    const origEnd = res.end;
    res.end = function (...a) {
      if (!res.__logged) {
        res.__logged = true;
        process.stdout.write(`${req.method} ${req.url} -> ${res.statusCode} (${Date.now() - start}ms)\n`);
      }
      return origEnd.apply(res, a);
    };
    next();
  });

  app.use(jsonBody());

  // in-memory store
  const notes = new Map();
  let nextId = 1;
  notes.set(nextId, { id: nextId, text: 'First note from the framework demo' });
  nextId++;

  // a mounted API router
  const api = new Router();
  api.get('/notes', (req, res) => {
    let list = Array.from(notes.values());
    if (req.query.contains) {
      list = list.filter((n) => n.text.toLowerCase().includes(String(req.query.contains).toLowerCase()));
    }
    res.json(list);
  });
  api.get('/notes/:id', (req, res, next) => {
    const note = notes.get(Number(req.params.id));
    if (!note) return next(createError(404, 'No note #' + req.params.id));
    res.json(note);
  });
  api.post('/notes', (req, res, next) => {
    const text = req.body && req.body.text;
    if (!text || typeof text !== 'string') return next(createError(400, 'Body needs a "text" string'));
    const note = { id: nextId, text };
    notes.set(nextId, note);
    nextId++;
    res.status(201).json(note);
  });
  api.delete('/notes/:id', (req, res, next) => {
    const id = Number(req.params.id);
    if (!notes.has(id)) return next(createError(404, 'No note #' + id));
    notes.delete(id);
    res.status(204).send('');
  });
  app.use('/api', api);

  // the HTML client
  app.get('/', (req, res) => res.type('html').send(PAGE));

  // health check
  app.get('/health', (req, res) => res.json({ ok: true, notes: notes.size }));

  // JSON 404 + error handler (arity 4)
  app.use((req, res) => res.status(404).json({ error: 'Not found', path: req.path }));
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    res.status(status).json({ error: err.message || 'Internal Server Error' });
  });

  return app;
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Notes — framework demo</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 42rem; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 1.4rem; }
  form { display: flex; gap: .5rem; margin: 1rem 0; }
  input { flex: 1; padding: .5rem; font: inherit; }
  button { padding: .5rem .9rem; font: inherit; cursor: pointer; }
  li { display: flex; justify-content: space-between; gap: 1rem; padding: .4rem 0; border-bottom: 1px solid #8884; }
  .del { background: transparent; border: 0; color: crimson; cursor: pointer; }
</style></head>
<body>
  <h1>Notes <small>— served by a from-scratch web framework</small></h1>
  <form id="f"><input id="t" placeholder="Write a note…" autocomplete="off"><button>Add</button></form>
  <ul id="list"></ul>
  <script>
    const list = document.getElementById('list');
    async function load() {
      const notes = await (await fetch('/api/notes')).json();
      list.innerHTML = notes.map(n =>
        '<li><span>' + n.text.replace(/</g,'&lt;') + '</span>' +
        '<button class="del" data-id="' + n.id + '">delete</button></li>').join('');
    }
    document.getElementById('f').addEventListener('submit', async (e) => {
      e.preventDefault();
      const t = document.getElementById('t');
      if (!t.value.trim()) return;
      await fetch('/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: t.value.trim() }) });
      t.value = ''; load();
    });
    list.addEventListener('click', async (e) => {
      if (!e.target.classList.contains('del')) return;
      await fetch('/api/notes/' + e.target.dataset.id, { method: 'DELETE' });
      load();
    });
    load();
  </script>
</body></html>`;

// --- a tiny promise-based HTTP client, for --smoke -------------------------
function request(opts, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function smoke(port) {
  const base = { host: '127.0.0.1', port };
  const steps = [];
  let r;

  r = await request({ ...base, path: '/health' });
  steps.push(['GET /health', r.status === 200 && JSON.parse(r.body).ok === true]);

  r = await request({ ...base, path: '/api/notes' });
  const initial = JSON.parse(r.body).length;
  steps.push(['GET /api/notes', r.status === 200 && Array.isArray(JSON.parse(r.body))]);

  r = await request(
    { ...base, path: '/api/notes', method: 'POST', headers: { 'content-type': 'application/json' } },
    JSON.stringify({ text: 'added via smoke test' })
  );
  const created = JSON.parse(r.body);
  steps.push(['POST /api/notes', r.status === 201 && created.text === 'added via smoke test']);

  r = await request({ ...base, path: '/api/notes' });
  steps.push(['GET grows list', JSON.parse(r.body).length === initial + 1]);

  r = await request({ ...base, path: '/api/notes/' + created.id });
  steps.push(['GET /api/notes/:id', r.status === 200 && JSON.parse(r.body).id === created.id]);

  r = await request({ ...base, path: '/api/notes?contains=smoke' });
  steps.push(['GET ?contains=', JSON.parse(r.body).some((n) => n.id === created.id)]);

  r = await request({ ...base, path: '/api/notes/' + created.id, method: 'DELETE' });
  steps.push(['DELETE /api/notes/:id', r.status === 204]);

  r = await request({ ...base, path: '/api/notes/99999' });
  steps.push(['404 JSON for missing', r.status === 404 && JSON.parse(r.body).error]);

  r = await request({ ...base, path: '/totally-unknown' });
  steps.push(['404 JSON for unknown path', r.status === 404]);

  r = await request(
    { ...base, path: '/api/notes', method: 'POST', headers: { 'content-type': 'application/json' } },
    '{bad json'
  );
  steps.push(['400 on invalid JSON body', r.status === 400]);

  let allPass = true;
  console.log('\nSmoke test against real HTTP server');
  console.log('-----------------------------------');
  for (const [name, pass] of steps) {
    console.log((pass ? '  ✓ ' : '  ✗ ') + name);
    if (!pass) allPass = false;
  }
  return allPass;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const app = buildApp();
  const server = http.createServer(app);
  server.listen(opts.port, '127.0.0.1', async () => {
    const port = server.address().port;
    if (opts.smoke) {
      let pass = false;
      try {
        pass = await smoke(port);
      } catch (e) {
        console.error('smoke failed:', e);
      }
      server.close(() => process.exit(pass ? 0 : 1));
    } else {
      console.log('Notes demo on http://localhost:' + port + '  (Ctrl+C to stop)');
    }
  });
}

if (require.main === module) main();

module.exports = { buildApp, jsonBody };
