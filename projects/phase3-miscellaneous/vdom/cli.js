#!/usr/bin/env node
'use strict';

/*
 * cli.js — drive the from-scratch virtual DOM entirely headless.
 *
 * There is no browser here: everything runs against the in-memory MiniDOM that
 * ships in vdom-core.js. This demonstrates three things the virtual DOM is for:
 *
 *   1. SSR            — render a vnode tree straight to an HTML string.
 *   2. Reconciliation — patch an old tree into a new one and show that only the
 *                       changed nodes are touched (node identity is preserved).
 *   3. An app loop    — run createApp() with simulated events and watch the
 *                       rendered HTML track state.
 *
 * Usage:
 *   node cli.js              # run the full demo
 *   node cli.js ssr          # just the SSR example
 *   node cli.js reconcile    # just the reconciliation / node-reuse example
 *   node cli.js app          # just the app-loop example
 */

const {
  h,
  createElement,
  updateElement,
  mount,
  createApp,
  renderToString,
  toHTML,
  MiniDocument,
} = require('./vdom-core.js');

function line() {
  console.log('-'.repeat(64));
}

// --- 1) SSR ---------------------------------------------------------------
function demoSSR() {
  console.log('\n[1] Server-side render — vnode tree → HTML string\n');
  const page = h('article', { className: 'post' },
    h('h1', null, 'Virtual DOM from scratch'),
    h('p', null, 'This HTML was produced with ', h('code', null, 'renderToString'), ', no browser.'),
    h('ul', null,
      ['describe', 'diff', 'patch'].map((step, i) => h('li', { key: step }, `${i + 1}. ${step}`))
    )
  );
  console.log(renderToString(page));
}

// --- 2) reconciliation ----------------------------------------------------
function demoReconcile() {
  console.log('\n[2] Reconciliation — patch old → new, reuse untouched nodes\n');

  const view = (state) =>
    h('div', { id: 'app' },
      h('h2', { className: state.urgent ? 'title urgent' : 'title' }, state.title),
      h('ul', null,
        state.todos.map((t) =>
          h('li', { key: t.id, className: t.done ? 'done' : '' }, t.text)
        )
      )
    );

  const root = MiniDocument.createRoot();
  const a = view({
    title: 'Groceries',
    urgent: false,
    todos: [
      { id: 1, text: 'milk', done: false },
      { id: 2, text: 'bread', done: false },
      { id: 3, text: 'eggs', done: false },
    ],
  });
  mount(a, root, MiniDocument);
  console.log('before:');
  console.log('  ' + toHTML(root.childNodes[0]));

  // Capture node identities before patching.
  const appEl = root.childNodes[0];
  const ul = appEl.childNodes[1];
  const liMilk = ul.childNodes[0];

  const b = view({
    title: 'Groceries',
    urgent: true, // only the <h2> class changes
    todos: [
      { id: 2, text: 'bread', done: true }, // reordered + toggled
      { id: 1, text: 'milk', done: false },
      { id: 4, text: 'butter', done: false }, // new
    ],
  });
  updateElement(root, b, a, 0, MiniDocument);

  console.log('after :');
  console.log('  ' + toHTML(root.childNodes[0]));

  line();
  console.log('node reuse checks (what the diff bought us):');
  console.log('  <div#app> reused ............ ' + (root.childNodes[0] === appEl));
  console.log('  <ul> reused ................. ' + (appEl.childNodes[1] === ul));
  console.log('  "milk" <li> reused & moved .. ' + (ul.childNodes.indexOf(liMilk) === 1));
  console.log('  <h2> class is now "urgent" .. ' + (appEl.childNodes[0].getAttribute('class') === 'title urgent'));
}

// --- 3) app loop ----------------------------------------------------------
function demoApp() {
  console.log('\n[3] App loop — state → view → patch, driven by simulated events\n');

  const root = MiniDocument.createRoot();
  const view = (state, api) =>
    h('div', { id: 'counter' },
      h('span', { className: 'value' }, String(state.count)),
      h('button', {
        className: 'inc',
        onClick: () => api.setState((s) => ({ ...s, count: s.count + 1 })),
      }, '+'),
      h('button', {
        className: 'dec',
        onClick: () => api.setState((s) => ({ ...s, count: s.count - 1 })),
      }, '-')
    );

  const app = createApp(root, view, { count: 0 }, MiniDocument);
  const html = () => toHTML(root.childNodes[0]);
  const btn = (cls) => root.querySelector('.' + cls);

  console.log('start:        ' + html());
  btn('inc').dispatchEvent('click');
  btn('inc').dispatchEvent('click');
  btn('inc').dispatchEvent('click');
  console.log('after +++ :   ' + html());
  btn('dec').dispatchEvent('click');
  console.log('after - :     ' + html());
  console.log('final state:  ' + JSON.stringify(app.getState()));
}

function main() {
  const which = process.argv[2];
  line();
  console.log('Virtual DOM — headless demo (MiniDOM, no browser)');
  line();
  if (!which || which === 'ssr') demoSSR();
  if (!which || which === 'reconcile') demoReconcile();
  if (!which || which === 'app') demoApp();
  line();
  console.log('Done.');
}

main();
