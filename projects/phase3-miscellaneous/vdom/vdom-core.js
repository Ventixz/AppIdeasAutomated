'use strict';

/*
 * vdom-core.js — a from-scratch Virtual DOM, following (and going a little
 * beyond) the classic "How to write your own Virtual DOM" tutorial.
 *
 * The whole idea of a virtual DOM is this: describing UI as a cheap tree of
 * plain objects, then, when state changes, building a *new* description and
 * reconciling it against the old one so that only the handful of real DOM
 * operations that actually changed get applied. This file is that machinery:
 *
 *   h(type, props, ...children)          build a virtual node (vnode)
 *   createElement(vnode, doc)            realise a vnode into a real DOM node
 *   patch(parent, newVNode, oldVNode)    diff two vnode trees, mutate the DOM
 *   mount(vnode, container)              first render into an empty container
 *
 * The reconciler never touches `document` directly: every DOM operation goes
 * through a tiny document-like interface (createElement, createTextNode and the
 * node methods appendChild / insertBefore / removeChild / replaceChild /
 * setAttribute / removeAttribute / addEventListener / removeEventListener).
 * In a browser that interface is `window.document`. Under Node there is no DOM,
 * so this file ships a correct, dependency-free in-memory implementation
 * (MiniDocument / MiniElement / MiniText) and the full diff/patch algorithm is
 * exercised against it in tests. That is what makes a virtual DOM — normally
 * the most browser-coupled thing imaginable — fully unit-testable headless.
 *
 * Exported as a CommonJS module for Node (tests, CLI) and, when loaded as a
 * plain <script>, attached to window.VDOM so the browser demo uses the identical
 * code.
 */

// =========================================================================
// vnode construction — h()
// =========================================================================

/*
 * A vnode is either:
 *   - a text node: a primitive (string / number), kept as-is, or
 *   - an element node: { type, props, children, key }
 * where `type` is a tag name string, `props` is a plain object of attributes /
 * event handlers, and `children` is a flat array of vnodes.
 *
 * h() is the hyperscript factory. It is deliberately forgiving about children:
 * nested arrays are flattened (so `list.map(...)` just works), and null /
 * undefined / boolean children are dropped (so `cond && h(...)` just works).
 */
function h(type, props, ...rest) {
  if (typeof type !== 'string') {
    throw new TypeError(
      `h(type, ...): type must be a tag-name string, got ${kindOf(type)}`
    );
  }
  props = props == null ? {} : props;
  if (typeof props !== 'object' || Array.isArray(props)) {
    throw new TypeError(
      `h(${JSON.stringify(type)}, props, ...): props must be a plain object or null, got ${kindOf(props)}`
    );
  }

  const children = [];
  const add = (c) => {
    if (c === null || c === undefined || c === false || c === true) return;
    if (Array.isArray(c)) {
      c.forEach(add);
      return;
    }
    if (typeof c === 'string' || typeof c === 'number') {
      children.push(String(c));
      return;
    }
    if (isVNode(c)) {
      children.push(c);
      return;
    }
    throw new TypeError(`h(): invalid child of kind ${kindOf(c)}`);
  };
  rest.forEach(add);

  return {
    type,
    props,
    children,
    key: props.key === undefined ? undefined : props.key,
  };
}

function isVNode(v) {
  return (
    v !== null &&
    typeof v === 'object' &&
    typeof v.type === 'string' &&
    Array.isArray(v.children)
  );
}

function isTextVNode(v) {
  return typeof v === 'string' || typeof v === 'number';
}

