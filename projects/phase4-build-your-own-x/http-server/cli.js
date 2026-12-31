#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless front-end for the Perch HTTP/1.1 engine.
 *
 *   node cli.js --demo                 walk a raw request through the engine
 *   node cli.js --parse '<raw bytes>'  parse one raw request, print the structure
 *   node cli.js --serve [port]         start the REAL TCP server (demo app)
 *   node cli.js --selftest [port]      start the server, hit it with Node's http
 *                                      client, print the live round-trip
 */

const Perch = require('./perch-core');
const demo = require('./demo-app');

const args = process.argv.slice(2);
const cmd = args[0];

function sep(t) { console.log('\n\x1b[1m' + t + '\x1b[0m'); }

function showRequest(raw) {
  const p = new Perch.RequestParser();
  const items = p.feed(raw);
  if (!items.length) { console.log('(incomplete — need more bytes)'); return; }
  const r = items[0];
  if (r.error) { console.log('PARSE ERROR → ' + r.status + ' ' + r.reason + ' (' + r.message + ')'); return; }
  console.log('  method      ' + r.method);
  console.log('  path        ' + r.path);
  console.log('  version     HTTP/' + r.httpVersion);
  console.log('  query       ' + JSON.stringify(r.query));
  console.log('  headers');
  for (const [n, v] of r.headers.entries()) console.log('                ' + n + ': ' + v);
  console.log('  body        ' + JSON.stringify(r.body));
  console.log('  keep-alive  ' + Perch.shouldKeepAlive(r));
}

function demoWalk() {
  sep('Perch — a from-scratch HTTP/1.1 server');
  console.log('A raw request is just bytes. Watch the engine turn these bytes into a');
  console.log('structured request, route it, and serialize a response — all by hand.\n');

  const raw = 'GET /users/42?tab=posts HTTP/1.1\r\nHost: example.com\r\nAccept: text/html\r\nConnection: keep-alive\r\n\r\n';
  sep('1. The raw request bytes');
  console.log(JSON.stringify(raw));

  sep('2. Parsed by the incremental RequestParser');
  showRequest(raw);

  sep('3. Routed through the demo app and answered');
  const rt = demo.build();
  const req = new Perch.RequestParser().feed(raw)[0];
  const res = Perch.handle(req, rt);
  res.keepAlive = Perch.shouldKeepAlive(req);
  console.log(res.serialize().replace(/\r\n/g, '\\r\\n\n'));

  sep('4. chunked transfer-decoding');
  const chunked = '4\r\nWiki\r\n5\r\npedia\r\nE\r\n in\r\n\r\nchunks.\r\n0\r\n\r\n';
  console.log('  raw:     ' + JSON.stringify(chunked));
  console.log('  decoded: ' + JSON.stringify(Perch.decodeChunked(chunked, 0, 1 << 20).body));

  sep('5. pipelining — three requests in one buffer');
  const pipe = 'GET /a HTTP/1.1\r\nHost:x\r\n\r\nGET /b HTTP/1.1\r\nHost:x\r\n\r\nGET /c HTTP/1.1\r\nHost:x\r\n\r\n';
  const items = new Perch.RequestParser().feed(pipe);
  console.log('  parsed ' + items.length + ' requests → ' + items.map((r) => r.path).join(', '));

  console.log('\nTry:  node cli.js --serve 8080      (then: curl localhost:8080/hello?name=you)');
  console.log('      node cli.js --selftest          (drives the real server with Node\'s http client)');
}

function serve(port) {
  const { createServer } = require('./server');
  const srv = createServer(demo.build());
  srv.listen(port, () => {
    const p = srv.address().port;
    console.log('Perch listening on http://127.0.0.1:' + p);
    console.log('Routes: GET / · GET /hello?name= · GET|POST /echo · GET /users/:id · GET /files/*rest · POST /sum · GET /boom (500)');
    console.log('Ctrl-C to stop.');
  });
}

function selftest(port) {
  const http = require('http');
  const { createServer } = require('./server');
  const srv = createServer(demo.build());
  srv.listen(port || 0, '127.0.0.1', () => {
    const p = srv.address().port;
    console.log('Started the real Perch server on 127.0.0.1:' + p + ' — driving it with Node\'s http client:\n');
    const calls = [
      { method: 'GET', path: '/hello?name=you' },
      { method: 'GET', path: '/users/42' },
      { method: 'POST', path: '/sum', body: '[2,3,4]' },
      { method: 'GET', path: '/missing' },
      { method: 'DELETE', path: '/hello' },
    ];
    (async () => {
      for (const c of calls) {
        const r = await new Promise((resolve, reject) => {
          const req = http.request({ host: '127.0.0.1', port: p, method: c.method, path: c.path }, (res) => {
            let d = ''; res.setEncoding('utf8'); res.on('data', (x) => (d += x)); res.on('end', () => resolve({ s: res.statusCode, allow: res.headers.allow, d }));
          });
          req.on('error', reject);
          if (c.body) req.write(c.body);
          req.end();
        });
        console.log('  ' + (c.method + ' ' + c.path).padEnd(28) + '→ ' + r.s + '  ' + (r.allow ? '(Allow: ' + r.allow + ') ' : '') + JSON.stringify(r.d));
      }
      srv.close();
    })();
  });
}

if (cmd === '--demo' || !cmd) demoWalk();
else if (cmd === '--parse') { sep('Parsing'); showRequest(args.slice(1).join(' ')); }
else if (cmd === '--serve') serve(parseInt(args[1], 10) || 0);
else if (cmd === '--selftest') selftest(parseInt(args[1], 10) || 0);
else { console.log('unknown command: ' + cmd + '\nsee the header of cli.js for usage'); process.exit(1); }
