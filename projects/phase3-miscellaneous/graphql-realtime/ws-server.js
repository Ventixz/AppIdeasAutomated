/*
 * ws-server.js — a realtime GraphQL-over-WebSocket server, Node only.
 *
 * This is the "serverless-style" realtime API from the source list, but running
 * locally with NO AWS and NO libraries. It layers Node's built-in `http`/`net`
 * on top of the from-scratch protocol in ws-protocol.js, and speaks a small
 * subset of the `graphql-ws` message protocol over the socket:
 *
 *   client → connection_init            server → connection_ack
 *   client → subscribe  {id, payload}   server → next {id, payload} (repeated)
 *                                        server → complete {id}
 *   client → complete   {id}            (client cancels a subscription)
 *   either → ping / pong
 *
 * Queries and mutations are answered with a single `next` + `complete`, exactly
 * as graphql-ws does for non-subscription operations. The GraphQL execution all
 * comes from graphql-core.js; the realtime fan-out from its PubSub.
 *
 * A matching from-scratch client (connectClient) is exported too, so the CLI
 * and the e2e test can drive the server headlessly without any dependency.
 */
'use strict';

const http = require('http');
const WS = require('./ws-protocol.js');
const GQL = require('./graphql-core.js');

const SUBPROTOCOL = 'graphql-transport-ws';

/**
 * Start a realtime GraphQL WS server.
 *   createServer({ app }) -> { httpServer, listen(port,cb), close(cb), port }
 * `app` is a createChatApp() result (schema + pubsub); one is made if omitted.
 */
function createServer(opts = {}) {
  const app = opts.app || GQL.createChatApp();
  const httpServer = http.createServer((req, res) => {
    // A tiny health endpoint so the plain-HTTP path is useful too.
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, protocol: SUBPROTOCOL, messages: app.store.messages.length }));
      return;
    }
    res.writeHead(426, { 'Content-Type': 'text/plain' });
    res.end('Upgrade Required: connect with a WebSocket to this endpoint.');
  });

  // Handle the WebSocket upgrade handshake ourselves.
  httpServer.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const offered = (req.headers['sec-websocket-protocol'] || '')
      .split(',').map((s) => s.trim()).filter(Boolean);
    const chosen = offered.includes(SUBPROTOCOL) ? SUBPROTOCOL : null;
    socket.write(WS.buildHandshakeResponse(key, chosen));
    handleConnection(socket, app);
  });

  return {
    httpServer,
    app,
    get port() { const a = httpServer.address(); return a && a.port; },
    listen(port, cb) { httpServer.listen(port, cb); return this; },
    close(cb) { httpServer.close(cb); },
  };
}

