'use strict';
/*
 * mica-core.js — a small programming language, written from scratch.
 *
 * Pipeline:  source text ──▶ Lexer ──▶ tokens ──▶ Parser (Pratt) ──▶ AST
 *                                                     │
 *                                      Interpreter ◀──┘  (tree-walking)
 *
 * No eval, no new Function, no dependencies. The whole language — numbers,
 * strings, booleans, nil, arrays, first-class functions with real lexical
 * closures, if/else, while, C-style for, and a handful of builtins — is
 * implemented by hand. DOM/IO-free: the only "output" is whatever `print`
 * writes, and `print` is an injectable hook (defaults to console.log) so the
 * same core runs unchanged in Node, the browser playground, and the tests.
 *
 * Works as a CommonJS module (Node) and as a browser global (window.Mica).
 */

// ─────────────────────────────────────────────────────────────── errors ──

// A language-level error that carries a source position so the REPL / CLI /
// playground can point at exactly where things went wrong.
class MicaError extends Error {
  constructor(message, line, col) {
    super(message);
    this.name = 'MicaError';
    this.line = line;
    this.col = col;
  }
  // Render "message (line L, column C)" plus a caret under the offending
  // character, given the original source.
  format(source) {
    let out = this.message;
    if (this.line != null) out += ` (line ${this.line}, column ${this.col})`;
    if (source != null && this.line != null) {
      const srcLine = source.split('\n')[this.line - 1];
      if (srcLine != null) {
        out += '\n' + srcLine + '\n' + ' '.repeat(Math.max(0, this.col - 1)) + '^';
      }
    }
    return out;
  }
}

// ─────────────────────────────────────────────────────────────── lexer ──

const KEYWORDS = new Set([
  'let', 'fn', 'return', 'if', 'else', 'while', 'for',
  'true', 'false', 'nil', 'break', 'continue',
]);

const TT = {
  NUMBER: 'NUMBER', STRING: 'STRING', IDENT: 'IDENT', KEYWORD: 'KEYWORD',
  PUNCT: 'PUNCT', EOF: 'EOF',
};

function isDigit(c) { return c >= '0' && c <= '9'; }
function isIdentStart(c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
}
function isIdentPart(c) { return isIdentStart(c) || isDigit(c); }

class Lexer {
  constructor(src) {
    this.src = src;
    this.i = 0;
    this.line = 1;
    this.col = 1;
  }
  _peek(k = 0) { return this.src[this.i + k]; }
  _adv() {
    const c = this.src[this.i++];
    if (c === '\n') { this.line++; this.col = 1; } else { this.col++; }
    return c;
  }
  _tok(type, value, line, col) { return { type, value, line, col }; }
  _err(msg, line, col) { throw new MicaError(msg, line ?? this.line, col ?? this.col); }

  tokenize() {
    const toks = [];
    for (;;) {
      this._skipTrivia();
      if (this.i >= this.src.length) {
        toks.push(this._tok(TT.EOF, null, this.line, this.col));
        return toks;
      }
      const line = this.line, col = this.col;
      const c = this._peek();
      if (isDigit(c) || (c === '.' && isDigit(this._peek(1)))) {
        toks.push(this._number(line, col));
      } else if (c === '"' || c === "'") {
        toks.push(this._string(line, col));
      } else if (isIdentStart(c)) {
        toks.push(this._ident(line, col));
      } else {
        toks.push(this._punct(line, col));
      }
    }
  }

  _skipTrivia() {
    for (;;) {
      const c = this._peek();
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { this._adv(); continue; }
      if (c === '#') { while (this.i < this.src.length && this._peek() !== '\n') this._adv(); continue; }
      // C-style // line comments too
      if (c === '/' && this._peek(1) === '/') {
        while (this.i < this.src.length && this._peek() !== '\n') this._adv();
        continue;
      }
      if (c === '/' && this._peek(1) === '*') {
        this._adv(); this._adv();
        while (this.i < this.src.length && !(this._peek() === '*' && this._peek(1) === '/')) this._adv();
        if (this.i >= this.src.length) this._err('unterminated block comment');
        this._adv(); this._adv();
        continue;
      }
      return;
    }
  }

