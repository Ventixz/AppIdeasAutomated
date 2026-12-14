/*
 * tests.js — headless unit + integration suite for the realtime GraphQL API.
 *
 * No dependencies, no network: this exercises the GraphQL engine (lex, parse,
 * execute, subscribe), the PubSub bus, and the WebSocket wire protocol
 * (SHA-1 / handshake / frame codec) entirely in-process. The one networked
 * path (a real server + a real client over TCP) is also driven here because it
 * needs only Node's built-ins.
 *
 *   node tests.js
 */
'use strict';

const assert = require('assert');
const GQL = require('./graphql-core.js');
const WS = require('./ws-protocol.js');
const { createServer, connectClient } = require('./ws-server.js');

let passed = 0;
let failed = 0;
const failures = [];

function ok(cond, msg) {
  if (cond) { passed++; } else { failed++; failures.push(msg); console.error('  ✗ ' + msg); }
}
function eq(a, b, msg) {
  try { assert.deepStrictEqual(a, b); passed++; }
  catch (e) { failed++; failures.push(msg); console.error(`  ✗ ${msg}\n      expected ${JSON.stringify(b)}\n      got      ${JSON.stringify(a)}`); }
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  ok(threw, msg);
}
const section = (name) => console.log('\n' + name);

/* ===================================================================== */
async function run() {

  /* ---- LEXER --------------------------------------------------------- */
  section('Lexer');
  {
    const t = GQL.lex('{ a }');
    eq(t.map((x) => x.kind), ['punct', 'name', 'punct', 'eof'], 'lex: simple selection tokens');
    eq(t[0].value, '{', 'lex: first punct is brace');

    const toks = GQL.lex('query Q($n: Int = 5) { f(x: "hi", y: 3.5, z: true) }');
    const kinds = toks.map((x) => x.kind);
    ok(kinds.includes('string'), 'lex: produces a string token');
    ok(kinds.includes('float'), 'lex: produces a float token');
    ok(kinds.includes('int'), 'lex: produces an int token');

    eq(GQL.lex('"a\\nb"')[0].value, 'a\nb', 'lex: decodes \\n escape');
    eq(GQL.lex('"\\u0041"')[0].value, 'A', 'lex: decodes unicode escape');
    eq(GQL.lex('-42')[0].value, '-42', 'lex: negative int');
    eq(GQL.lex('1e3')[0].kind, 'float', 'lex: exponent is float');

    // Comments and commas are insignificant.
    eq(GQL.lex('{ a, b # comment\n c }').filter((x) => x.kind === 'name').map((x) => x.value),
      ['a', 'b', 'c'], 'lex: skips commas and comments');

    throws(() => GQL.lex('"unterminated'), 'lex: unterminated string throws');
    throws(() => GQL.lex('%'), 'lex: unexpected char throws');
    throws(() => GQL.lex(42), 'lex: non-string throws');

    // Line/col tracking.
    const nl = GQL.lex('{\n  field\n}');
    const field = nl.find((x) => x.value === 'field');
    eq(field.line, 2, 'lex: tracks line numbers');
  }

  /* ---- PARSER -------------------------------------------------------- */
  section('Parser');
  {
    const doc = GQL.parse('{ hello }');
    eq(doc.kind, 'Document', 'parse: returns a Document');
    eq(doc.definitions[0].operation, 'query', 'parse: shorthand is a query');
    eq(doc.definitions[0].selectionSet[0].name, 'hello', 'parse: field name');

    const named = GQL.parse('query Greet { hello }');
    eq(named.definitions[0].name, 'Greet', 'parse: named operation');

    const mut = GQL.parse('mutation { createChannel(name: "x") { id } }');
    eq(mut.definitions[0].operation, 'mutation', 'parse: mutation keyword');
    const f = mut.definitions[0].selectionSet[0];
    eq(f.name, 'createChannel', 'parse: mutation field');
    eq(f.arguments[0].name, 'name', 'parse: argument name');
    eq(f.arguments[0].value.value, 'x', 'parse: string argument value');
    eq(f.selectionSet[0].name, 'id', 'parse: nested selection');

    // Aliases.
    const al = GQL.parse('{ a: hello b: messageCount }');
    eq(al.definitions[0].selectionSet[0].alias, 'a', 'parse: alias captured');
    eq(al.definitions[0].selectionSet[0].name, 'hello', 'parse: aliased field name');

    // Variable definitions + defaults + types.
    const v = GQL.parse('query Q($id: ID!, $n: Int = 3) { channel(id: $id) { name } }');
    const vd = v.definitions[0].variableDefs;
    eq(vd[0].name, 'id', 'parse: variable def name');
    eq(vd[0].type.kind, 'NonNullType', 'parse: NonNull type');
    eq(vd[0].type.of.name, 'ID', 'parse: named inner type');
    eq(vd[1].defaultValue.value, 3, 'parse: default value');

    // List + object + enum + boolean + null values.
    const vals = GQL.parse('{ f(list: [1, 2], obj: { a: true, b: null }, e: ASC) }');
    const args = vals.definitions[0].selectionSet[0].arguments;
    eq(args[0].value.kind, 'ListValue', 'parse: list value');
    eq(args[1].value.kind, 'ObjectValue', 'parse: object value');
    eq(args[1].value.fields.a.value, true, 'parse: boolean in object');
    eq(args[1].value.fields.b.kind, 'NullValue', 'parse: null value');
    eq(args[2].value.kind, 'EnumValue', 'parse: enum value');

    // Fragments.
    const frag = GQL.parse('{ ...F } fragment F on Query { hello }');
    ok(frag.definitions.some((d) => d.kind === 'FragmentDefinition'), 'parse: fragment definition');

    throws(() => GQL.parse(''), 'parse: empty document throws');
    throws(() => GQL.parse('{ }'), 'parse: empty selection set throws');
    throws(() => GQL.parse('{ a'), 'parse: unclosed brace throws');
    throws(() => GQL.parse('query'), 'parse: operation with no body throws');
  }

  /* ---- valueFromNode + variables ------------------------------------- */
  section('Value resolution');
  {
    const doc = GQL.parse('{ f(a: $x, b: [1, $y], c: { k: $z }) }');
    const args = doc.definitions[0].selectionSet[0].arguments;
    const vars = { x: 10, y: 20, z: 'hi' };
    eq(GQL.valueFromNode(args[0].value, vars), 10, 'value: variable substitution');
    eq(GQL.valueFromNode(args[1].value, vars), [1, 20], 'value: list with variable');
    eq(GQL.valueFromNode(args[2].value, vars), { k: 'hi' }, 'value: object with variable');
  }

  /* ---- PUBSUB -------------------------------------------------------- */
  section('PubSub');
  {
    const ps = new GQL.PubSub();
    eq(ps.subscriberCount('t'), 0, 'pubsub: no subscribers initially');
    const it = ps.subscribe('t');
    eq(ps.subscriberCount('t'), 1, 'pubsub: subscribe registers');

    // Publish-before-pull buffers.
    ps.publish('t', 'a');
    ps.publish('t', 'b');
    eq((await it.next()).value, 'a', 'pubsub: buffered value a');
    eq((await it.next()).value, 'b', 'pubsub: buffered value b');

    // Pull-before-publish resolves on publish.
    const p = it.next();
    ps.publish('t', 'c');
    eq((await p).value, 'c', 'pubsub: pull waits then resolves');

    // Return ends iteration and unsubscribes.
    await it.return();
    eq(ps.subscriberCount('t'), 0, 'pubsub: return unsubscribes');
    eq((await it.next()).done, true, 'pubsub: next after return is done');

    // Publish to no subscribers is a no-op (returns false).
    eq(ps.publish('empty', 1), false, 'pubsub: publish with no subscribers');

    // Two independent subscribers both receive.
    const a = ps.subscribe('multi');
    const b = ps.subscribe('multi');
    ps.publish('multi', 42);
    eq((await a.next()).value, 42, 'pubsub: subscriber A receives');
    eq((await b.next()).value, 42, 'pubsub: subscriber B receives');
    await a.return(); await b.return();
  }

  /* ---- EXECUTE: queries & mutations ---------------------------------- */
  section('Execute (query & mutation)');
  {
    const app = GQL.createChatApp();
    const S = app.schema;

    eq(await GQL.execute({ schema: S, document: '{ hello }' }), { data: { hello: 'Hello, world!' } }, 'exec: default arg');
    eq(await GQL.execute({ schema: S, document: '{ hello(name: "Sam") }' }), { data: { hello: 'Hello, Sam!' } }, 'exec: literal arg');

    // Aliases.
    eq(await GQL.execute({ schema: S, document: '{ a: hello b: messageCount }' }),
      { data: { a: 'Hello, world!', b: 0 } }, 'exec: aliases');

    // Mutation: create a channel, then read it back with field projection.
    const created = await GQL.execute({ schema: S, document: 'mutation { createChannel(name: "general") { id name } }' });
    eq(created, { data: { createChannel: { id: '1', name: 'general' } } }, 'exec: createChannel mutation');

    eq(await GQL.execute({ schema: S, document: '{ channels { id name } }' }),
      { data: { channels: [{ id: '1', name: 'general' }] } }, 'exec: list channels');

    // Variables.
    const withVars = await GQL.execute({
      schema: S,
      document: 'mutation Post($c: ID!, $a: String!, $t: String!) { postMessage(channelId: $c, author: $a, text: $t) { id author text } }',
      variableValues: { c: '1', a: 'ada', t: 'hi there' },
    });
    eq(withVars, { data: { postMessage: { id: '1', author: 'ada', text: 'hi there' } } }, 'exec: mutation with variables');

    // Nested resolver: message -> channel { name }.
    const nested = await GQL.execute({ schema: S, document: '{ messages { text channel { name } } }' });
    eq(nested, { data: { messages: [{ text: 'hi there', channel: { name: 'general' } }] } }, 'exec: nested field resolver');

    // Field projection drops unrequested fields.
    const proj = await GQL.execute({ schema: S, document: '{ messages { id } }' });
    eq(proj, { data: { messages: [{ id: '1' }] } }, 'exec: only requested fields returned');

    // messages(channelId, last) args.
    await GQL.execute({ schema: S, document: 'mutation { postMessage(channelId: "1", author: "b", text: "two") { id } }' });
    const last1 = await GQL.execute({ schema: S, document: '{ messages(channelId: "1", last: 1) { text } }' });
    eq(last1, { data: { messages: [{ text: 'two' }] } }, 'exec: messages last:1');

    // messageCount reflects state.
    eq(await GQL.execute({ schema: S, document: '{ messageCount }' }), { data: { messageCount: 2 } }, 'exec: messageCount');
  }

  /* ---- EXECUTE: errors ----------------------------------------------- */
  section('Execute (errors)');
  {
    const app = GQL.createChatApp();
    const S = app.schema;

    const bad = await GQL.execute({ schema: S, document: '{ nope }' });
    ok(bad.errors && /Cannot query field "nope"/.test(bad.errors[0].message), 'exec: unknown field errors');
    eq(bad.data, { nope: null }, 'exec: errored field is null');

    const synParse = await GQL.execute({ schema: S, document: '{ a' });
    ok(synParse.errors, 'exec: parse error surfaces as errors');

    // Resolver throw becomes a field error, not a crash.
    const noChan = await GQL.execute({ schema: S, document: 'mutation { postMessage(channelId: "999", author: "x", text: "y") { id } }' });
    ok(noChan.errors && /No channel/.test(noChan.errors[0].message), 'exec: resolver error captured');
    eq(noChan.data.postMessage, null, 'exec: failed mutation field is null');

    // Duplicate channel name.
    await GQL.execute({ schema: S, document: 'mutation { createChannel(name: "dup") { id } }' });
    const dup = await GQL.execute({ schema: S, document: 'mutation { createChannel(name: "dup") { id } }' });
    ok(dup.errors && /already exists/.test(dup.errors[0].message), 'exec: duplicate channel errors');

    // Required variable missing.
    const missing = await GQL.execute({ schema: S, document: 'query Q($id: ID!) { channel(id: $id) { name } }', variableValues: {} });
    ok(missing.errors && /required type/.test(missing.errors[0].message), 'exec: missing required var errors');

    // Subscription via execute() is rejected.
    const subViaExec = await GQL.execute({ schema: S, document: 'subscription { messageAdded(channelId: "1") { id } }' });
    ok(subViaExec.errors, 'exec: subscription via execute() rejected');
  }

  /* ---- SUBSCRIBE (in-process) ---------------------------------------- */
  section('Subscribe (in-process)');
  {
    const app = GQL.createChatApp();
    app.addChannel('general'); // id 1

    const iter = await GQL.subscribe({
      schema: app.schema,
      document: 'subscription { messageAdded(channelId: "1") { id author text channel { name } } }',
    });
    ok(typeof iter.next === 'function', 'sub: returns an async iterator');

    // A mutation publishes → the subscription yields it.
    const pull = iter.next();
    await GQL.execute({ schema: app.schema, document: 'mutation { postMessage(channelId: "1", author: "z", text: "live!") { id } }' });
    const first = await pull;
    eq(first.value, { data: { messageAdded: { id: '1', author: 'z', text: 'live!', channel: { name: 'general' } } } }, 'sub: receives realtime message');

    // Second event.
    const pull2 = iter.next();
    app.postMessage('1', 'y', 'again');
    const second = await pull2;
    eq(second.value.data.messageAdded.text, 'again', 'sub: receives second event');

    // Filtering by channel: a message in another channel is NOT delivered.
    app.addChannel('other'); // id 2
    const pull3 = iter.next();
    app.postMessage('2', 'q', 'elsewhere'); // different channel
    app.postMessage('1', 'q', 'mine');      // our channel
    const third = await pull3;
    eq(third.value.data.messageAdded.text, 'mine', 'sub: filters by channel id');

    await iter.return();
    eq(app.pubsub.subscriberCount(GQL.MSG_TOPIC('1')), 0, 'sub: return cleans up the pubsub subscription');

    // Subscribing to a non-existent channel errors.
    const errSub = await GQL.subscribe({ schema: app.schema, document: 'subscription { messageAdded(channelId: "404") { id } }' });
    ok(errSub.errors, 'sub: unknown channel errors');

    // Subscribe with a query operation is rejected.
    const notSub = await GQL.subscribe({ schema: app.schema, document: '{ hello }' });
    ok(notSub.errors, 'sub: non-subscription rejected');
  }

  /* ---- WS PROTOCOL: SHA-1 + handshake -------------------------------- */
  section('WebSocket protocol (SHA-1 + handshake)');
  {
    // Known SHA-1 vectors.
    const hex = (bytes) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
    eq(hex(WS.sha1Bytes(WS.stringToBytes(''))), 'da39a3ee5e6b4b0d3255bfef95601890afd80709', 'sha1: empty string');
    eq(hex(WS.sha1Bytes(WS.stringToBytes('abc'))), 'a9993e364706816aba3e25717850c26c9cd0d89d', 'sha1: "abc"');
    eq(hex(WS.sha1Bytes(WS.stringToBytes('The quick brown fox jumps over the lazy dog'))),
      '2fd4e1c67a2d28fced849ee1bb76e7391b93eb12', 'sha1: pangram');

    // Cross-check SHA-1 against Node's crypto over random inputs.
    const crypto = require('crypto');
    for (let i = 0; i < 50; i++) {
      const len = (Math.random() * 300) | 0;
      const buf = crypto.randomBytes(len);
      const mine = hex(WS.sha1Bytes(Array.from(buf)));
      const theirs = crypto.createHash('sha1').update(buf).digest('hex');
      ok(mine === theirs, `sha1: matches crypto for random length ${len}`);
    }

    // The canonical RFC 6455 handshake example.
    eq(WS.computeAcceptValue('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=', 'handshake: RFC 6455 example accept value');

    // base64 cross-check.
    for (let i = 0; i < 20; i++) {
      const buf = crypto.randomBytes((Math.random() * 40) | 0);
      ok(WS.base64Encode(Array.from(buf)) === buf.toString('base64'), 'base64: matches Buffer for random bytes');
    }

    const resp = WS.buildHandshakeResponse('dGhlIHNhbXBsZSBub25jZQ==', 'graphql-transport-ws');
    ok(/101 Switching Protocols/.test(resp), 'handshake: status line');
    ok(/Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/.test(resp), 'handshake: accept header present');
    ok(/Sec-WebSocket-Protocol: graphql-transport-ws/.test(resp), 'handshake: subprotocol echoed');
  }

  /* ---- WS PROTOCOL: frame codec -------------------------------------- */
  section('WebSocket protocol (frame codec)');
  {
    const utf8 = (s) => WS.bytesToString(WS.stringToBytes(s));
    eq(utf8('héllo · 世界'), 'héllo · 世界', 'utf8: round-trips multibyte');

    // Round-trip text frames of various sizes through the decoder.
    const sizes = [0, 1, 5, 125, 126, 127, 200, 1000, 70000];
    for (const n of sizes) {
      const text = 'x'.repeat(n);
      const frame = WS.encodeTextFrame(text);
      let got = null;
      const dec = new WS.FrameDecoder((f) => { got = f; });
      dec.push(frame);
      ok(got && got.text === text, `frame: round-trip length ${n}`);
      ok(got && got.fin === 1, `frame: FIN set for length ${n}`);
    }

    // Masked (client) frames are unmasked by the decoder.
    const masked = WS.encodeTextFrame('secret', { mask: true, maskKey: [1, 2, 3, 4] });
    ok((masked[1] & 0x80) !== 0, 'frame: mask bit set on masked frame');
    let out = null;
    new WS.FrameDecoder((f) => { out = f; }).push(masked);
    eq(out.text, 'secret', 'frame: decoder unmasks client frame');

    // Frames split across chunks reassemble.
    const big = WS.encodeTextFrame('a'.repeat(300));
    let r = null;
    const dec2 = new WS.FrameDecoder((f) => { r = f; });
    dec2.push(big.slice(0, 2));
    ok(r === null, 'frame: partial frame not emitted early');
    dec2.push(big.slice(2, 50));
    ok(r === null, 'frame: still waiting for full payload');
    dec2.push(big.slice(50));
    ok(r && r.text.length === 300, 'frame: reassembled across three chunks');

    // Multiple frames in one chunk all emit.
    const multi = WS.encodeTextFrame('one').concat(WS.encodeTextFrame('two'));
    const seen = [];
    new WS.FrameDecoder((f) => seen.push(f.text)).push(multi);
    eq(seen, ['one', 'two'], 'frame: two frames in one buffer');

    // Close + ping opcodes.
    const close = WS.encodeCloseFrame(1000, 'bye');
    let cf = null;
    new WS.FrameDecoder((f) => { cf = f; }).push(close);
    eq(cf.opcode, WS.OPCODES.close, 'frame: close opcode decoded');
  }

  /* ---- END-TO-END: real server + real client over TCP ---------------- */
  section('End-to-end (real WS server + client over TCP)');
  {
    const app = GQL.createChatApp();
    app.addChannel('general'); // id 1
    const server = createServer({ app });
    await new Promise((res) => server.listen(0, res));
    const port = server.port;
    const url = `ws://localhost:${port}/graphql`;

    // Two independent clients: one subscribes, the other posts.
    const subscriber = await connectClient(url);
    const poster = await connectClient(url);

    const received = [];
    const unsub = subscriber.subscribe(
      { query: 'subscription { messageAdded(channelId: "1") { id author text } }' },
      (payload) => received.push(payload),
    );

    // Give the subscribe message a tick to register on the server.
    await new Promise((r) => setTimeout(r, 50));
    ok(app.pubsub.subscriberCount(GQL.MSG_TOPIC('1')) === 1, 'e2e: server registered the subscription');

    // Query over the wire.
    const hello = await poster.request({ query: '{ hello(name: "WS") }' });
    eq(hello, { data: { hello: 'Hello, WS!' } }, 'e2e: query over websocket');

    // Mutation over the wire → subscriber should get a realtime push.
    const posted = await poster.request({
      query: 'mutation($t: String!) { postMessage(channelId: "1", author: "net", text: $t) { id text } }',
      variables: { t: 'hello over the wire' },
    });
    eq(posted.data.postMessage.text, 'hello over the wire', 'e2e: mutation over websocket');

    // Wait for the push to arrive.
    await new Promise((r) => setTimeout(r, 100));
    ok(received.length === 1, 'e2e: subscriber received exactly one push');
    eq(received[0], { data: { messageAdded: { id: '1', author: 'net', text: 'hello over the wire' } } }, 'e2e: realtime payload correct');

    // A second post pushes again.
    await poster.request({ query: 'mutation { postMessage(channelId: "1", author: "net", text: "second") { id } }' });
    await new Promise((r) => setTimeout(r, 100));
    ok(received.length === 2, 'e2e: second realtime push delivered');

    // Unsubscribe stops pushes and frees the server-side subscription.
    unsub();
    await new Promise((r) => setTimeout(r, 50));
    ok(app.pubsub.subscriberCount(GQL.MSG_TOPIC('1')) === 0, 'e2e: unsubscribe frees server subscription');
    await poster.request({ query: 'mutation { postMessage(channelId: "1", author: "net", text: "after-unsub") { id } }' });
    await new Promise((r) => setTimeout(r, 80));
    ok(received.length === 2, 'e2e: no pushes after unsubscribe');

    // Health endpoint works over plain HTTP.
    const health = await new Promise((resolve, reject) => {
      require('http').get(`http://localhost:${port}/health`, (res) => {
        let body = ''; res.on('data', (d) => body += d); res.on('end', () => resolve(JSON.parse(body)));
      }).on('error', reject);
    });
    ok(health.ok === true, 'e2e: health endpoint responds');

    subscriber.close();
    poster.close();
    await new Promise((res) => server.close(res));
  }

  /* ---- Summary ------------------------------------------------------- */
  console.log('\n' + '─'.repeat(52));
  console.log(`  ${passed} passed, ${failed} failed  (total ${passed + failed} assertions)`);
  if (failed) {
    console.log('\nFailures:');
    for (const f of failures) console.log('  • ' + f);
    process.exit(1);
  } else {
    console.log('  All tests passed.');
  }
}

run().catch((e) => { console.error('Test harness crashed:', e); process.exit(1); });
