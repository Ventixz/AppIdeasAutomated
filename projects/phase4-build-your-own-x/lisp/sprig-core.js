'use strict';
/*
 * sprig-core.js — Sprig, a tiny Lisp (Scheme-flavoured) written from scratch.
 *
 * Pipeline:
 *
 *   source text
 *      │  Reader        → tokenizer + recursive reader turning the characters
 *      ▼                  into s-expressions built out of real cons cells
 *   s-expressions  (Pair / Sym / number / string / boolean / NIL)
 *      │  Evaluator     → a trampolined eval with lexical environments, genuine
 *      ▼                  closures, PROPER TAIL CALLS, quasiquote, and
 *   value               non-hygienic macros (define-macro)
 *
 * Everything here is from scratch. There is NO `eval`, NO `new Function`, and
 * NO dependency — the reader reads characters by hand, lists are honest linked
 * cons cells (so dotted pairs and `car`/`cdr`/`set-cdr!` all work), and the
 * evaluator is a `while` loop that reuses its own frame in tail position, so a
 * tail-recursive loop to a million doesn't touch the JS stack.
 *
 * DOM/IO-free: safe to require() from Node, a worker, or the browser.
 */

// ───────────────────────────────────────────────────────────── data types ──

// The empty list / nil — a single shared sentinel so `(eq? '() '())` is true.
const NIL = Object.freeze({ sprigNil: true });

// A cons cell. Lists are chains of Pairs ending in NIL; a cdr that is not a
// Pair and not NIL makes an improper (dotted) list.
class Pair {
  constructor(car, cdr) { this.car = car; this.cdr = cdr; }
}

// Interned symbols: two reads of `foo` yield the very same object, so symbols
// compare by identity (that is what `eq?` relies on).
const SYMTAB = new Map();
class Sym {
  constructor(name) { this.name = name; }
  toString() { return this.name; }
}
function sym(name) {
  let s = SYMTAB.get(name);
  if (!s) { s = new Sym(name); SYMTAB.set(name, s); }
  return s;
}

// A user-defined closure.
class Lambda {
  constructor(params, rest, body, env, name) {
    this.params = params;   // array of parameter Syms
    this.rest = rest;       // Sym for a rest parameter, or null
    this.body = body;       // array of body expressions
    this.env = env;         // the defining environment (lexical scope)
    this.name = name || 'anonymous';
  }
}

// A built-in procedure implemented in JavaScript.
class Primitive {
  constructor(name, fn) { this.name = name; this.fn = fn; }
}

// A macro: like a Lambda, but it transforms unevaluated code into new code.
class Macro {
  constructor(transformer) { this.transformer = transformer; } // a Lambda
}

class SprigError extends Error {
  constructor(message, pos) {
    super(pos ? `${message} (line ${pos.line}, column ${pos.col})` : message);
    this.name = 'SprigError';
    this.pos = pos || null;
  }
}

// ──────────────────────────────────────────────── list <-> array helpers ──

function cons(a, d) { return new Pair(a, d); }

function listToArray(list) {
  const out = [];
  let x = list;
  while (x instanceof Pair) { out.push(x.car); x = x.cdr; }
  if (x !== NIL) throw new SprigError('expected a proper list');
  return out;
}

function arrayToList(arr, tail) {
  let list = tail === undefined ? NIL : tail;
  for (let i = arr.length - 1; i >= 0; i--) list = cons(arr[i], list);
  return list;
}

function isList(x) {
  while (x instanceof Pair) x = x.cdr;
  return x === NIL;
}

// ──────────────────────────────────────────────────────────────── reader ──
//
// A two-step reader: a tokenizer that remembers each token's line/column, then
// a recursive parser that turns the token stream into s-expressions. The
// positions let both stages raise a SprigError pointing at the exact spot.

const DELIM = new Set(['(', ')', '[', ']', '{', '}', '"', ';', "'", '`', ',']);