  _number(line, col) {
    let s = '';
    while (isDigit(this._peek())) s += this._adv();
    if (this._peek() === '.' && isDigit(this._peek(1))) {
      s += this._adv();
      while (isDigit(this._peek())) s += this._adv();
    } else if (this._peek() === '.') {
      // allow trailing-dot form like "3." → 3
      s += this._adv();
    }
    if (this._peek() === 'e' || this._peek() === 'E') {
      s += this._adv();
      if (this._peek() === '+' || this._peek() === '-') s += this._adv();
      if (!isDigit(this._peek())) this._err('malformed number: expected digits in exponent', line, col);
      while (isDigit(this._peek())) s += this._adv();
    }
    return this._tok(TT.NUMBER, parseFloat(s), line, col);
  }

  _string(line, col) {
    const quote = this._adv();
    let s = '';
    for (;;) {
      if (this.i >= this.src.length) this._err('unterminated string', line, col);
      const c = this._adv();
      if (c === quote) break;
      if (c === '\n') this._err('unterminated string (newline in string)', line, col);
      if (c === '\\') {
        const e = this._adv();
        switch (e) {
          case 'n': s += '\n'; break;
          case 't': s += '\t'; break;
          case 'r': s += '\r'; break;
          case '\\': s += '\\'; break;
          case '"': s += '"'; break;
          case "'": s += "'"; break;
          case '0': s += '\0'; break;
          case 'u': {
            let hex = '';
            for (let k = 0; k < 4; k++) {
              const h = this._adv();
              if (!/[0-9a-fA-F]/.test(h || '')) this._err('invalid \\u escape', line, col);
              hex += h;
            }
            s += String.fromCharCode(parseInt(hex, 16));
            break;
          }
          default: this._err(`invalid escape \\${e}`, line, col);
        }
      } else {
        s += c;
      }
    }
    return this._tok(TT.STRING, s, line, col);
  }

  _ident(line, col) {
    let s = '';
    while (isIdentPart(this._peek())) s += this._adv();
    return this._tok(KEYWORDS.has(s) ? TT.KEYWORD : TT.IDENT, s, line, col);
  }

  _punct(line, col) {
    // Longest-match over multi-char operators.
    const two = (this._peek() || '') + (this._peek(1) || '');
    const twoOps = new Set(['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=']);
    if (twoOps.has(two)) { this._adv(); this._adv(); return this._tok(TT.PUNCT, two, line, col); }
    const c = this._adv();
    const oneOps = new Set(['+', '-', '*', '/', '%', '(', ')', '{', '}', '[', ']',
      ',', ';', '=', '<', '>', '!', '.', ':']);
    if (oneOps.has(c)) return this._tok(TT.PUNCT, c, line, col);
    this._err(`unexpected character ${JSON.stringify(c)}`, line, col);
  }
}

// ──────────────────────────────────────────────────────────────── parser ──
//
// Statements by recursive descent; expressions by a Pratt (precedence-climbing)
// parser. AST nodes are plain objects tagged with `type`.

// Binary-operator binding powers (higher binds tighter).
const BP = {
  '||': 1, '&&': 2,
  '==': 3, '!=': 3,
  '<': 4, '>': 4, '<=': 4, '>=': 4,
  '+': 5, '-': 5,
  '*': 6, '/': 6, '%': 6,
};
const CALL_BP = 8; // call / index / member — tighter than any binary op

class Parser {
  constructor(tokens) { this.toks = tokens; this.p = 0; }
  _peek(k = 0) { return this.toks[this.p + k]; }
  _next() { return this.toks[this.p++]; }
  _err(msg, tok) {
    const t = tok || this._peek();
    throw new MicaError(msg, t ? t.line : null, t ? t.col : null);
  }
  _is(value) { const t = this._peek(); return t && t.value === value && (t.type === TT.PUNCT || t.type === TT.KEYWORD); }
  _eat(value) {
    const t = this._peek();
    if (!t || t.value !== value) this._err(`expected ${JSON.stringify(value)}${t ? `, got ${JSON.stringify(t.value ?? 'EOF')}` : ''}`, t);
    return this._next();
  }

