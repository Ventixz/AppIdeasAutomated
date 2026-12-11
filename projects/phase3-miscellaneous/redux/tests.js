'use strict';

/*
 * tests.js — a dependency-free assertion suite for redux-core.js.
 *
 * Runs under plain Node: `node tests.js`. No test framework. Every behaviour
 * the real Redux documents (and every trap it warns about) is driven here
 * against an in-memory store, plus loop-heavy fuzz runs that dominate the
 * assertion count.
 */

const {
  createStore,
  combineReducers,
  applyMiddleware,
  compose,
  bindActionCreators,
  __internals,
} = require('./redux-core.js');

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
  } else if (typeof matcher === 'string') {
    assert(err.message.includes(matcher), `${msg} — message "${err.message}" missing "${matcher}"`);
  } else {
    assert(true, msg);
  }
}

function section(name) {
  console.log('\n== ' + name + ' ==');
}

// --- reducers used across the suite --------------------------------------

const counter = (state = 0, action) => {
  switch (action.type) {
    case 'INC':
      return state + 1;
    case 'DEC':
      return state - 1;
    case 'ADD':
      return state + (action.by || 0);
    default:
      return state;
  }
};

const todos = (state = [], action) => {
  switch (action.type) {
    case 'ADD_TODO':
      return [...state, { id: action.id, text: action.text, done: false }];
    case 'TOGGLE_TODO':
      return state.map((t) => (t.id === action.id ? { ...t, done: !t.done } : t));
    case 'CLEAR':
      return [];
    default:
      return state;
  }
};

// =========================================================================
section('createStore — basics');
// =========================================================================
{
  const store = createStore(counter);
  eq(store.getState(), 0, 'initial state comes from the reducer default');
  eq(typeof store.dispatch, 'function', 'dispatch is a function');
  eq(typeof store.subscribe, 'function', 'subscribe is a function');
  eq(typeof store.getState, 'function', 'getState is a function');
  eq(typeof store.replaceReducer, 'function', 'replaceReducer is a function');

  const action = store.dispatch({ type: 'INC' });
  eq(store.getState(), 1, 'INC advances state');
  deepEq(action, { type: 'INC' }, 'dispatch returns the action');
  store.dispatch({ type: 'INC' });
  store.dispatch({ type: 'DEC' });
  eq(store.getState(), 1, 'INC INC DEC = 1');
  store.dispatch({ type: 'ADD', by: 10 });
  eq(store.getState(), 11, 'ADD uses the payload');
  store.dispatch({ type: 'UNKNOWN' });
  eq(store.getState(), 11, 'unknown action leaves state untouched');
}

// =========================================================================
section('createStore — preloaded state');
// =========================================================================
{
  const store = createStore(counter, 100);
  eq(store.getState(), 100, 'preloaded state is used as the start');
  store.dispatch({ type: 'INC' });
  eq(store.getState(), 101, 'dispatch builds on preloaded state');

  const store2 = createStore(todos, [{ id: 1, text: 'seed', done: true }]);
  eq(store2.getState().length, 1, 'preloaded array state');
  eq(store2.getState()[0].text, 'seed', 'preloaded array content');
}

// =========================================================================
section('subscribe / unsubscribe');
// =========================================================================
{
  const store = createStore(counter);
  let calls = 0;
  const unsub = store.subscribe(() => {
    calls++;
  });
  store.dispatch({ type: 'INC' });
  store.dispatch({ type: 'INC' });
  eq(calls, 2, 'listener fires on each dispatch');
  unsub();
  store.dispatch({ type: 'INC' });
  eq(calls, 2, 'listener silent after unsubscribe');

  // double-unsubscribe is a no-op, not a throw
  let threw = false;
  try {
    unsub();
  } catch (e) {
    threw = true;
  }
  eq(threw, false, 'unsubscribing twice is safe');

  // multiple listeners
  const s2 = createStore(counter);
  let a = 0;
  let b = 0;
  const ua = s2.subscribe(() => a++);
  s2.subscribe(() => b++);
  s2.dispatch({ type: 'INC' });
  eq(a, 1, 'listener A fired');
  eq(b, 1, 'listener B fired');
  ua();
  s2.dispatch({ type: 'INC' });
  eq(a, 1, 'listener A stopped');
  eq(b, 2, 'listener B keeps firing');

  // listeners see the updated state
  const s3 = createStore(counter);
  let seen = null;
  s3.subscribe(() => {
    seen = s3.getState();
  });
  s3.dispatch({ type: 'ADD', by: 5 });
  eq(seen, 5, 'listener reads post-dispatch state via getState');
}

