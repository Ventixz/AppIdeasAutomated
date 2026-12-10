'use strict';

/*
 * tests.js — dependency-free assertions for the web framework core. Run with
 * `node tests.js`. Drives the full middleware stack through a tiny in-memory
 * req/res pair (no sockets), so every test is synchronous and deterministic.
 *
 * Coverage: path compilation + matching (static, params, optional, wildcard,
 * trailing slash, case), query/URL parsing, method routing + 404, middleware
 * ordering, path-scoped middleware, mounted sub-routers with prefix stripping,
 * error propagation (next(err) and thrown), response helpers, and loop-driven
 * fuzz tests for param round-tripping, query round-tripping and dispatch.
 */

const {
  createApp,
  Router,
  compilePath,
  matchPath,
  parseQuery,
  parseUrl,
  createError,
} = require('./framework-core.js');

let passed = 0;
let failed = 0;
const failures = [];

function ok(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    if (failures.length < 50) failures.push(msg);
  }
}
function eq(a, b, msg) {
  ok(a === b, `${msg} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
function deepEq(a, b, msg) {
  ok(JSON.stringify(a) === JSON.stringify(b), `${msg} — expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
}
function throws(fn, msg) {
  let threw = false;
  try {
    fn();
  } catch (_) {
    threw = true;
  }
  ok(threw, msg + ' (expected throw)');
}

// --- in-memory req/res harness --------------------------------------------

function mockReqRes(method, url, headers) {
  const req = { method, url, headers: headers || {} };
  const chunks = [];
  const res = {
    statusCode: 200,
    finished: false,
    _headers: {},
    setHeader(k, v) {
      this._headers[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return this._headers[String(k).toLowerCase()];
    },
    end(body) {
      if (body !== undefined && body !== '') chunks.push(String(body));
      this.finished = true;
      this.body = chunks.join('');
    },
  };
  return { req, res };
}

// Synchronous because our handlers resolve synchronously.
function run(app, method, url, headers) {
  const { req, res } = mockReqRes(method, url, headers);
  app(req, res);
  return res;
}

// ===========================================================================
// 1. compilePath + matchPath
// ===========================================================================

function matches(pattern, pathname, opts) {
  return matchPath(compilePath(pattern, opts), pathname);
}

// static
ok(matches('/', '/') !== null, 'root matches root');
ok(matches('/about', '/about') !== null, 'static matches');
ok(matches('/about', '/about/') !== null, 'static matches trailing slash');
ok(matches('/about', '/abouts') === null, 'static does not match superstring');
ok(matches('/about', '/') === null, 'static does not match root');

// case-insensitivity (default) vs sensitive
ok(matches('/About', '/about') !== null, 'default is case-insensitive');
ok(matches('/About', '/about', { sensitive: true }) === null, 'sensitive distinguishes case');

// single param
{
  const m = matches('/users/:id', '/users/42');
  ok(m !== null, 'param route matches');
  eq(m && m.params.id, '42', 'param captured');
}
ok(matches('/users/:id', '/users') === null, 'param requires the segment');
ok(matches('/users/:id', '/users/42/x') === null, 'param is one segment only');

// multiple params
{
  const m = matches('/a/:x/b/:y', '/a/1/b/2');
  eq(m && m.params.x, '1', 'first of two params');
  eq(m && m.params.y, '2', 'second of two params');
}

// optional param
{
  eq(matches('/u/:id?', '/u') !== null, true, 'optional param: absent matches');
  const m = matches('/u/:id?', '/u/9');
  eq(m && m.params.id, '9', 'optional param: present captured');
  const m2 = matches('/u/:id?', '/u');
  eq(m2 && m2.params.id, undefined, 'optional param: absent is undefined');
}

// wildcard
{
  const m = matches('/files/*', '/files/a/b/c.txt');
  ok(m !== null, 'wildcard matches nested path');
  eq(m && m.params['0'], 'a/b/c.txt', 'wildcard captures the remainder');
  const m2 = matches('/files/*', '/files/');
  ok(m2 !== null, 'wildcard matches empty remainder');
}

// percent decoding in params
{
  const m = matches('/q/:term', '/q/hello%20world');
  eq(m && m.params.term, 'hello world', 'param is percent-decoded');
  const m2 = matches('/q/:term', '/q/a%ZZb');
  eq(m2 && m2.params.term, 'a%ZZb', 'malformed percent is returned raw, not thrown');
}

// RegExp path passthrough
{
  const m = matches(/^\/n\/(\d+)$/, '/n/123');
  ok(m !== null, 'RegExp path matches');
  ok(matches(/^\/n\/(\d+)$/, '/n/abc') === null, 'RegExp path rejects');
}

// mount (end:false) boundary behaviour
{
  const api = compilePath('/api', { end: false });
  ok(matchPath(api, '/api') !== null, 'mount matches exact');
  ok(matchPath(api, '/api/users') !== null, 'mount matches prefix + more');
  ok(matchPath(api, '/apiv2') === null, 'mount respects the / boundary');
  const root = compilePath('/', { end: false });
  ok(matchPath(root, '/anything/here') !== null, 'root mount matches everything');
}

// bad patterns
throws(() => compilePath('/users/:'), 'empty param name throws');
throws(() => compilePath(42), 'non-string non-regexp path throws');

// ===========================================================================
// 2. parseQuery + parseUrl
// ===========================================================================

deepEq(parseQuery(''), {}, 'empty query → {}');
deepEq(parseQuery('a=1'), { a: '1' }, 'single pair');
deepEq(parseQuery('?a=1&b=2'), { a: '1', b: '2' }, 'leading ? is stripped');
deepEq(parseQuery('a=1&a=2&a=3'), { a: ['1', '2', '3'] }, 'repeated keys → array');
deepEq(parseQuery('flag'), { flag: '' }, 'valueless key → empty string');
deepEq(parseQuery('a=hello+world'), { a: 'hello world' }, 'plus → space');
deepEq(parseQuery('a=%41%42'), { a: 'AB' }, 'percent-decoded value');
deepEq(parseQuery('name=a%ZZb'), { name: 'a%ZZb' }, 'malformed percent returned raw');
deepEq(parseQuery('a=1&&b=2'), { a: '1', b: '2' }, 'empty pair skipped');
deepEq(parseQuery('eq=a=b'), { eq: 'a=b' }, 'only first = splits');

{
  const u = parseUrl('/search?q=cats&page=2');
  eq(u.pathname, '/search', 'parseUrl pathname');
  eq(u.search, '?q=cats&page=2', 'parseUrl search');
  deepEq(u.query, { q: 'cats', page: '2' }, 'parseUrl query');
}
eq(parseUrl('/no-query').pathname, '/no-query', 'parseUrl without query');
deepEq(parseUrl('/no-query').query, {}, 'parseUrl without query → empty query');
eq(parseUrl('').pathname, '/', 'parseUrl empty → /');
eq(parseUrl('/p#frag').pathname, '/p', 'parseUrl drops fragment');

// ===========================================================================
// 3. Method routing + 404
// ===========================================================================

{
  const app = createApp();
  app.get('/', (req, res) => res.send('home'));
  app.post('/submit', (req, res) => res.status(201).send('created'));
  app.get('/users/:id', (req, res) => res.json({ id: req.params.id }));

  let r = run(app, 'GET', '/');
  eq(r.statusCode, 200, 'GET / status');
  eq(r.body, 'home', 'GET / body');
  eq(r.getHeader('content-type'), 'text/html; charset=utf-8', 'send sets html content-type');

  r = run(app, 'POST', '/submit');
  eq(r.statusCode, 201, 'POST /submit status via res.status()');
  eq(r.body, 'created', 'POST /submit body');

  r = run(app, 'GET', '/users/7');
  eq(r.statusCode, 200, 'param route status');
  deepEq(JSON.parse(r.body), { id: '7' }, 'param route json body');
  eq(r.getHeader('content-type'), 'application/json; charset=utf-8', 'json content-type');

  r = run(app, 'GET', '/nope');
  eq(r.statusCode, 404, 'unknown path → 404');

  r = run(app, 'DELETE', '/');
  eq(r.statusCode, 404, 'wrong method on known path → 404');

  // GET route answers HEAD
  r = run(app, 'HEAD', '/');
  eq(r.statusCode, 200, 'HEAD falls back to GET route');
}

// all() matches any method
{
  const app = createApp();
  app.all('/any', (req, res) => res.send('m:' + req.method));
  eq(run(app, 'GET', '/any').body, 'm:GET', 'all() matches GET');
  eq(run(app, 'POST', '/any').body, 'm:POST', 'all() matches POST');
  eq(run(app, 'PUT', '/any').body, 'm:PUT', 'all() matches PUT');
}

// query available in handler
{
  const app = createApp();
  app.get('/search', (req, res) => res.json(req.query));
  deepEq(JSON.parse(run(app, 'GET', '/search?q=hi&n=2').body), { q: 'hi', n: '2' }, 'handler sees parsed query');
}

// ===========================================================================
// 4. Middleware ordering + path scoping
// ===========================================================================

{
  const app = createApp();
  const order = [];
  app.use((req, res, next) => {
    order.push('a');
    next();
  });
  app.use((req, res, next) => {
    order.push('b');
    next();
  });
  app.get('/', (req, res) => {
    order.push('h');
    res.send('ok');
  });
  run(app, 'GET', '/');
  deepEq(order, ['a', 'b', 'h'], 'middleware runs in registration order before handler');
}

// a middleware that mutates req is visible downstream
{
  const app = createApp();
  app.use((req, res, next) => {
    req.user = 'alice';
    next();
  });
  app.get('/me', (req, res) => res.send(req.user));
  eq(run(app, 'GET', '/me').body, 'alice', 'middleware mutation propagates to handler');
}

// path-scoped middleware only fires on its prefix
{
  const app = createApp();
  let hits = 0;
  app.use('/admin', (req, res, next) => {
    hits++;
    next();
  });
  app.get('/admin/panel', (req, res) => res.send('panel'));
  app.get('/public', (req, res) => res.send('pub'));

  run(app, 'GET', '/admin/panel');
  eq(hits, 1, 'scoped middleware fires on its prefix');
  run(app, 'GET', '/public');
  eq(hits, 1, 'scoped middleware does not fire off-prefix');
}

// a middleware that never calls next() short-circuits
{
  const app = createApp();
  app.use((req, res) => res.status(401).send('denied'));
  app.get('/', (req, res) => res.send('should not reach'));
  const r = run(app, 'GET', '/');
  eq(r.statusCode, 401, 'middleware without next() short-circuits');
  eq(r.body, 'denied', 'short-circuit body wins');
}

// ===========================================================================
// 5. Mounted sub-routers
// ===========================================================================

{
  const app = createApp();
  const api = new Router();
  api.get('/users', (req, res) => res.send('user-list'));
  api.get('/users/:id', (req, res) => res.json({ id: req.params.id }));
  app.use('/api', api);
  app.get('/', (req, res) => res.send('root'));

  eq(run(app, 'GET', '/api/users').body, 'user-list', 'mounted router: list route');
  deepEq(JSON.parse(run(app, 'GET', '/api/users/99').body), { id: '99' }, 'mounted router: param route');
  eq(run(app, 'GET', '/').body, 'root', 'root still works alongside mount');
  eq(run(app, 'GET', '/api/missing').statusCode, 404, 'mount 404 falls through to app');
}

// mount param merges with sub-route param
{
  const app = createApp();
  const posts = new Router();
  posts.get('/:postId', (req, res) => res.json(req.params));
  app.use('/users/:userId/posts', posts);
  deepEq(JSON.parse(run(app, 'GET', '/users/7/posts/3').body), { userId: '7', postId: '3' }, 'mount + sub params merge');
}

// nested mounts (two levels)
{
  const app = createApp();
  const outer = new Router();
  const inner = new Router();
  inner.get('/leaf', (req, res) => res.send('leaf'));
  outer.use('/mid', inner);
  app.use('/top', outer);
  eq(run(app, 'GET', '/top/mid/leaf').body, 'leaf', 'two-level nested mount resolves');
  eq(run(app, 'GET', '/top/mid/other').statusCode, 404, 'nested mount 404 falls through');
}

// mount preserves query string
{
  const app = createApp();
  const api = new Router();
  api.get('/echo', (req, res) => res.json(req.query));
  app.use('/api', api);
  deepEq(JSON.parse(run(app, 'GET', '/api/echo?x=1&y=2').body), { x: '1', y: '2' }, 'query survives mount slicing');
}

// ===========================================================================
// 6. Error handling
// ===========================================================================

{
  const app = createApp();
  app.get('/boom', (req, res, next) => next(createError(400, 'bad input')));
  app.use((err, req, res, next) => {
    res.status(err.status).json({ error: err.message });
  });
  const r = run(app, 'GET', '/boom');
  eq(r.statusCode, 400, 'next(err) routes to error handler with status');
  deepEq(JSON.parse(r.body), { error: 'bad input' }, 'error handler body');
}

// thrown error is caught and routed to error handler
{
  const app = createApp();
  app.get('/throw', () => {
    throw new Error('kaboom');
  });
  let caught = null;
  app.use((err, req, res, next) => {
    caught = err.message;
    res.status(500).send('handled');
  });
  const r = run(app, 'GET', '/throw');
  eq(caught, 'kaboom', 'thrown error reaches error handler');
  eq(r.body, 'handled', 'error handler can respond after a throw');
}

// error handlers are skipped when there is no error
{
  const app = createApp();
  let errHandlerRan = false;
  app.use((err, req, res, next) => {
    errHandlerRan = true;
    next(err);
  });
  app.get('/', (req, res) => res.send('ok'));
  const r = run(app, 'GET', '/');
  eq(errHandlerRan, false, 'error handler skipped on the happy path');
  eq(r.body, 'ok', 'normal handler still runs with an error handler present');
}

// unhandled error → default 500
{
  const app = createApp();
  app.get('/', (req, res, next) => next(createError(503, 'maintenance')));
  const r = run(app, 'GET', '/');
  eq(r.statusCode, 503, 'unhandled error uses its own status');
}
{
  const app = createApp();
  app.get('/', () => {
    throw new Error('secret internals');
  });
  const r = run(app, 'GET', '/');
  eq(r.statusCode, 500, 'unhandled throw → 500');
  ok(r.body.indexOf('secret internals') === -1, '500 body does not leak the internal message');
}

// ===========================================================================
// 7. Response helpers
// ===========================================================================

{
  const app = createApp();
  app.get('/chain', (req, res) => res.status(418).set('X-Tea', 'yes').send('teapot'));
  app.get('/json', (req, res) => res.json({ a: 1 }));
  app.get('/obj', (req, res) => res.send({ auto: true }));
  app.get('/redir', (req, res) => res.redirect('/login'));
  app.get('/redir301', (req, res) => res.redirect(301, '/perm'));
  app.get('/type', (req, res) => res.type('json').send('{"x":1}'));

  let r = run(app, 'GET', '/chain');
  eq(r.statusCode, 418, 'status() is chainable');
  eq(r.getHeader('x-tea'), 'yes', 'set() is chainable');
  eq(r.body, 'teapot', 'send() ends the chain');

  r = run(app, 'GET', '/json');
  deepEq(JSON.parse(r.body), { a: 1 }, 'json() serializes');

  r = run(app, 'GET', '/obj');
  deepEq(JSON.parse(r.body), { auto: true }, 'send(object) auto-jsons');
  eq(r.getHeader('content-type'), 'application/json; charset=utf-8', 'send(object) sets json content-type');

  r = run(app, 'GET', '/redir');
  eq(r.statusCode, 302, 'redirect default status');
  eq(r.getHeader('location'), '/login', 'redirect sets Location');

  r = run(app, 'GET', '/redir301');
  eq(r.statusCode, 301, 'redirect with explicit status');

  r = run(app, 'GET', '/type');
  eq(r.getHeader('content-type'), 'application/json; charset=utf-8', 'type("json") shorthand');
}

// req.get reads headers case-insensitively
{
  const app = createApp();
  app.get('/h', (req, res) => res.send(req.get('X-Custom') || 'none'));
  eq(run(app, 'GET', '/h', { 'x-custom': 'v' }).body, 'v', 'req.get is case-insensitive');
  eq(run(app, 'GET', '/h').body, 'none', 'req.get returns undefined → fallback');
}

// ===========================================================================
// 8. Fuzz: param round-tripping
// ===========================================================================

function randToken(rnd) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_.!~*';
  const len = 1 + Math.floor(rnd() * 20);
  let s = '';
  for (let i = 0; i < len; i++) s += alphabet[Math.floor(rnd() * alphabet.length)];
  return s;
}

// small deterministic PRNG so the run is reproducible
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

{
  const rnd = mulberry32(0xC0FFEE);
  const app = createApp();
  app.get('/item/:value', (req, res) => res.json({ v: req.params.value }));
  for (let i = 0; i < 1500; i++) {
    const token = randToken(rnd);
    const url = '/item/' + encodeURIComponent(token);
    const r = run(app, 'GET', url);
    const got = JSON.parse(r.body).v;
    ok(got === token, 'param round-trip #' + i + ' — sent ' + JSON.stringify(token) + ' got ' + JSON.stringify(got));
  }
}

// ===========================================================================
// 9. Fuzz: query round-tripping
// ===========================================================================

{
  const rnd = mulberry32(0x1234);
  const app = createApp();
  app.get('/q', (req, res) => res.json(req.query));
  for (let i = 0; i < 1500; i++) {
    const nKeys = 1 + Math.floor(rnd() * 4);
    const expected = {};
    const parts = [];
    for (let k = 0; k < nKeys; k++) {
      const key = 'k' + k; // distinct keys, no array collapsing to reason about
      const val = randToken(rnd);
      expected[key] = val;
      parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(val));
    }
    const r = run(app, 'GET', '/q?' + parts.join('&'));
    ok(JSON.stringify(JSON.parse(r.body)) === JSON.stringify(expected), 'query round-trip #' + i);
  }
}

// ===========================================================================
// 10. Fuzz: many registered routes dispatch to the right one
// ===========================================================================

{
  const rnd = mulberry32(0x9E3779B9);
  const app = createApp();
  const N = 200;
  for (let i = 0; i < N; i++) {
    const id = i;
    app.get('/route' + i, (req, res) => res.send('r' + id));
  }
  // a param route that must NOT steal traffic from the static ones above
  app.get('/thing/:x', (req, res) => res.send('param:' + req.params.x));
  for (let i = 0; i < 1500; i++) {
    const pick = Math.floor(rnd() * N);
    const r = run(app, 'GET', '/route' + pick);
    ok(r.body === 'r' + pick, 'dispatch #' + i + ' hit /route' + pick + ', got ' + r.body);
  }
}

// ===========================================================================
// Summary
// ===========================================================================

console.log('\nWeb framework test suite');
console.log('------------------------');
console.log('passed: ' + passed);
console.log('failed: ' + failed);
if (failed > 0) {
  console.log('\nFirst failures:');
  for (const f of failures) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('\nAll ' + passed + ' assertions passed. ✓');
}