  parseProgram() {
    const body = [];
    while (this._peek().type !== TT.EOF) body.push(this.parseStatement());
    return { type: 'Program', body };
  }

  parseStatement() {
    const t = this._peek();
    if (t.type === TT.KEYWORD) {
      switch (t.value) {
        case 'let': return this.parseLet();
        case 'return': return this.parseReturn();
        case 'if': return this.parseIf();
        case 'while': return this.parseWhile();
        case 'for': return this.parseFor();
        case 'break': { const k = this._next(); this._eat(';'); return { type: 'Break', line: k.line, col: k.col }; }
        case 'continue': { const k = this._next(); this._eat(';'); return { type: 'Continue', line: k.line, col: k.col }; }
        case 'fn':
          // Named function declaration sugar: `fn name(..) { .. }`
          if (this._peek(1) && this._peek(1).type === TT.IDENT) return this.parseFnDecl();
          break;
      }
    }
    if (this._is('{')) return this.parseBlock();
    return this.parseExprStatement();
  }

  parseLet() {
    const kw = this._eat('let');
    const name = this._peek();
    if (name.type !== TT.IDENT) this._err('expected a variable name after let', name);
    this._next();
    this._eat('=');
    const value = this.parseExpr();
    this._eat(';');
    return { type: 'Let', name: name.value, value, line: kw.line, col: kw.col };
  }

  parseFnDecl() {
    const kw = this._eat('fn');
    const name = this._next(); // IDENT
    const fn = this.parseFnFrom(kw);
    return { type: 'Let', name: name.value, value: fn, line: kw.line, col: kw.col };
  }

  parseReturn() {
    const kw = this._eat('return');
    let value = null;
    if (!this._is(';')) value = this.parseExpr();
    this._eat(';');
    return { type: 'Return', value, line: kw.line, col: kw.col };
  }

  parseIf() {
    const kw = this._eat('if');
    this._eat('(');
    const test = this.parseExpr();
    this._eat(')');
    const consequent = this.parseStatement();
    let alternate = null;
    if (this._is('else')) { this._next(); alternate = this.parseStatement(); }
    return { type: 'If', test, consequent, alternate, line: kw.line, col: kw.col };
  }

  parseWhile() {
    const kw = this._eat('while');
    this._eat('(');
    const test = this.parseExpr();
    this._eat(')');
    const body = this.parseStatement();
    return { type: 'While', test, body, line: kw.line, col: kw.col };
  }

  parseFor() {
    const kw = this._eat('for');
    this._eat('(');
    let init = null;
    if (this._is(';')) { this._next(); }
    else if (this._is('let')) { init = this.parseLet(); }
    else { init = this.parseExprStatement(); }
    let test = null;
    if (!this._is(';')) test = this.parseExpr();
    this._eat(';');
    let update = null;
    if (!this._is(')')) update = this.parseExpr();
    this._eat(')');
    const body = this.parseStatement();
    return { type: 'For', init, test, update, body, line: kw.line, col: kw.col };
  }

  parseBlock() {
    const open = this._eat('{');
    const body = [];
    while (!this._is('}')) {
      if (this._peek().type === TT.EOF) this._err('unterminated block (expected "}")', open);
      body.push(this.parseStatement());
    }
    this._eat('}');
    return { type: 'Block', body, line: open.line, col: open.col };
  }

  parseExprStatement() {
    const expr = this.parseExpr();
    this._eat(';');
    return { type: 'ExprStatement', expr, line: expr.line, col: expr.col };
  }

  // ── expressions (Pratt) ──

  parseExpr() { return this.parseAssign(); }

  parseAssign() {
    const left = this.parseBinary(0);
    const t = this._peek();
    if (t && t.type === TT.PUNCT && ['=', '+=', '-=', '*=', '/='].includes(t.value)) {
      this._next();
      if (left.type !== 'Identifier' && left.type !== 'Index')
        this._err('invalid assignment target', t);
      const right = this.parseAssign(); // right-associative
      let value = right;
      if (t.value !== '=') {
        value = { type: 'Binary', op: t.value[0], left, right, line: t.line, col: t.col };
      }
      return { type: 'Assign', target: left, value, line: t.line, col: t.col };
    }
    return left;
  }