// =========================================================================
section('subscribe — mutation during dispatch is safe');
// =========================================================================
{
  // Unsubscribing one listener from within another must not skip or crash the
  // in-progress notification pass (copy-on-write listener array).
  const store = createStore(counter);
  const order = [];
  let unsubB;
  store.subscribe(() => {
    order.push('A');
    if (unsubB) unsubB();
  });
  unsubB = store.subscribe(() => order.push('B'));
  store.subscribe(() => order.push('C'));
  store.dispatch({ type: 'INC' });
  // A runs, removes B, but this pass still visits B and C (snapshot semantics).
  deepEq(order, ['A', 'B', 'C'], 'first pass uses the pre-dispatch snapshot');
  order.length = 0;
  store.dispatch({ type: 'INC' });
  deepEq(order, ['A', 'C'], 'B is gone on the next dispatch');

  // Subscribing during a dispatch does not fire the new listener this pass.
  const s2 = createStore(counter);
  let lateCalls = 0;
  s2.subscribe(() => {
    if (lateCalls === 0) {
      s2.subscribe(() => lateCalls++);
    }
  });
  s2.dispatch({ type: 'INC' });
  eq(lateCalls, 0, 'listener added mid-pass does not fire this pass');
  s2.dispatch({ type: 'INC' });
  eq(lateCalls, 1, 'but does fire on the next dispatch');
}

// =========================================================================
section('dispatch — guards and invariants');
// =========================================================================
{
  const store = createStore(counter);
  throws(() => store.dispatch(), /plain object/, 'dispatch(undefined) throws');
  throws(() => store.dispatch(1), /plain object/, 'dispatch(number) throws');
  throws(() => store.dispatch('INC'), /plain object/, 'dispatch(string) throws');
  throws(() => store.dispatch(() => {}), /plain object/, 'dispatch(function) throws (needs thunk middleware)');
  throws(() => store.dispatch(null), /plain object/, 'dispatch(null) throws');
  throws(() => store.dispatch({}), /undefined "type"/, 'dispatch without type throws');
  throws(() => store.dispatch({ type: undefined }), /undefined "type"/, 'dispatch with undefined type throws');
  throws(() => store.dispatch({ type: 123 }), /must be a string/, 'non-string type throws');
  throws(() => store.dispatch({ type: Symbol('x') }), /must be a string/, 'symbol type throws');

  eq(store.getState(), 0, 'rejected dispatches never changed state');
}

// =========================================================================
section('reducer-time guards');
// =========================================================================
{
  // getState / subscribe / dispatch are all forbidden while reducing.
  let store;
  const naughtyGet = (state = 0, action) => {
    if (action.type === 'BAD_GET') store.getState();
    return state;
  };
  store = createStore(naughtyGet);
  throws(() => store.dispatch({ type: 'BAD_GET' }), /may not call store.getState/, 'getState inside reducer throws');

  let store2;
  const naughtyDispatch = (state = 0, action) => {
    if (action.type === 'BAD_DISPATCH') store2.dispatch({ type: 'INC' });
    return state;
  };
  store2 = createStore(naughtyDispatch);
  throws(() => store2.dispatch({ type: 'BAD_DISPATCH' }), /may not dispatch/, 'dispatch inside reducer throws');

  let store3;
  const naughtySub = (state = 0, action) => {
    if (action.type === 'BAD_SUB') store3.subscribe(() => {});
    return state;
  };
  store3 = createStore(naughtySub);
  throws(() => store3.dispatch({ type: 'BAD_SUB' }), /may not call store.subscribe/, 'subscribe inside reducer throws');

  // After a reducer throws, the store must be usable again (isDispatching reset).
  const boom = (state = 0, action) => {
    if (action.type === 'BOOM') throw new Error('kaboom');
    if (action.type === 'INC') return state + 1;
    return state;
  };
  const store4 = createStore(boom);
  throws(() => store4.dispatch({ type: 'BOOM' }), /kaboom/, 'reducer error propagates');
  store4.dispatch({ type: 'INC' });
  eq(store4.getState(), 1, 'store recovers after a reducer throw');
}

