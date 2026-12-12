'use strict';

/*
 * tests.js — a dependency-free assertion suite for vdom-core.js.
 *
 * Runs under plain Node: `node tests.js`. No test framework. The whole
 * diff/patch algorithm is exercised against the in-memory MiniDOM that ships
 * with the core, so every reconciliation path — create, remove, replace, prop
 * add/remove/change, event listener add/remove, positional children, keyed
 * children and reordering — is checked by asserting on the resulting DOM tree.
 * Fuzz runs that reconcile random trees against a from-scratch rebuild and
 * compare the serialised HTML dominate the assertion count.
 */

const VDOM = require('./vdom-core.js');
const {
  h,
  createElement,
  updateElement,
  patch,
  mount,
  createApp,
  renderToString,
  toHTML,
  MiniDocument,
  MiniElement,
  MiniText,
  __internals,
} = VDOM;

let passed = 0;
let failed = 0;
const failures = [];

function assert(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(msg);
    if (failures.length <= 40) console.error('  ✗ ' + msg);
  }
}
function eq(a, b, msg) {
  assert(a === b, `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`);
}
function deepEq(a, b, msg) {
  assert(
    JSON.stringify(a) === JSON.stringify(b),
    `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`
  );
}
function throws(fn, matcher, msg) {
  let threw = false;
  let err;
  try {
    fn();
  } catch (e) {
    threw = true;
    err = e;
  }
  if (!threw) {
    assert(false, `${msg} — expected a throw, none happened`);
    return;
  }
  if (matcher instanceof RegExp) {
    assert(matcher.test(err.message), `${msg} — message "${err.message}" !~ ${matcher}`);
  } else {
    assert(true, msg);
  }
}

function root() {
  return MiniDocument.createRoot();
}

// =========================================================================
// 1) h() — vnode construction
// =========================================================================
(function hBasics() {
  const v = h('div', { id: 'a', className: 'x' }, 'hello');
  eq(v.type, 'div', 'h: type');
  eq(v.props.id, 'a', 'h: props.id');
  eq(v.children.length, 1, 'h: one child');
  eq(v.children[0], 'hello', 'h: text child kept as string');

  // number child coerced to string
  const n = h('span', null, 1, 2, 3);
  deepEq(n.children, ['1', '2', '3'], 'h: numbers coerced to strings');

  // null props allowed
  const p = h('p');
  deepEq(p.props, {}, 'h: missing props => {}');
  eq(p.children.length, 0, 'h: no children');

  // nested arrays flattened
  const list = h('ul', null, [h('li', null, 'a'), h('li', null, 'b')], h('li', null, 'c'));
  eq(list.children.length, 3, 'h: nested array of children flattened');

  // null / false / true / undefined children dropped
  const cond = h('div', null, null, false, undefined, true, 'keep', 0);
  deepEq(cond.children, ['keep', '0'], 'h: falsy-ish children dropped except 0 (number)');

  // key lifted out
  const k = h('li', { key: 'id-7' }, 'x');
  eq(k.key, 'id-7', 'h: key extracted');

  // invalid type / props / child
  throws(() => h(123), /type must be/, 'h: non-string type throws');
  throws(() => h('div', []), /props must be/, 'h: array props throws');
  throws(() => h('div', null, { not: 'a vnode' }), /invalid child/, 'h: bad child throws');
})();

// =========================================================================
// 2) createElement — realising vnodes
// =========================================================================
(function createElementBasics() {
  const el = createElement(h('div', { id: 'main', className: 'box' }, 'hi'), MiniDocument);
  eq(el.type, 'div', 'createElement: tag');
  eq(el.getAttribute('id'), 'main', 'createElement: id attr');
  eq(el.getAttribute('class'), 'box', 'createElement: className -> class');
  eq(el.childNodes.length, 1, 'createElement: one child');
  eq(el.childNodes[0].nodeType, 3, 'createElement: text node type');
  eq(el.textContent, 'hi', 'createElement: textContent');

  const text = createElement('just text', MiniDocument);
  eq(text.nodeType, 3, 'createElement: bare string => text node');
  eq(text.textContent, 'just text', 'createElement: text content');

  // boolean props
  const cb = createElement(h('input', { type: 'checkbox', checked: true }), MiniDocument);
  eq(cb.getAttribute('checked'), '', 'createElement: boolean prop set as empty attr');
  eq(cb.checked, true, 'createElement: checked property mirrored');

  const cb2 = createElement(h('input', { type: 'checkbox', checked: false }), MiniDocument);
  eq(cb2.getAttribute('checked'), null, 'createElement: false boolean prop absent');

  // style object
  const styled = createElement(h('div', { style: { color: 'red', backgroundColor: 'blue' } }), MiniDocument);
  eq(styled.getAttribute('style'), 'color: red; background-color: blue', 'createElement: style object serialised');

  // nested tree depth
  const tree = h('ul', null, h('li', null, h('a', { href: '#' }, 'link')));
  const nodeTree = createElement(tree, MiniDocument);
  eq(nodeTree.childNodes[0].childNodes[0].getAttribute('href'), '#', 'createElement: deep nesting');
})();