  parseBinary(minBp) {
    let left = this.parseUnary();
    for (;;) {
      const t = this._peek();
      if (!t || t.type !== TT.PUNCT || !(t.value in BP)) break;
      const bp = BP[t.value];
      if (bp < minBp) break;
      this._next();
      const right = this.parseBinary(bp + 1); // left-associative
      if (t.value === '&&' || t.value === '||') {
        left = { type: 'Logical', op: t.value, left, right, line: t.line, col: t.col };
      } else {
        left = { type: 'Binary', op: t.value, left, right, line: t.line, col: t.col };
      }
    }
    return left;
  }

  parseUnary() {
    const t = this._peek();
    if (t && t.type === TT.PUNCT && (t.value === '-' || t.value === '!')) {
      this._next();
      const operand = this.parseUnary();
      return { type: 'Unary', op: t.value, operand, line: t.line, col: t.col };
    }
    return this.parsePostfix();
  }

  parsePostfix() {
    let node = this.parsePrimary();
    for (;;) {
      if (this._is('(')) {
        const open = this._next();
        const args = [];
        if (!this._is(')')) {
          args.push(this.parseExpr());
          while (this._is(',')) { this._next(); args.push(this.parseExpr()); }
        }
        this._eat(')');
        node = { type: 'Call', callee: node, args, line: open.line, col: open.col };
      } else if (this._is('[')) {
        const open = this._next();
        const index = this.parseExpr();
        this._eat(']');
        node = { type: 'Index', object: node, index, line: open.line, col: open.col };
      } else {
        break;
      }
    }
    return node;
  }

  parsePrimary() {
    const t = this._peek();
    if (!t || t.type === TT.EOF) this._err('unexpected end of input', t);
    if (t.type === TT.NUMBER) { this._next(); return { type: 'Number', value: t.value, line: t.line, col: t.col }; }
    if (t.type === TT.STRING) { this._next(); return { type: 'String', value: t.value, line: t.line, col: t.col }; }
    if (t.type === TT.IDENT) { this._next(); return { type: 'Identifier', name: t.value, line: t.line, col: t.col }; }
    if (t.type === TT.KEYWORD) {
      switch (t.value) {
        case 'true': this._next(); return { type: 'Bool', value: true, line: t.line, col: t.col };
        case 'false': this._next(); return { type: 'Bool', value: false, line: t.line, col: t.col };
        case 'nil': this._next(); return { type: 'Nil', line: t.line, col: t.col };
        case 'fn': { const kw = this._next(); return this.parseFnFrom(kw); }
      }
    }
    if (t.value === '(') { this._next(); const e = this.parseExpr(); this._eat(')'); return e; }
    if (t.value === '[') {
      const open = this._next();
      const elements = [];
      if (!this._is(']')) {
        elements.push(this.parseExpr());
        while (this._is(',')) { this._next(); if (this._is(']')) break; elements.push(this.parseExpr()); }
      }
      this._eat(']');
      return { type: 'Array', elements, line: open.line, col: open.col };
    }
    this._err(`unexpected ${JSON.stringify(t.value ?? 'EOF')}`, t);
  }

  // `fn` keyword already consumed; parse `(params) { body }`.
  parseFnFrom(kw) {
    this._eat('(');
    const params = [];
    if (!this._is(')')) {
      const first = this._peek();
      if (first.type !== TT.IDENT) this._err('expected a parameter name', first);
      params.push(this._next().value);
      while (this._is(',')) {
        this._next();
        const p = this._peek();
        if (p.type !== TT.IDENT) this._err('expected a parameter name', p);
        params.push(this._next().value);
      }
    }
    this._eat(')');
    const body = this.parseBlock();
    return { type: 'Function', params, body, line: kw.line, col: kw.col };
  }
}

// ─────────────────────────────────────────────────────────── runtime ──