// =========================================================================
section('subscribe — argument validation');
// =========================================================================
{
  const store = createStore(counter);
  throws(() => store.subscribe(), /listener to be a function/, 'subscribe() throws');
  throws(() => store.subscribe(42), /listener to be a function/, 'subscribe(number) throws');
  throws(() => store.subscribe('x'), /listener to be a function/, 'subscribe(string) throws');
}

// =========================================================================
section('createStore — enhancer / argument juggling');
// =========================================================================
{
  // createStore(reducer, enhancer) must shift args.
  const noopEnhancer = (next) => (reducer, preloaded) => next(reducer, preloaded);
  const store = createStore(counter, noopEnhancer);
  eq(store.getState(), 0, 'reducer-then-enhancer form seeds state');
  store.dispatch({ type: 'INC' });
  eq(store.getState(), 1, 'reducer-then-enhancer form dispatches');

  throws(
    () => createStore(counter, 100, 'not a function'),
    /enhancer to be a function/,
    'non-function enhancer throws'
  );
  throws(
    () => createStore('not a reducer'),
    /root reducer to be a function/,
    'non-function reducer throws'
  );
  throws(
    () => createStore(counter, () => {}, () => {}),
    /several store enhancers/,
    'two enhancers throws a helpful error'
  );
}

// =========================================================================
section('combineReducers');
// =========================================================================
{
  const root = combineReducers({ counter, todos });
  const store = createStore(root);
  deepEq(store.getState(), { counter: 0, todos: [] }, 'combined initial state');

  store.dispatch({ type: 'INC' });
  store.dispatch({ type: 'ADD_TODO', id: 1, text: 'write tests' });
  deepEq(
    store.getState(),
    { counter: 1, todos: [{ id: 1, text: 'write tests', done: false }] },
    'actions route to the right slice'
  );

  // Reference equality: a slice that did not change keeps its object identity.
  const before = store.getState();
  store.dispatch({ type: 'INC' });
  const after = store.getState();
  assert(before !== after, 'new top-level object when something changed');
  assert(before.todos === after.todos, 'unchanged slice keeps identity');
  assert(before.counter !== after.counter, 'changed slice value differs');

  // An action nobody handles returns the exact same state object.
  const same1 = store.getState();
  store.dispatch({ type: 'NOBODY_HANDLES_THIS' });
  const same2 = store.getState();
  assert(same1 === same2, 'no-op action preserves top-level identity');
}

// =========================================================================
section('combineReducers — shape assertions');
// =========================================================================
{
  const returnsUndefined = (state, action) => {
    if (state === undefined) return undefined; // illegal
    return state;
  };
  throws(
    () => createStore(combineReducers({ bad: returnsUndefined })),
    /returned undefined during initialization/,
    'slice that defaults to undefined is rejected'
  );

  // Passes the INIT check (returns a value for the private INIT action) but
  // returns undefined for the random probe — exactly what the probe guards.
  const handlesPrivate = (state, action) => {
    if (typeof action.type === 'string' && action.type.startsWith('@@redux/INIT')) {
      return 0; // pretends to handle init specifically
    }
    if (action.type === 'INC') return (state || 0) + 1;
    return undefined; // illegal: must return state for unknown actions
  };
  throws(
    () => createStore(combineReducers({ bad: handlesPrivate })),
    /returned undefined when probed/,
    'slice that handles private actions is rejected'
  );

  // A slice may legally hold null.
  const nullable = (state = null, action) => state;
  const store = createStore(combineReducers({ maybe: nullable }));
  eq(store.getState().maybe, null, 'null is a legal slice value');

  // Returning undefined at runtime (not init) for a real action also throws.
  const sometimes = (state = 0, action) => {
    if (action.type === 'EXPLODE') return undefined;
    return state;
  };
  const s2 = createStore(combineReducers({ x: sometimes }));
  throws(() => s2.dispatch({ type: 'EXPLODE' }), /returned undefined/, 'runtime undefined throws with action name');
}

