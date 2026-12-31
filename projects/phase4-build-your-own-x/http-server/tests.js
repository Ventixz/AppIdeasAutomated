'use strict';
/*
 * tests.js — the oracle suite for the Perch HTTP/1.1 engine.
 *
 * HTTP/1.1 is precisely specified (RFC 7230/7231), so almost every assertion is
 * anchored to a HAND-COMPUTED expected value — an exact token split, an exact
 * decoded body, exact response bytes — never to Perch's own behaviour. The last
 * block is the strongest oracle of all: it starts the REAL TCP server and drives
 * it with Node's own conformant `http` client, asserting real end-to-end
 * requests get the right status, headers and body. If a real HTTP client is
 * happy, the server speaks real HTTP.
 *
 *   node tests.js
 */

const assert = require('assert');
const http = require('http');
const Perch = require('./perch-core');
const demo = require('./demo-app');

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }
function eq(a, b, msg) { assert.deepStrictEqual(a, b, msg + '\n  got: ' + JSON.stringify(a) + '\n  exp: ' + JSON.stringify(b)); passed++; }

const { RequestParser, Response, Router, handle, parseTarget, percentDecode, parseQuery, shouldKeepAlive, decodeChunked, HeaderMap } = Perch;

function parseOne(raw, opts) {
  const p = new RequestParser(opts);
  const items = p.feed(raw);
  return { items, parser: p };
}

// ========================================================================
// 1. percent-decoding and query parsing (hand-computed)
// ========================================================================
eq(percentDecode('a%20b', false), 'a b', 'percent decode space');
eq(percentDecode('a+b', true), 'a b', "'+' is a space in query mode");
eq(percentDecode('a+b', false), 'a+b', "'+' is literal in path mode");
eq(percentDecode('%2Fx%2Fy', false), '/x/y', 'decode %2F to slash');
eq(percentDecode('100%', false), '100%', 'lone % left verbatim');
eq(percentDecode('%zz', false), '%zz', 'invalid escape left verbatim');
eq(percentDecode('%C3%A9', false), '\u00c3\u00a9', 'bytes preserved (utf-8 é as two bytes)');

eq(parseQuery(''), {}, 'empty query → {}');
eq(parseQuery('a=1&b=2'), { a: '1', b: '2' }, 'two params');
eq(parseQuery('flag'), { flag: '' }, 'bare key → empty value');
eq(parseQuery('x=1&x=2&x=3'), { x: ['1', '2', '3'] }, 'repeated key → array');
eq(parseQuery('q=hello%20world'), { q: 'hello world' }, 'decoded value');
eq(parseQuery('a=b=c'), { a: 'b=c' }, 'only first = splits');

// ========================================================================
// 2. request-target splitting
// ========================================================================
eq(parseTarget('/a/b').path, '/a/b', 'plain path');
eq(parseTarget('/a/b?x=1').path, '/a/b', 'path without query');
eq(parseTarget('/a/b?x=1').query, { x: '1' }, 'query parsed');
eq(parseTarget('/user%20name').path, '/user name', 'path segment decoded');
eq(parseTarget('/a%2Fb/c').path, '/a/b/c', 'encoded slash decodes but after split so acts as sep here');
eq(parseTarget('/p?a=1#frag').query, { a: '1' }, 'fragment stripped');

// ========================================================================
// 3. HeaderMap — case-insensitive, order-preserving, combinable
// ========================================================================
(function () {
  const h = new HeaderMap();
  h.append('Content-Type', 'text/plain').append('X-Foo', '1').append('x-foo', '2');
  eq(h.get('content-type'), 'text/plain', 'case-insensitive get');
  eq(h.all('X-FOO'), ['1', '2'], 'all values, case-insensitive');
  eq(h.combined('x-foo'), '1, 2', 'combined joins with ", "');
  eq(h.size, 3, 'size counts each header line');
  ok(h.has('CONTENT-TYPE'), 'has is case-insensitive');
  h.set('X-Foo', '9');
  eq(h.all('x-foo'), ['9'], 'set replaces all prior');
  const ent = h.entries();
  eq(ent[0][0], 'Content-Type', 'original casing preserved in entries');
})();