// Lexical scope: a chain of frames. Closures capture the frame they were
// defined in, which is the whole point of the exercise.
class Environment {
  constructor(parent = null) { this.vars = new Map(); this.parent = parent; }
  define(name, value) { this.vars.set(name, value); }
  has(name) {
    let e = this;
    while (e) { if (e.vars.has(name)) return true; e = e.parent; }
    return false;
  }
  get(name, node) {
    let e = this;
    while (e) { if (e.vars.has(name)) return e.vars.get(name); e = e.parent; }
    throw new MicaError(`undefined variable "${name}"`, node && node.line, node && node.col);
  }
  assign(name, value, node) {
    let e = this;
    while (e) { if (e.vars.has(name)) { e.vars.set(name, value); return value; } e = e.parent; }
    throw new MicaError(`cannot assign to undefined variable "${name}"`, node && node.line, node && node.col);
  }
}

// A user-defined function value: its parameter list, body, and the closed-over
// environment.
class MicaFunction {
  constructor(decl, closure, name) {
    this.decl = decl;
    this.closure = closure;
    this.name = name || '<anonymous>';
  }
}

// Control-flow signals, thrown and caught inside the interpreter rather than
// modeled as values.
class ReturnSignal { constructor(value) { this.value = value; } }
class BreakSignal {}
class ContinueSignal {}

// ─────────────────────────────────────────────────────────── interpreter ──

class Interpreter {
  constructor(options = {}) {
    this.output = [];
    this.print = options.print || ((s) => { this.output.push(s); });
    this.maxSteps = options.maxSteps || 5_000_000; // guard against runaway loops
    this.steps = 0;
    this.globals = new Environment();
    this._installBuiltins();
  }

  _tick(node) {
    if (++this.steps > this.maxSteps)
      throw new MicaError('execution step limit exceeded (possible infinite loop)', node && node.line, node && node.col);
  }

  run(source) {
    const tokens = new Lexer(source).tokenize();
    const ast = new Parser(tokens).parseProgram();
    let result = null;
    try {
      for (const stmt of ast.body) result = this.execute(stmt, this.globals);
    } catch (sig) {
      if (sig instanceof ReturnSignal) return sig.value;
      if (sig instanceof BreakSignal || sig instanceof ContinueSignal)
        throw new MicaError('break/continue outside of a loop');
      throw sig;
    }
    return result;
  }

  execute(node, env) {
    this._tick(node);
    switch (node.type) {
      case 'Let': {
        const v = this.evaluate(node.value, env);
        if (v instanceof MicaFunction && v.name === '<anonymous>') v.name = node.name;
        env.define(node.name, v);
        return v;
      }
      case 'ExprStatement': return this.evaluate(node.expr, env);
      case 'Block': return this.execBlock(node.body, new Environment(env));
      case 'If':
        if (truthy(this.evaluate(node.test, env))) return this.execute(node.consequent, env);
        else if (node.alternate) return this.execute(node.alternate, env);
        return null;
      case 'While':
        while (truthy(this.evaluate(node.test, env))) {
          this._tick(node);
          try { this.execute(node.body, env); }
          catch (sig) { if (sig instanceof BreakSignal) break; if (sig instanceof ContinueSignal) continue; throw sig; }
        }
        return null;
      case 'For': {
        const loopEnv = new Environment(env);
        if (node.init) this.execute(node.init, loopEnv);
        while (node.test ? truthy(this.evaluate(node.test, loopEnv)) : true) {
          this._tick(node);
          try { this.execute(node.body, loopEnv); }
          catch (sig) {
            if (sig instanceof BreakSignal) break;
            if (sig instanceof ContinueSignal) { if (node.update) this.evaluate(node.update, loopEnv); continue; }
            throw sig;
          }
          if (node.update) this.evaluate(node.update, loopEnv);
        }
        return null;
      }
      case 'Return': throw new ReturnSignal(node.value ? this.evaluate(node.value, env) : null);
      case 'Break': throw new BreakSignal();
      case 'Continue': throw new ContinueSignal();
      default: return this.evaluate(node, env);
    }
  }

  execBlock(stmts, env) {
    let result = null;
    for (const s of stmts) result = this.execute(s, env);
    return result;
  }

