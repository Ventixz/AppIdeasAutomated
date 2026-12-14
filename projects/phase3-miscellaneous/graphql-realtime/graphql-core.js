/*
 * graphql-core.js — a tiny, dependency-free GraphQL engine with realtime
 * subscriptions, built from scratch.
 *
 * This file is the heart of the "Realtime GraphQL API" project. It contains:
 *
 *   1. A LEXER      — turns a GraphQL document string into tokens.
 *   2. A PARSER     — turns tokens into an AST (operations, fields, arguments,
 *                     variables, aliases, fragments).
 *   3. A PUBSUB     — an in-memory publish/subscribe bus used by subscriptions.
 *   4. A SCHEMA     — queries, mutations and subscriptions wired to resolvers.
 *   5. An EXECUTOR  — walks a query/mutation AST against the resolvers, and an
 *                     async subscribe() path that streams results on each event.
 *   6. A DOMAIN     — a small in-memory chat app (channels + messages) used as
 *                     the example API, with resolvers that publish on mutation.
 *
 * It has NO dependencies and NEVER touches the DOM or the network — the network
 * transport (WebSockets) lives in ws-protocol.js / ws-server.js. The same file
 * works under Node (module.exports) and in the browser (window.GQL), so the
 * exact same engine backs the tests, the CLI and the browser demo.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.GQL = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ===================================================================== *
   * 1. LEXER                                                              *
   * ===================================================================== */

  // GraphQL punctuators we care about. The query language is small.
  const PUNCT = new Set(['{', '}', '(', ')', ':', '!', '[', ']', '=', '$', '.']);

  /**
   * Turn a GraphQL document into a flat list of tokens.
   * Token shape: { kind, value, line, col } where kind is one of
   * 'name' | 'int' | 'float' | 'string' | 'punct' | 'eof'.
   */
  function lex(src) {
    if (typeof src !== 'string') throw new GraphQLError('Document must be a string');
    const tokens = [];
    let i = 0;
    let line = 1;
    let col = 1;
    const n = src.length;

    const advance = (k) => {
      for (let j = 0; j < k; j++) {
        if (src[i] === '\n') { line++; col = 1; } else { col++; }
        i++;
      }
    };

    while (i < n) {
      const c = src[i];

      // Whitespace, commas (insignificant in GraphQL) and BOM.
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === ',' || c === '﻿') {
        advance(1);
        continue;
      }

      // Comments run to end of line.
      if (c === '#') {
        while (i < n && src[i] !== '\n') advance(1);
        continue;
      }

      const startLine = line;
      const startCol = col;

      // Names: /[_A-Za-z][_0-9A-Za-z]*/
      if (/[_A-Za-z]/.test(c)) {
        let v = '';
        while (i < n && /[_0-9A-Za-z]/.test(src[i])) { v += src[i]; advance(1); }
        tokens.push({ kind: 'name', value: v, line: startLine, col: startCol });
        continue;
      }

      // Numbers: int or float, optional leading '-'.
      if (c === '-' || /[0-9]/.test(c)) {
        let v = '';
        if (src[i] === '-') { v += '-'; advance(1); }
        while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(1); }
        let isFloat = false;
        if (src[i] === '.') {
          isFloat = true; v += '.'; advance(1);
          while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(1); }
        }
        if (src[i] === 'e' || src[i] === 'E') {
          isFloat = true; v += src[i]; advance(1);
          if (src[i] === '+' || src[i] === '-') { v += src[i]; advance(1); }
          while (i < n && /[0-9]/.test(src[i])) { v += src[i]; advance(1); }
        }
        if (v === '-' || v === '') throw new GraphQLError(`Invalid number at line ${startLine}:${startCol}`);
        tokens.push({ kind: isFloat ? 'float' : 'int', value: v, line: startLine, col: startCol });
        continue;
      }

      // Strings: "..." with the common escape sequences.
      if (c === '"') {
        advance(1); // opening quote
        let v = '';
        while (i < n && src[i] !== '"') {
          if (src[i] === '\n') throw new GraphQLError(`Unterminated string at line ${startLine}:${startCol}`);
          if (src[i] === '\\') {
            advance(1);
            const e = src[i];
            if (e === 'n') v += '\n';
            else if (e === 't') v += '\t';
            else if (e === 'r') v += '\r';
            else if (e === '"') v += '"';
            else if (e === '\\') v += '\\';
            else if (e === '/') v += '/';
            else if (e === 'u') {
              const hex = src.slice(i + 1, i + 5);
              if (!/^[0-9A-Fa-f]{4}$/.test(hex)) throw new GraphQLError('Bad unicode escape');
              v += String.fromCharCode(parseInt(hex, 16));
              advance(4);
            } else {
              throw new GraphQLError(`Bad escape \\${e}`);
            }
            advance(1);
          } else {
            v += src[i];
            advance(1);
          }
        }
        if (src[i] !== '"') throw new GraphQLError(`Unterminated string at line ${startLine}:${startCol}`);
        advance(1); // closing quote
        tokens.push({ kind: 'string', value: v, line: startLine, col: startCol });
        continue;
      }

      // Punctuators.
      if (PUNCT.has(c)) {
        tokens.push({ kind: 'punct', value: c, line: startLine, col: startCol });
        advance(1);
        continue;
      }

      throw new GraphQLError(`Unexpected character "${c}" at line ${startLine}:${startCol}`);
    }

    tokens.push({ kind: 'eof', value: '', line, col });
    return tokens;
  }

  /* ===================================================================== *
   * 2. PARSER                                                             *
   * ===================================================================== */

  class GraphQLError extends Error {
    constructor(message) { super(message); this.name = 'GraphQLError'; }
  }

  // Keywords that begin a shorthand/operation.
  const OP_TYPES = new Set(['query', 'mutation', 'subscription']);

  function parse(src) {
    const tokens = lex(src);
    let pos = 0;

    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const atPunct = (v) => { const t = peek(); return t.kind === 'punct' && t.value === v; };
    const atName = (v) => { const t = peek(); return t.kind === 'name' && (v === undefined || t.value === v); };

    function expectPunct(v) {
      const t = peek();
      if (t.kind !== 'punct' || t.value !== v) {
        throw new GraphQLError(`Expected "${v}" but found "${t.value || t.kind}" at line ${t.line}:${t.col}`);
      }
      return next();
    }
    function expectName() {
      const t = peek();
      if (t.kind !== 'name') throw new GraphQLError(`Expected a name but found "${t.value || t.kind}" at line ${t.line}:${t.col}`);
      return next().value;
    }

    // document := definition+
    function parseDocument() {
      const definitions = [];
      while (peek().kind !== 'eof') {
        definitions.push(parseDefinition());
      }
      if (definitions.length === 0) throw new GraphQLError('Empty document');
      return { kind: 'Document', definitions };
    }

    function parseDefinition() {
      // Fragment definition.
      if (atName('fragment')) return parseFragmentDefinition();
      // Shorthand query: a bare selection set.
      if (atPunct('{')) {
        return { kind: 'Operation', operation: 'query', name: null, variableDefs: [], selectionSet: parseSelectionSet() };
      }
      // Named operation: query/mutation/subscription.
      if (atName() && OP_TYPES.has(peek().value)) {
        const operation = next().value;
        let name = null;
        if (atName()) name = next().value;
        const variableDefs = atPunct('(') ? parseVariableDefinitions() : [];
        const selectionSet = parseSelectionSet();
        return { kind: 'Operation', operation, name, variableDefs, selectionSet };
      }
      const t = peek();
      throw new GraphQLError(`Unexpected "${t.value || t.kind}" at line ${t.line}:${t.col}`);
    }

    function parseVariableDefinitions() {
      expectPunct('(');
      const defs = [];
      while (!atPunct(')')) {
        expectPunct('$');
        const name = expectName();
        expectPunct(':');
        const type = parseTypeRef();
        let defaultValue = null;
        if (atPunct('=')) { next(); defaultValue = parseValue(true); }
        defs.push({ name, type, defaultValue });
      }
      expectPunct(')');
      return defs;
    }

    // Type reference: Name, Name!, [Name], [Name!]!, etc.
    function parseTypeRef() {
      let type;
      if (atPunct('[')) {
        next();
        const inner = parseTypeRef();
        expectPunct(']');
        type = { kind: 'ListType', of: inner };
      } else {
        type = { kind: 'NamedType', name: expectName() };
      }
      if (atPunct('!')) { next(); type = { kind: 'NonNullType', of: type }; }
      return type;
    }

    function parseSelectionSet() {
      expectPunct('{');
      const selections = [];
      while (!atPunct('}')) {
        selections.push(parseSelection());
      }
      expectPunct('}');
      if (selections.length === 0) throw new GraphQLError('Selection set must not be empty');
      return selections;
    }

    function parseSelection() {
      // Fragment spread or inline fragment: "..."
      if (atPunct('.')) {
        expectPunct('.'); expectPunct('.'); expectPunct('.');
        if (atName('on')) {
          next();
          const typeCondition = expectName();
          const selectionSet = parseSelectionSet();
          return { kind: 'InlineFragment', typeCondition, selectionSet };
        }
        const name = expectName();
        return { kind: 'FragmentSpread', name };
      }

      // Field, possibly with an alias:  alias: name(args) { ... }
      let alias = null;
      let name = expectName();
      if (atPunct(':')) { next(); alias = name; name = expectName(); }
      const args = atPunct('(') ? parseArguments() : [];
      const selectionSet = atPunct('{') ? parseSelectionSet() : null;
      return { kind: 'Field', alias, name, arguments: args, selectionSet };
    }

    function parseArguments() {
      expectPunct('(');
      const args = [];
      while (!atPunct(')')) {
        const name = expectName();
        expectPunct(':');
        const value = parseValue(false);
        args.push({ name, value });
      }
      expectPunct(')');
      return args;
    }

    // Values. `constOnly` forbids variables (used in default values).
    function parseValue(constOnly) {
      const t = peek();
      if (t.kind === 'punct' && t.value === '$') {
        if (constOnly) throw new GraphQLError('Variables are not allowed here');
        next();
        return { kind: 'Variable', name: expectName() };
      }
      if (t.kind === 'int') { next(); return { kind: 'IntValue', value: parseInt(t.value, 10) }; }
      if (t.kind === 'float') { next(); return { kind: 'FloatValue', value: parseFloat(t.value) }; }
      if (t.kind === 'string') { next(); return { kind: 'StringValue', value: t.value }; }
      if (t.kind === 'name') {
        if (t.value === 'true' || t.value === 'false') { next(); return { kind: 'BooleanValue', value: t.value === 'true' }; }
        if (t.value === 'null') { next(); return { kind: 'NullValue', value: null }; }
        next();
        return { kind: 'EnumValue', value: t.value };
      }
      if (t.kind === 'punct' && t.value === '[') {
        next();
        const values = [];
        while (!atPunct(']')) values.push(parseValue(constOnly));
        expectPunct(']');
        return { kind: 'ListValue', values };
      }
      if (t.kind === 'punct' && t.value === '{') {
        next();
        const fields = {};
        while (!atPunct('}')) {
          const fname = expectName();
          expectPunct(':');
          fields[fname] = parseValue(constOnly);
        }
        expectPunct('}');
        return { kind: 'ObjectValue', fields };
      }
      throw new GraphQLError(`Unexpected value "${t.value || t.kind}" at line ${t.line}:${t.col}`);
    }

    function parseFragmentDefinition() {
      next(); // 'fragment'
      const name = expectName();
      if (name === 'on') throw new GraphQLError('Fragment cannot be named "on"');
      if (!atName('on')) throw new GraphQLError('Expected "on" in fragment definition');
      next();
      const typeCondition = expectName();
      const selectionSet = parseSelectionSet();
      return { kind: 'FragmentDefinition', name, typeCondition, selectionSet };
    }

    return parseDocument();
  }

  // Resolve an AST value node to a concrete JS value, substituting variables.
  function valueFromNode(node, variables) {
    switch (node.kind) {
      case 'Variable': {
        if (!(node.name in variables)) {
          // Missing variable → undefined; executor validation can decide.
          return undefined;
        }
        return variables[node.name];
      }
      case 'IntValue':
      case 'FloatValue':
      case 'StringValue':
      case 'BooleanValue':
        return node.value;
      case 'NullValue':
        return null;
      case 'EnumValue':
        return node.value;
      case 'ListValue':
        return node.values.map((v) => valueFromNode(v, variables));
      case 'ObjectValue': {
        const out = {};
        for (const k of Object.keys(node.fields)) out[k] = valueFromNode(node.fields[k], variables);
        return out;
      }
      default:
        throw new GraphQLError(`Cannot resolve value node of kind ${node.kind}`);
    }
  }

  /* ===================================================================== *
   * 3. PUBSUB                                                             *
   * ===================================================================== */

  /**
   * A minimal async publish/subscribe bus. subscribe(topic) returns an async
   * iterator that yields each value published to that topic after subscription.
   * This is what makes GraphQL subscriptions "realtime": a resolver subscribes
   * to a topic, and a mutation publishes to it.
   */
  class PubSub {
    constructor() {
      this._topics = new Map(); // topic -> Set<pushFn>
    }

    publish(topic, payload) {
      const subs = this._topics.get(topic);
      if (!subs) return false;
      for (const push of Array.from(subs)) push(payload);
      return subs.size > 0;
    }

    // Returns an async iterator over payloads published to `topic`.
    subscribe(topic) {
      const self = this;
      const queue = [];            // buffered payloads not yet pulled
      const pending = [];          // waiting resolvers for pulls that beat a push
      let done = false;

      const push = (payload) => {
        if (done) return;
        if (pending.length) pending.shift()({ value: payload, done: false });
        else queue.push(payload);
      };

      let set = self._topics.get(topic);
      if (!set) { set = new Set(); self._topics.set(topic, set); }
      set.add(push);

      const cleanup = () => {
        if (done) return;
        done = true;
        set.delete(push);
        while (pending.length) pending.shift()({ value: undefined, done: true });
      };

      return {
        next() {
          if (done) return Promise.resolve({ value: undefined, done: true });
          if (queue.length) return Promise.resolve({ value: queue.shift(), done: false });
          return new Promise((resolve) => pending.push(resolve));
        },
        return() { cleanup(); return Promise.resolve({ value: undefined, done: true }); },
        throw(err) { cleanup(); return Promise.reject(err); },
        [Symbol.asyncIterator]() { return this; },
        // Number of currently-buffered payloads — handy for tests.
        get _buffered() { return queue.length; },
      };
    }

    // Count live subscribers on a topic (diagnostics / tests).
    subscriberCount(topic) {
      const s = this._topics.get(topic);
      return s ? s.size : 0;
    }
  }

  /* ===================================================================== *
   * 4. SCHEMA                                                             *
   * ===================================================================== */

  /**
   * A schema is just three maps of resolvers: query, mutation, subscription.
   * A query/mutation resolver is (args, context) => value (sync or Promise).
   * A subscription resolver is an object:
   *   { subscribe: (args, context) => asyncIterator,
   *     resolve?:   (payload, args, context) => value }   // resolve defaults to identity
   */
  class Schema {
    constructor({ query = {}, mutation = {}, subscription = {} } = {}) {
      this.query = query;
      this.mutation = mutation;
      this.subscription = subscription;
    }
    resolverFor(operation, field) {
      const map = operation === 'query' ? this.query
        : operation === 'mutation' ? this.mutation
        : this.subscription;
      return map[field];
    }
  }

  /* ===================================================================== *
   * 5. EXECUTOR                                                           *
   * ===================================================================== */

  // Pick the operation to run from a document (by name, or the only one).
  function selectOperation(doc, operationName) {
    const ops = doc.definitions.filter((d) => d.kind === 'Operation');
    if (ops.length === 0) throw new GraphQLError('No operation in document');
    if (operationName) {
      const found = ops.find((o) => o.name === operationName);
      if (!found) throw new GraphQLError(`Unknown operation "${operationName}"`);
      return found;
    }
    if (ops.length > 1) throw new GraphQLError('Must provide operationName when document has multiple operations');
    return ops[0];
  }

  function fragmentMap(doc) {
    const m = new Map();
    for (const d of doc.definitions) if (d.kind === 'FragmentDefinition') m.set(d.name, d);
    return m;
  }

  // Flatten a selection set into concrete fields, expanding fragment spreads
  // and inline fragments. Returns [{ responseKey, name, arguments, selectionSet }].
  function collectFields(selections, frags, seen = new Set()) {
    const out = [];
    for (const sel of selections) {
      if (sel.kind === 'Field') {
        out.push({
          responseKey: sel.alias || sel.name,
          name: sel.name,
          arguments: sel.arguments,
          selectionSet: sel.selectionSet,
        });
      } else if (sel.kind === 'FragmentSpread') {
        if (seen.has(sel.name)) throw new GraphQLError(`Fragment cycle via "${sel.name}"`);
        const frag = frags.get(sel.name);
        if (!frag) throw new GraphQLError(`Unknown fragment "${sel.name}"`);
        seen.add(sel.name);
        out.push(...collectFields(frag.selectionSet, frags, seen));
        seen.delete(sel.name);
      } else if (sel.kind === 'InlineFragment') {
        out.push(...collectFields(sel.selectionSet, frags, seen));
      }
    }
    return out;
  }

  function argsToObject(fieldArgs, variables) {
    const out = {};
    for (const a of fieldArgs) out[a.name] = valueFromNode(a.value, variables);
    return out;
  }

  // Resolve declared default values for any variables not supplied.
  function withDefaults(variableDefs, variables) {
    const out = Object.assign({}, variables);
    for (const def of variableDefs) {
      if (out[def.name] === undefined && def.defaultValue != null) {
        out[def.name] = valueFromNode(def.defaultValue, out);
      }
      // Enforce NonNull variables.
      if (def.type.kind === 'NonNullType' && (out[def.name] === undefined || out[def.name] === null)) {
        throw new GraphQLError(`Variable "$${def.name}" of required type must not be null`);
      }
    }
    return out;
  }

  /**
   * Project a resolved value down to the shape requested by a selection set.
   * Scalars pass through; objects/arrays are walked so only requested fields
   * appear — the defining behaviour of GraphQL responses.
   */
  async function project(value, selectionSet, frags, variables, context) {
    if (value == null) return null;
    if (!selectionSet) return value; // leaf / scalar
    if (Array.isArray(value)) {
      return Promise.all(value.map((v) => project(v, selectionSet, frags, variables, context)));
    }
    const fields = collectFields(selectionSet, frags);
    const out = {};
    for (const f of fields) {
      const args = argsToObject(f.arguments, variables);
      let child;
      if (typeof value[f.name] === 'function') {
        child = await value[f.name](args, context);
      } else {
        child = value[f.name];
      }
      out[f.responseKey] = await project(child, f.selectionSet, frags, variables, context);
    }
    return out;
  }

  /**
   * Execute a query or mutation. Returns { data, errors? }.
   * Top-level fields run in order for mutations (per spec) and we keep queries
   * sequential too for simplicity and deterministic tests.
   */
  async function execute({ schema, document, variableValues = {}, operationName = null, context = {} }) {
    let doc;
    try {
      doc = typeof document === 'string' ? parse(document) : document;
    } catch (e) {
      return { errors: [{ message: e.message }] };
    }

    let op, frags, variables;
    try {
      op = selectOperation(doc, operationName);
      frags = fragmentMap(doc);
      variables = withDefaults(op.variableDefs, variableValues);
    } catch (e) {
      return { errors: [{ message: e.message }] };
    }

    if (op.operation === 'subscription') {
      return { errors: [{ message: 'Use subscribe() for subscription operations' }] };
    }

    const topLevel = collectFields(op.selectionSet, frags);
    const data = {};
    const errors = [];

    for (const f of topLevel) {
      try {
        const resolver = schema.resolverFor(op.operation, f.name);
        if (typeof resolver !== 'function') {
          throw new GraphQLError(`Cannot query field "${f.name}" on ${op.operation}`);
        }
        const args = argsToObject(f.arguments, variables);
        const raw = await resolver(args, context);
        data[f.responseKey] = await project(raw, f.selectionSet, frags, variables, context);
      } catch (e) {
        data[f.responseKey] = null;
        errors.push({ message: e.message, path: [f.responseKey] });
      }
    }

    return errors.length ? { data, errors } : { data };
  }

  /**
   * Begin a subscription. Returns either { errors } (on failure) or
   * { [Symbol.asyncIterator], next, return } — an async iterator of
   * { data } | { errors } results, one per published event, each already
   * projected to the subscription's selection set.
   */
  async function subscribe({ schema, document, variableValues = {}, operationName = null, context = {} }) {
    let doc, op, frags, variables;
    try {
      doc = typeof document === 'string' ? parse(document) : document;
      op = selectOperation(doc, operationName);
      if (op.operation !== 'subscription') throw new GraphQLError('subscribe() requires a subscription operation');
      frags = fragmentMap(doc);
      variables = withDefaults(op.variableDefs, variableValues);
    } catch (e) {
      return { errors: [{ message: e.message }] };
    }

    const top = collectFields(op.selectionSet, frags);
    if (top.length !== 1) return { errors: [{ message: 'Subscription must have exactly one root field' }] };
    const field = top[0];
    const resolver = schema.resolverFor('subscription', field.name);
    if (!resolver || typeof resolver.subscribe !== 'function') {
      return { errors: [{ message: `Cannot subscribe to field "${field.name}"` }] };
    }

    const args = argsToObject(field.arguments, variables);
    let sourceIterator;
    try {
      sourceIterator = await resolver.subscribe(args, context);
    } catch (e) {
      return { errors: [{ message: e.message }] };
    }

    const resolveFn = resolver.resolve || ((payload) => payload);

    // Map each raw event payload into a projected GraphQL result.
    return {
      [Symbol.asyncIterator]() { return this; },
      async next() {
        const { value, done } = await sourceIterator.next();
        if (done) return { value: undefined, done: true };
        try {
          const resolved = await resolveFn(value, args, context);
          const data = {};
          data[field.responseKey] = await project(resolved, field.selectionSet, frags, variables, context);
          return { value: { data }, done: false };
        } catch (e) {
          return { value: { errors: [{ message: e.message, path: [field.responseKey] }] }, done: false };
        }
      },
      async return() {
        if (sourceIterator.return) await sourceIterator.return();
        return { value: undefined, done: true };
      },
    };
  }

  /* ===================================================================== *
   * 6. DOMAIN — a small in-memory chat app used as the example API        *
   * ===================================================================== */

  // Topic name for new messages in a channel.
  const MSG_TOPIC = (channelId) => `MESSAGE_ADDED:${channelId}`;

  /**
   * Build a fresh chat backend plus a Schema wired to it. Returned object:
   *   { schema, pubsub, store, reset }
   * The store is deterministic (ids are counters) so tests are stable.
   */
  function createChatApp() {
    const pubsub = new PubSub();
    const store = {
      channels: new Map(),  // id -> { id, name }
      messages: [],         // { id, channelId, author, text, createdAt }
      _channelSeq: 0,
      _messageSeq: 0,
      _clock: 0,            // deterministic timestamp counter
    };

    function addChannel(name) {
      if (!name || typeof name !== 'string') throw new GraphQLError('Channel name is required');
      for (const c of store.channels.values()) if (c.name === name) throw new GraphQLError(`Channel "${name}" already exists`);
      const id = String(++store._channelSeq);
      const channel = { id, name };
      store.channels.set(id, channel);
      return channel;
    }

    function requireChannel(id) {
      const c = store.channels.get(String(id));
      if (!c) throw new GraphQLError(`No channel with id "${id}"`);
      return c;
    }

    function postMessage(channelId, author, text) {
      requireChannel(channelId);
      if (!author || typeof author !== 'string') throw new GraphQLError('author is required');
      if (!text || typeof text !== 'string') throw new GraphQLError('text is required');
      if (text.length > 500) throw new GraphQLError('text must be <= 500 chars');
      const message = {
        id: String(++store._messageSeq),
        channelId: String(channelId),
        author,
        text,
        createdAt: ++store._clock,
      };
      store.messages.push(message);
      // This is the realtime hook: publish so subscribers get the new message.
      pubsub.publish(MSG_TOPIC(String(channelId)), message);
      return message;
    }

    // A message resolves its channel lazily so `message { channel { name } }` works.
    function decorate(message) {
      return Object.assign({}, message, {
        channel: () => store.channels.get(message.channelId) || null,
      });
    }

    const schema = new Schema({
      query: {
        hello: (args) => `Hello, ${args.name || 'world'}!`,
        channels: () => Array.from(store.channels.values()),
        channel: (args) => store.channels.get(String(args.id)) || null,
        messages: (args) => {
          let msgs = store.messages;
          if (args.channelId != null) msgs = msgs.filter((m) => m.channelId === String(args.channelId));
          if (args.last != null) msgs = msgs.slice(-args.last);
          return msgs.map(decorate);
        },
        messageCount: () => store.messages.length,
      },
      mutation: {
        createChannel: (args) => addChannel(args.name),
        postMessage: (args) => decorate(postMessage(args.channelId, args.author, args.text)),
      },
      subscription: {
        messageAdded: {
          subscribe: (args) => {
            requireChannel(args.channelId); // validate up front
            return pubsub.subscribe(MSG_TOPIC(String(args.channelId)));
          },
          resolve: (payload) => decorate(payload),
        },
      },
    });

    function reset() {
      store.channels.clear();
      store.messages.length = 0;
      store._channelSeq = 0;
      store._messageSeq = 0;
      store._clock = 0;
    }

    return { schema, pubsub, store, reset, addChannel, postMessage };
  }

  /* ===================================================================== *
   * Public API                                                            *
   * ===================================================================== */

  return {
    lex,
    parse,
    valueFromNode,
    PubSub,
    Schema,
    execute,
    subscribe,
    createChatApp,
    GraphQLError,
    MSG_TOPIC,
  };
});