// =========================================================================
section('combineReducers — ignores non-function values & drops stale keys');
// =========================================================================
{
  const root = combineReducers({ counter, notAReducer: 42, alsoBad: 'x' });
  const store = createStore(root);
  deepEq(store.getState(), { counter: 0 }, 'non-function entries are dropped');

  // Preloaded state with an extra key not covered by any reducer: it drops out.
  const root2 = combineReducers({ counter });
  const store2 = createStore(root2, { counter: 5, legacy: 'remove me' });
  store2.dispatch({ type: 'INC' });
  deepEq(store2.getState(), { counter: 6 }, 'state key with no reducer is dropped');
}

// =========================================================================
section('compose');
// =========================================================================
{
  const double = (x) => x * 2;
  const inc = (x) => x + 1;
  const neg = (x) => -x;

  eq(compose()(5), 5, 'compose() is identity');
  eq(compose(double)(5), 10, 'compose(f) is f');
  eq(compose(double, inc)(5), 12, 'compose(double, inc)(5) = double(inc(5)) = 12');
  eq(compose(inc, double)(5), 11, 'compose(inc, double)(5) = inc(double(5)) = 11');
  eq(compose(neg, double, inc)(3), -8, 'right-to-left: neg(double(inc(3))) = -8');

  // compose preserves arity of the innermost function
  const add = (a, b) => a + b;
  eq(compose(double, add)(2, 3), 10, 'innermost gets all args');
}

// =========================================================================
section('bindActionCreators');
// =========================================================================
{
  const store = createStore(counter);
  const inc = () => ({ type: 'INC' });
  const add = (by) => ({ type: 'ADD', by });

  const boundInc = bindActionCreators(inc, store.dispatch);
  boundInc();
  eq(store.getState(), 1, 'bound single action creator dispatches');

  const actions = bindActionCreators({ inc, add }, store.dispatch);
  actions.inc();
  actions.add(10);
  eq(store.getState(), 12, 'bound object of action creators dispatches each');

  const ret = actions.add(5);
  deepEq(ret, { type: 'ADD', by: 5 }, 'bound creator returns the dispatched action');

  throws(() => bindActionCreators(null, store.dispatch), /object or a function/, 'null throws');
  throws(() => bindActionCreators(42, store.dispatch), /object or a function/, 'number throws');

  // non-function entries in the object are skipped
  const mixed = bindActionCreators({ inc, junk: 5 }, store.dispatch);
  eq(typeof mixed.inc, 'function', 'function entry bound');
  eq(mixed.junk, undefined, 'non-function entry skipped');
}

// =========================================================================
section('applyMiddleware — logger, order, dispatch wrapping');
// =========================================================================
{
  const log = [];
  const logger = (store) => (next) => (action) => {
    log.push('before ' + action.type);
    const result = next(action);
    log.push('after ' + action.type + ' => ' + store.getState());
    return result;
  };

  const store = createStore(counter, applyMiddleware(logger));
  store.dispatch({ type: 'INC' });
  eq(store.getState(), 1, 'middleware-wrapped dispatch still updates state');
  deepEq(log, ['before INC', 'after INC => 1'], 'logger sees before/after');

  // Ordering: first-listed middleware is outermost.
  const order = [];
  const mkTag = (tag) => () => (next) => (action) => {
    order.push('enter ' + tag);
    const r = next(action);
    order.push('exit ' + tag);
    return r;
  };
  const s2 = createStore(counter, applyMiddleware(mkTag('A'), mkTag('B'), mkTag('C')));
  s2.dispatch({ type: 'INC' });
  deepEq(
    order,
    ['enter A', 'enter B', 'enter C', 'exit C', 'exit B', 'exit A'],
    'middleware nests in listed order'
  );

  // middleware return value propagates back out
  const returns = () => (next) => (action) => {
    const r = next(action);
    return { ...r, stamped: true };
  };
  const s3 = createStore(counter, applyMiddleware(returns));
  const out = s3.dispatch({ type: 'INC' });
  eq(out.stamped, true, 'middleware can transform the dispatch return value');

  // dispatching during middleware construction throws
  const earlyDispatch = (store) => {
    store.dispatch({ type: 'INC' });
    return (next) => (action) => next(action);
  };
  throws(
    () => createStore(counter, applyMiddleware(earlyDispatch)),
    /while constructing your middleware/,
    'dispatch during setup throws'
  );
}