// =========================================================================
// 3) renderToString / toHTML — SSR
// =========================================================================
(function ssr() {
  eq(
    renderToString(h('div', { id: 'a' }, h('span', null, 'hi'), '!')),
    '<div id="a"><span>hi</span>!</div>',
    'ssr: basic element'
  );
  eq(renderToString(h('br')), '<br>', 'ssr: void element has no close tag');
  eq(renderToString(h('input', { type: 'text', value: 'v' })), '<input type="text" value="v">', 'ssr: void input with attrs');
  eq(
    renderToString(h('p', null, '<b>&"')),
    '<p>&lt;b&gt;&amp;"</p>',
    'ssr: text escaped'
  );
  eq(
    renderToString(h('a', { title: 'x"y' }, 'z')),
    '<a title="x&quot;y">z</a>',
    'ssr: attribute value escaped'
  );
  eq(
    renderToString(h('input', { disabled: true })),
    '<input disabled>',
    'ssr: boolean attr rendered bare'
  );
})();

// =========================================================================
// 4) mount + first render
// =========================================================================
(function mountFirst() {
  const r = root();
  mount(h('div', { id: 'x' }, 'hello'), r, MiniDocument);
  eq(r.childNodes.length, 1, 'mount: one child appended');
  eq(toHTML(r.childNodes[0]), '<div id="x">hello</div>', 'mount: rendered html');
})();

// =========================================================================
// 5) updateElement — the core diff/patch paths
// =========================================================================
(function patchAppendRemoveReplace() {
  // append (oldVNode null)
  const r = root();
  updateElement(r, h('p', null, 'a'), null, 0, MiniDocument);
  eq(r.childNodes.length, 1, 'patch: appended when old is null');
  eq(r.childNodes[0].type, 'p', 'patch: appended node is <p>');

  // remove (newVNode null)
  updateElement(r, null, h('p', null, 'a'), 0, MiniDocument);
  eq(r.childNodes.length, 0, 'patch: removed when new is null');

  // replace (type change)
  const r2 = root();
  const first = h('div', null, 'x');
  mount(first, r2, MiniDocument);
  const firstNode = r2.childNodes[0];
  updateElement(r2, h('span', null, 'x'), first, 0, MiniDocument);
  eq(r2.childNodes[0].type, 'span', 'patch: replaced div with span');
  assert(r2.childNodes[0] !== firstNode, 'patch: replace created a new node');

  // text change => replace of text node
  const r3 = root();
  const t1 = h('p', null, 'one');
  mount(t1, r3, MiniDocument);
  updateElement(r3, h('p', null, 'two'), t1, 0, MiniDocument);
  eq(r3.childNodes[0].textContent, 'two', 'patch: text child updated');
})();

(function patchKeepsNodeIdentity() {
  // Patching props/children of the same element must NOT recreate the element.
  const r = root();
  const a = h('div', { id: 'keep', className: 'one' }, h('span', null, 'x'));
  mount(a, r, MiniDocument);
  const divNode = r.childNodes[0];
  const spanNode = divNode.childNodes[0];

  const b = h('div', { id: 'keep', className: 'two' }, h('span', null, 'y'));
  updateElement(r, b, a, 0, MiniDocument);

  assert(r.childNodes[0] === divNode, 'patch: same-type element reused (not recreated)');
  assert(divNode.childNodes[0] === spanNode, 'patch: same-type child reused');
  eq(divNode.getAttribute('class'), 'two', 'patch: class attribute updated in place');
  eq(spanNode.textContent, 'y', 'patch: child text updated in place');
})();

