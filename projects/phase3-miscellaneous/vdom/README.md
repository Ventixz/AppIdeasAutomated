# How to Write Your Own Virtual DOM

> Day 180 of the [AppIdeasAutomated](../../../README.md) routine — the **third**
> project of the **Miscellaneous** subsection of **Source 3**,
> [practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning)
> (_"How to write your own Virtual DOM"_).

A virtual DOM is one idea taken seriously: **describe the UI as a cheap tree of
plain objects, and when state changes, build a new description and reconcile it
against the old one** so that only the handful of real DOM operations that
actually changed ever run. The payoff is that you write UI as a pure function of
state — `view(state)` — and never touch `document` by hand, yet the page still
updates in place instead of being rebuilt on every keystroke.

This build is that whole machinery, and then a little more than the reference
tutorial: hyperscript, realisation, a position-based diff **and** a keyed diff
that moves existing nodes on reorder, full prop/attribute/event reconciliation,
and a classic `state → view → patch` app loop.

The reconciler lives in one dependency-free file,
[`vdom-core.js`](./vdom-core.js). It **never references `document` directly** —
every DOM operation goes through a tiny document-like interface. In a browser
that interface is `window.document`; under Node, where there is no DOM, the core
ships a correct in-memory implementation (`MiniDocument` / `MiniElement` /
`MiniText`), so the full diff/patch algorithm — normally the most
browser-coupled thing imaginable — is **fully unit-testable headless**. The same
file exports a CommonJS module for Node and, loaded as a `<script>`, attaches
`window.VDOM`, so the **exact same code** backs the tests, the terminal demo and
the browser app with no shims.

## The things a correct virtual DOM has to get right

### 1. `h()` — hyperscript that's forgiving about children

`h(type, props, ...children)` returns a vnode: `{ type, props, children, key }`,
where a text node is just a primitive kept in the children array. The factory
does the ergonomic work a real one does: it **flattens nested arrays** (so
`items.map(...)` drops straight in), **drops `null` / `undefined` / booleans**
(so `cond && h(...)` and `cond ? h(...) : null` just work), coerces numbers to
strings, and lifts a `key` out of props. Invalid input — a non-string tag,
array props, a child that's neither vnode nor primitive — throws a named error
rather than producing a quietly broken tree.

### 2. `createElement` realises a vnode, props and all

Turning a vnode into a real node is the easy direction, but props are where the
sharp edges are, and they're handled centrally so the diff can reuse the exact
same logic:

- **events** — a prop like `onClick` / `onInput` becomes
  `addEventListener('click', …)`, and is torn down with `removeEventListener`
  when it changes, so handlers never leak or double-fire;
- **boolean props** — `checked`, `disabled`, `selected`, … are driven as DOM
  properties *and* reflected as attributes, so a checkbox actually toggles;
- **`value`** is set as both attribute and live property so inputs stay
  controlled;
- `className` maps to `class` (and an empty string removes it), `style` accepts
  an object, and `key` / `forceUpdate` are treated as metadata and never written
  to the DOM.

### 3. `changed()` decides patch-vs-replace

The diff's first question for any pair of nodes is: can this be patched in
place, or must it be thrown away and rebuilt? `changed(a, b)` says *replace*
when the two are different kinds (text vs element), different text, a different
tag, or the new node asks for it with `forceUpdate`. Everything else is
patchable, which is what preserves node identity across renders.

### 4. The patch reuses nodes, and removals don't shift indices

`updateElement(parent, newVNode, oldVNode, index)` is the heart of it:

- old missing → **create and append**;
- new missing → **remove** what's at that index;
- `changed()` → **replace** the real node;
- otherwise → **patch props in place** (add the new, remove the gone, re-bind
  the changed) and recurse into children.

The notorious bug in the naive version is removing children by ascending index:
each removal shifts everything after it, so you delete the wrong nodes. Here
surplus trailing children are removed **from the end first**, then the survivors
are patched front-to-back — so indices never shift under the walk. A regression
test pins exactly this (remove two of three; the right one survives, keeping its
node).

### 5. Keyed children — reorder moves nodes instead of rebuilding them

Position-based diffing rebuilds a list when it's reordered, which loses DOM
state (focus, scroll, CSS transitions) and does needless work. When **every**
child on both sides carries a `key`, a keyed algorithm runs instead: old nodes
are indexed by key, each new child reuses (and patches) its node if the key
survived or is created fresh otherwise, nodes are placed in the requested order
with `insertBefore`, and vanished keys are removed. The fuzz suite shuffles,
drops and adds keys over hundreds of runs and asserts both that the final order
is correct **and** that every surviving key kept its exact DOM node.

### 6. `createApp` — the loop that ties it together

`createApp(container, view, initialState)` wires the real pattern: hold the last
vnode tree, and on every `setState` build the new tree from `view(state, api)`
and patch it into the container. Event handlers in the view call `setState`, the
view re-runs, the diff applies the minimum, and the UI stays a pure function of
state. The browser demo and the CLI both run on this identical loop.

## Headless by construction

Because the core talks to an injected document interface, the browser is never
required. `renderToString(vnode)` realises a tree against `MiniDocument` and
serialises it to HTML (server-side rendering), and the whole reconciler can be
driven, asserted and fuzzed in Node. The fuzz tests build two random trees,
patch the first into the second, and check the result is **byte-identical to a
from-scratch build of the second** — the strongest statement of correctness a
diff can make.

## Try it

**Open the demo:** open [`index.html`](./index.html) in a browser (no server
needed — it's all static). Use the counter, add todos, toggle/remove/filter
them, and watch the live state tree and the "DOM mutations on the last render"
counter — a few ops per update, not a full rebuild.

**Run the terminal demo (headless, no browser):**

```bash
node cli.js            # SSR + reconciliation (node-reuse) + app-loop demos
node cli.js ssr        # just the server-side render example
node cli.js reconcile  # just the patch / node-reuse example
node cli.js app        # just the state → view → patch loop
```

**Run the checks:**

```bash
node tests.js          # unit + fuzz suite against MiniDOM (no deps) — ~4000 assertions
node e2e.js            # Playwright end-to-end test of the browser demo
```

## Using the library

```js
const { h, createApp, renderToString } = require('./vdom-core.js');

// A view is a pure function of state.
const view = (state, api) =>
  h('div', null,
    h('span', { className: 'count' }, String(state.count)),
    h('button', { onClick: () => api.setState((s) => ({ count: s.count + 1 })) }, '+'),
    h('ul', null, state.items.map((it) => h('li', { key: it }, it)))
  );

// In the browser: mount into a container and let state changes patch the DOM.
const app = createApp(document.getElementById('root'), view, { count: 0, items: ['a'] });
app.setState((s) => ({ ...s, count: 5 }));   // only the <span> text is touched

// In Node: render any tree straight to an HTML string.
renderToString(h('h1', { id: 'x' }, 'hello')); // '<h1 id="x">hello</h1>'
```

## Notes

Part of an automated daily routine — see the
[repository README](../../../README.md) for what that means. Vanilla
JavaScript, no build step and no runtime dependencies (Playwright is needed just
for the optional end-to-end check).