  evaluate(node, env) {
    this._tick(node);
    switch (node.type) {
      case 'Number': return node.value;
      case 'String': return node.value;
      case 'Bool': return node.value;
      case 'Nil': return null;
      case 'Array': return node.elements.map((e) => this.evaluate(e, env));
      case 'Identifier': return env.get(node.name, node);
      case 'Function': return new MicaFunction(node, env);
      case 'Assign': return this.evalAssign(node, env);
      case 'Unary': return this.evalUnary(node, env);
      case 'Logical': {
        const l = this.evaluate(node.left, env);
        if (node.op === '&&') return truthy(l) ? this.evaluate(node.right, env) : l;
        return truthy(l) ? l : this.evaluate(node.right, env);
      }
      case 'Binary': return this.evalBinary(node, env);
      case 'Index': return this.evalIndex(node, env);
      case 'Call': return this.evalCall(node, env);
      default: throw new MicaError(`cannot evaluate node ${node.type}`, node.line, node.col);
    }
  }

  evalAssign(node, env) {
    const value = this.evaluate(node.value, env);
    if (node.target.type === 'Identifier') {
      return env.assign(node.target.name, value, node);
    }
    // Index assignment: a[i] = v  or  str not allowed (immutable)
    const obj = this.evaluate(node.target.object, env);
    const idx = this.evaluate(node.target.index, env);
    if (Array.isArray(obj)) {
      let i = idx;
      if (typeof i !== 'number' || !Number.isInteger(i))
        throw new MicaError('array index must be an integer', node.line, node.col);
      if (i < 0) i += obj.length;
      if (i < 0 || i >= obj.length)
        throw new MicaError(`array index ${idx} out of range (length ${obj.length})`, node.line, node.col);
      obj[i] = value;
      return value;
    }
    throw new MicaError(`cannot index-assign into ${typeName(obj)}`, node.line, node.col);
  }

  evalUnary(node, env) {
    const v = this.evaluate(node.operand, env);
    if (node.op === '-') {
      if (typeof v !== 'number') throw new MicaError(`unary "-" needs a number, got ${typeName(v)}`, node.line, node.col);
      return -v;
    }
    return !truthy(v); // "!"
  }

  evalBinary(node, env) {
    const l = this.evaluate(node.left, env);
    const r = this.evaluate(node.right, env);
    const op = node.op;
    if (op === '==') return eq(l, r);
    if (op === '!=') return !eq(l, r);
    if (op === '+') {
      if (typeof l === 'number' && typeof r === 'number') return l + r;
      if (typeof l === 'string' || typeof r === 'string') return micaStr(l) + micaStr(r);
      if (Array.isArray(l) && Array.isArray(r)) return l.concat(r);
      throw new MicaError(`"+" cannot combine ${typeName(l)} and ${typeName(r)}`, node.line, node.col);
    }
    // remaining arithmetic / comparison require numbers (comparison also strings)
    if ((op === '<' || op === '>' || op === '<=' || op === '>=')) {
      if (typeof l === 'string' && typeof r === 'string') {
        if (op === '<') return l < r; if (op === '>') return l > r;
        if (op === '<=') return l <= r; return l >= r;
      }
    }
    if (typeof l !== 'number' || typeof r !== 'number')
      throw new MicaError(`"${op}" needs numbers, got ${typeName(l)} and ${typeName(r)}`, node.line, node.col);
    switch (op) {
      case '-': return l - r;
      case '*': return l * r;
      case '/':
        if (r === 0) throw new MicaError('division by zero', node.line, node.col);
        return l / r;
      case '%':
        if (r === 0) throw new MicaError('modulo by zero', node.line, node.col);
        return l % r;
      case '<': return l < r;
      case '>': return l > r;
      case '<=': return l <= r;
      case '>=': return l >= r;
      default: throw new MicaError(`unknown operator ${op}`, node.line, node.col);
    }
  }

  evalIndex(node, env) {
    const obj = this.evaluate(node.object, env);
    const idx = this.evaluate(node.index, env);
    if (Array.isArray(obj) || typeof obj === 'string') {
      if (typeof idx !== 'number' || !Number.isInteger(idx))
        throw new MicaError('index must be an integer', node.line, node.col);
      let i = idx;
      if (i < 0) i += obj.length;
      if (i < 0 || i >= obj.length)
        throw new MicaError(`index ${idx} out of range (length ${obj.length})`, node.line, node.col);
      return obj[i];
    }
    throw new MicaError(`cannot index into ${typeName(obj)}`, node.line, node.col);
  }