// ========================================================================
// 4. parsing a simple GET (hand-computed structure)
// ========================================================================
(function () {
  const raw = 'GET /hello?name=sam HTTP/1.1\r\nHost: localhost\r\nAccept: */*\r\n\r\n';
  const { items } = parseOne(raw);
  eq(items.length, 1, 'one complete request');
  const r = items[0];
  ok(!r.error, 'no parse error');
  eq(r.method, 'GET', 'method');
  eq(r.path, '/hello', 'path');
  eq(r.query, { name: 'sam' }, 'query');
  eq(r.httpVersion, '1.1', 'version');
  eq(r.headers.get('host'), 'localhost', 'host header');
  eq(r.body, '', 'no body');
})();

// ========================================================================
// 5. Content-Length body framing
// ========================================================================
(function () {
  const body = 'name=sam&age=9';
  const raw = 'POST /echo HTTP/1.1\r\nHost: x\r\nContent-Length: ' + body.length + '\r\n\r\n' + body;
  const { items } = parseOne(raw);
  eq(items[0].body, body, 'body read by Content-Length');
  eq(items[0].body.length, 14, 'exact body length');
})();

// partial body: the request must not complete until all bytes arrive
(function () {
  const p = new RequestParser();
  let out = p.feed('POST /x HTTP/1.1\r\nContent-Length: 5\r\n\r\nab');
  eq(out.length, 0, 'incomplete body → nothing yet');
  out = p.feed('cde');
  eq(out.length, 1, 'rest of body → request completes');
  eq(out[0].body, 'abcde', 'body reassembled across chunks');
})();

// request split mid-headers
(function () {
  const p = new RequestParser();
  eq(p.feed('GET / HTTP/1.1\r\nHo').length, 0, 'headers incomplete');
  eq(p.feed('st: x\r\n\r\n').length, 1, 'completes when header terminator arrives');
})();

// ========================================================================
// 6. chunked transfer-decoding (hand-computed)
// ========================================================================
(function () {
  // "Wikipedia in\r\n\r\nchunks." is the canonical RFC example.
  const chunked = '4\r\nWiki\r\n5\r\npedia\r\nE\r\n in\r\n\r\nchunks.\r\n0\r\n\r\n';
  const res = decodeChunked(chunked, 0, 1 << 20);
  eq(res.body, 'Wikipedia in\r\n\r\nchunks.', 'chunked decodes to the canonical string');
})();
(function () {
  const raw = 'POST /e HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n' +
              '3\r\nabc\r\n3\r\ndef\r\n0\r\n\r\n';
  const { items } = parseOne(raw);
  eq(items[0].body, 'abcdef', 'chunked body reassembled by the parser');
})();
(function () {
  // chunk extensions after ';' are ignored
  const res = decodeChunked('5;foo=bar\r\nhello\r\n0\r\n\r\n', 0, 1 << 20);
  eq(res.body, 'hello', 'chunk extensions ignored');
})();
(function () {
  // incomplete chunked → null (need more)
  eq(decodeChunked('3\r\nab', 0, 1 << 20), null, 'incomplete chunk → null');
  const p = new RequestParser();
  eq(p.feed('POST /e HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nab').length, 0, 'chunk not finished');
  eq(p.feed('c\r\n0\r\n\r\n')[0].body, 'abc', 'finishing the chunk completes it');
})();

// ========================================================================
// 7. pipelining — multiple requests in one buffer
// ========================================================================
(function () {
  const raw = 'GET /a HTTP/1.1\r\nHost: x\r\n\r\n' +
              'GET /b HTTP/1.1\r\nHost: x\r\n\r\n' +
              'POST /c HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\nhi';
  const { items } = parseOne(raw);
  eq(items.length, 3, 'three pipelined requests');
  eq(items.map((r) => r.path), ['/a', '/b', '/c'], 'in order');
  eq(items[2].body, 'hi', 'third body intact');
})();

