# Web Framework (from scratch)

> Day 177 of the [AppIdeasAutomated](../../../README.md) routine — the **first**
> project of the **Miscellaneous** subsection of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning)
> (_"How to Build a Web Framework in Less Than 20 Lines of Code"_).

The tutorial's hook is a 20-line Express clone. Twenty lines gets you a server
that answers one URL — and then every interesting question (route parameters,
query strings, middleware order, mounted sub-routers, error handling) is
exactly the part those twenty lines skipped. So this build keeps the tutorial's
*spirit* — a from-nothing, dependency-free Express — and actually answers those
questions, because that's where a web framework is either right or quietly
broken.

The whole engine is pure logic in one file,
[`framework-core.js`](./framework-core.js): path compilation, URL/query parsing
and a layered middleware dispatcher. There is **no `require('http')` in the hot
path** — `createApp()` returns a plain `(req, res)` function. That one decision
is what makes the engine testable: the same code runs against Node's real
`ServerResponse` in [`server.js`](./server.js), a fake one in
[`tests.js`](./tests.js), and a browser-driven one in [`e2e.js`](./e2e.js).

## The things a correct micro-framework has to get right

### 1. Route matching is a compiler, not an `===`

`/users/:id` has to become a regex with a named capture, `/files/*` a wildcard
that may span slashes, `/u/:id?` a pattern that matches **both** `/u` and
`/u/42`, and `/api` (a mount) a *prefix* match that stops on a `/` boundary so
it never matches `/apiv2`. Each of those is a separate trap, and getting the
optional-parameter one right means folding the preceding slash into the optional
group — otherwise `/u` fails. `compilePath` does exactly that and hands back the
ordered capture keys so matches turn back into a `params` object.

### 2. Params and query values must be decoded — and never throw

`%20` is a space, `+` in a query is a space, and `%ZZ` is **garbage a client
sent you**. Decoding has to happen (so handlers see real values) but a malformed
escape must not crash the request — `safeDecode` returns the raw text instead of
letting `decodeURIComponent` throw. A repeated query key (`?a=1&a=2`) collapses
into an array; a valueless key (`?flag`) is an empty string.

### 3. Middleware order, short-circuiting and the `next()` contract

Middleware runs in registration order; a layer that never calls `next()`
short-circuits the request (that's how auth returns `401` and nothing
downstream runs); path-scoped middleware (`app.use('/admin', …)`) only fires on
its prefix. The dispatcher is a single `next()` closure walking one flat layer
stack — the same mechanism serves routes, middleware and mounts.

### 4. Error handling is a *second* track through the same stack

An **error handler** is just a layer whose function takes four arguments
(`err, req, res, next`). On the happy path those layers are skipped; the moment
a handler calls `next(err)` **or throws** (the dispatcher wraps every call in
`try/catch`), normal layers are skipped and only error handlers run. And an
unhandled `500` must **not** echo the thrown message back to the client — that
leaks internals — while a deliberate `createError(400, …)` is safe to show.

### 5. Mounting means rewriting the URL, then putting it back

When a router is mounted at `/api`, the sub-router must see `/users`, not
`/api/users` — so the dispatcher slices the matched prefix off `req.url`,
preserves the query string, lets the sub-router run, and **restores the original
URL** afterwards so sibling layers aren't corrupted. Mount params
(`/users/:userId/posts` + a sub-route `/:postId`) merge into one `params`
object. Nesting works to any depth.

## Files

| File | What it is |
| --- | --- |
| [`framework-core.js`](./framework-core.js) | The framework — `compilePath`/`matchPath`, `parseUrl`/`parseQuery`, the `Router` dispatcher, `createApp()`, request/response decoration (`res.status/json/send/set/type/redirect`, `req.query/params/get`) and `createError`. No DOM, no sockets, no dependencies. |
| [`tests.js`](./tests.js) | **4,500+ dependency-free assertions** driving the full stack through an in-memory req/res (the count is loop-heavy: 1,500-iteration param, query and dispatch fuzz runs dominate it) covering every trap above plus method routing, 404s, `HEAD`→`GET`, and all the response helpers. |
| [`server.js`](./server.js) | A real `http` server built on the framework: an in-memory notes JSON API (a JSON-body parser written as middleware, a logger, a mounted `/api` router, JSON 404 + error handlers) and a one-page HTML client. `--smoke` boots it and hits itself over real HTTP. |
| [`e2e.js`](./e2e.js) | A Playwright check that the served page loads, adds a note through the form, confirms it survives a reload (so it really hit the API), and deletes it through the UI. |

## Try it

**Run the server:**

```bash
node server.js                 # http://localhost:3000
node server.js --port 8080
```

Then open `http://localhost:3000` for the notes page, or poke the API:

```bash
curl localhost:3000/api/notes
curl -X POST localhost:3000/api/notes -H 'content-type: application/json' -d '{"text":"hi"}'
curl localhost:3000/api/notes/1
curl -X DELETE localhost:3000/api/notes/1
```

**Run the checks:**

```bash
node tests.js            # the engine's unit + fuzz suite (no deps)
node server.js --smoke   # boots the server and tests it over real HTTP
node e2e.js              # Playwright end-to-end test of the page
```

## Using the framework

```js
const { createApp, Router, createError } = require('./framework-core.js');
const app = createApp();

app.use((req, res, next) => { console.log(req.method, req.path); next(); });

app.get('/hello/:name', (req, res) => res.json({ hi: req.params.name }));

const api = new Router();
api.get('/time', (req, res) => res.json({ now: Date.now() }));
app.use('/api', api);

app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));

app.listen(3000);
```

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla
JavaScript, no build step and no runtime dependencies (Node's built-in `http`
module only; Playwright is needed just for the optional end-to-end check).