function tokenize(src) {
  const tokens = [];
  let i = 0, line = 1, col = 1;
  const here = () => ({ line, col });
  const advance = () => {
    const ch = src[i++];
    if (ch === '\n') { line++; col = 1; } else { col++; }
    return ch;
  };
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n' || ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f') { advance(); continue; }
    if (ch === ';') { while (i < src.length && src[i] !== '\n') advance(); continue; }
    const pos = here();
    if (ch === '(' || ch === '[' || ch === '{') { advance(); tokens.push({ t: 'open', v: ch, pos }); continue; }
    if (ch === ')' || ch === ']' || ch === '}') { advance(); tokens.push({ t: 'close', v: ch, pos }); continue; }
    if (ch === "'") { advance(); tokens.push({ t: 'quote', v: 'quote', pos }); continue; }
    if (ch === '`') { advance(); tokens.push({ t: 'quote', v: 'quasiquote', pos }); continue; }
    if (ch === ',') {
      advance();
      if (src[i] === '@') { advance(); tokens.push({ t: 'quote', v: 'unquote-splicing', pos }); }
      else tokens.push({ t: 'quote', v: 'unquote', pos });
      continue;
    }
    if (ch === '"') {
      advance(); // opening quote
      let s = '';
      while (i < src.length && src[i] !== '"') {
        let c = src[i];
        if (c === '\n') throw new SprigError('unterminated string (newline in literal)', pos);
        if (c === '\\') {
          advance();
          const e = src[i];
          if (e === undefined) throw new SprigError('unterminated string escape', pos);
          const map = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', '0': '\0' };
          if (e in map) s += map[e];
          else s += e;
          advance();
        } else { s += c; advance(); }
      }
      if (i >= src.length) throw new SprigError('unterminated string', pos);
      advance(); // closing quote
      tokens.push({ t: 'string', v: s, pos });
      continue;
    }
    // atom: read until whitespace or a delimiter
    let a = '';
    while (i < src.length) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f') break;
      if (DELIM.has(c)) break;
      a += c; advance();
    }
    tokens.push({ t: 'atom', v: a, pos });
  }
  tokens.push({ t: 'eof', v: null, pos: here() });
  return tokens;
}

// Turn an atom token into a number, boolean, char-ish, or symbol.
function atomToValue(text, pos) {
  if (text === '#t' || text === '#true') return true;
  if (text === '#f' || text === '#false') return false;
  // a number? (integers, decimals, exponents, leading sign)
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(text) && /\d/.test(text)) {
    const n = Number(text);
    if (!Number.isNaN(n)) return n;
  }
  return sym(text);
}

function parseTokens(tokens) {
  let p = 0;
  const peek = () => tokens[p];
  const next = () => tokens[p++];

  function readExpr() {
    const tok = next();
    switch (tok.t) {
      case 'eof':
        throw new SprigError('unexpected end of input', tok.pos);
      case 'close':
        throw new SprigError(`unexpected "${tok.v}"`, tok.pos);
      case 'string':
        return tok.v;
      case 'atom':
        return atomToValue(tok.v, tok.pos);
      case 'quote': {
        const inner = readExpr();
        return cons(sym(tok.v), cons(inner, NIL));
      }
      case 'open':
        return readList(tok);
      default:
        throw new SprigError('unknown token', tok.pos);
    }
  }

  function readList(openTok) {
    const items = [];
    let tail = NIL;
    for (;;) {
      const tok = peek();
      if (tok.t === 'eof') throw new SprigError('unexpected end of input: missing ")"', openTok.pos);
      if (tok.t === 'close') { next(); break; }
      // dotted pair: a single atom "." before the final element
      if (tok.t === 'atom' && tok.v === '.') {
        next();
        if (items.length === 0) throw new SprigError('nothing before "." in list', tok.pos);
        tail = readExpr();
        const closing = peek();
        if (closing.t !== 'close') throw new SprigError('expected ")" after dotted tail', closing.pos);
        next();
        break;
      }
      items.push(readExpr());
    }
    return arrayToList(items, tail);
  }

  const forms = [];
  while (peek().t !== 'eof') forms.push(readExpr());
  return forms;
}

// Read every top-level form from a source string.
function readAll(src) { return parseTokens(tokenize(src)); }
// Read exactly one form (used by the REPL / tests).
function readOne(src) {
  const forms = readAll(src);
  if (forms.length === 0) throw new SprigError('no expression to read');
  return forms[0];
}

// ─────────────────────────────────────────────────────────── environments ──

class Env {
  constructor(parent) { this.vars = new Map(); this.parent = parent || null; }
  lookup(name) {
    let e = this;
    while (e) { if (e.vars.has(name)) return e.vars.get(name); e = e.parent; }
    throw new SprigError(`unbound variable: ${name}`);
  }
  setExisting(name, value) {
    let e = this;
    while (e) { if (e.vars.has(name)) { e.vars.set(name, value); return; } e = e.parent; }
    throw new SprigError(`cannot set! an unbound variable: ${name}`);
  }
  define(name, value) { this.vars.set(name, value); }
}

// ──────────────────────────────────────────────────────────── truthiness ──
// Scheme-style: everything except #f is true. (The empty list is truthy.)
function isTruthy(v) { return v !== false; }

