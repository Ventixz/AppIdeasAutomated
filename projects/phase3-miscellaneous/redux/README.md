# Build Yourself a Redux

> Day 179 of the [AppIdeasAutomated](../../../README.md) routine — the **second**
> project of the **Miscellaneous** subsection of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning)
> (_"Build Yourself a Redux"_).

Redux fits on a napkin — "state is a reducer applied to a stream of actions" —
and the napkin version really is about fifteen lines. But the reason Redux is
*trusted* isn't the fifteen lines; it's the dozen invariants it enforces around
them: you can't dispatch inside a reducer, you can't read state while reducing,
a listener you remove mid-notification mustn't corrupt the pass that's already
running, a reducer that quietly returns `undefined` must fail loudly instead of
poisoning the tree, and an action that isn't a plain object with a string
`type` must be rejected at the door. This build is the whole public API —
`createStore`, `combineReducers`, `applyMiddleware`, `compose`,
`bindActionCreators` — written to honour **all** of those, because that's the
part a fifteen-line gist leaves out and the part that's either right or quietly
broken.

The entire thing is one dependency-free, DOM-free file,
[`redux-core.js`](./redux-core.js). It exports a CommonJS module for Node and,
loaded as a `<script>`, attaches `window.Redux` — so the **exact same code**
backs the unit tests, the terminal app, and the browser demo with no shims.

## The things a correct Redux has to get right

### 1. The store is a closure, and its guards are what make it safe

`createStore` keeps `currentState`, the listener list and an `isDispatching`
flag in a closure. Those three guards are the whole contract: `getState()`,
`subscribe()` and `dispatch()` all **throw** if called while a reducer is
running (a reducer that dispatches would loop; one that reads the store is
reading a half-built tree), and `isDispatching` is reset in a `finally` so a
reducer that *throws* still leaves the store usable. Every entry point also
validates its argument: `dispatch` rejects anything that isn't a plain object
(`kindOf` names the type in the error — "you may need redux-thunk to dispatch a
function"), rejects an `undefined` or non-string `type`, and `subscribe`
rejects a non-function listener.

### 2. Listeners are copy-on-write, so mutating during a notification is safe

The classic Redux trap: a listener that unsubscribes another listener (or
itself) while the store is notifying. If you iterate the live array and splice
it at the same time, you skip listeners or crash. The store keeps
`currentListeners` and `nextListeners`; `subscribe`/`unsubscribe` clone into
`nextListeners` before mutating, and `dispatch` snapshots the list before the
loop. The upshot, which the tests pin down exactly: a listener added **during**
a dispatch doesn't fire in that pass but does in the next, and a listener
removed during a dispatch still gets that pass's call, then is gone.

### 3. `combineReducers` is about reference equality, not just merging

Splitting state by key is the easy half. The half that matters is that the
combined reducer returns the **same state object** when nothing changed — that
reference stability is what lets a UI layer skip re-rendering with a cheap
`===`. So `combination` tracks `hasChanged` across every slice and returns the
previous `state` untouched if every slice came back identical (and treats a key
that lost its reducer as a change). It also enforces the shape rules up front:
a slice that returns `undefined` on init, or that returns `undefined` when
**probed with a random private action** (the check that catches reducers which
try to handle `@@redux/*` types themselves), throws a precise, named error —
while `null` is accepted as a legal slice value.

### 4. `applyMiddleware` is an enhancer that rewrites `dispatch`

`applyMiddleware` doesn't live beside `createStore`; it **wraps** it — it's a
store enhancer, the third argument `createStore` hands control to. Each
middleware is `({ getState, dispatch }) => next => action => …`, and they're
stacked with `compose` so the first listed is the outermost. Two subtleties the
build gets right: the `dispatch` handed to middleware is a late-bound
indirection (`(action) => dispatch(action)`) so a middleware that dispatches
re-enters the **whole** chain rather than skipping its peers, and dispatching
*during* middleware construction throws, because the chain isn't assembled yet.
That one abstraction is enough to build redux-thunk in a single line — the demo
and tests do.

### 5. `compose`, `bindActionCreators`, `replaceReducer`, observable interop

`compose(f, g, h)` is `(...a) => f(g(h(...a)))` — right-to-left, identity for
zero functions, pass-through for one. `bindActionCreators` wraps creators so
calling them dispatches, for one function or an object of them.
`replaceReducer` swaps the reducer and re-seeds it (hot-reloading / code
splitting). And the store is a minimal TC39 observable (`store[Symbol.observable]()`)
so it can feed RxJS and friends: subscribing emits the current state, then one
value per change.

## Files

| File | What it is |
| --- | --- |
| [`redux-core.js`](./redux-core.js) | The whole library — `createStore` (with every guard), `combineReducers`, `applyMiddleware`, `compose`, `bindActionCreators`, observable interop, plus `isPlainObject`/`kindOf` helpers. No DOM, no deps. CommonJS + `window.Redux`. |
| [`tests.js`](./tests.js) | **9,600+ dependency-free assertions** driving every behaviour and every documented trap above, plus three loop-heavy fuzz runs (1,500 randomized dispatch sequences checked against a reference model, 1,500 `compose` chains vs. hand-applied composition, 1,000 middleware stacks) that dominate the count. |
| [`index.html`](./index.html) + [`app.js`](./app.js) | A browser demo: a counter slice and a todo slice under one `combineReducers`, a logger + thunk via `applyMiddleware`, bound action creators, a filter, a live state-tree view and an action log. `app.js` holds **no state** — the DOM is re-rendered purely from `getState()` in one `subscribe()`. |
| [`cli.js`](./cli.js) | A terminal todo app on the same store, with an **undoable** reducer-enhancer (undo/redo history). `--smoke` runs a scripted, asserted session non-interactively. |
| [`e2e.js`](./e2e.js) | A Playwright check that the real page dispatches from every control and that the DOM and `window.__store.getState()` agree — counter, async thunk, add/toggle/remove todo, and filtering without state loss. |

## Try it

**Open the demo:** open [`index.html`](./index.html) in a browser (no server
needed — it's all static). Click the counter, add todos, toggle and filter
them, and watch the live state tree and action log update.

**Run the terminal app:**

```bash
node cli.js            # interactive: add / toggle / rm / clear / filter / undo / quit
node cli.js --smoke    # scripted, asserted session (exits non-zero on mismatch)
```

**Run the checks:**

```bash
node tests.js          # the library's unit + fuzz suite (no deps)
node cli.js --smoke    # end-to-end over the store + middleware + undoable enhancer
node e2e.js            # Playwright end-to-end test of the browser demo
```

## Using the library

```js
const {
  createStore,
  combineReducers,
  applyMiddleware,
  bindActionCreators,
} = require('./redux-core.js');

const counter = (state = 0, action) =>
  action.type === 'INC' ? state + 1 : state;

const thunk = (store) => (next) => (action) =>
  typeof action === 'function' ? action(store.dispatch, store.getState) : next(action);

const store = createStore(
  combineReducers({ counter }),
  applyMiddleware(thunk)
);

store.subscribe(() => console.log(store.getState()));

const actions = bindActionCreators({ inc: () => ({ type: 'INC' }) }, store.dispatch);
actions.inc();                      // logs { counter: 1 }
store.dispatch((d) => d({ type: 'INC' })); // thunk: logs { counter: 2 }
```

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla
JavaScript, no build step and no runtime dependencies (Playwright is needed
just for the optional end-to-end check).