// =========================================================================
section('applyMiddleware — thunk & re-dispatch');
// =========================================================================
{
  // A minimal redux-thunk: let dispatch take a function.
  const thunk = (store) => (next) => (action) =>
    typeof action === 'function' ? action(store.dispatch, store.getState) : next(action);

  const store = createStore(counter, applyMiddleware(thunk));
  store.dispatch((dispatch, getState) => {
    dispatch({ type: 'INC' });
    dispatch({ type: 'INC' });
    if (getState() === 2) dispatch({ type: 'ADD', by: 8 });
  });
  eq(store.getState(), 10, 'thunk can read state and dispatch multiple actions');

  // middleware that remaps one action into another via the top dispatch
  const expand = (store) => (next) => (action) => {
    if (action.type === 'INC_TWICE') {
      store.dispatch({ type: 'INC' });
      return store.dispatch({ type: 'INC' });
    }
    return next(action);
  };
  const s2 = createStore(counter, applyMiddleware(expand));
  s2.dispatch({ type: 'INC_TWICE' });
  eq(s2.getState(), 2, 'middleware can fan one action into two via store.dispatch');
}

// =========================================================================
section('replaceReducer');
// =========================================================================
{
  const store = createStore(counter);
  store.dispatch({ type: 'INC' });
  store.dispatch({ type: 'INC' });
  eq(store.getState(), 2, 'state before replace');

  // Replace with a reducer that understands a new action but keeps state shape.
  const counter2 = (state = 0, action) => {
    if (action.type === 'DOUBLE') return state * 2;
    return counter(state, action);
  };
  store.replaceReducer(counter2);
  eq(store.getState(), 2, 'replaceReducer preserves current state');
  store.dispatch({ type: 'DOUBLE' });
  eq(store.getState(), 4, 'new reducer handles the new action');
  store.dispatch({ type: 'INC' });
  eq(store.getState(), 5, 'new reducer still handles old actions');

  throws(() => store.replaceReducer('nope'), /nextReducer to be a function/, 'non-function replace throws');
}

// =========================================================================
section('observable interop');
// =========================================================================
{
  const store = createStore(counter);
  const obsKey = __internals.symbolObservable();
  const obs = store[obsKey]();
  eq(typeof obs.subscribe, 'function', 'observable has subscribe');

  const seen = [];
  const sub = obs.subscribe({ next: (s) => seen.push(s) });
  store.dispatch({ type: 'INC' });
  store.dispatch({ type: 'INC' });
  sub.unsubscribe();
  store.dispatch({ type: 'INC' });
  deepEq(seen, [0, 1, 2], 'observer gets current state then each update, stops after unsubscribe');

  throws(() => obs.subscribe(null), /observer to be an object/, 'observable rejects non-object observer');
  // the observable is itself observable
  assert(obs[obsKey]() === obs, 'observable returns itself from the observable symbol');
}

// =========================================================================
section('internal helpers');
// =========================================================================
{
  const { isPlainObject, kindOf } = __internals;
  assert(isPlainObject({}), 'plain {} is plain');
  assert(isPlainObject({ a: 1 }), 'populated object is plain');
  assert(isPlainObject(Object.create(null)), 'null-proto object is plain');
  assert(!isPlainObject([]), 'array is not plain');
  assert(!isPlainObject(null), 'null is not plain');
  assert(!isPlainObject(new Date()), 'Date is not plain');
  assert(!isPlainObject(() => {}), 'function is not plain');
  class Foo {}
  assert(!isPlainObject(new Foo()), 'class instance is not plain');

  eq(kindOf(undefined), 'undefined', 'kindOf undefined');
  eq(kindOf(null), 'null', 'kindOf null');
  eq(kindOf(1), 'number', 'kindOf number');
  eq(kindOf('x'), 'string', 'kindOf string');
  eq(kindOf([]), 'array', 'kindOf array');
  eq(kindOf(() => {}), 'function', 'kindOf function');
  eq(kindOf(new Date()), 'date', 'kindOf date');
}