// ──────────────────────────────────────────────────────── the evaluator ──
//
// A trampoline: `evaluate` is a `while(true)` loop. For forms in tail position
// (the branch of an `if`, the last form of a `begin`/body, a plain call) it
// REASSIGNS `expr`/`env` and `continue`s instead of recursing, so tail calls
// run in constant JS stack. Only genuinely nested evaluations (a condition, an
// argument) call `evaluate` recursively.

const S_QUOTE = sym('quote'), S_QUASI = sym('quasiquote'),
  S_UNQUOTE = sym('unquote'), S_SPLICE = sym('unquote-splicing');

function evaluate(expr, env) {
  for (;;) {
    // self-evaluating: numbers, strings, booleans, nil, procedures
    if (expr instanceof Sym) return env.lookup(expr.name);
    if (!(expr instanceof Pair)) return expr;

    const op = expr.car;

    if (op instanceof Sym) {
      switch (op.name) {
        case 'quote':
          return cadr(expr);

        case 'quasiquote':
          return quasi(cadr(expr), env, 1);

        case 'if': {
          const test = evaluate(cadr(expr), env);
          if (isTruthy(test)) { expr = caddr(expr); }
          else {
            const elseBranch = cdddr(expr);
            if (elseBranch === NIL) return NIL; // (if #f x) with no else
            expr = elseBranch.car;
          }
          continue; // tail position
        }

        case 'define':
          return evalDefine(expr, env);

        case 'set!': {
          const name = cadr(expr);
          if (!(name instanceof Sym)) throw new SprigError('set! needs a symbol');
          const val = evaluate(caddr(expr), env);
          env.setExisting(name.name, val);
          return val;
        }

        case 'lambda':
        case 'λ':
          return makeLambda(cadr(expr), cddr(expr), env, 'anonymous');

        case 'begin': {
          let body = expr.cdr;
          if (body === NIL) return NIL;
          while (body.cdr !== NIL) { evaluate(body.car, env); body = body.cdr; }
          expr = body.car; continue; // tail
        }

        case 'and': {
          let rest = expr.cdr;
          if (rest === NIL) return true;
          while (rest.cdr !== NIL) {
            if (!isTruthy(evaluate(rest.car, env))) return false;
            rest = rest.cdr;
          }
          expr = rest.car; continue; // tail
        }

        case 'or': {
          let rest = expr.cdr;
          if (rest === NIL) return false;
          while (rest.cdr !== NIL) {
            const v = evaluate(rest.car, env);
            if (isTruthy(v)) return v;
            rest = rest.cdr;
          }
          expr = rest.car; continue; // tail
        }

        case 'when': {
          if (!isTruthy(evaluate(cadr(expr), env))) return NIL;
          expr = cons(sym('begin'), cddr(expr)); continue;
        }

        case 'unless': {
          if (isTruthy(evaluate(cadr(expr), env))) return NIL;
          expr = cons(sym('begin'), cddr(expr)); continue;
        }

        case 'cond': {
          const chosen = evalCondToTail(expr.cdr, env);
          if (chosen === undefined) return NIL;
          if (chosen.value !== undefined) return chosen.value; // => form result
          expr = chosen.expr; continue; // tail
        }

        case 'case': {
          const chosen = evalCaseToTail(expr, env);
          if (chosen === undefined) return NIL;
          expr = chosen; continue; // tail
        }

        case 'let': {
          const r = expandLet(expr, env);
          env = r.env; expr = r.expr; continue; // tail
        }

        case 'let*': {
          const r = expandLetStar(expr, env);
          env = r.env; expr = r.expr; continue; // tail
        }

        case 'letrec': {
          const r = expandLetrec(expr, env);
          env = r.env; expr = r.expr; continue; // tail
        }

        case 'define-macro':
          return evalDefineMacro(expr, env);

        default:
          break; // not a special form — fall through to application
      }

      // macro? expand and loop with the rewritten code (in tail position)
      const maybe = tryLookup(env, op.name);
      if (maybe instanceof Macro) {
        expr = applyLambda(maybe.transformer, listToArray(expr.cdr));
        continue;
      }
    }

    // ── application ──
    const fn = evaluate(op, env);
    const args = [];
    for (let a = expr.cdr; a !== NIL; a = a.cdr) {
      if (!(a instanceof Pair)) throw new SprigError('improper argument list in call');
      args.push(evaluate(a.car, env));
    }

    if (fn instanceof Primitive) return fn.fn(args);
    if (fn instanceof Lambda) {
      env = bindArgs(fn, args);
      // evaluate the body, last expression in tail position
      let body = fn.body;
      if (body.length === 0) return NIL;
      for (let k = 0; k < body.length - 1; k++) evaluate(body[k], env);
      expr = body[body.length - 1];
      continue; // TAIL CALL — reuse the loop, no JS recursion
    }
    throw new SprigError(`not a procedure: ${writeStr(fn)}`);
  }
}

