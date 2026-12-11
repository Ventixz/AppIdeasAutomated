'use strict';

/*
 * app.js — the browser demo's wiring. It holds NO application state: every
 * piece of truth lives in the store. The DOM is a pure function of
 * store.getState(), re-rendered from a single subscribe() callback. All user
 * input does is dispatch actions. This is the whole Redux idea in one file.
 *
 * window.Redux is provided by redux-core.js (the exact same module the tests
 * and CLI require()).
 */

(function () {
  const { createStore, combineReducers, applyMiddleware, bindActionCreators } = window.Redux;

  // --- reducers -----------------------------------------------------------

  function counter(state = 0, action) {
    switch (action.type) {
      case 'INC':
        return state + 1;
      case 'DEC':
        return state - 1;
      case 'ADD':
        return state + action.by;
      case 'RESET':
        return 0;
      default:
        return state;
    }
  }

  let idSeq = 0;
  function todos(state = [], action) {
    switch (action.type) {
      case 'ADD_TODO':
        return [...state, { id: action.id, text: action.text, done: false }];
      case 'TOGGLE_TODO':
        return state.map((t) => (t.id === action.id ? { ...t, done: !t.done } : t));
      case 'REMOVE_TODO':
        return state.filter((t) => t.id !== action.id);
      default:
        return state;
    }
  }

  function filter(state = 'all', action) {
    return action.type === 'SET_FILTER' ? action.filter : state;
  }

  const rootReducer = combineReducers({ counter, todos, filter });

  // --- middleware ---------------------------------------------------------

  const recentActions = [];
  const logger = () => (next) => (action) => {
    recentActions.unshift(action.type + (action.by ? ' (' + action.by + ')' : ''));
    if (recentActions.length > 12) recentActions.pop();
    return next(action);
  };

  // A minimal thunk so "+1 async" can dispatch after a tick.
  const thunk = (store) => (next) => (action) =>
    typeof action === 'function' ? action(store.dispatch, store.getState) : next(action);

  const store = createStore(rootReducer, applyMiddleware(thunk, logger));

  // --- action creators (bound) -------------------------------------------

  const actions = bindActionCreators(
    {
      inc: () => ({ type: 'INC' }),
      dec: () => ({ type: 'DEC' }),
      addBy: (by) => ({ type: 'ADD', by }),
      reset: () => ({ type: 'RESET' }),
      addTodo: (text) => ({ type: 'ADD_TODO', id: ++idSeq, text }),
      toggleTodo: (id) => ({ type: 'TOGGLE_TODO', id }),
      removeTodo: (id) => ({ type: 'REMOVE_TODO', id }),
      setFilter: (f) => ({ type: 'SET_FILTER', f: f, filter: f }),
      incAsync: () => (dispatch) => setTimeout(() => dispatch({ type: 'INC' }), 150),
    },
    store.dispatch
  );

  // --- DOM refs -----------------------------------------------------------

  const $ = (id) => document.getElementById(id);
  const countEl = $('count');
  const parityEl = $('parity');
  const listEl = $('list');
  const todoMetaEl = $('todoMeta');
  const stateViewEl = $('stateView');
  const logEl = $('log');
  const filtersEl = $('filters');

  // --- event wiring (dispatch only) --------------------------------------

  $('inc').onclick = actions.inc;
  $('dec').onclick = actions.dec;
  $('add5').onclick = () => actions.addBy(5);
  $('reset').onclick = actions.reset;
  $('incAsync').onclick = actions.incAsync;

  $('todoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('todoText');
    const text = input.value.trim();
    if (text) {
      actions.addTodo(text);
      input.value = '';
    }
  });

  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-filter]');
    if (btn) actions.setFilter(btn.dataset.filter);
  });

  // --- render (pure function of state) -----------------------------------

  function render() {
    const state = store.getState();

    countEl.textContent = state.counter;
    parityEl.textContent =
      'The count is ' + (state.counter % 2 === 0 ? 'even' : 'odd') + '.';

    // filter buttons
    [...filtersEl.querySelectorAll('button')].forEach((b) =>
      b.classList.toggle('active', b.dataset.filter === state.filter)
    );

    // list
    const visible = state.todos.filter((t) =>
      state.filter === 'all' ? true : state.filter === 'active' ? !t.done : t.done
    );
    listEl.innerHTML = '';
    visible.forEach((t) => {
      const li = document.createElement('li');
      li.className = t.done ? 'done' : '';
      li.dataset.id = t.id;

      const txt = document.createElement('span');
      txt.className = 'txt';
      txt.textContent = t.text;
      txt.onclick = () => actions.toggleTodo(t.id);

      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = '×';
      del.title = 'remove';
      del.onclick = () => actions.removeTodo(t.id);

      li.appendChild(txt);
      li.appendChild(del);
      listEl.appendChild(li);
    });

    const done = state.todos.filter((t) => t.done).length;
    todoMetaEl.textContent =
      state.todos.length + ' total · ' + done + ' done · showing ' + visible.length;

    stateViewEl.textContent = JSON.stringify(state, null, 2);

    logEl.innerHTML = recentActions
      .map((a) => '<div><b>▸</b> ' + a + '</div>')
      .join('');
  }

  store.subscribe(render);
  render();

  // expose for the e2e check to poke if needed
  window.__store = store;
})();
