#!/usr/bin/env node
/*
 * cli.js — a terminal demo of the realtime GraphQL API, headless and
 * dependency-free. It shows the whole stack working end to end:
 *
 *   node cli.js            # run every demo in sequence
 *   node cli.js local      # engine only: query / mutation / subscription in-process
 *   node cli.js net        # spin up the real WS server and drive it over TCP
 *   node cli.js query '<graphql>'   # run one query/mutation against a fresh app
 *
 * The `net` demo starts the from-scratch WebSocket server, connects two
 * from-scratch clients, has one subscribe and the other post messages, and
 * prints each realtime push as it arrives — the actual networked realtime path,
 * no browser and no third-party packages.
 */
'use strict';

const GQL = require('./graphql-core.js');
const { createServer, connectClient } = require('./ws-server.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hr = () => console.log('─'.repeat(60));
const pretty = (o) => JSON.stringify(o, null, 2);

async function localDemo() {
  console.log('\n=== In-process engine (no network) ===');
  const app = GQL.createChatApp();

  console.log('\n→ mutation createChannel(name: "general")');
  console.log(pretty(await GQL.execute({ schema: app.schema, document: 'mutation { createChannel(name: "general") { id name } }' })));

  console.log('\n→ subscription messageAdded(channelId: "1")  (listening…)');
  const iter = await GQL.subscribe({
    schema: app.schema,
    document: 'subscription { messageAdded(channelId: "1") { id author text } }',
  });

  // Consume the stream in the background and print each event.
  (async () => {
    for await (const ev of iter) console.log('   ⚡ push:', pretty(ev.data.messageAdded));
  })();

  console.log('\n→ mutation postMessage x3  (each should trigger a push above)');
  for (const [author, text] of [['ada', 'first!'], ['bob', 'hi ada'], ['cy', 'realtime ftw']]) {
    await GQL.execute({
      schema: app.schema,
      document: 'mutation P($a: String!, $t: String!) { postMessage(channelId: "1", author: $a, text: $t) { id } }',
      variableValues: { a: author, t: text },
    });
    await sleep(30);
  }
  await sleep(30);
  await iter.return();

  console.log('\n→ query messages { author text }');
  console.log(pretty(await GQL.execute({ schema: app.schema, document: '{ messages { author text } }' })));
}

async function netDemo() {
  console.log('\n=== Real WebSocket server + clients over TCP ===');
  const app = GQL.createChatApp();
  app.addChannel('general'); // id 1
  const server = createServer({ app });
  await new Promise((res) => server.listen(0, res));
  const url = `ws://localhost:${server.port}/graphql`;
  console.log(`server listening on ${url}`);

  const subscriber = await connectClient(url);
  const poster = await connectClient(url);
  console.log('two clients connected and acknowledged');

  console.log('\n→ subscriber: subscription messageAdded(channelId: "1")');
  subscriber.subscribe(
    { query: 'subscription { messageAdded(channelId: "1") { author text } }' },
    (payload) => console.log('   ⚡ realtime push →', JSON.stringify(payload.data.messageAdded)),
  );
  await sleep(50);

  console.log('\n→ poster: query { hello(name: "WebSocket") }');
  console.log('   ', JSON.stringify(await poster.request({ query: '{ hello(name: "WebSocket") }' })));

  console.log('\n→ poster: posting three messages over the wire…');
  for (const t of ['over the wire!', 'still realtime', 'no AWS needed']) {
    await poster.request({
      query: 'mutation P($t: String!) { postMessage(channelId: "1", author: "poster", text: $t) { id } }',
      variables: { t },
    });
    await sleep(60);
  }
  await sleep(80);

  subscriber.close();
  poster.close();
  await new Promise((res) => server.close(res));
  console.log('\nserver closed.');
}

async function oneShotQuery(query) {
  const app = GQL.createChatApp();
  app.addChannel('general');
  const op = GQL.parse(query).definitions.find((d) => d.kind === 'Operation');
  const result = op && op.operation === 'subscription'
    ? { note: 'subscriptions need the live server — try `node cli.js net`' }
    : await GQL.execute({ schema: app.schema, document: query });
  console.log(pretty(result));
}

async function main() {
  const mode = process.argv[2];
  if (mode === 'query') { await oneShotQuery(process.argv[3] || '{ hello }'); return; }
  if (mode === 'local') { await localDemo(); return; }
  if (mode === 'net') { await netDemo(); return; }
  // Default: everything.
  await localDemo();
  hr();
  await netDemo();
  console.log('\nTry: node cli.js net   |   node cli.js query \'{ hello(name: "you") }\'');
}

main().catch((e) => { console.error(e); process.exit(1); });