  evalCall(node, env) {
    const callee = this.evaluate(node.callee, env);
    const args = node.args.map((a) => this.evaluate(a, env));
    return this.callValue(callee, args, node);
  }

  callValue(callee, args, node) {
    if (typeof callee === 'function') { // builtin
      return callee(args, node, this);
    }
    if (callee instanceof MicaFunction) {
      const { params, body } = callee.decl;
      if (args.length !== params.length)
        throw new MicaError(`${callee.name} expects ${params.length} argument(s), got ${args.length}`, node && node.line, node && node.col);
      const local = new Environment(callee.closure);
      for (let i = 0; i < params.length; i++) local.define(params[i], args[i]);
      try {
        this.execBlock(body.body, local);
      } catch (sig) {
        if (sig instanceof ReturnSignal) return sig.value;
        throw sig;
      }
      return null;
    }
    throw new MicaError(`${typeName(callee)} is not callable`, node && node.line, node && node.col);
  }

  _installBuiltins() {
    const g = this.globals;
    const def = (name, fn) => g.define(name, fn);
    const arity = (name, args, n, node) => {
      if (args.length !== n) throw new MicaError(`${name}() expects ${n} argument(s), got ${args.length}`, node && node.line, node && node.col);
    };

    def('print', (args) => { this.print(args.map(micaStr).join(' ')); return null; });
    def('len', (args, node) => {
      arity('len', args, 1, node);
      const v = args[0];
      if (typeof v === 'string' || Array.isArray(v)) return v.length;
      throw new MicaError(`len() needs a string or array, got ${typeName(v)}`, node && node.line, node && node.col);
    });
    def('push', (args, node) => {
      arity('push', args, 2, node);
      if (!Array.isArray(args[0])) throw new MicaError(`push() needs an array, got ${typeName(args[0])}`, node && node.line, node && node.col);
      args[0].push(args[1]); return args[0];
    });
    def('pop', (args, node) => {
      arity('pop', args, 1, node);
      if (!Array.isArray(args[0])) throw new MicaError(`pop() needs an array, got ${typeName(args[0])}`, node && node.line, node && node.col);
      return args[0].length ? args[0].pop() : null;
    });
    def('str', (args, node) => { arity('str', args, 1, node); return micaStr(args[0]); });
    def('num', (args, node) => {
      arity('num', args, 1, node);
      const v = args[0];
      if (typeof v === 'number') return v;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'string') {
        const n = Number(v.trim());
        if (v.trim() === '' || Number.isNaN(n)) throw new MicaError(`num() cannot parse ${JSON.stringify(v)}`, node && node.line, node && node.col);
        return n;
      }
      throw new MicaError(`num() cannot convert ${typeName(v)}`, node && node.line, node && node.col);
    });
    def('type', (args, node) => { arity('type', args, 1, node); return typeName(args[0]); });
    def('floor', (args, node) => { arity('floor', args, 1, node); numArg('floor', args[0], node); return Math.floor(args[0]); });
    def('ceil', (args, node) => { arity('ceil', args, 1, node); numArg('ceil', args[0], node); return Math.ceil(args[0]); });
    def('round', (args, node) => { arity('round', args, 1, node); numArg('round', args[0], node); return Math.round(args[0]); });
    def('abs', (args, node) => { arity('abs', args, 1, node); numArg('abs', args[0], node); return Math.abs(args[0]); });
    def('sqrt', (args, node) => { arity('sqrt', args, 1, node); numArg('sqrt', args[0], node); return Math.sqrt(args[0]); });
    def('min', (args, node) => { if (!args.length) throw new MicaError('min() needs at least one argument', node && node.line, node && node.col); args.forEach((a) => numArg('min', a, node)); return Math.min(...args); });
    def('max', (args, node) => { if (!args.length) throw new MicaError('max() needs at least one argument', node && node.line, node && node.col); args.forEach((a) => numArg('max', a, node)); return Math.max(...args); });
    def('upper', (args, node) => { arity('upper', args, 1, node); strArg('upper', args[0], node); return args[0].toUpperCase(); });
    def('lower', (args, node) => { arity('lower', args, 1, node); strArg('lower', args[0], node); return args[0].toLowerCase(); });
    def('split', (args, node) => {
      arity('split', args, 2, node); strArg('split', args[0], node); strArg('split', args[1], node);
      return args[1] === '' ? Array.from(args[0]) : args[0].split(args[1]);
    });
    def('join', (args, node) => {
      arity('join', args, 2, node);
      if (!Array.isArray(args[0])) throw new MicaError(`join() needs an array, got ${typeName(args[0])}`, node && node.line, node && node.col);
      strArg('join', args[1], node);
      return args[0].map(micaStr).join(args[1]);
    });
    def('slice', (args, node) => {
      if (args.length < 2 || args.length > 3) throw new MicaError(`slice() expects 2 or 3 arguments, got ${args.length}`, node && node.line, node && node.col);
      const v = args[0];
      if (!Array.isArray(v) && typeof v !== 'string') throw new MicaError(`slice() needs a string or array, got ${typeName(v)}`, node && node.line, node && node.col);
      const start = args[1], end = args.length === 3 ? args[2] : v.length;
      return v.slice(start, end);
    });
    def('range', (args, node) => {
      let start = 0, end, step = 1;
      if (args.length === 1) { end = args[0]; }
      else if (args.length === 2) { start = args[0]; end = args[1]; }
      else if (args.length === 3) { start = args[0]; end = args[1]; step = args[2]; }
      else throw new MicaError(`range() expects 1-3 arguments, got ${args.length}`, node && node.line, node && node.col);
      [start, end, step].forEach((a) => numArg('range', a, node));
      if (step === 0) throw new MicaError('range() step cannot be zero', node && node.line, node && node.col);
      const out = [];
      if (step > 0) for (let i = start; i < end; i += step) out.push(i);
      else for (let i = start; i > end; i += step) out.push(i);
      return out;
    });
    def('clock', () => Date.now() / 1000);
  }
}