// Manage a single upgraded socket: parse frames, run the subprotocol.
function handleConnection(socket, app) {
  const subscriptions = new Map(); // id -> { iterator, running }
  let acknowledged = false;
  let closed = false;

  const sendText = (obj) => {
    if (closed || socket.destroyed) return;
    const frame = WS.encodeTextFrame(JSON.stringify(obj)); // server frames unmasked
    socket.write(Buffer.from(frame));
  };

  const closeSocket = (code, reason) => {
    if (closed) return;
    closed = true;
    for (const sub of subscriptions.values()) { if (sub.iterator.return) sub.iterator.return(); }
    subscriptions.clear();
    try { socket.write(Buffer.from(WS.encodeCloseFrame(code || 1000, reason || ''))); } catch (e) { /* ignore */ }
    socket.end();
  };

  const decoder = new WS.FrameDecoder((frame) => {
    if (frame.opcode === WS.OPCODES.close) { closeSocket(1000, ''); return; }
    if (frame.opcode === WS.OPCODES.ping) {
      socket.write(Buffer.from(WS.encodeFrame(frame.payload, { opcode: WS.OPCODES.pong })));
      return;
    }
    if (frame.opcode === WS.OPCODES.pong) return;
    if (frame.text == null) return;

    let msg;
    try { msg = JSON.parse(frame.text); } catch (e) { closeSocket(4400, 'Invalid JSON'); return; }
    handleMessage(msg);
  });

  function handleMessage(msg) {
    switch (msg.type) {
      case 'connection_init':
        if (acknowledged) { closeSocket(4429, 'Too many initialisation requests'); return; }
        acknowledged = true;
        sendText({ type: 'connection_ack' });
        return;
      case 'ping':
        sendText({ type: 'pong', payload: msg.payload });
        return;
      case 'pong':
        return;
      case 'subscribe': {
        if (!acknowledged) { closeSocket(4401, 'Unauthorized'); return; }
        if (!msg.id) { closeSocket(4400, 'subscribe requires an id'); return; }
        if (subscriptions.has(msg.id)) { closeSocket(4409, `Subscriber for ${msg.id} already exists`); return; }
        startOperation(msg.id, msg.payload || {});
        return;
      }
      case 'complete': {
        const sub = subscriptions.get(msg.id);
        if (sub) { sub.running = false; if (sub.iterator.return) sub.iterator.return(); subscriptions.delete(msg.id); }
        return;
      }
      default:
        closeSocket(4400, `Unknown message type: ${msg.type}`);
    }
  }

  async function startOperation(id, payload) {
    const { query, variables, operationName } = payload;
    let doc;
    try {
      doc = GQL.parse(query || '');
    } catch (e) {
      sendText({ type: 'error', id, payload: [{ message: e.message }] });
      return;
    }
    const op = doc.definitions.find((d) => d.kind === 'Operation');
    const isSubscription = op && op.operation === 'subscription';

    if (!isSubscription) {
      // Query or mutation: one `next`, then `complete`.
      const result = await GQL.execute({ schema: app.schema, document: doc, variableValues: variables || {}, operationName });
      sendText({ type: 'next', id, payload: result });
      sendText({ type: 'complete', id });
      return;
    }

    // Subscription: stream `next` per event until cancelled or the source ends.
    const iteratorOrErr = await GQL.subscribe({ schema: app.schema, document: doc, variableValues: variables || {}, operationName });
    if (iteratorOrErr.errors) {
      sendText({ type: 'error', id, payload: iteratorOrErr.errors });
      return;
    }
    const iterator = iteratorOrErr;
    const entry = { iterator, running: true };
    subscriptions.set(id, entry);

    (async () => {
      try {
        while (entry.running) {
          const { value, done } = await iterator.next();
          if (done || !entry.running) break;
          sendText({ type: 'next', id, payload: value });
        }
      } catch (e) {
        sendText({ type: 'error', id, payload: [{ message: e.message }] });
      } finally {
        if (subscriptions.get(id) === entry) {
          sendText({ type: 'complete', id });
          subscriptions.delete(id);
        }
      }
    })();
  }

  socket.on('data', (chunk) => decoder.push(chunk));
  socket.on('close', () => closeSocket());
  socket.on('error', () => closeSocket());
}

/* ===================================================================== *
 * A from-scratch WebSocket client, so CLI/e2e need no dependency.       *
 * ===================================================================== */

/**
 * connectClient(url) resolves to a client once the graphql-ws handshake and
 * connection_ack complete. Client:
 *   .request({ query, variables }) -> Promise<result>     (query/mutation)
 *   .subscribe({ query, variables }, onNext) -> () => void (unsubscribe fn)
 *   .close()
 */