(function patchProps() {
  const r = root();
  const a = h('a', { href: '#a', title: 'old', 'data-x': '1' }, 'link');
  mount(a, r, MiniDocument);
  const node = r.childNodes[0];

  const b = h('a', { href: '#b', 'data-y': '2' }, 'link'); // title removed, data-x removed, data-y added, href changed
  updateElement(r, b, a, 0, MiniDocument);

  eq(node.getAttribute('href'), '#b', 'props: changed href');
  eq(node.getAttribute('title'), null, 'props: removed title');
  eq(node.getAttribute('data-x'), null, 'props: removed data-x');
  eq(node.getAttribute('data-y'), '2', 'props: added data-y');
})();

(function patchBooleanProps() {
  const r = root();
  const a = h('input', { type: 'checkbox', checked: false });
  mount(a, r, MiniDocument);
  const node = r.childNodes[0];
  eq(node.checked, false, 'bool: starts unchecked');

  updateElement(r, h('input', { type: 'checkbox', checked: true }), a, 0, MiniDocument);
  eq(node.checked, true, 'bool: toggled checked true');
  eq(node.getAttribute('checked'), '', 'bool: checked attr present');

  updateElement(r, h('input', { type: 'checkbox', checked: false }), h('input', { type: 'checkbox', checked: true }), 0, MiniDocument);
  eq(node.checked, false, 'bool: toggled checked false');
  eq(node.getAttribute('checked'), null, 'bool: checked attr gone');
})();

(function patchEventListeners() {
  const r = root();
  let countA = 0;
  let countB = 0;
  const handlerA = () => countA++;
  const handlerB = () => countB++;

  const a = h('button', { onClick: handlerA }, 'x');
  mount(a, r, MiniDocument);
  const node = r.childNodes[0];

  node.dispatchEvent('click');
  eq(countA, 1, 'events: handler A fires');

  // swap handler
  updateElement(r, h('button', { onClick: handlerB }, 'x'), a, 0, MiniDocument);
  node.dispatchEvent('click');
  eq(countA, 1, 'events: old handler removed (A did not fire again)');
  eq(countB, 1, 'events: new handler B fires');

  // remove handler entirely
  updateElement(r, h('button', {}, 'x'), h('button', { onClick: handlerB }, 'x'), 0, MiniDocument);
  node.dispatchEvent('click');
  eq(countB, 1, 'events: handler removed, B did not fire again');

  // same handler reference across renders must NOT double-register
  let countC = 0;
  const handlerC = () => countC++;
  const r2 = root();
  const v1 = h('button', { onClick: handlerC }, 'y');
  mount(v1, r2, MiniDocument);
  const btn = r2.childNodes[0];
  updateElement(r2, h('button', { onClick: handlerC }, 'z'), v1, 0, MiniDocument);
  btn.dispatchEvent('click');
  eq(countC, 1, 'events: identical handler ref not re-registered (fires once)');
})();

// =========================================================================
// 6) positional children reconciliation
// =========================================================================
(function positionalChildren() {
  // grow
  const r = root();
  const a = h('ul', null, h('li', null, '1'));
  mount(a, r, MiniDocument);
  const ul = r.childNodes[0];
  const firstLi = ul.childNodes[0];

  const b = h('ul', null, h('li', null, '1'), h('li', null, '2'), h('li', null, '3'));
  updateElement(r, b, a, 0, MiniDocument);
  eq(ul.childNodes.length, 3, 'children: grew to 3');
  assert(ul.childNodes[0] === firstLi, 'children: first li reused when growing');
  eq(ul.childNodes[2].textContent, '3', 'children: appended third li');

  // shrink
  const c = h('ul', null, h('li', null, '1'));
  updateElement(r, c, b, 0, MiniDocument);
  eq(ul.childNodes.length, 1, 'children: shrank to 1');
  assert(ul.childNodes[0] === firstLi, 'children: first li still reused when shrinking');

  // shrink to zero
  const d = h('ul', null);
  updateElement(r, d, c, 0, MiniDocument);
  eq(ul.childNodes.length, 0, 'children: shrank to 0');
})();

(function removalIndexShiftRegression() {
  // The classic bug: removing from the middle shifts indices. We remove the
  // *last two* of three — result must be exactly the first.
  const r = root();
  const a = h('ul', null, h('li', null, 'a'), h('li', null, 'b'), h('li', null, 'c'));
  mount(a, r, MiniDocument);
  const ul = r.childNodes[0];
  const liA = ul.childNodes[0];

  const b = h('ul', null, h('li', null, 'a'));
  updateElement(r, b, a, 0, MiniDocument);
  eq(ul.childNodes.length, 1, 'removal: exactly one child left');
  eq(ul.childNodes[0].textContent, 'a', 'removal: the surviving child is "a"');
  assert(ul.childNodes[0] === liA, 'removal: surviving child kept its node');
})();