// =========================================================================
section('fuzz — random dispatch sequences vs a reference model');
// =========================================================================
{
  // Deterministic PRNG so failures are reproducible.
  let seed = 0x2545f491;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 100000) / 100000;
  };

  const RUNS = 1500;
  for (let r = 0; r < RUNS; r++) {
    const store = createStore(combineReducers({ counter, todos }));
    let modelCounter = 0;
    const modelTodos = [];
    let nextId = 1;
    let notifications = 0;
    let lastNotifiedState = store.getState();

    store.subscribe(() => {
      notifications++;
      lastNotifiedState = store.getState();
    });

    const steps = 3 + Math.floor(rand() * 8);
    let expectedNotifications = 0;
    for (let s = 0; s < steps; s++) {
      const roll = rand();
      if (roll < 0.3) {
        store.dispatch({ type: 'INC' });
        modelCounter++;
        expectedNotifications++;
      } else if (roll < 0.45) {
        store.dispatch({ type: 'DEC' });
        modelCounter--;
        expectedNotifications++;
      } else if (roll < 0.6) {
        const by = Math.floor(rand() * 20) - 10;
        store.dispatch({ type: 'ADD', by });
        modelCounter += by;
        expectedNotifications++;
      } else if (roll < 0.8) {
        const id = nextId++;
        store.dispatch({ type: 'ADD_TODO', id, text: 't' + id });
        modelTodos.push({ id, text: 't' + id, done: false });
        expectedNotifications++;
      } else if (roll < 0.92 && modelTodos.length > 0) {
        const idx = Math.floor(rand() * modelTodos.length);
        const id = modelTodos[idx].id;
        store.dispatch({ type: 'TOGGLE_TODO', id });
        modelTodos[idx] = { ...modelTodos[idx], done: !modelTodos[idx].done };
        expectedNotifications++;
      } else {
        // unknown action: dispatched, listener still fires, state unchanged
        store.dispatch({ type: 'NOOP_' + s });
        expectedNotifications++;
      }
    }

    const state = store.getState();
    eq(state.counter, modelCounter, `fuzz run ${r}: counter matches model`);
    deepEq(state.todos, modelTodos, `fuzz run ${r}: todos match model`);
    eq(notifications, expectedNotifications, `fuzz run ${r}: one notification per dispatch`);
    assert(lastNotifiedState === state, `fuzz run ${r}: listener saw the final state`);
  }
}

// =========================================================================
section('fuzz — compose associativity & correctness');
// =========================================================================
{
  let seed = 0x9e3779b9;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0xffffffff;
  };

  const RUNS = 1500;
  for (let r = 0; r < RUNS; r++) {
    // Build a random chain of affine functions x -> a*x + b and verify compose
    // against hand-applied right-to-left composition.
    const n = 1 + Math.floor(rand() * 5);
    const fns = [];
    for (let i = 0; i < n; i++) {
      const a = Math.floor(rand() * 5) - 2;
      const b = Math.floor(rand() * 7) - 3;
      fns.push((x) => a * x + b);
    }
    const composed = compose(...fns);
    const x0 = Math.floor(rand() * 20) - 10;

    // reference: apply right-to-left
    let ref = x0;
    for (let i = fns.length - 1; i >= 0; i--) ref = fns[i](ref);

    eq(composed(x0), ref, `compose fuzz ${r}: n=${n} matches manual right-to-left`);
  }
}

// =========================================================================
section('fuzz — middleware chain preserves state & return value');
// =========================================================================
{
  let seed = 0x1234567;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0xffffffff;
  };

  const RUNS = 1000;
  for (let r = 0; r < RUNS; r++) {
    const tags = [];
    const count = 1 + Math.floor(rand() * 4);
    for (let i = 0; i < count; i++) tags.push('m' + i);
    const entered = [];
    const mws = tags.map((tag) => () => (next) => (action) => {
      entered.push(tag);
      return next(action);
    });
    const store = createStore(counter, applyMiddleware(...mws));
    const times = 1 + Math.floor(rand() * 4);
    for (let t = 0; t < times; t++) store.dispatch({ type: 'INC' });
    eq(store.getState(), times, `mw fuzz ${r}: state correct through ${count} middleware`);
    // middleware entered in order, once per dispatch
    let ok = entered.length === tags.length * times;
    for (let t = 0; t < times && ok; t++) {
      for (let i = 0; i < tags.length; i++) {
        if (entered[t * tags.length + i] !== tags[i]) ok = false;
      }
    }
    assert(ok, `mw fuzz ${r}: entered in listed order every dispatch`);
  }
}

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