function tryLookup(env, name) {
  let e = env;
  while (e) { if (e.vars.has(name)) return e.vars.get(name); e = e.parent; }
  return undefined;
}

// Apply a procedure to already-evaluated args (used by `apply`, `map`, macros).
function applyProcedure(fn, args) {
  if (fn instanceof Primitive) return fn.fn(args);
  if (fn instanceof Lambda) return applyLambda(fn, args);
  throw new SprigError(`not a procedure: ${writeStr(fn)}`);
}
function applyLambda(fn, args) {
  const env = bindArgs(fn, args);
  let result = NIL;
  for (const e of fn.body) result = evaluate(e, env);
  return result;
}

function bindArgs(fn, args) {
  const env = new Env(fn.env);
  const n = fn.params.length;
  if (fn.rest) {
    if (args.length < n) throw new SprigError(`${fn.name}: expected at least ${n} args, got ${args.length}`);
    for (let i = 0; i < n; i++) env.define(fn.params[i].name, args[i]);
    env.define(fn.rest.name, arrayToList(args.slice(n)));
  } else {
    if (args.length !== n) throw new SprigError(`${fn.name}: expected ${n} args, got ${args.length}`);
    for (let i = 0; i < n; i++) env.define(fn.params[i].name, args[i]);
  }
  return env;
}

function makeLambda(paramSpec, bodyList, env, name) {
  const params = [];
  let rest = null;
  let p = paramSpec;
  if (p instanceof Sym) { rest = p; } // (lambda args ...) — all args as a list
  else {
    while (p instanceof Pair) {
      if (!(p.car instanceof Sym)) throw new SprigError('lambda parameters must be symbols');
      if (p.car.name === '.') { // dotted rest: (a b . rest)
        p = p.cdr;
        if (!(p instanceof Pair) || !(p.car instanceof Sym)) throw new SprigError('bad rest parameter');
        rest = p.car; p = p.cdr; break;
      }
      params.push(p.car); p = p.cdr;
    }
    if (p instanceof Sym) rest = p; // improper tail as rest
  }
  return new Lambda(params, rest, listToArray(bodyList), env, name);
}

function evalDefine(expr, env) {
  const target = cadr(expr);
  if (target instanceof Pair) {
    // (define (f a b) body...) → function shorthand
    const name = target.car;
    if (!(name instanceof Sym)) throw new SprigError('define: bad function name');
    const fn = makeLambda(target.cdr, cddr(expr), env, name.name);
    env.define(name.name, fn);
    return name;
  }
  if (!(target instanceof Sym)) throw new SprigError('define: bad target');
  const valExpr = cddr(expr);
  const val = valExpr === NIL ? NIL : evaluate(valExpr.car, env);
  if (val instanceof Lambda && val.name === 'anonymous') val.name = target.name;
  env.define(target.name, val);
  return target;
}

function evalDefineMacro(expr, env) {
  // (define-macro (name args...) body...)
  const sig = cadr(expr);
  if (!(sig instanceof Pair)) throw new SprigError('define-macro: expected (name args...)');
  const name = sig.car;
  if (!(name instanceof Sym)) throw new SprigError('define-macro: bad name');
  const transformer = makeLambda(sig.cdr, cddr(expr), env, name.name + '!macro');
  env.define(name.name, new Macro(transformer));
  return name;
}

// cond → returns {expr} (a tail expression) or {value} (for `=>`) or undefined.
function evalCondToTail(clauses, env) {
  for (let c = clauses; c !== NIL; c = c.cdr) {
    const clause = c.car;
    const testExpr = clause.car;
    if (testExpr instanceof Sym && testExpr.name === 'else') {
      return { expr: cons(sym('begin'), clause.cdr) };
    }
    const t = evaluate(testExpr, env);
    if (isTruthy(t)) {
      const body = clause.cdr;
      if (body === NIL) return { value: t }; // (cond (x)) → x's value
      // (cond (test => proc))
      if (body.car instanceof Sym && body.car.name === '=>') {
        const proc = evaluate(cadr(body), env);
        return { value: applyProcedure(proc, [t]) };
      }
      return { expr: cons(sym('begin'), body) };
    }
  }
  return undefined;
}