// =========================================================================
// 7) keyed children reconciliation
// =========================================================================
(function keyedReorder() {
  const r = root();
  const mk = (keys) => h('ul', null, keys.map((k) => h('li', { key: k }, 'item-' + k)));
  const a = mk(['a', 'b', 'c']);
  mount(a, r, MiniDocument);
  const ul = r.childNodes[0];
  const nodeA = ul.childNodes[0];
  const nodeB = ul.childNodes[1];
  const nodeC = ul.childNodes[2];

  // reverse order
  const b = mk(['c', 'b', 'a']);
  updateElement(r, b, a, 0, MiniDocument);
  eq(ul.childNodes.length, 3, 'keyed: still three');
  eq(ul.childNodes[0].textContent, 'item-c', 'keyed: c first after reverse');
  eq(ul.childNodes[2].textContent, 'item-a', 'keyed: a last after reverse');
  assert(ul.childNodes[0] === nodeC, 'keyed: node C moved, not recreated');
  assert(ul.childNodes[1] === nodeB, 'keyed: node B reused');
  assert(ul.childNodes[2] === nodeA, 'keyed: node A moved, not recreated');

  // insert in the middle
  const c = mk(['c', 'x', 'b', 'a']);
  updateElement(r, c, b, 0, MiniDocument);
  eq(ul.childNodes.length, 4, 'keyed: inserted one => four');
  eq(ul.childNodes[1].textContent, 'item-x', 'keyed: x inserted at index 1');
  assert(ul.childNodes[0] === nodeC, 'keyed: C still the same node after insert');

  // remove from the middle
  const d = mk(['c', 'a']);
  updateElement(r, d, c, 0, MiniDocument);
  eq(ul.childNodes.length, 2, 'keyed: removed down to two');
  eq(ul.childNodes[0].textContent, 'item-c', 'keyed: c still first');
  eq(ul.childNodes[1].textContent, 'item-a', 'keyed: a now second');
  assert(ul.childNodes[0] === nodeC, 'keyed: C preserved across remove');
  assert(ul.childNodes[1] === nodeA, 'keyed: A preserved across remove');
})();

(function keyedPatchesContents() {
  // A keyed node that stays but whose contents change should be patched in place.
  const r = root();
  const mk = (data) => h('ul', null, data.map((d) => h('li', { key: d.k, className: d.c }, d.t)));
  const a = mk([{ k: '1', c: 'old', t: 'A' }, { k: '2', c: 'old', t: 'B' }]);
  mount(a, r, MiniDocument);
  const ul = r.childNodes[0];
  const li1 = ul.childNodes[0];

  const b = mk([{ k: '1', c: 'new', t: 'AA' }, { k: '2', c: 'old', t: 'B' }]);
  updateElement(r, b, a, 0, MiniDocument);
  assert(ul.childNodes[0] === li1, 'keyed-patch: node 1 reused');
  eq(li1.getAttribute('class'), 'new', 'keyed-patch: class patched in place');
  eq(li1.textContent, 'AA', 'keyed-patch: text patched in place');
})();

// =========================================================================
// 8) createApp — the state → view → patch loop
// =========================================================================
(function appLoop() {
  const r = root();
  const view = (state, api) =>
    h('div', null,
      h('span', { className: 'count' }, String(state.count)),
      h('button', { className: 'inc', onClick: () => api.setState((s) => ({ ...s, count: s.count + 1 })) }, '+'),
      h('ul', null, state.items.map((it) => h('li', { key: it }, it)))
    );
  const app = createApp(r, view, { count: 0, items: ['x'] }, MiniDocument);

  const span = () => r.querySelector('.count');
  eq(span().textContent, '0', 'app: initial count 0');
  const spanNode = span();

  r.querySelector('.inc').dispatchEvent('click');
  eq(app.getState().count, 1, 'app: state incremented');
  eq(span().textContent, '1', 'app: rendered count updated');
  assert(span() === spanNode, 'app: count span reused across renders (vdom diff worked)');

  app.setState((s) => ({ ...s, items: ['x', 'y', 'z'] }));
  eq(r.querySelectorAll('li').length, 3, 'app: list grew to 3 via keyed children');
})();