// ========================================================================
// 8. malformed input → typed errors
// ========================================================================
(function () {
  function err(raw) { const { items } = parseOne(raw); return items[0]; }
  eq(err('GET /x\r\n\r\n').status, 400, 'request line needs 3 parts');
  eq(err('get /x HTTP/1.1\r\n\r\n').status, 400, 'lowercase method rejected');
  eq(err('GET /x HTTP/2.0\r\n\r\n').status, 505, 'HTTP/2 rejected with 505');
  eq(err('GET /x HTTP/1.1\r\nBad Header\r\n\r\n').status, 400, 'header without colon');
  eq(err('GET /x HTTP/1.1\r\n Folded: y\r\n\r\n').status, 400, 'obsolete folding rejected');
  eq(err('GET /x HTTP/1.1\r\nContent-Length: abc\r\n\r\n').status, 400, 'non-numeric content-length');
  eq(err('GET /x HTTP/1.1\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\n').status, 400, 'conflicting content-length');
  // after a fatal error the parser is poisoned
  const p = new RequestParser();
  p.feed('GET /x HTTP/9.9 BOGUS\r\n\r\n');
  eq(p.feed('GET / HTTP/1.1\r\n\r\n').length, 0, 'parser poisoned after fatal error');
})();

// oversized headers → 431
(function () {
  const big = 'GET / HTTP/1.1\r\nX: ' + 'a'.repeat(100) + '\r\n\r\n';
  const { items } = parseOne(big, { maxHeaderBytes: 50 });
  eq(items[0].status, 431, 'header fields too large → 431');
})();
// oversized body → 413
(function () {
  const raw = 'POST / HTTP/1.1\r\nContent-Length: 100\r\n\r\n';
  const { items } = parseOne(raw, { maxBodyBytes: 10 });
  eq(items[0].status, 413, 'body too large → 413');
})();

// ========================================================================
// 9. keep-alive decision
// ========================================================================
(function () {
  function req(raw) { return parseOne(raw).items[0]; }
  ok(shouldKeepAlive(req('GET / HTTP/1.1\r\nHost: x\r\n\r\n')) === true, 'HTTP/1.1 keep-alive by default');
  ok(shouldKeepAlive(req('GET / HTTP/1.1\r\nConnection: close\r\n\r\n')) === false, 'HTTP/1.1 Connection: close');
  ok(shouldKeepAlive(req('GET / HTTP/1.0\r\nHost: x\r\n\r\n')) === false, 'HTTP/1.0 close by default');
  ok(shouldKeepAlive(req('GET / HTTP/1.0\r\nConnection: keep-alive\r\n\r\n')) === true, 'HTTP/1.0 opt-in keep-alive');
})();

// ========================================================================
// 10. Response serialization — exact bytes
// ========================================================================
(function () {
  const r = new Response(200);
  r.type('text/plain');
  r.send('hi');
  const bytes = r.serialize();
  eq(bytes, 'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\n\r\nhi', 'exact response bytes with auto Content-Length');
})();
(function () {
  const r = new Response(204);
  const bytes = r.serialize();
  eq(bytes, 'HTTP/1.1 204 No Content\r\n\r\n', '204 has no body and no Content-Length');
})();
(function () {
  const r = new Response(200); r.type('text/plain'); r.send('hello');
  const bytes = r.serialize({ head: true });
  eq(bytes, 'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 5\r\n\r\n', 'HEAD keeps Content-Length but drops the body');
})();
(function () {
  const r = new Response(200); r.json({ b: 2, a: 1 });
  eq(r.body, '{"a":1,"b":2}', 'json() sorts keys deterministically');
  ok(r.serialize().indexOf('Content-Type: application/json') >= 0, 'json sets content-type');
})();

// ========================================================================
// 11. Router matching, params, 404, 405
// ========================================================================
(function () {
  const rt = new Router();
  rt.get('/users/:id', () => {});
  rt.post('/users/:id', () => {});
  rt.get('/files/*rest', () => {});

  const m = rt.match('GET', '/users/42');
  eq(m.params, { id: '42' }, 'param captured');
  eq(rt.match('GET', '/nope'), null, 'no route → null (404)');
  const mm = rt.match('DELETE', '/users/42');
  eq(mm.allow, ['GET', 'POST'], 'method mismatch → Allow list (405)');
  const w = rt.match('GET', '/files/a/b/c.txt');
  eq(w.params, { rest: 'a/b/c.txt' }, 'wildcard captures the tail');
  const hd = rt.match('HEAD', '/users/42');
  ok(hd && hd.head === true, 'HEAD falls through to GET');
})();