function evalCaseToTail(expr, env) {
  const key = evaluate(cadr(expr), env);
  for (let c = cddr(expr); c !== NIL; c = c.cdr) {
    const clause = c.car;
    const datums = clause.car;
    if (datums instanceof Sym && datums.name === 'else') return cons(sym('begin'), clause.cdr);
    for (let d = datums; d !== NIL; d = d.cdr) {
      if (eqv(d.car, key)) return cons(sym('begin'), clause.cdr);
    }
  }
  return undefined;
}

// let → build a new env, bind, then run the body (returned as a tail begin).
function expandLet(expr, env) {
  // named let: (let loop ((a 1)) body) → a local recursive procedure
  if (cadr(expr) instanceof Sym) return expandNamedLet(expr, env);
  const bindings = cadr(expr);
  const newEnv = new Env(env);
  for (let b = bindings; b !== NIL; b = b.cdr) {
    const name = b.car.car;
    const val = evaluate(cadr(b.car), env); // evaluated in the OUTER env
    newEnv.define(name.name, val);
  }
  return { env: newEnv, expr: cons(sym('begin'), cddr(expr)) };
}

function expandNamedLet(expr, env) {
  const name = cadr(expr);
  const bindings = caddr(expr);
  const body = cdddr(expr);
  const params = [];
  const inits = [];
  for (let b = bindings; b !== NIL; b = b.cdr) {
    params.push(b.car.car);
    inits.push(evaluate(cadr(b.car), env));
  }
  const loopEnv = new Env(env);
  const fn = new Lambda(params, null, listToArray(body), loopEnv, name.name);
  loopEnv.define(name.name, fn);
  const callEnv = bindArgs(fn, inits);
  return { env: callEnv, expr: cons(sym('begin'), body) };
}

function expandLetStar(expr, env) {
  const bindings = cadr(expr);
  let cur = new Env(env);
  for (let b = bindings; b !== NIL; b = b.cdr) {
    const name = b.car.car;
    const val = evaluate(cadr(b.car), cur); // each sees the previous bindings
    const next = new Env(cur);
    next.define(name.name, val);
    cur = next;
  }
  return { env: cur, expr: cons(sym('begin'), cddr(expr)) };
}

function expandLetrec(expr, env) {
  const bindings = cadr(expr);
  const newEnv = new Env(env);
  for (let b = bindings; b !== NIL; b = b.cdr) newEnv.define(b.car.car.name, NIL);
  for (let b = bindings; b !== NIL; b = b.cdr) {
    newEnv.vars.set(b.car.car.name, evaluate(cadr(b.car), newEnv));
  }
  return { env: newEnv, expr: cons(sym('begin'), cddr(expr)) };
}

// quasiquote: walk the template, splicing in evaluated unquotes. `depth`
// tracks nesting so nested quasiquotes behave.
function quasi(tmpl, env, depth) {
  if (!(tmpl instanceof Pair)) return tmpl;
  const head = tmpl.car;
  if (head === S_UNQUOTE) {
    if (depth === 1) return evaluate(cadr(tmpl), env);
    return cons(S_UNQUOTE, quasi(tmpl.cdr, env, depth - 1));
  }
  if (head === S_QUASI) {
    return cons(S_QUASI, quasi(tmpl.cdr, env, depth + 1));
  }
  // build the list element by element, honouring unquote-splicing
  const items = [];
  let t = tmpl;
  let tail = NIL;
  while (t instanceof Pair) {
    const el = t.car;
    if (el instanceof Pair && el.car === S_SPLICE && depth === 1) {
      const spliced = evaluate(cadr(el), env);
      for (let s = spliced; s instanceof Pair; s = s.cdr) items.push(s.car);
    } else if (el === S_UNQUOTE && depth === 1) {
      // dotted unquote: `(a . ,b)
      tail = evaluate(cadr(t), env);
      t = NIL;
      break;
    } else {
      items.push(quasi(el, env, depth));
    }
    t = t.cdr;
  }
  if (t !== NIL) tail = quasi(t, env, depth);
  return arrayToList(items, tail);
}

// ───────────────────────────────────────── cxr helpers (internal, safe) ──
function cadr(x) { return x.cdr.car; }
function caddr(x) { return x.cdr.cdr.car; }
function cddr(x) { return x.cdr.cdr; }
function cdddr(x) { return x.cdr.cdr.cdr; }

// ──────────────────────────────────────────────────── equality & printing ──

