'use strict';

/*
 * redux-core.js — a from-scratch reimplementation of Redux.
 *
 * Pure logic. No DOM, no timers, no dependencies. The whole public surface of
 * Redux is here: createStore, combineReducers, applyMiddleware, compose,
 * bindActionCreators, plus the error/invariant checks that make the real thing
 * safe to build on. The same file runs under Node (tests, CLI) and in the
 * browser (the demo app) unchanged.
 *
 * Exported as a CommonJS module for Node and, when loaded as a plain <script>,
 * attached to window.Redux so the browser demo can use the identical code.
 */

// A private action type Redux dispatches to seed every reducer with its initial
// state. It is deliberately randomised per call so a user reducer can never
// match it by accident and return something other than its own default.
const randomString = () =>
  Math.random().toString(36).substring(7).split('').join('.');

const ActionTypes = {
  INIT: `@@redux/INIT${randomString()}`,
  REPLACE: `@@redux/REPLACE${randomString()}`,
  PROBE_UNKNOWN_ACTION: () => `@@redux/PROBE_UNKNOWN_ACTION${randomString()}`,
};

// --- small shared helpers -------------------------------------------------

function isPlainObject(obj) {
  if (typeof obj !== 'object' || obj === null) return false;
  let proto = obj;
  while (Object.getPrototypeOf(proto) !== null) {
    proto = Object.getPrototypeOf(proto);
  }
  return (
    Object.getPrototypeOf(obj) === proto || Object.getPrototypeOf(obj) === null
  );
}

function kindOf(val) {
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  const type = typeof val;
  if (type !== 'object') return type;
  if (Array.isArray(val)) return 'array';
  if (val instanceof Date) return 'date';
  if (val instanceof Error) return 'error';
  const ctor = val.constructor;
  if (typeof ctor === 'function' && ctor.name) return ctor.name.toLowerCase();
  return 'object';
}

// --- createStore ----------------------------------------------------------

/**
 * Create a store that holds the state tree.
 *
 *   createStore(reducer, preloadedState?, enhancer?)
 *   createStore(reducer, enhancer)              // preloadedState omitted
 *
 * Returns { dispatch, subscribe, getState, replaceReducer, [Symbol.observable] }.
 */
