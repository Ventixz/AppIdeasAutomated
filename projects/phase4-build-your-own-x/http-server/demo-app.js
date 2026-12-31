'use strict';
/*
 * demo-app.js — a small example application wired on top of the engine's
 * Router. The SAME routes back the CLI's `--serve`, the browser playground, and
 * the e2e's real-socket round-trip, so what you click in the playground is what
 * a real HTTP client gets from the real server.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./perch-core'));
  else root.buildDemoApp = function () { return factory(root.Perch).build(); };
})(this, function (Perch) {
  const { Router, Response } = Perch;

  function build() {
    const r = new Router();

    r.get('/', () => {
      const res = new Response(200);
      res.type('text/html; charset=utf-8');
      res.send('<!doctype html><title>Perch</title><h1>Perch</h1><p>A from-scratch HTTP/1.1 server. Try <a href="/hello?name=world">/hello?name=world</a>.</p>');
      return res;
    });

    r.get('/hello', (req) => {
      const name = (req.query.name != null ? String(req.query.name) : 'stranger');
      return 'Hello, ' + name + '!';
    });

    // Echo back everything the server parsed — handy for seeing the engine work.
    function echo(req) {
      return {
        method: req.method,
        path: req.path,
        httpVersion: req.httpVersion,
        query: req.query,
        headers: req.headers.toObject(),
        body: req.body,
      };
    }
    r.get('/echo', echo);
    r.post('/echo', echo);
    r.put('/echo', echo);

    // Path parameters.
    r.get('/users/:id', (req, params) => ({ user: params.id, path: req.path }));

    // Wildcard tail.
    r.get('/files/*rest', (req, params) => ({ requested: params.rest }));

    // A deliberate 500 to exercise error handling.
    r.get('/boom', () => { throw new Error('boom'); });

    // 204 No Content.
    r.delete('/users/:id', () => new Response(204));

    // A JSON API.
    r.post('/sum', (req) => {
      let nums;
      try { nums = JSON.parse(req.body); } catch (e) { const res = new Response(400); return res.json({ error: 'invalid JSON body' }); }
      if (!Array.isArray(nums)) { const res = new Response(400); return res.json({ error: 'expected a JSON array of numbers' }); }
      return { sum: nums.reduce((a, b) => a + (Number(b) || 0), 0), count: nums.length };
    });

    return r;
  }

  return { build };
});