function eqv(a, b) {
  if (a === b) return true; // symbols (interned), nil, booleans, same number
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  return false;
}
function equal(a, b) {
  if (eqv(a, b)) return true;
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  if (a instanceof Pair && b instanceof Pair) return equal(a.car, b.car) && equal(a.cdr, b.cdr);
  return false;
}

function writeStr(v) { return stringify(v, true); }
function displayStr(v) { return stringify(v, false); }

function stringify(v, readable) {
  if (v === NIL) return '()';
  if (v === true) return '#t';
  if (v === false) return '#f';
  if (typeof v === 'number') return numToStr(v);
  if (typeof v === 'string') return readable ? '"' + escapeStr(v) + '"' : v;
  if (v instanceof Sym) return v.name;
  if (v instanceof Lambda) return `#<procedure ${v.name}>`;
  if (v instanceof Primitive) return `#<primitive ${v.name}>`;
  if (v instanceof Macro) return `#<macro ${v.transformer.name}>`;
  if (v instanceof Pair) {
    let out = '(';
    let x = v, first = true;
    while (x instanceof Pair) {
      if (!first) out += ' ';
      out += stringify(x.car, readable);
      first = false;
      x = x.cdr;
    }
    if (x !== NIL) out += ' . ' + stringify(x, readable);
    return out + ')';
  }
  return String(v);
}

function numToStr(n) {
  if (Object.is(n, -0)) return '-0';
  if (!Number.isFinite(n)) return n > 0 ? '+inf.0' : (n < 0 ? '-inf.0' : '+nan.0');
  return String(n);
}
function escapeStr(s) {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    .replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r');
}

// ───────────────────────────────────────────────── built-in procedures ──

function checkNum(x, who) {
  if (typeof x !== 'number') throw new SprigError(`${who}: expected a number, got ${writeStr(x)}`);
  return x;
}