function connectClient(url, options = {}) {
  const net = require('net');
  const crypto = require('crypto');
  const u = new URL(url);
  const port = Number(u.port) || 80;
  const host = u.hostname;

  return new Promise((resolve, reject) => {
    const socket = net.connect(port, host, () => {
      const key = crypto.randomBytes(16).toString('base64');
      const reqLines = [
        `GET ${u.pathname || '/'} HTTP/1.1`,
        `Host: ${host}:${port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        `Sec-WebSocket-Protocol: ${SUBPROTOCOL}`,
        '', '',
      ];
      socket.write(reqLines.join('\r\n'));
    });

    let handshakeDone = false;
    let ackResolve = null;
    const ackPromise = new Promise((res) => { ackResolve = res; });
    const pending = new Map();      // id -> { resolve, result }
    const subscribers = new Map();  // id -> onNext
    let nextId = 1;
    let headerBuf = Buffer.alloc(0);

    const sendMasked = (obj) => {
      const frame = WS.encodeTextFrame(JSON.stringify(obj), { mask: true });
      socket.write(Buffer.from(frame));
    };

    const decoder = new WS.FrameDecoder((frame) => {
      if (frame.opcode === WS.OPCODES.close) { socket.end(); return; }
      if (frame.opcode === WS.OPCODES.ping) {
        socket.write(Buffer.from(WS.encodeFrame(frame.payload, { opcode: WS.OPCODES.pong, mask: true })));
        return;
      }
      if (frame.text == null) return;
      let msg; try { msg = JSON.parse(frame.text); } catch (e) { return; }
      routeMessage(msg);
    });

    function routeMessage(msg) {
      if (msg.type === 'connection_ack') { ackResolve(); return; }
      if (msg.type === 'next') {
        if (subscribers.has(msg.id)) { subscribers.get(msg.id)(msg.payload); return; }
        const p = pending.get(msg.id);
        if (p) p.result = msg.payload; // buffer until complete
        return;
      }
      if (msg.type === 'complete') {
        const p = pending.get(msg.id);
        if (p) { pending.delete(msg.id); p.resolve(p.result); }
        subscribers.delete(msg.id);
        return;
      }
      if (msg.type === 'error') {
        const p = pending.get(msg.id);
        if (p) { pending.delete(msg.id); p.resolve({ errors: msg.payload }); }
        const onNext = subscribers.get(msg.id);
        if (onNext) onNext({ errors: msg.payload });
        return;
      }
    }

    socket.on('data', (chunk) => {
      if (!handshakeDone) {
        headerBuf = Buffer.concat([headerBuf, chunk]);
        const idx = headerBuf.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const header = headerBuf.slice(0, idx).toString('utf8');
        if (!/101 Switching Protocols/i.test(header)) { reject(new Error('Handshake failed: ' + header.split('\r\n')[0])); socket.destroy(); return; }
        handshakeDone = true;
        const rest = headerBuf.slice(idx + 4);
        sendMasked({ type: 'connection_init' });
        if (rest.length) decoder.push(rest);
        return;
      }
      decoder.push(chunk);
    });

    socket.on('error', (e) => reject(e));

    const api = {
      request({ query, variables, operationName }) {
        const id = String(nextId++);
        return new Promise((resolve) => {
          pending.set(id, { resolve, result: null });
          sendMasked({ type: 'subscribe', id, payload: { query, variables, operationName } });
        });
      },
      subscribe({ query, variables, operationName }, onNext) {
        const id = String(nextId++);
        subscribers.set(id, onNext);
        sendMasked({ type: 'subscribe', id, payload: { query, variables, operationName } });
        return () => { sendMasked({ type: 'complete', id }); subscribers.delete(id); };
      },
      close() { try { socket.write(Buffer.from(WS.encodeCloseFrame(1000, '', { mask: true }))); } catch (e) {} socket.end(); },
      socket,
    };

    ackPromise.then(() => resolve(api));
    const timeout = options.timeout || 5000;
    const t = setTimeout(() => reject(new Error('connectClient timed out')), timeout);
    if (t.unref) t.unref();
    ackPromise.then(() => clearTimeout(t));
  });
}

module.exports = { createServer, connectClient, SUBPROTOCOL };

// Allow `node ws-server.js [port]` to just run a server.
if (require.main === module) {
  const port = Number(process.argv[2]) || 4000;
  const app = GQL.createChatApp();
  app.addChannel('general');
  app.addChannel('random');
  const server = createServer({ app });
  server.listen(port, () => {
    console.log(`Realtime GraphQL WS server on ws://localhost:${port}`);
    console.log(`Subprotocol: ${SUBPROTOCOL}  •  health: http://localhost:${port}/health`);
    console.log('Seeded channels: general (id 1), random (id 2). Ctrl-C to stop.');
  });
}
