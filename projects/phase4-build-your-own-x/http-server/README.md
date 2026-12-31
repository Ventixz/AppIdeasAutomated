# Perch — a from-scratch HTTP/1.1 server (build-your-own-x)

**Perch** turns raw socket bytes into structured HTTP requests, routes them, and
serializes responses back onto the wire — the whole substance of a real web
server, hand-written in dependency-free JavaScript. The protocol engine
(`perch-core.js`) has **no dependencies, no `eval`, no `new Function`, and no
Node `http` module**; it is pure bytes-in / bytes-out, so it runs **unchanged in
Node and the browser**. A single, Node-only file (`server.js`) pumps a real TCP
socket through it. This is a project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **"Build your own Web
Server"** category.

Most "write a web server" tutorials stop at `net.createServer` and a hard-coded
`"HTTP/1.1 200 OK\r\n\r\nHello"`. Perch goes to the routine's usual bar instead:

- **No dependencies, no `eval`, no `http`.** The request parser, the header
  store, chunked decoding, the router and the response serializer are all written
  by hand. The engine is DOM/IO-free and backs the CLI, the real TCP server and
  the browser playground identically.
- **An objective oracle: real HTTP clients.** HTTP/1.1 is precisely specified, so
  the unit tests anchor to **hand-computed** token splits, decoded bodies and
  exact response bytes. But the strongest proof is a **real round-trip**: the
  suite starts the actual server and drives it with **Node's own conformant
  `http` client**, and the e2e points **Chromium** straight at it so the
  browser's native `fetch()` exercises the routes over a real socket. If real
  HTTP clients are happy, the server speaks real HTTP.

## The journey of a request

```
  raw bytes ─▶ RequestParser ─▶ Request ─▶ Router.match ─▶ handler ─▶ Response ─▶ bytes
   (socket)    (incremental:     {method,   (:params,                 (status,     (back on
               CL + chunked,      path,      404, 405+Allow)           headers,     the wire)
               pipelining)        headers,                             body)
                                  query, body)
```

### 1. The incremental request parser

A socket does not hand you a whole request — it hands you *chunks*. `RequestParser`
buffers bytes and extracts **complete** requests as they become available:

- **Request line** — `METHOD SP request-target SP HTTP/1.x`, validated (bad
  method, bad version → `400`; HTTP/2+ → `505`).
- **Headers** — a case-insensitive, order-preserving `HeaderMap`; repeated
  headers combine with `", "` (RFC 7230); obsolete line folding is rejected.
- **Body framing** — by `Content-Length`, **or** by **chunked transfer-decoding**
  (hex chunk sizes, chunk extensions ignored, the `0\r\n\r\n` terminator and
  trailers). Conflicting/!numeric `Content-Length` → `400`; oversized headers →
  `431`; oversized bodies → `413`.
- **Pipelining** — several requests in one buffer come out as several requests,
  in order.
- **Partial reads** — a request split mid-headers or mid-body simply waits for
  the next chunk; nothing is emitted until it is whole.

### 2. The request target

`parseTarget` strips the fragment, splits path from query, **percent-decodes**
each path segment (so `%2F` doesn't masquerade as a separator), and parses the
query string (`+` → space, repeated keys → arrays).

### 3. The router

Routes register as `"/users/:id"` (`:name` captures one segment, `*rest` captures
the tail). `match` returns the handler + captured params, or — if the **path**
matched but the **method** didn't — the set of allowed methods, which becomes a
proper **`405 Method Not Allowed` with an `Allow:` header**. No match at all is a
`404`. `HEAD` falls through to the matching `GET`.

### 4. The response

`Response` builds status + headers + body and `serialize()`s to **exact bytes**:
it auto-computes `Content-Length`, drops the body (but keeps the length) for
`HEAD`, omits a body for `204`/`304`, and writes the `Connection` header from the
keep-alive decision (HTTP/1.1 keep-alive by default; HTTP/1.0 close by default;
`Connection: close`/`keep-alive` override). JSON responses use a deterministic,
sorted-key encoder so the bytes are reproducible and testable.

### 5. The socket (the only OS-touching code)

`server.js` accepts TCP connections, reads them as `latin1` (one byte = one
char, so the string engine is binary-safe), feeds each chunk to a per-connection
parser, answers every complete request, honours keep-alive and pipelining, adds
the realistic `Date` and `Server` headers, and closes on a fatal parse error.

## Files

| File | What it is |
|------|------------|
| `perch-core.js` | The whole protocol engine: `RequestParser`, `HeaderMap`, chunked decode, `parseTarget`, `Router`, `Response`, `handle()`. DOM/IO-free; exports CommonJS **and** `window.Perch`. |
| `server.js` | The Node-only TCP glue (`net`) that runs a real server on top of the engine. |
| `demo-app.js` | The example routes (`/hello`, `/echo`, `/users/:id`, `/files/*rest`, `/sum`, …) shared by the CLI, the playground and the e2e. |
| `tests.js` | 101 assertions — hand-computed HTTP oracles **plus** a real round-trip driven by Node's own `http` client. |
| `cli.js` | A headless front-end: `--demo`, `--parse`, `--serve`, `--selftest`. |
| `index.html` + `script.js` + `style.css` | A browser playground: type raw request bytes, watch them parse, see the exact response bytes, over a live behaviour-oracle badge. |
| `e2e.js` | 25 Playwright checks — the playground **and** a real browser `fetch()`ing the hand-written server over a socket. |

## Run it

```bash
# The playground
open index.html            # or: python3 -m http.server

# The real server (then hit it with a browser or curl)
node cli.js --serve 8080
#   curl localhost:8080/hello?name=you
#   curl -X POST -d '[1,2,3]' localhost:8080/sum

# Watch the engine work, or drive the real server with Node's http client
node cli.js --demo
node cli.js --selftest

# The checks
node tests.js              # 101 unit assertions + a real Node-http round-trip
node e2e.js                # 25 browser checks (skips cleanly without Playwright)
```

## What it is and isn't

Perch faithfully implements the **core of HTTP/1.1** — request parsing (incl.
chunked bodies and pipelining), routing, keep-alive and response serialization —
which is exactly what makes it headless, deterministic and testable against real
clients. It deliberately leaves out the parts that need a much larger surface or
a real OS deployment story: TLS, HTTP/2 and HTTP/3, compression, range requests,
multipart parsing, a static-file sendfile path, cookies/sessions and process
management. The pieces it does build — the wire protocol, framing, routing and
the connection lifecycle — are the ones the build-your-own-x "Web Server"
category is really about.

---

*Automated build — part of the AppIdeasAutomated routine (Source 4:
build-your-own-x). Built to the routine's bar: no dependencies, no `eval`, an
objective oracle (real HTTP clients), a headless CLI, a browser playground and a
real-browser e2e.*