function makeGlobalEnv() {
  const env = new Env(null);
  const def = (name, fn) => env.define(name, new Primitive(name, fn));

  // arithmetic
  def('+', (a) => a.reduce((s, x) => s + checkNum(x, '+'), 0));
  def('*', (a) => a.reduce((s, x) => s * checkNum(x, '*'), 1));
  def('-', (a) => {
    if (a.length === 0) throw new SprigError('-: needs at least one argument');
    a.forEach((x) => checkNum(x, '-'));
    if (a.length === 1) return -a[0];
    return a.slice(1).reduce((s, x) => s - x, a[0]);
  });
  def('/', (a) => {
    if (a.length === 0) throw new SprigError('/: needs at least one argument');
    a.forEach((x) => checkNum(x, '/'));
    if (a.length === 1) return 1 / a[0];
    return a.slice(1).reduce((s, x) => {
      if (x === 0) throw new SprigError('/: division by zero');
      return s / x;
    }, a[0]);
  });
  const cmp = (name, f) => def(name, (a) => {
    for (let i = 0; i < a.length - 1; i++) {
      checkNum(a[i], name); checkNum(a[i + 1], name);
      if (!f(a[i], a[i + 1])) return false;
    }
    return true;
  });
  cmp('=', (x, y) => x === y);
  cmp('<', (x, y) => x < y);
  cmp('>', (x, y) => x > y);
  cmp('<=', (x, y) => x <= y);
  cmp('>=', (x, y) => x >= y);

  def('modulo', (a) => { const r = a[0] % a[1]; return (r !== 0 && (r < 0) !== (a[1] < 0)) ? r + a[1] : r; });
  def('remainder', (a) => a[0] % a[1]);
  def('quotient', (a) => Math.trunc(a[0] / a[1]));
  def('abs', (a) => Math.abs(checkNum(a[0], 'abs')));
  def('min', (a) => Math.min(...a.map((x) => checkNum(x, 'min'))));
  def('max', (a) => Math.max(...a.map((x) => checkNum(x, 'max'))));
  def('floor', (a) => Math.floor(a[0]));
  def('ceiling', (a) => Math.ceil(a[0]));
  def('round', (a) => Math.round(a[0]));
  def('truncate', (a) => Math.trunc(a[0]));
  def('sqrt', (a) => Math.sqrt(a[0]));
  def('expt', (a) => Math.pow(a[0], a[1]));
  def('exp', (a) => Math.exp(a[0]));
  def('log', (a) => (a.length > 1 ? Math.log(a[0]) / Math.log(a[1]) : Math.log(a[0])));
  def('sin', (a) => Math.sin(a[0]));
  def('cos', (a) => Math.cos(a[0]));
  def('tan', (a) => Math.tan(a[0]));
  def('gcd', (a) => a.map((x) => Math.abs(x)).reduce((x, y) => { while (y) { [x, y] = [y, x % y]; } return x; }, 0));
  def('1+', (a) => a[0] + 1);
  def('1-', (a) => a[0] - 1);
  def('number?', (a) => typeof a[0] === 'number');
  def('zero?', (a) => a[0] === 0);
  def('positive?', (a) => a[0] > 0);
  def('negative?', (a) => a[0] < 0);
  def('even?', (a) => a[0] % 2 === 0);
  def('odd?', (a) => Math.abs(a[0] % 2) === 1);

  // pairs & lists
  def('cons', (a) => cons(a[0], a[1]));
  def('car', (a) => { if (!(a[0] instanceof Pair)) throw new SprigError(`car: not a pair: ${writeStr(a[0])}`); return a[0].car; });
  def('cdr', (a) => { if (!(a[0] instanceof Pair)) throw new SprigError(`cdr: not a pair: ${writeStr(a[0])}`); return a[0].cdr; });
  def('caar', (a) => a[0].car.car);
  def('cadr', (a) => a[0].cdr.car);
  def('caddr', (a) => a[0].cdr.cdr.car);
  def('cddr', (a) => a[0].cdr.cdr);
  def('set-car!', (a) => { if (!(a[0] instanceof Pair)) throw new SprigError('set-car!: not a pair'); a[0].car = a[1]; return NIL; });
  def('set-cdr!', (a) => { if (!(a[0] instanceof Pair)) throw new SprigError('set-cdr!: not a pair'); a[0].cdr = a[1]; return NIL; });
  def('list', (a) => arrayToList(a));
  def('length', (a) => listToArray(a[0]).length);
  def('append', (a) => {
    if (a.length === 0) return NIL;
    let result = a[a.length - 1];
    for (let i = a.length - 2; i >= 0; i--) result = arrayToList(listToArray(a[i]), result);
    return result;
  });
  def('reverse', (a) => arrayToList(listToArray(a[0]).reverse()));
  def('list-ref', (a) => { const arr = listToArray(a[0]); if (a[1] < 0 || a[1] >= arr.length) throw new SprigError('list-ref: index out of range'); return arr[a[1]]; });
  def('list-tail', (a) => { let x = a[0]; for (let i = 0; i < a[1]; i++) { if (!(x instanceof Pair)) throw new SprigError('list-tail: too far'); x = x.cdr; } return x; });
  def('member', (a) => { for (let x = a[1]; x instanceof Pair; x = x.cdr) if (equal(x.car, a[0])) return x; return false; });
  def('memq', (a) => { for (let x = a[1]; x instanceof Pair; x = x.cdr) if (eqv(x.car, a[0])) return x; return false; });
  def('assoc', (a) => { for (let x = a[1]; x instanceof Pair; x = x.cdr) if (x.car instanceof Pair && equal(x.car.car, a[0])) return x.car; return false; });
  def('assq', (a) => { for (let x = a[1]; x instanceof Pair; x = x.cdr) if (x.car instanceof Pair && eqv(x.car.car, a[0])) return x.car; return false; });
  def('list-copy', (a) => arrayToList(listToArray(a[0])));

  // higher-order
  def('apply', (a) => {
    const fn = a[0];
    const args = a.slice(1, -1).concat(listToArray(a[a.length - 1]));
    return applyProcedure(fn, args);
  });
  def('map', (a) => {
    const fn = a[0];
    const lists = a.slice(1).map((l) => listToArray(l));
    const n = Math.min(...lists.map((l) => l.length));
    const out = [];
    for (let i = 0; i < n; i++) out.push(applyProcedure(fn, lists.map((l) => l[i])));
    return arrayToList(out);
  });
  def('for-each', (a) => {
    const fn = a[0];
    const lists = a.slice(1).map((l) => listToArray(l));
    const n = Math.min(...lists.map((l) => l.length));
    for (let i = 0; i < n; i++) applyProcedure(fn, lists.map((l) => l[i]));
    return NIL;
  });
  def('filter', (a) => arrayToList(listToArray(a[1]).filter((x) => isTruthy(applyProcedure(a[0], [x])))));
  def('remove', (a) => arrayToList(listToArray(a[1]).filter((x) => !isTruthy(applyProcedure(a[0], [x])))));
  def('fold-left', (a) => { let acc = a[1]; for (const x of listToArray(a[2])) acc = applyProcedure(a[0], [acc, x]); return acc; });
  def('fold-right', (a) => { let acc = a[1]; const arr = listToArray(a[2]); for (let i = arr.length - 1; i >= 0; i--) acc = applyProcedure(a[0], [arr[i], acc]); return acc; });
  def('reduce', (a) => { const arr = listToArray(a[2]); if (arr.length === 0) return a[1]; let acc = arr[0]; for (let i = 1; i < arr.length; i++) acc = applyProcedure(a[0], [arr[i], acc]); return acc; });
  def('count', (a) => listToArray(a[1]).filter((x) => isTruthy(applyProcedure(a[0], [x]))).length);
  def('sort', (a) => { const arr = listToArray(a[0]).slice(); const less = a[1]; arr.sort((x, y) => (isTruthy(applyProcedure(less, [x, y])) ? -1 : (isTruthy(applyProcedure(less, [y, x])) ? 1 : 0))); return arrayToList(arr); });

  // predicates
  def('null?', (a) => a[0] === NIL);
  def('pair?', (a) => a[0] instanceof Pair);
  def('list?', (a) => isList(a[0]));
  def('symbol?', (a) => a[0] instanceof Sym);
  def('string?', (a) => typeof a[0] === 'string');
  def('boolean?', (a) => typeof a[0] === 'boolean');
  def('procedure?', (a) => a[0] instanceof Lambda || a[0] instanceof Primitive);
  def('not', (a) => a[0] === false);
  def('eq?', (a) => eqv(a[0], a[1]));
  def('eqv?', (a) => eqv(a[0], a[1]));
  def('equal?', (a) => equal(a[0], a[1]));

  // strings & symbols
  def('string-append', (a) => a.map((x) => { if (typeof x !== 'string') throw new SprigError('string-append: not a string'); return x; }).join(''));
  def('string-length', (a) => a[0].length);
  def('substring', (a) => a[0].substring(a[1], a[2]));
  def('string-upcase', (a) => a[0].toUpperCase());
  def('string-downcase', (a) => a[0].toLowerCase());
  def('string->symbol', (a) => sym(a[0]));
  def('symbol->string', (a) => a[0].name);
  def('string->number', (a) => { const n = Number(a[0]); return Number.isNaN(n) ? false : n; });
  def('number->string', (a) => numToStr(a[0]));
  def('string=?', (a) => a[0] === a[1]);
  def('string<?', (a) => a[0] < a[1]);
  def('string-split', (a) => arrayToList(a[0].split(a[1] === undefined ? ' ' : a[1])));
  def('string->list', (a) => arrayToList(a[0].split('')));
  def('list->string', (a) => listToArray(a[0]).join(''));
  def('string-contains?', (a) => a[0].includes(a[1]));

  // output (buffered so hosts can capture it; see getOutput/clearOutput)
  const OUT = { buf: '' };
  env.__out = OUT;
  def('display', (a) => { OUT.buf += displayStr(a[0]); return NIL; });
  def('write', (a) => { OUT.buf += writeStr(a[0]); return NIL; });
  def('newline', () => { OUT.buf += '\n'; return NIL; });
  def('print', (a) => { OUT.buf += a.map(displayStr).join(' ') + '\n'; return NIL; });

  // misc
  def('error', (a) => { throw new SprigError(a.map(displayStr).join(' ')); });
  def('eval', (a) => evaluate(a[0], env));
  def('identity', (a) => a[0]);
  def('void', () => NIL);
  env.define('else', true); // so bare `else` isn't "unbound" outside cond
  env.define('nil', NIL);

  return env;
}

// ─────────────────────────────────────────────────── top-level interpreter ──

class Interpreter {
  constructor() { this.env = makeGlobalEnv(); }
  // Evaluate every form in `src`, returning the value of the last one.
  run(src) {
    const forms = readAll(src);
    let result = NIL;
    for (const f of forms) result = evaluate(f, this.env);
    return result;
  }
  evalForm(form) { return evaluate(form, this.env); }
  getOutput() { return this.env.__out.buf; }
  clearOutput() { this.env.__out.buf = ''; }
}

// Convenience: fresh interpreter, run source, return the printed representation.
function run(src) { return new Interpreter().run(src); }

// ─────────────────────────────────────────────────────────────── exports ──

const EXPORTS = {
  Interpreter, run,
  readAll, readOne, tokenize,
  evaluate, makeGlobalEnv, applyProcedure,
  writeStr, displayStr, stringify,
  cons, arrayToList, listToArray, sym, isList, equal, eqv,
  Pair, Sym, Lambda, Primitive, Macro, Env, NIL, SprigError,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;          // Node / CommonJS
} else if (typeof window !== 'undefined') {
  window.Sprig = EXPORTS;            // browser global
}
