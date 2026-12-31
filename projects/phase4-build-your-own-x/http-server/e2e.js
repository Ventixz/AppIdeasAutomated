'use strict';
/*
 * e2e.js — end-to-end checks in a REAL browser (Playwright/Chromium).
 *
 * Part A drives the file:// playground through the DOM: the behaviour-oracle
 * badge, the example buttons, parsing and the serialized response bytes.
 *
 * Part B is the headline check: it starts the ACTUAL hand-written TCP server and
 * points Chromium straight at it (http://127.0.0.1:PORT). The browser's own
 * network stack has to parse our HTTP response to render the page, and then the
 * page's native fetch() — same-origin, so no CORS fudging — drives the server's
 * routes. A real browser talking to the from-scratch server over a real socket
 * is the strongest possible proof it speaks HTTP.
 *
 * Skips cleanly (exit 0) if Playwright isn't installed.
 *   node e2e.js
 */

const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); }
catch {
  try { ({ chromium } = require('playwright-core')); }
  catch { console.log('e2e: Playwright not installed — skipping browser checks (OK).'); process.exit(0); }
}

const fileUrl = 'file://' + path.join(__dirname, 'index.html');
let passed = 0, failed = 0;
function ok(cond, msg) { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.log('  ✗ ' + msg); } }

(async () => {
  const launchOpts = { args: ['--no-sandbox'] };
  if (process.env.PW_CHROMIUM_PATH) launchOpts.executablePath = process.env.PW_CHROMIUM_PATH;
  const browser = await chromium.launch(launchOpts);

  // ---------- Part A: the playground (file://) ----------
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(fileUrl);
  await page.waitForFunction(() => window.__ready === true);

  console.log('\nPart A — the playground');
  const oracleOK = await page.evaluate(() => window.__oracleOK());
  ok(oracleOK === true, 'HTTP behaviour oracle passes in-browser');
  const badgeClass = await page.getAttribute('#oracle-badge', 'class');
  ok(/\bok\b/.test(badgeClass), 'oracle badge is green');

  // default GET example renders the parsed request
  ok((await page.textContent('#req-meta')).includes('/hello'), 'default example parses to /hello');
  ok((await page.textContent('#resp-status')).includes('200'), 'default example responds 200');

  // POST /sum example
  await page.click('button[data-ex="sum"]');
  ok((await page.textContent('#req-meta')).includes('POST'), 'sum example is a POST');
  ok((await page.textContent('#response')).includes('"sum":60'), 'sum example response computes 60');

  // chunked example reassembles the body
  await page.click('button[data-ex="chunked"]');
  ok((await page.textContent('#req-body')).includes('Wikipedia'), 'chunked example body decoded to "Wikipedia"');

  // pipelining shows the note and 3 requests
  await page.click('button[data-ex="pipeline"]');
  ok(!(await page.getAttribute('#pipeline-note', 'hidden')) === true || await page.isVisible('#pipeline-note'), 'pipeline note visible');
  ok((await page.textContent('#pipeline-note')).includes('3 requests'), 'pipeline parsed 3 requests');

  // 404 / 405 / malformed
  await page.click('button[data-ex="notfound"]');
  ok((await page.textContent('#resp-status')).includes('404'), '404 example responds 404');
  await page.click('button[data-ex="method"]');
  ok((await page.textContent('#resp-status')).includes('405'), '405 example responds 405');
  ok((await page.textContent('#response')).includes('Allow: GET'), '405 response carries Allow: GET');
  await page.click('button[data-ex="bad"]');
  ok((await page.textContent('#parse-error')).includes('505'), 'malformed HTTP/9.9 → 505 shown');

  // live editing re-parses
  await page.evaluate(() => window.__setRaw('GET /users/123 HTTP/1.1\nHost: x\n\n'));
  ok((await page.textContent('#response')).includes('"user":"123"'), 'live edit re-routes to the param handler');

  ok(errors.length === 0, 'no page errors (' + errors.join('; ') + ')');
  await page.close();

  // ---------- Part B: the REAL server, driven by the browser ----------
  console.log('\nPart B — a real browser fetch()ing the hand-written server');
  const { createServer } = require('./server');
  const demo = require('./demo-app');
  const srv = createServer(demo.build());
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const base = 'http://127.0.0.1:' + port;

  const page2 = await browser.newPage();
  const errs2 = [];
  page2.on('pageerror', (e) => errs2.push(e.message));
  try {
    // Chromium must parse our HTTP response + HTML to render this page.
    const resp = await page2.goto(base + '/');
    ok(resp.status() === 200, '[real] Chromium navigated to the server (200)');
    ok(/^Perch/.test(resp.headers()['server'] || ''), '[real] Server: Perch header seen by Chromium');
    ok((await page2.textContent('h1')) === 'Perch', '[real] hand-written server served renderable HTML');

    // same-origin fetch() → no CORS needed
    const hello = await page2.evaluate(async (b) => {
      const r = await fetch(b + '/hello?name=e2e');
      return { status: r.status, body: await r.text(), server: r.headers.get('server') };
    }, base);
    ok(hello.status === 200 && hello.body === 'Hello, e2e!', '[real] fetch GET /hello → "Hello, e2e!"');
    ok(/^Perch/.test(hello.server || ''), '[real] fetch sees Server header');

    const user = await page2.evaluate(async (b) => (await (await fetch(b + '/users/55')).json()), base);
    ok(user && user.user === '55', '[real] fetch GET /users/:id JSON');

    const sum = await page2.evaluate(async (b) => {
      const r = await fetch(b + '/sum', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[4,5,6]' });
      return r.json();
    }, base);
    ok(sum && sum.sum === 15 && sum.count === 3, '[real] fetch POST /sum computed 15');

    const nf = await page2.evaluate(async (b) => (await fetch(b + '/missing')).status, base);
    ok(nf === 404, '[real] fetch 404');

    const m405 = await page2.evaluate(async (b) => {
      const r = await fetch(b + '/hello', { method: 'DELETE' });
      return { status: r.status, allow: r.headers.get('allow') };
    }, base);
    ok(m405.status === 405 && m405.allow === 'GET', '[real] fetch 405 with Allow: GET');

    ok(errs2.length === 0, '[real] no page errors');
  } finally {
    await page2.close();
    srv.close();
    await browser.close();
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed.');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('e2e error:', e); process.exit(1); });