// ========================================================================
// 12. handle() end-to-end over the demo app (no socket)
// ========================================================================
(function () {
  const rt = demo.build();
  function run(raw) { const req = parseOne(raw).items[0]; return handle(req, rt); }

  let res = run('GET /hello?name=sam HTTP/1.1\r\nHost: x\r\n\r\n');
  eq(res.status, 200, 'hello 200');
  eq(res.body, 'Hello, sam!', 'hello body uses query');

  res = run('GET /users/99 HTTP/1.1\r\nHost: x\r\n\r\n');
  eq(res.status, 200, 'user route 200');
  eq(res.body, '{"path":"/users/99","user":"99"}', 'user json (sorted keys)');

  res = run('GET /missing HTTP/1.1\r\nHost: x\r\n\r\n');
  eq(res.status, 404, '404 for unknown path');

  res = run('DELETE /hello HTTP/1.1\r\nHost: x\r\n\r\n');
  eq(res.status, 405, '405 for wrong method');
  eq(res.headers.get('allow'), 'GET', '405 carries Allow: GET');

  res = run('GET /boom HTTP/1.1\r\nHost: x\r\n\r\n');
  eq(res.status, 500, 'handler throw → 500');

  const bod = '[1,2,3,4,5]';
  res = run('POST /sum HTTP/1.1\r\nHost: x\r\nContent-Length: ' + bod.length + '\r\n\r\n' + bod);
  eq(res.status, 200, 'sum 200');
  eq(res.body, '{"count":5,"sum":15}', 'sum computed, keys sorted');
})();

// ========================================================================
// 13. THE REAL ORACLE — start the actual TCP server and drive it with Node's
//     own conformant HTTP client. If a real client is happy, we speak real HTTP.
// ========================================================================
function request(port, options, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(Object.assign({ host: '127.0.0.1', port }, options), (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

(async function realRoundTrip() {
  const { createServer } = require('./server');
  const rt = demo.build();
  const srv = createServer(rt);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  try {
    let r = await request(port, { method: 'GET', path: '/hello?name=world' });
    eq(r.status, 200, '[real] GET /hello status');
    eq(r.body, 'Hello, world!', '[real] GET /hello body');
    ok(/^Perch/.test(r.headers.server), '[real] Server header present');
    ok(typeof r.headers.date === 'string', '[real] Date header present');
    ok(r.headers['content-length'] === String('Hello, world!'.length), '[real] Content-Length correct');

    r = await request(port, { method: 'GET', path: '/users/7' });
    eq(JSON.parse(r.body), { path: '/users/7', user: '7' }, '[real] param route JSON');

    r = await request(port, { method: 'POST', path: '/sum', headers: { 'Content-Type': 'application/json' } }, '[10,20,30]');
    eq(r.status, 200, '[real] POST /sum status');
    eq(JSON.parse(r.body), { count: 3, sum: 60 }, '[real] POST body parsed and summed');

    r = await request(port, { method: 'GET', path: '/missing' });
    eq(r.status, 404, '[real] 404');

    r = await request(port, { method: 'DELETE', path: '/hello' });
    eq(r.status, 405, '[real] 405');
    eq(r.headers.allow, 'GET', '[real] Allow header on 405');

    r = await request(port, { method: 'HEAD', path: '/hello?name=x' });
    eq(r.status, 200, '[real] HEAD status');
    eq(r.body, '', '[real] HEAD has no body');
    ok(r.headers['content-length'] === String('Hello, x!'.length), '[real] HEAD keeps Content-Length');

    // Node's client reuses the socket on keep-alive — prove two requests work on
    // one connection via an explicit Agent.
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const a1 = await request(port, { method: 'GET', path: '/echo?a=1', agent });
    const a2 = await request(port, { method: 'GET', path: '/echo?a=2', agent });
    eq(JSON.parse(a1.body).query, { a: '1' }, '[real] keep-alive request 1');
    eq(JSON.parse(a2.body).query, { a: '2' }, '[real] keep-alive request 2 on same socket');
    agent.destroy();

    // chunked request body: Node sends chunked when no Content-Length is set.
    r = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/echo' }, (res) => {
        let d = ''; res.setEncoding('utf8'); res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, body: d }));
      });
      req.on('error', reject);
      req.write('chunk-one '); req.write('chunk-two'); req.end(); // no Content-Length → chunked
    });
    eq(JSON.parse(r.body).body, 'chunk-one chunk-two', '[real] chunked request body reassembled');
  } finally {
    srv.close();
  }

  console.log('\nAll ' + passed + ' assertions passed. ✅');
})().catch((e) => { console.error('\n✗ FAILED:', e && e.message); process.exit(1); });
