'use strict';

/*
 * cli.js — a terminal todo app driven entirely by the from-scratch Redux store.
 *
 *   node cli.js            interactive REPL (add / toggle / remove / undo todos)
 *   node cli.js --smoke    non-interactive: run a scripted session and assert
 *                          the store behaved, exit non-zero on any mismatch
 *
 * The point: the same store, combineReducers, applyMiddleware and
 * bindActionCreators that back the browser demo also back a plain CLI, with no
 * code changes to redux-core.js. The CLI holds no state of its own — it renders
 * store.getState() on every change via a single subscribe().
 */

const readline = require('readline');
const {
  createStore,
  combineReducers,
  applyMiddleware,
  bindActionCreators,
} = require('./redux-core.js');

// --- reducers -------------------------------------------------------------

let idSeq = 0;
const nextId = () => ++idSeq;

function todos(state = [], action) {
  switch (action.type) {
    case 'ADD_TODO':
      return [...state, { id: action.id, text: action.text, done: false }];
    case 'TOGGLE_TODO':
      return state.map((t) => (t.id === action.id ? { ...t, done: !t.done } : t));
    case 'REMOVE_TODO':
      return state.filter((t) => t.id !== action.id);
    case 'CLEAR_DONE':
      return state.filter((t) => !t.done);
    default:
      return state;
  }
}

function filter(state = 'all', action) {
  return action.type === 'SET_FILTER' ? action.filter : state;
}

// A tiny history reducer-enhancer: wrap the root reducer so UNDO pops the last
// state. This exercises replaceReducer-style composition without extra deps.
function undoable(reducer) {
  const init = { past: [], present: reducer(undefined, { type: '@@INIT' }), future: [] };
  return function (state = init, action) {
    if (action.type === 'UNDO') {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
      };
    }
    const newPresent = reducer(state.present, action);
    if (newPresent === state.present) return state;
    return { past: [...state.past, state.present], present: newPresent, future: [] };
  };
}

const rootReducer = undoable(combineReducers({ todos, filter }));

// --- action creators ------------------------------------------------------

const actionCreators = {
  addTodo: (text) => ({ type: 'ADD_TODO', id: nextId(), text }),
  toggleTodo: (id) => ({ type: 'TOGGLE_TODO', id }),
  removeTodo: (id) => ({ type: 'REMOVE_TODO', id }),
  clearDone: () => ({ type: 'CLEAR_DONE' }),
  setFilter: (filter) => ({ type: 'SET_FILTER', filter }),
  undo: () => ({ type: 'UNDO' }),
};

// --- middleware -----------------------------------------------------------

function makeLogger(sink) {
  return () => (next) => (action) => {
    sink.push(action.type);
    return next(action);
  };
}

// =========================================================================
// Smoke mode: scripted, asserted, non-interactive.
// =========================================================================
function smoke() {
  const log = [];
  const store = createStore(rootReducer, applyMiddleware(makeLogger(log)));
  const actions = bindActionCreators(actionCreators, store.dispatch);

  let notifications = 0;
  store.subscribe(() => notifications++);

  const fail = [];
  const check = (cond, msg) => {
    if (!cond) fail.push(msg);
  };

  const present = () => store.getState().present;

  actions.addTodo('buy milk'); // id 1
  actions.addTodo('write redux'); // id 2
  actions.addTodo('ship it'); // id 3
  check(present().todos.length === 3, '3 todos added');
  check(present().todos[1].text === 'write redux', 'second todo text');

  actions.toggleTodo(2);
  check(present().todos.find((t) => t.id === 2).done === true, 'todo 2 toggled done');

  actions.removeTodo(1);
  check(present().todos.length === 2, 'todo 1 removed');
  check(!present().todos.some((t) => t.id === 1), 'todo 1 gone');

  actions.setFilter('active');
  check(present().filter === 'active', 'filter set to active');

  actions.toggleTodo(3);
  actions.clearDone();
  check(present().todos.length === 0, 'clearDone removed both done todos');

  // Undo the clear.
  actions.undo();
  check(present().todos.length === 2, 'undo restored the two todos');

  // Undo again — back before the last toggle.
  actions.undo();
  check(present().todos.find((t) => t.id === 3).done === false, 'second undo reverted toggle of 3');

  check(notifications >= 9, `listener fired for each state change (got ${notifications})`);
  check(log.includes('ADD_TODO') && log.includes('UNDO'), 'logger middleware saw actions');

  // dispatch guards still enforced through the whole enhancer stack
  let guardOk = false;
  try {
    store.dispatch({ foo: 'bar' });
  } catch (e) {
    guardOk = /undefined "type"/.test(e.message);
  }
  check(guardOk, 'dispatch guards survive the middleware + undoable stack');

  if (fail.length) {
    console.error('SMOKE FAILED:');
    fail.forEach((f) => console.error('  ✗ ' + f));
    process.exit(1);
  }
  console.log('SMOKE OK — store, combineReducers, applyMiddleware, bindActionCreators and an undoable enhancer all behaved.');
  console.log(`  final todos: ${present().todos.length}, notifications: ${notifications}, actions logged: ${log.length}`);
}

// =========================================================================
// Interactive mode.
// =========================================================================
function interactive() {
  const store = createStore(rootReducer, applyMiddleware(makeLogger([])));
  const actions = bindActionCreators(actionCreators, store.dispatch);

  function render() {
    const { todos: list, filter: f } = store.getState().present;
    const visible = list.filter((t) =>
      f === 'all' ? true : f === 'active' ? !t.done : t.done
    );
    console.log('\n──────── todos (' + f + ') ────────');
    if (visible.length === 0) console.log('  (none)');
    visible.forEach((t) =>
      console.log(`  ${t.id}. [${t.done ? 'x' : ' '}] ${t.text}`)
    );
    const done = list.filter((t) => t.done).length;
    console.log(`  ${list.length} total, ${done} done`);
    console.log('commands: add <text> | toggle <id> | rm <id> | clear | filter all|active|done | undo | quit');
  }

  store.subscribe(render);
  render();

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '> ' });
  rl.prompt();
  rl.on('line', (line) => {
    const [cmd, ...rest] = line.trim().split(/\s+/);
    const arg = rest.join(' ');
    try {
      switch (cmd) {
        case 'add':
          if (arg) actions.addTodo(arg);
          break;
        case 'toggle':
          actions.toggleTodo(Number(arg));
          break;
        case 'rm':
          actions.removeTodo(Number(arg));
          break;
        case 'clear':
          actions.clearDone();
          break;
        case 'filter':
          if (['all', 'active', 'done'].includes(arg)) actions.setFilter(arg);
          else console.log('filter must be all | active | done');
          break;
        case 'undo':
          actions.undo();
          break;
        case 'quit':
        case 'exit':
          rl.close();
          return;
        case '':
          break;
        default:
          console.log('unknown command: ' + cmd);
      }
    } catch (e) {
      console.log('error: ' + e.message);
    }
    rl.prompt();
  });
  rl.on('close', () => {
    console.log('bye');
    process.exit(0);
  });
}

if (process.argv.includes('--smoke')) {
  smoke();
} else {
  interactive();
}
