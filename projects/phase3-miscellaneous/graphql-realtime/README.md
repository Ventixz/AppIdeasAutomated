# Build A Realtime GraphQL API with WebSocket Subscriptions

> Day 181 of the [AppIdeasAutomated](../../../README.md) routine — the **fourth**
> and final project of the **Miscellaneous** subsection of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning)
> (_"Build A Realtime Serverless GraphQL API with WebSockets on AWS"_).

The source entry is _"…with WebSockets **on AWS**."_ The AWS part is deployment:
API Gateway holds the sockets, Lambda runs the resolvers, AppSync/DynamoDB do the
fan-out. None of that can be stood up — let alone **tested and verified** — inside
this routine's run, and the routine's bar is a build that is fully exercised
headless before it ships. So, exactly as the [Breakout](../../phase3-html-css/breakout/)
day reimplemented a Phaser tutorial in dependency-free vanilla JS, this day builds
the **actual substance** of the entry — a realtime GraphQL API whose subscriptions
push over WebSockets — with **no AWS and no libraries**. The GraphQL engine, the
publish/subscribe bus, **and the WebSocket wire protocol itself (RFC 6455)** are
all hand-written, so the whole thing runs and is verified locally.

Nothing here is `npm install`ed. There is no `graphql`, no `apollo`, no `ws`, no
`graphql-ws`. Node's built-in `http`/`net`/(for the client) `crypto` carry bytes;
everything above the bytes is in this folder.

## What got built

Four hand-built layers, each independently tested:

### 1. A GraphQL engine — [`graphql-core.js`](./graphql-core.js)

A real (if small) GraphQL implementation, not a stub:

- **Lexer** — tokenises a document: names, ints, floats, strings (with `\n`,
  `\t`, `\uXXXX` … escapes), punctuators, comments and insignificant commas, with
  line/column tracking for error messages.
- **Parser** — a recursive-descent parser producing an AST: shorthand and named
  **queries, mutations and subscriptions**, **aliases**, **arguments**,
  **variables with typed definitions and defaults** (`$id: ID!`, `$n: Int = 3`),
  list/object/enum/boolean/null literals, and **fragments** (named spreads and
  inline), with cycle detection.
- **Executor** — walks the operation against a map of resolvers, substitutes
  variables, enforces non-null variables, runs nested/async resolvers, and
  **projects** the result down to exactly the requested selection set (the
  defining behaviour of GraphQL). Resolver errors become field errors instead of
  crashing the response.
- **PubSub** — a minimal async publish/subscribe bus whose `subscribe(topic)`
  returns an async iterator; it correctly handles both _publish-before-pull_
  (buffering) and _pull-before-publish_ (waiting), and cleans up on `return()`.
- **`subscribe()`** — the subscription path: it resolves the source async
  iterator from a resolver, then maps each published event through the normal
  projection so every pushed payload is a proper GraphQL result.
- **Domain** — a small in-memory **chat** app (channels + messages) wired to the
  schema, where the `postMessage` mutation **publishes** to the channel's topic so
  `messageAdded` subscribers get it in realtime.

### 2. The WebSocket protocol, from scratch — [`ws-protocol.js`](./ws-protocol.js)

The RFC 6455 wire format with **zero dependencies — not even `crypto`**:

- **SHA-1** (RFC 3174) and **base64**, both in pure JS, used to compute the
  `Sec-WebSocket-Accept` opening-handshake value. (The test suite cross-checks the
  SHA-1 against Node's `crypto` over 50 random inputs and against the canonical
  RFC 6455 example.)
- **Frame codec** — `encodeFrame`/`FrameDecoder` implementing FIN, opcodes
  (text/binary/close/ping/pong), the 7/16/64-bit length forms, and **client→server
  mask reversal**. The decoder is streaming: it reassembles frames split across
  TCP chunks and emits multiple frames from one buffer.

### 3. A realtime server — [`ws-server.js`](./ws-server.js)

Node's `http` for the upgrade + `net` socket, this protocol for the framing, and
the engine for the data. It speaks the **`graphql-transport-ws`** subprotocol
(`connection_init`/`ack`, `subscribe`, `next`, `complete`, `ping`/`pong`): queries
and mutations get one `next` + `complete`; subscriptions stream a `next` per
published event until cancelled. A from-scratch **client** (`connectClient`) is
exported too, so the CLI and tests drive a real socket with no dependency. Run it
standalone:

```bash
node ws-server.js 4000      # ws://localhost:4000/graphql  (+ /health over HTTP)
```

### 4. A browser demo — [`index.html`](./index.html)

A realtime chat UI that runs the **same engine** in-memory: channels render from a
GraphQL query, sending a message is a `postMessage` **mutation**, and the live feed
is driven by a real `messageAdded` **subscription** whose async iterator is
consumed in the background. A side panel shows the raw subscription payloads as
they stream in, there's a built-in **query console**, and an **auto-chatter bot**
posts on a timer so you can watch realtime pushes arrive hands-free. It's fully
static — no server needed.

## Try it

**Open the demo:** open [`index.html`](./index.html) in a browser (no server, no
build). Send messages, add channels, flip on the bot, and run queries in the
console tab.

**Run the terminal demos (headless, no browser):**

```bash
node cli.js            # in-process engine demo, then the real networked demo
node cli.js local      # just the engine: query / mutation / live subscription
node cli.js net        # start the real WS server, drive it with two WS clients
node cli.js query '{ hello(name: "you") channels { id } }'
```

**Run the checks:**

```bash
node tests.js          # 189 assertions: engine, pubsub, SHA-1/handshake, frame
                       # codec, AND a real server+client round-trip over TCP
node e2e.js            # Playwright: the browser demo, plus a browser-native
                       # WebSocket driving the from-scratch server over TCP
```

## Why the tests are convincing

- The **frame codec** round-trips payloads at every length boundary (0, 125, 126,
  127, 65 535, 70 000), masked and unmasked, and across split/merged TCP chunks.
- The **SHA-1** is verified against Node's `crypto` on random data and against the
  RFC 6455 handshake example — so the handshake a real browser performs will
  succeed, which `e2e.js` then proves: a browser's **native `WebSocket`** connects
  to the hand-written server, completes the handshake, subscribes, triggers a
  mutation and receives the realtime push over a real socket.
- The **subscription semantics** are pinned: events are filtered by channel, a
  second channel's message is _not_ delivered, and unsubscribing frees the
  server-side PubSub entry so no further pushes arrive.

## Using the engine

```js
const GQL = require('./graphql-core.js');
const app = GQL.createChatApp();
app.addChannel('general'); // id "1"

// Query / mutation:
await GQL.execute({ schema: app.schema, document: '{ hello(name: "world") }' });
await GQL.execute({ schema: app.schema,
  document: 'mutation { postMessage(channelId: "1", author: "ada", text: "hi") { id } }' });

// Subscription — an async iterator of results, one per published event:
const sub = await GQL.subscribe({ schema: app.schema,
  document: 'subscription { messageAdded(channelId: "1") { author text } }' });
for await (const ev of sub) console.log(ev.data.messageAdded);  // ⚡ realtime
```

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla JavaScript,
no build step and no runtime dependencies (Playwright is needed only for the
optional end-to-end check). This project completes the Miscellaneous subsection of
Source 3.