function createStore(reducer, preloadedState, enhancer) {
  // Guard against the two-argument-with-two-functions mistake, which almost
  // always means a middleware was passed where the enhancer goes.
  if (
    (typeof preloadedState === 'function' && typeof enhancer === 'function') ||
    (typeof enhancer === 'function' && typeof arguments[3] === 'function')
  ) {
    throw new Error(
      'It looks like you are passing several store enhancers to createStore(). ' +
        'This is not supported. Instead, compose them together to a single function. ' +
        'See https://redux.js.org/tutorials/fundamentals/part-4-store#creating-a-store-with-enhancers'
    );
  }

  // createStore(reducer, enhancer): shift the args.
  if (typeof preloadedState === 'function' && typeof enhancer === 'undefined') {
    enhancer = preloadedState;
    preloadedState = undefined;
  }

  if (typeof enhancer !== 'undefined') {
    if (typeof enhancer !== 'function') {
      throw new Error(
        `Expected the enhancer to be a function. Instead, received: '${kindOf(enhancer)}'`
      );
    }
    // The enhancer wraps createStore itself (this is how applyMiddleware works).
    return enhancer(createStore)(reducer, preloadedState);
  }

  if (typeof reducer !== 'function') {
    throw new Error(
      `Expected the root reducer to be a function. Instead, received: '${kindOf(reducer)}'`
    );
  }

  let currentReducer = reducer;
  let currentState = preloadedState;
  let currentListeners = [];
  let nextListeners = currentListeners;
  let isDispatching = false;

  // Copy-on-write the listener array so that subscribing/unsubscribing during a
  // dispatch does not corrupt the iteration that is already in progress.
  function ensureCanMutateNextListeners() {
    if (nextListeners === currentListeners) {
      nextListeners = currentListeners.slice();
    }
  }

  function getState() {
    if (isDispatching) {
      throw new Error(
        'You may not call store.getState() while the reducer is executing. ' +
          'The reducer has already received the state as an argument. ' +
          'Pass it down from the top reducer instead of reading it from the store.'
      );
    }
    return currentState;
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new Error(
        `Expected the listener to be a function. Instead, received: '${kindOf(listener)}'`
      );
    }
    if (isDispatching) {
      throw new Error(
        'You may not call store.subscribe() while the reducer is executing. ' +
          'If you would like to be notified after the store has been updated, subscribe from a ' +
          'component and invoke store.getState() in the callback to access the latest state.'
      );
    }

    let isSubscribed = true;
    ensureCanMutateNextListeners();
    nextListeners.push(listener);

    return function unsubscribe() {
      if (!isSubscribed) return;
      if (isDispatching) {
        throw new Error(
          'You may not unsubscribe from a store listener while the reducer is executing.'
        );
      }
      isSubscribed = false;
      ensureCanMutateNextListeners();
      const index = nextListeners.indexOf(listener);
      nextListeners.splice(index, 1);
      currentListeners = null;
    };
  }

  function dispatch(action) {
    if (!isPlainObject(action)) {
      throw new Error(
        `Actions must be plain objects. Instead, the actual type was: '${kindOf(action)}'. ` +
          'You may need to add middleware to your store setup to handle dispatching other ' +
          'values, such as "redux-thunk" to handle dispatching functions.'
      );
    }
    if (typeof action.type === 'undefined') {
      throw new Error(
        'Actions may not have an undefined "type" property. You may have misspelled an action type string constant.'
      );
    }
    if (typeof action.type !== 'string') {
      throw new Error(
        `Action "type" property must be a string. Instead, the actual type was: '${kindOf(action.type)}'. ` +
          "Value was: '" + String(action.type) + "' (stringified)"
      );
    }

    if (isDispatching) {
      throw new Error('Reducers may not dispatch actions.');
    }

    try {
      isDispatching = true;
      currentState = currentReducer(currentState, action);
    } finally {
      isDispatching = false;
    }

    // Promote the pending listener list and notify everyone synchronously.
    const listeners = (currentListeners = nextListeners);
    for (let i = 0; i < listeners.length; i++) {
      const listener = listeners[i];
      listener();
    }

    return action;
  }

  function replaceReducer(nextReducer) {
    if (typeof nextReducer !== 'function') {
      throw new Error(
        `Expected the nextReducer to be a function. Instead, received: '${kindOf(nextReducer)}'`
      );
    }
    currentReducer = nextReducer;
    // Re-seed the new reducer tree with the current state.
    dispatch({ type: ActionTypes.REPLACE });
  }

  // Minimal observable interop so a store can be consumed by anything that
  // speaks the TC39 observable protocol (RxJS, etc.).
  function observable() {
    const outerSubscribe = subscribe;
    return {
      subscribe(observer) {
        if (typeof observer !== 'object' || observer === null) {
          throw new TypeError(
            `Expected the observer to be an object. Instead, received: '${kindOf(observer)}'`
          );
        }
        function observeState() {
          if (observer.next) observer.next(getState());
        }
        observeState();
        const unsubscribe = outerSubscribe(observeState);
        return { unsubscribe };
      },
      [symbolObservable()]: function () {
        return this;
      },
    };
  }

  // Seed every reducer with its initial state. After this returns, the state
  // tree is populated with the default value from each reducer.
  dispatch({ type: ActionTypes.INIT });

  const store = {
    dispatch,
    subscribe,
    getState,
    replaceReducer,
    [symbolObservable()]: observable,
  };
  return store;
}

function symbolObservable() {
  return (typeof Symbol === 'function' && Symbol.observable) || '@@observable';
}

// --- combineReducers ------------------------------------------------------

function getUndefinedStateErrorMessage(key, action) {
  const actionType = action && action.type;
  const actionDescription =
    (actionType && `action "${String(actionType)}"`) || 'an action';
  return (
    `Given ${actionDescription}, reducer "${key}" returned undefined. ` +
    'To ignore an action, you must explicitly return the previous state. ' +
    'If you want this reducer to hold no value, you can return null instead of undefined.'
  );
}

function assertReducerShape(reducers) {
  Object.keys(reducers).forEach((key) => {
    const reducer = reducers[key];
    const initialState = reducer(undefined, { type: ActionTypes.INIT });
    if (typeof initialState === 'undefined') {
      throw new Error(
        `The slice reducer for key "${key}" returned undefined during initialization. ` +
          'If the state passed to the reducer is undefined, you must explicitly return the ' +
          'initial state. The initial state may not be undefined. If you don\'t want to set a ' +
          'value for this reducer, you can use null instead of undefined.'
      );
    }
    if (
      typeof reducer(undefined, {
        type: ActionTypes.PROBE_UNKNOWN_ACTION(),
      }) === 'undefined'
    ) {
      throw new Error(
        `The slice reducer for key "${key}" returned undefined when probed with a random type. ` +
          `Don't try to handle '${ActionTypes.INIT}' or other actions in "redux/*" namespace. ` +
          'They are considered private. Instead, you must return the current state for any ' +
          'unknown actions, unless it is undefined, in which case you must return the initial ' +
          'state, regardless of the action type. The initial state may not be undefined, but it ' +
          'can be null.'
      );
    }
  });
}

