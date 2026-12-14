/*
 * e2e.js — end-to-end checks with a real browser (Playwright).
 *
 * Two independent checks:
 *   1. BROWSER DEMO — load index.html, confirm the in-browser engine renders
 *      channels, that a posted message appears in the live feed (driven by a
 *      real GraphQL subscription), that the subscription-stream panel fills,
 *      and that the query console runs a query.
 *   2. NETWORKED PATH — start the from-scratch WebSocket server and connect to
 *      it from the browser using the native `WebSocket` object, performing the
 *      graphql-transport-ws handshake, a subscription and a mutation, and
 *      asserting the realtime push is delivered to the browser over TCP.
 *
 *   node e2e.js
 *
 * Needs Playwright's chromium. In this environment the pre-installed browser is
 * found automatically; elsewhere `npx playwright install chromium` provides it.
 */
'use strict';

const path = require('path');
const { createServer } = require('./ws-server.js');
const GQL = require('./graphql-core.js');

let chromium;
try { ({ chromium } = require('playwright')); }
catch (e) {
  console.error('Playwright not available — skipping browser e2e.');
  console.error('Install with: npm i -D playwright && npx playwright install chromium');
  process.exit(0);
}

const fileUrl = (p) => 'file://' + path.resolve(__dirname, p);
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ✓ ' + msg); } else { failed++; console.error('  ✗ ' + msg); } };

async function run() {
  const launchOpts = { args: ['--no-sandbox'] };
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) launchOpts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  let browser;
  try { browser = await chromium.launch(launchOpts); }
  catch (e) {
    try { browser = await chromium.launch({ ...launchOpts, executablePath: '/opt/pw-browsers/chromium' }); }
    catch (e2) { console.error('Could not launch chromium:', e.message); process.exit(0); }
  }

  const page = await browser.newPage();
  page.on('pageerror', (err) => { failed++; console.error('  ✗ page error:', err.message); });

  /* ---- 1. Browser demo ---- */
  console.log('\nBrowser demo (in-browser engine + subscription):');
  await page.goto(fileUrl('index.html'));
  await page.waitForSelector('#channel-list li');

  const channelCount = await page.$$eval('#channel-list li', (els) => els.length);
  ok(channelCount === 2, 'renders the two seeded channels');

  // Seeded messages render.
  await page.waitForSelector('.messages .msg');
  const seeded = await page.$$eval('.messages .msg', (els) => els.length);
  ok(seeded >= 2, 'feed shows seeded messages');

  // Post a message via the compose form → it should appear in the feed.
  await page.fill('#author', 'tester');
  await page.fill('#text', 'hello from playwright');
  await page.click('#compose button[type=submit]');
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.msg-text')].some((n) => n.textContent === 'hello from playwright'));
  ok(true, 'posted message appears in the live feed (subscription-driven)');

  // The subscription-stream panel should have an event for it.
  const streamHasEvent = await page.$$eval('#stream .evt', (els) => els.length > 0);
  ok(streamHasEvent, 'subscription stream panel received the payload');

  // Create a channel.
  await page.fill('#channel-name', 'playwright');
  await page.click('#new-channel button[type=submit]');
  await page.waitForFunction(() => document.querySelectorAll('#channel-list li').length === 3);
  ok(true, 'createChannel mutation adds a channel');

  // Query console.
  await page.click('.tab[data-tab="console"]');
  await page.fill('#query-input', '{ messageCount channels { name } }');
  await page.click('#run-query');
  await page.waitForFunction(() => /messageCount/.test(document.querySelector('#query-output').textContent));
  const consoleOut = await page.textContent('#query-output');
  ok(/"messageCount"/.test(consoleOut), 'query console runs a query and shows the result');

  /* ---- 2. Networked path: real server, browser-native WebSocket ---- */
  console.log('\nNetworked path (real WS server ← browser WebSocket over TCP):');
  const app = GQL.createChatApp();
  app.addChannel('general'); // id 1
  const server = createServer({ app });
  await new Promise((res) => server.listen(0, res));
  const wsUrl = `ws://localhost:${server.port}/graphql`;

  // Run the whole graphql-transport-ws protocol from inside the browser.
  const result = await page.evaluate(async (url) => {
    const log = [];
    const ws = new WebSocket(url, 'graphql-transport-ws');
    const pushes = [];
    let acked = false;

    const done = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('timed out')), 8000);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init' }));
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        log.push(msg.type);
        if (msg.type === 'connection_ack') {
          acked = true;
          // Subscribe to channel 1.
          ws.send(JSON.stringify({ type: 'subscribe', id: 'sub1',
            payload: { query: 'subscription { messageAdded(channelId: "1") { id author text } }' } }));
          // Then fire a mutation shortly after, on the same socket.
          setTimeout(() => ws.send(JSON.stringify({ type: 'subscribe', id: 'm1',
            payload: { query: 'mutation { postMessage(channelId: "1", author: "browser", text: "live over ws") { id } }' } })), 120);
        }
        if (msg.type === 'next' && msg.id === 'sub1') {
          pushes.push(msg.payload);
          clearTimeout(timeout);
          resolve();
        }
      };
      ws.onerror = () => reject(new Error('socket error'));
    });

    await done;
    ws.close();
    return { acked, pushes, log };
  }, wsUrl);

  ok(result.acked, 'browser completed the connection_init/ack handshake');
  ok(result.pushes.length === 1, 'browser received exactly one realtime push');
  ok(result.pushes[0] && result.pushes[0].data && result.pushes[0].data.messageAdded.text === 'live over ws',
    'realtime push payload is correct over the real socket');

  await new Promise((res) => server.close(res));
  await browser.close();

  /* ---- summary ---- */
  console.log('\n' + '─'.repeat(50));
  console.log(`  ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
  console.log('  e2e OK.');
}

run().catch((e) => { console.error('e2e crashed:', e); process.exit(1); });
