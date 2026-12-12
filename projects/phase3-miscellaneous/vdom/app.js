'use strict';

/*
 * app.js — the browser demo, built on the identical vdom-core.js that the Node
 * tests and CLI use. There is no framework here: the whole UI is a pure
 * function view(state) returning a virtual DOM tree, and every state change
 * re-runs it and diffs the result into the real page. Only the nodes that
 * actually changed get touched.
 *
 * window.__store is exposed so the Playwright e2e can read live state, and a
 * small "DOM op counter" wraps the real document so the page can show how few
 * operations each update costs — the whole point of a virtual DOM.
 */

(function () {
  const { h, createApp } = window.VDOM;

  // ---- a document proxy that counts the mutating DOM operations ----------
  // Every create/append/remove/replace/setAttribute goes through here so the
  // page can display "N DOM ops on the last render".
  const ops = { count: 0, last: 0 };

  function countingDoc(realDoc) {
    const wrapNode = (node) => {
      if (!node || node.__wrapped) return node;
      ['appendChild', 'insertBefore', 'removeChild', 'replaceChild', 'setAttribute', 'removeAttribute'].forEach((m) => {
        const orig = node[m] && node[m].bind(node);
        if (!orig) return;
        node[m] = function (...args) {
          ops.count++;
          const res = orig(...args);
          // wrap any element we hand back out so its ops are counted too
          args.forEach((a) => a && a.nodeType === 1 && wrapNode(a));
          return res;
        };
      });
      node.__wrapped = true;
      return node;
    };
    return {
      createElement: (tag) => wrapNode(realDoc.createElement(tag)),
      createTextNode: (t) => realDoc.createTextNode(t),
    };
  }

  const doc = countingDoc(document);

  // ---- state -------------------------------------------------------------
  let nextId = 3;
  const initial = {
    count: 0,
    newTodo: '',
    filter: 'all', // all | active | done
    todos: [
      { id: 1, text: 'Describe UI as plain objects', done: true },
      { id: 2, text: 'Diff old tree against new', done: false },
    ],
  };

  // ---- view (pure) -------------------------------------------------------
  function view(state, api) {
    const { setState } = api;

    const visible = state.todos.filter((t) =>
      state.filter === 'all' ? true : state.filter === 'active' ? !t.done : t.done
    );
    const remaining = state.todos.filter((t) => !t.done).length;

    return h('div', { className: 'app' },
      h('h1', null, 'Virtual DOM, from scratch'),
      h('p', { className: 'sub' },
        'Every widget below is rendered by diffing a virtual tree into the real DOM — the same ',
        h('code', null, 'vdom-core.js'),
        ' that the Node tests use.'
      ),

      // --- counter card ---
      h('section', { className: 'card' },
        h('h2', null, 'Counter'),
        h('div', { className: 'counter' },
          h('button', { className: 'btn', id: 'dec', onClick: () => setState((s) => ({ ...s, count: s.count - 1 })) }, '−'),
          h('span', { className: 'count', 'data-testid': 'count' }, String(state.count)),
          h('button', { className: 'btn', id: 'inc', onClick: () => setState((s) => ({ ...s, count: s.count + 1 })) }, '+'),
          h('button', { className: 'btn ghost', id: 'reset', onClick: () => setState((s) => ({ ...s, count: 0 })) }, 'reset'),
          h('button', { className: 'btn ghost', id: 'incAsync', onClick: () => {
            setTimeout(() => setState((s) => ({ ...s, count: s.count + 1 })), 30);
          } }, '+1 async')
        )
      ),

      // --- todo card ---
      h('section', { className: 'card' },
        h('h2', null, 'Todos ', h('span', { className: 'pill', 'data-testid': 'remaining' }, remaining + ' left')),
        h('form', { id: 'todoForm', onSubmit: (e) => {
          e.preventDefault && e.preventDefault();
          const text = state.newTodo.trim();
          if (!text) return;
          setState((s) => ({
            ...s,
            newTodo: '',
            todos: [...s.todos, { id: nextId++, text, done: false }],
          }));
        } },
          h('input', {
            id: 'todoText',
            className: 'input',
            placeholder: 'Add a todo and press Enter…',
            value: state.newTodo,
            onInput: (e) => setState((s) => ({ ...s, newTodo: e.target.value })),
          }),
          h('button', { className: 'btn', type: 'submit' }, 'Add')
        ),

        h('div', { id: 'filters', className: 'filters' },
          ['all', 'active', 'done'].map((f) =>
            h('button', {
              key: f,
              'data-filter': f,
              className: 'chip' + (state.filter === f ? ' active' : ''),
              onClick: () => setState((s) => ({ ...s, filter: f })),
            }, f)
          )
        ),

        visible.length === 0
          ? h('p', { className: 'empty', 'data-testid': 'empty' }, 'Nothing here.')
          : h('ul', { className: 'list', 'data-testid': 'list' },
              // keyed children: toggling / removing / filtering reuses the
              // existing <li> nodes instead of rebuilding the list.
              visible.map((t) =>
                h('li', { key: t.id, className: 'todo' + (t.done ? ' done' : '') },
                  h('span', {
                    className: 'txt',
                    onClick: () => setState((s) => ({
                      ...s,
                      todos: s.todos.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)),
                    })),
                  }, t.text),
                  h('button', {
                    className: 'del',
                    title: 'remove',
                    onClick: () => setState((s) => ({
                      ...s,
                      todos: s.todos.filter((x) => x.id !== t.id),
                    })),
                  }, '×')
                )
              )
            )
      ),

      // --- diagnostics ---
      h('section', { className: 'card diag' },
        h('h2', null, 'What the diff did'),
        h('p', null,
          'DOM mutations on the last render: ',
          h('strong', { 'data-testid': 'ops' }, String(ops.last)),
          ' (a full rebuild would touch every node every time).'
        ),
        h('pre', { className: 'state', 'data-testid': 'state' }, JSON.stringify(stateForView(state), null, 2))
      )
    );
  }

  // Trim the exposed state a touch for the on-page view.
  function stateForView(state) {
    return {
      count: state.count,
      filter: state.filter,
      todos: state.todos,
    };
  }

  // ---- boot --------------------------------------------------------------
  const container = document.getElementById('root');

  // Wrap view so we can snapshot the op counter per render.
  const app = createApp(
    container,
    (state, api) => {
      ops.count = 0;
      const tree = view(state, api);
      // Defer reading the counter until after this render's patch runs.
      Promise.resolve().then(() => (ops.last = ops.count));
      return tree;
    },
    initial,
    doc
  );

  // Expose for the e2e harness.
  window.__store = app;
})();