function numArg(name, v, node) {
  if (typeof v !== 'number') throw new MicaError(`${name}() needs a number, got ${typeName(v)}`, node && node.line, node && node.col);
}
function strArg(name, v, node) {
  if (typeof v !== 'string') throw new MicaError(`${name}() needs a string, got ${typeName(v)}`, node && node.line, node && node.col);
}

// ─────────────────────────────────────────────────────────── value helpers ──

function truthy(v) {
  if (v === null || v === false) return false;
  if (v === 0) return false;
  if (v === '') return false;
  return true;
}

function eq(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!eq(a[i], b[i])) return false;
    return true;
  }
  return a === b;
}

function typeName(v) {
  if (v === null) return 'nil';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'string') return 'string';
  if (typeof v === 'boolean') return 'bool';
  if (Array.isArray(v)) return 'array';
  if (v instanceof MicaFunction || typeof v === 'function') return 'function';
  return 'unknown';
}

// How a value prints (for `print`, `str`, and the REPL).
function micaStr(v) {
  if (v === null) return 'nil';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (Object.is(v, -0)) return '0';
    return String(v);
  }
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return '[' + v.map(reprElement).join(', ') + ']';
  if (v instanceof MicaFunction) return `<fn ${v.name}>`;
  if (typeof v === 'function') return '<builtin>';
  return String(v);
}
// Inside arrays, strings are quoted so the structure is readable.
function reprElement(v) {
  if (typeof v === 'string') return JSON.stringify(v);
  return micaStr(v);
}

// ─────────────────────────────────────────────────────────── public API ──

// Parse source → AST (handy for tooling / tests).
function parse(source) {
  const tokens = new Lexer(source).tokenize();
  return new Parser(tokens).parseProgram();
}

// Tokenize only.
function tokenize(source) { return new Lexer(source).tokenize(); }

// Run a program, returning { result, output } or throwing a MicaError.
function run(source, options = {}) {
  const interp = new Interpreter(options);
  const result = interp.run(source);
  return { result, output: interp.output, interpreter: interp };
}

const Mica = {
  MicaError, Lexer, Parser, Interpreter, Environment, MicaFunction,
  parse, tokenize, run, truthy, eq, typeName, micaStr,
};

if (typeof module !== 'undefined' && module.exports) module.exports = Mica;
if (typeof window !== 'undefined') window.Mica = Mica;