// =========================================================================
// 9) changed() unit checks
// =========================================================================
(function changedUnit() {
  const { changed } = __internals;
  assert(changed('a', 'b') === true, 'changed: different text');
  assert(changed('a', 'a') === false, 'changed: same text');
  assert(changed('a', h('div', null)) === true, 'changed: text vs element');
  assert(changed(h('div', null), h('span', null)) === true, 'changed: different tag');
  assert(changed(h('div', null), h('div', null)) === false, 'changed: same tag');
  assert(changed(h('div', { forceUpdate: true }), h('div', null)) === true, 'changed: forceUpdate forces replace');
})();

// =========================================================================
// 10) fuzz — reconcile random trees, compare against a fresh rebuild
// =========================================================================
(function fuzzReconcile() {
  // Deterministic PRNG so failures reproduce.
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const tags = ['div', 'span', 'p', 'b', 'i', 'section'];

  // Build a random vnode tree up to `depth`.
  const makeTree = (depth) => {
    const tag = pick(tags);
    const props = {};
    if (rand() < 0.5) props.id = 'id' + Math.floor(rand() * 5);
    if (rand() < 0.5) props.className = 'c' + Math.floor(rand() * 5);
    if (rand() < 0.3) props['data-n'] = String(Math.floor(rand() * 100));
    const children = [];
    const n = Math.floor(rand() * 4);
    for (let i = 0; i < n; i++) {
      if (depth <= 0 || rand() < 0.5) {
        children.push('t' + Math.floor(rand() * 10));
      } else {
        children.push(makeTree(depth - 1));
      }
    }
    return h(tag, props, children);
  };

  const RUNS = 1500;
  for (let run = 0; run < RUNS; run++) {
    const a = makeTree(3);
    const b = makeTree(3);

    // Path 1: build A then patch it into B.
    const r = root();
    mount(a, r, MiniDocument);
    updateElement(r, b, a, 0, MiniDocument);
    const patchedHTML = toHTML(r.childNodes[0]);

    // Path 2: build B from scratch.
    const fresh = toHTML(createElement(b, MiniDocument));

    eq(patchedHTML, fresh, `fuzz ${run}: patched tree equals a fresh build of B`);
  }
})();

(function fuzzKeyedReorder() {
  let seed = 98765;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  // Shuffle a copy of an array.
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const RUNS = 800;
  for (let run = 0; run < RUNS; run++) {
    const universe = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const n = 1 + Math.floor(rand() * universe.length);
    const keysA = shuffle(universe).slice(0, n);
    // New set: drop some, add some, reorder.
    let keysB = shuffle(keysA).filter(() => rand() > 0.25);
    shuffle(universe).forEach((k) => {
      if (!keysB.includes(k) && rand() < 0.3) keysB.push(k);
    });
    if (keysB.length === 0) keysB = [universe[0]];

    const mk = (keys) =>
      h('ul', null, keys.map((k) => h('li', { key: k }, 'v-' + k)));

    const r = root();
    const a = mk(keysA);
    mount(a, r, MiniDocument);
    // record the node for each surviving key to prove reuse
    const ul = r.childNodes[0];
    const nodeByKey = {};
    keysA.forEach((k, i) => (nodeByKey[k] = ul.childNodes[i]));

    const b = mk(keysB);
    updateElement(r, b, a, 0, MiniDocument);

    // 1) order + contents correct
    eq(ul.childNodes.length, keysB.length, `keyed-fuzz ${run}: child count matches`);
    let orderOk = true;
    for (let i = 0; i < keysB.length; i++) {
      if (ul.childNodes[i].textContent !== 'v-' + keysB[i]) orderOk = false;
    }
    assert(orderOk, `keyed-fuzz ${run}: children in requested key order`);

    // 2) surviving keys kept their exact DOM node (moved, not recreated)
    let reuseOk = true;
    keysB.forEach((k, i) => {
      if (nodeByKey[k] && ul.childNodes[i] !== nodeByKey[k]) reuseOk = false;
    });
    assert(reuseOk, `keyed-fuzz ${run}: surviving keys reused their node`);
  }
})();

// =========================================================================
// Summary
// =========================================================================
console.log('\n----------------------------------------');
console.log(`PASSED: ${passed}`);
console.log(`FAILED: ${failed}`);
if (failed > 0) {
  console.log('\nFirst failures:');
  failures.slice(0, 40).forEach((f) => console.log('  - ' + f));
  process.exit(1);
} else {
  console.log('All assertions passed. ✓');
}