/**
 * Turn an object whose values are reducers into one reducer. The combined
 * reducer calls each child with the matching slice of state and assembles the
 * results into a single object, reusing the previous state object when nothing
 * changed (reference equality is the whole point).
 */
function combineReducers(reducers) {
  const reducerKeys = Object.keys(reducers);
  const finalReducers = {};
  for (let i = 0; i < reducerKeys.length; i++) {
    const key = reducerKeys[i];
    if (typeof reducers[key] === 'function') {
      finalReducers[key] = reducers[key];
    }
  }
  const finalReducerKeys = Object.keys(finalReducers);

  let shapeAssertionError;
  try {
    assertReducerShape(finalReducers);
  } catch (e) {
    shapeAssertionError = e;
  }

  return function combination(state = {}, action) {
    if (shapeAssertionError) throw shapeAssertionError;

    if (!isPlainObject(action)) {
      throw new Error(
        `Actions must be plain objects. Instead, the actual type was: '${kindOf(action)}'.`
      );
    }
    if (typeof action.type === 'undefined') {
      throw new Error(
        'Actions may not have an undefined "type" property.'
      );
    }

    let hasChanged = false;
    const nextState = {};
    for (let i = 0; i < finalReducerKeys.length; i++) {
      const key = finalReducerKeys[i];
      const reducer = finalReducers[key];
      const previousStateForKey = state[key];
      const nextStateForKey = reducer(previousStateForKey, action);
      if (typeof nextStateForKey === 'undefined') {
        throw new Error(getUndefinedStateErrorMessage(key, action));
      }
      nextState[key] = nextStateForKey;
      hasChanged = hasChanged || nextStateForKey !== previousStateForKey;
    }
    // A key that existed in state but has no reducer should drop out, which also
    // counts as a change.
    hasChanged =
      hasChanged || finalReducerKeys.length !== Object.keys(state).length;
    return hasChanged ? nextState : state;
  };
}

// --- compose --------------------------------------------------------------

/**
 * compose(f, g, h) is (...args) => f(g(h(...args))). Right-to-left. Used to
 * stack store enhancers and middleware.
 */
function compose(...funcs) {
  if (funcs.length === 0) return (arg) => arg;
  if (funcs.length === 1) return funcs[0];
  return funcs.reduce(
    (a, b) =>
      (...args) =>
        a(b(...args))
  );
}

// --- applyMiddleware ------------------------------------------------------

/**
 * Create a store enhancer that wraps dispatch with a chain of middleware. Each
 * middleware has the signature ({ getState, dispatch }) => next => action => …
 * and is composed so the first listed is the outermost.
 */
function applyMiddleware(...middlewares) {
  return (createStoreFn) =>
    (...args) => {
      const store = createStoreFn(...args);
      let dispatch = () => {
        throw new Error(
          'Dispatching while constructing your middleware is not allowed. ' +
            'Other middleware would not be applied to this dispatch.'
        );
      };

      const middlewareAPI = {
        getState: store.getState,
        dispatch: (action, ...rest) => dispatch(action, ...rest),
      };
      const chain = middlewares.map((middleware) => middleware(middlewareAPI));
      dispatch = compose(...chain)(store.dispatch);

      return { ...store, dispatch };
    };
}

// --- bindActionCreators ---------------------------------------------------

function bindActionCreator(actionCreator, dispatch) {
  return function (...args) {
    return dispatch(actionCreator.apply(this, args));
  };
}

/**
 * Wrap one or many action creators so calling them dispatches automatically.
 */
function bindActionCreators(actionCreators, dispatch) {
  if (typeof actionCreators === 'function') {
    return bindActionCreator(actionCreators, dispatch);
  }
  if (typeof actionCreators !== 'object' || actionCreators === null) {
    throw new Error(
      `bindActionCreators expected an object or a function, but instead received: '${kindOf(
        actionCreators
      )}'. Did you write "import ActionCreators from" instead of "import * as ActionCreators from"?`
    );
  }
  const boundActionCreators = {};
  for (const key in actionCreators) {
    const actionCreator = actionCreators[key];
    if (typeof actionCreator === 'function') {
      boundActionCreators[key] = bindActionCreator(actionCreator, dispatch);
    }
  }
  return boundActionCreators;
}

const api = {
  createStore,
  combineReducers,
  applyMiddleware,
  compose,
  bindActionCreators,
  // exposed for tests / interop
  __internals: { isPlainObject, kindOf, ActionTypes, symbolObservable },
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof window !== 'undefined') {
  window.Redux = api;
}