function kindOf(val) {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

// =========================================================================
// props / attributes / events
// =========================================================================

// Attributes that are better driven as DOM *properties* than as string
// attributes (so a checkbox actually toggles, an input actually updates, etc.).
const BOOLEAN_PROPS = new Set([
  'checked',
  'disabled',
  'selected',
  'readonly',
  'multiple',
  'hidden',
]);

function isEventProp(name) {
  // onClick, onInput, onKeydown … → a listener prop.
  return /^on[A-Z]/.test(name) || /^on[a-z]+$/.test(name);
}

function eventName(propName) {
  // onClick -> click, oninput -> input
  return propName.slice(2).toLowerCase();
}

// Props that are structural metadata, never written to the DOM.
function isMetaProp(name) {
  return name === 'key' || name === 'forceUpdate';
}

function setProp(el, name, value, doc) {
  if (isMetaProp(name)) return;
  if (value === undefined || value === null || value === false) {
    // Nothing to set; treat as absent.
    if (BOOLEAN_PROPS.has(name)) setBooleanProp(el, name, false);
    return;
  }
  if (isEventProp(name)) {
    el.addEventListener(eventName(name), value);
    return;
  }
  if (name === 'className') {
    if (value === '') el.removeAttribute('class');
    else el.setAttribute('class', String(value));
    return;
  }
  if (name === 'value') {
    // value as both attribute (for serialization) and property (for live input)
    el.setAttribute('value', String(value));
    if ('value' in el) {
      try {
        el.value = value;
      } catch (_) {}
    }
    return;
  }
  if (BOOLEAN_PROPS.has(name)) {
    setBooleanProp(el, name, !!value);
    return;
  }
  if (name === 'style' && value && typeof value === 'object') {
    el.setAttribute('style', styleToString(value));
    return;
  }
  el.setAttribute(name, String(value));
}

function setBooleanProp(el, name, on) {
  if (on) {
    el.setAttribute(name, '');
    if (name in el) {
      try {
        el[name] = true;
      } catch (_) {}
    }
  } else {
    el.removeAttribute(name);
    if (name in el) {
      try {
        el[name] = false;
      } catch (_) {}
    }
  }
}

function removeProp(el, name, value) {
  if (isMetaProp(name)) return;
  if (isEventProp(name)) {
    if (typeof value === 'function') el.removeEventListener(eventName(name), value);
    return;
  }
  if (name === 'className') {
    el.removeAttribute('class');
    return;
  }
  if (BOOLEAN_PROPS.has(name)) {
    setBooleanProp(el, name, false);
    return;
  }
  el.removeAttribute(name);
  if (name === 'value' && 'value' in el) {
    try {
      el.value = '';
    } catch (_) {}
  }
}

function setProps(el, props, doc) {
  Object.keys(props || {}).forEach((name) => setProp(el, name, props[name], doc));
}

// Reconcile one element's props between two renders.
function updateProps(el, newProps, oldProps, doc) {
  newProps = newProps || {};
  oldProps = oldProps || {};
  const names = new Set([...Object.keys(newProps), ...Object.keys(oldProps)]);
  names.forEach((name) => {
    const newVal = newProps[name];
    const oldVal = oldProps[name];
    if (newVal === oldVal) return; // nothing changed (incl. same handler ref)
    if (newVal === undefined) {
      removeProp(el, name, oldVal);
    } else if (oldVal === undefined) {
      setProp(el, name, newVal, doc);
    } else {
      // changed: tear the old one down first (matters for event listeners) …
      removeProp(el, name, oldVal);
      // … then put the new one up.
      setProp(el, name, newVal, doc);
    }
  });
}

function styleToString(style) {
  return Object.keys(style)
    .map((k) => `${camelToKebab(k)}: ${style[k]}`)
    .join('; ');
}

function camelToKebab(s) {
  return s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

// =========================================================================
// realising a vnode into a real node — createElement
// =========================================================================

function defaultDoc() {
  if (typeof document !== 'undefined' && document) return document;
  return MiniDocument;
}

function createElement(vnode, doc) {
  doc = doc || defaultDoc();
  if (isTextVNode(vnode)) {
    return doc.createTextNode(String(vnode));
  }
  if (!isVNode(vnode)) {
    throw new TypeError(`createElement: not a vnode (kind ${kindOf(vnode)})`);
  }
  const el = doc.createElement(vnode.type);
  setProps(el, vnode.props, doc);
  vnode.children.forEach((child) => {
    el.appendChild(createElement(child, doc));
  });
  return el;
}

// =========================================================================
// the diff — changed()
// =========================================================================

// Two nodes are "changed" (must be replaced wholesale rather than patched in
// place) when they are different kinds, different text, or different tag.
function changed(a, b) {
  const aText = isTextVNode(a);
  const bText = isTextVNode(b);
  if (aText !== bText) return true;
  if (aText && bText) return String(a) !== String(b);
  if (a.type !== b.type) return true;
  if (a.props && a.props.forceUpdate) return true;
  return false;
}

// =========================================================================
// the patch — updateElement
// =========================================================================

/*
 * Reconcile the child at `index` of `parent` from oldVNode → newVNode, applying
 * the minimum DOM operations. Returns nothing; mutates `parent` through `doc`.
 *
 * Children reconciliation is position based by default (like the reference
 * tutorial), but when *every* child on both sides carries a `key`, a keyed
 * algorithm runs instead, so reordering a keyed list moves existing DOM nodes
 * rather than rebuilding them.
 */
function updateElement(parent, newVNode, oldVNode, index, doc) {
  index = index || 0;
  doc = doc || defaultDoc();

  const existing = parent.childNodes[index];

  if (oldVNode === undefined || oldVNode === null) {
    // Brand new node → append / create.
    parent.appendChild(createElement(newVNode, doc));
    return;
  }

  if (newVNode === undefined || newVNode === null) {
    // Node went away → remove whatever is at this index.
    if (existing) parent.removeChild(existing);
    return;
  }

  if (changed(newVNode, oldVNode)) {
    // Different enough that patching makes no sense → replace.
    parent.replaceChild(createElement(newVNode, doc), existing);
    return;
  }

  // Same element kind: patch props, then recurse into children.
  if (isVNode(newVNode)) {
    updateProps(existing, newVNode.props, oldVNode.props, doc);
    patchChildren(existing, newVNode.children, oldVNode.children, doc);
  }
  // (text vnodes that are "unchanged" need no work.)
}

function allKeyed(children) {
  return (
    children.length > 0 &&
    children.every((c) => isVNode(c) && c.key !== undefined)
  );
}

function patchChildren(parentEl, newChildren, oldChildren, doc) {
  if (allKeyed(newChildren) && allKeyed(oldChildren)) {
    patchKeyedChildren(parentEl, newChildren, oldChildren, doc);
  } else {
    patchPositionalChildren(parentEl, newChildren, oldChildren, doc);
  }
}

function patchPositionalChildren(parentEl, newChildren, oldChildren, doc) {
  const newLen = newChildren.length;
  const oldLen = oldChildren.length;

  // Remove surplus trailing old children FIRST, from the end, so removals
  // never shift the indices of children we still need to touch.
  for (let i = oldLen - 1; i >= newLen; i--) {
    const child = parentEl.childNodes[i];
    if (child) parentEl.removeChild(child);
  }
  // Patch / append the rest, front to back.
  for (let i = 0; i < newLen; i++) {
    updateElement(parentEl, newChildren[i], oldChildren[i], i, doc);
  }
}

/*
 * Keyed reconciliation. We want to end up with the real children in the order
 * dictated by newChildren, reusing (and patching) the existing DOM node for a
 * given key instead of recreating it. Strategy:
 *   1. index old children by key → their current DOM node.
 *   2. walk newChildren in order; for each key, reuse the node if we have it
 *      (patching its props/children), else create a fresh one; place it at the
 *      correct position with insertBefore.
 *   3. remove any old nodes whose keys are gone.
 */
function patchKeyedChildren(parentEl, newChildren, oldChildren, doc) {
  const oldByKey = new Map();
  oldChildren.forEach((child, i) => {
    oldByKey.set(child.key, { vnode: child, node: parentEl.childNodes[i] });
  });

  const newKeys = new Set(newChildren.map((c) => c.key));

  // Remove nodes whose key disappeared.
  oldChildren.forEach((child) => {
    if (!newKeys.has(child.key)) {
      const entry = oldByKey.get(child.key);
      if (entry && entry.node && entry.node.parentNode === parentEl) {
        parentEl.removeChild(entry.node);
      }
    }
  });

  // Place/patch each new child in order.
  for (let i = 0; i < newChildren.length; i++) {
    const newChild = newChildren[i];
    const match = oldByKey.get(newChild.key);
    let node;
    if (match) {
      node = match.node;
      if (changed(newChild, match.vnode)) {
        const fresh = createElement(newChild, doc);
        parentEl.replaceChild(fresh, node);
        node = fresh;
      } else {
        updateProps(node, newChild.props, match.vnode.props, doc);
        patchChildren(node, newChild.children, match.vnode.children, doc);
      }
    } else {
      node = createElement(newChild, doc);
    }

    const current = parentEl.childNodes[i];
    if (current !== node) {
      parentEl.insertBefore(node, current || null);
    }
  }

  // Trim any extra nodes left past the new length.
  while (parentEl.childNodes.length > newChildren.length) {
    parentEl.removeChild(parentEl.childNodes[parentEl.childNodes.length - 1]);
  }
}

// =========================================================================
// convenience wrappers — mount / patch / createApp
// =========================================================================

// First render: drop a fresh tree into an (assumed empty) container.
function mount(vnode, container, doc) {
  doc = doc || defaultDoc();
  const node = createElement(vnode, doc);
  container.appendChild(node);
  return node;
}

// Diff a whole tree held as the single child of `container`.
function patch(container, newVNode, oldVNode, doc) {
  updateElement(container, newVNode, oldVNode, 0, doc);
}

/*
 * createApp(container, view, initialState, doc) wires the classic loop:
 *   - keep the last vnode tree,
 *   - on setState, build the new tree from view(state, dispatch) and patch,
 *   - re-render only what changed.
 * Returns { getState, setState, dispatch }. `view` receives (state, api).
 */
function createApp(container, view, initialState, doc) {
  doc = doc || defaultDoc();
  let state = initialState;
  let oldVNode = null;

  const api = {
    getState: () => state,
    setState,
    dispatch,
  };

  function render() {
    const newVNode = view(state, api);
    updateElement(container, newVNode, oldVNode, 0, doc);
    oldVNode = newVNode;
  }

  function setState(next) {
    state = typeof next === 'function' ? next(state) : next;
    render();
  }

  // dispatch(fn) runs a state updater function; convenient for event handlers.
  function dispatch(updater) {
    setState(updater);
  }

  render();
  return api;
}

// =========================================================================
// MiniDOM — a tiny, correct, dependency-free DOM for Node
// =========================================================================

class MiniText {
  constructor(text) {
    this.nodeType = 3;
    this.data = String(text);
    this.parentNode = null;
  }
  get textContent() {
    return this.data;
  }
  set textContent(t) {
    this.data = String(t);
  }
}

class MiniElement {
  constructor(tag) {
    this.nodeType = 1;
    this.type = tag;
    this.tagName = String(tag).toUpperCase();
    this.attributes = {};
    this.childNodes = [];
    this.parentNode = null;
    this.listeners = {};
    this.props = {}; // DOM-property mirror (value/checked/…)
  }

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore(child, ref) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    if (ref == null) {
      this.childNodes.push(child);
      return child;
    }
    const i = this.childNodes.indexOf(ref);
    if (i === -1) this.childNodes.push(child);
    else this.childNodes.splice(i, 0, child);
    return child;
  }

  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    if (i !== -1) this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }

  replaceChild(newChild, oldChild) {
    const i = this.childNodes.indexOf(oldChild);
    if (i === -1) return oldChild;
    if (newChild.parentNode) newChild.parentNode.removeChild(newChild);
    this.childNodes[i] = newChild;
    newChild.parentNode = this;
    oldChild.parentNode = null;
    return oldChild;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  removeAttribute(name) {
    delete this.attributes[name];
  }
  getAttribute(name) {
    return name in this.attributes ? this.attributes[name] : null;
  }
  hasAttribute(name) {
    return name in this.attributes;
  }

  addEventListener(type, fn) {
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners[type];
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i !== -1) arr.splice(i, 1);
  }
  // Test helper: fire an event at this node.
  dispatchEvent(type, evt) {
    evt = evt || {};
    evt.type = type;
    evt.target = evt.target || this;
    const arr = (this.listeners[type] || []).slice();
    arr.forEach((fn) => fn.call(this, evt));
    return evt;
  }

  get value() {
    return 'value' in this.props ? this.props.value : this.attributes.value || '';
  }
  set value(v) {
    this.props.value = v;
  }
  get checked() {
    return !!this.props.checked;
  }
  set checked(v) {
    this.props.checked = !!v;
  }

  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(t) {
    this.childNodes.forEach((c) => (c.parentNode = null));
    this.childNodes = [];
    if (t !== '' && t != null) this.appendChild(new MiniText(String(t)));
  }

  get className() {
    return this.attributes.class || '';
  }

  get firstChild() {
    return this.childNodes[0] || null;
  }

  querySelectorAll(selector) {
    // Minimal: supports a single tag name or ".class".
    const out = [];
    const matches = (el) => {
      if (selector.startsWith('.')) {
        const cls = selector.slice(1);
        return (el.attributes.class || '').split(/\s+/).includes(cls);
      }
      return el.type === selector;
    };
    const walk = (el) => {
      el.childNodes.forEach((c) => {
        if (c.nodeType === 1) {
          if (matches(c)) out.push(c);
          walk(c);
        }
      });
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

const MiniDocument = {
  createElement: (tag) => new MiniElement(tag),
  createTextNode: (t) => new MiniText(t),
  // A spare container to render into during tests / SSR.
  createRoot: () => new MiniElement('#root'),
};

// =========================================================================
// HTML serialisation — toHTML (works on MiniDOM nodes; SSR for the CLI)
// =========================================================================

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function escapeText(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function toHTML(node) {
  if (node == null) return '';
  if (node.nodeType === 3) return escapeText(node.data);
  const attrs = Object.keys(node.attributes)
    .map((k) => {
      const v = node.attributes[k];
      return v === '' ? ` ${k}` : ` ${k}="${escapeAttr(v)}"`;
    })
    .join('');
  const tag = node.type;
  if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
  const inner = node.childNodes.map(toHTML).join('');
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

// Render a vnode straight to an HTML string (server-side render).
function renderToString(vnode) {
  const node = createElement(vnode, MiniDocument);
  return toHTML(node);
}

// =========================================================================
// exports
// =========================================================================

const api = {
  h,
  createElement,
  updateElement,
  patch,
  patchChildren,
  mount,
  createApp,
  renderToString,
  toHTML,
  // DOM shim
  MiniDocument,
  MiniElement,
  MiniText,
  // exposed for tests / interop
  __internals: {
    changed,
    setProps,
    updateProps,
    isVNode,
    isTextVNode,
    isEventProp,
    eventName,
    allKeyed,
    styleToString,
    kindOf,
  },
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof window !== 'undefined') {
  window.VDOM = api;
}
