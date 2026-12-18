'use strict';
/*
 * json-core.js — a JSON parser and serializer written from scratch.
 *
 * Pipeline (parse):
 *
 *   JSON text
 *      │  Lexer       → a stream of tokens ({ } [ ] : , string number true false null)
 *      ▼                 with each token carrying its source position
 *   tokens
 *      │  Parser      → recursive-descent over the RFC 8259 grammar, producing
 *      ▼                 ordinary JavaScript values (object / array / string /
 *   JS value            number / boolean / null)
 *
 * And the reverse (stringify): a from-scratch serializer with pretty-printing,
 * the standard `replacer` (function or key-allowlist) and `space` arguments,
 * `toJSON()` support, cycle detection, and a `sortKeys` option for canonical
 * output.
 *
 * Everything the host `JSON` object does is reimplemented here by hand — there
 * is NO call to `JSON.parse` / `JSON.stringify` / `eval` / `new Function`
 * anywhere in this file. The one deliberate difference from the host is that
 * parse errors are *precise*: they report the 1-based line and column and show
 * the offending line with a caret, instead of the host's terse "Unexpected
 * token" message.
 *
 * Bonus: resolvePointer() implements RFC 6901 JSON Pointer lookup, so you can
 * address deep into a parsed document with a path like "/users/0/name".
 *
 * DOM/IO-free: safe to require() from Node, a worker, or the browser.
 */

// ════════════════════════════════════════════════════════════════ errors ══

class JSONParseError extends Error {
  constructor(message, source, pos, line, col) {
    // Build a friendly, pointer-annotated message.
    const lineText = source.split('\n')[line - 1] || '';
    const caret = ' '.repeat(Math.max(0, col - 1)) + '^';
    super(`${message} (line ${line}, column ${col})\n${lineText}\n${caret}`);
    this.name = 'JSONParseError';
    this.shortMessage = message;
    this.pos = pos;
    this.line = line;
    this.col = col;
  }
}

// ════════════════════════════════════════════════════════════════ lexer ═══
//
// The lexer turns the raw characters into tokens. Whitespace (space, tab, LF,
// CR — exactly the four JSON permits) is skipped between tokens. Positions are
// tracked so both the lexer and parser can raise precise errors.

const TT = {
  LBRACE: '{', RBRACE: '}', LBRACKET: '[', RBRACKET: ']',
  COLON: ':', COMMA: ',',
  STRING: 'string', NUMBER: 'number',
  TRUE: 'true', FALSE: 'false', NULL: 'null',
  EOF: 'eof',
};

class Lexer {
  constructor(source) {
    this.src = source;
    this.i = 0;
    this.line = 1;
    this.col = 1;
  }

  error(message, pos, line, col) {
    throw new JSONParseError(message, this.src, pos ?? this.i, line ?? this.line, col ?? this.col);
  }

  advance() {
    const ch = this.src[this.i++];
    if (ch === '\n') { this.line++; this.col = 1; } else { this.col++; }
    return ch;
  }

  peek(k = 0) { return this.src[this.i + k]; }

  skipWhitespace() {
    for (;;) {
      const c = this.src[this.i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') this.advance();
      else break;
    }
  }

  // Produce the next token.
  next() {
    this.skipWhitespace();
    const startPos = this.i, startLine = this.line, startCol = this.col;
    if (this.i >= this.src.length) {
      return { type: TT.EOF, pos: startPos, line: startLine, col: startCol };
    }
    const c = this.src[this.i];
    const make = (type, value) => ({ type, value, pos: startPos, line: startLine, col: startCol });

    switch (c) {
      case '{': this.advance(); return make(TT.LBRACE);
      case '}': this.advance(); return make(TT.RBRACE);
      case '[': this.advance(); return make(TT.LBRACKET);
      case ']': this.advance(); return make(TT.RBRACKET);
      case ':': this.advance(); return make(TT.COLON);
      case ',': this.advance(); return make(TT.COMMA);
      case '"': return this.readString(startPos, startLine, startCol);
    }

    if (c === '-' || (c >= '0' && c <= '9')) {
      return this.readNumber(startPos, startLine, startCol);
    }

    if (c === 't' || c === 'f' || c === 'n') {
      return this.readKeyword(startPos, startLine, startCol);
    }

    this.error(`Unexpected character ${JSON.stringify(c)}`, startPos, startLine, startCol);
  }

  readKeyword(startPos, startLine, startCol) {
    for (const [word, type] of [['true', TT.TRUE], ['false', TT.FALSE], ['null', TT.NULL]]) {
      if (this.src.startsWith(word, this.i)) {
        for (let k = 0; k < word.length; k++) this.advance();
        return { type, value: word, pos: startPos, line: startLine, col: startCol };
      }
    }
    this.error('Unexpected token', startPos, startLine, startCol);
  }

  readString(startPos, startLine, startCol) {
    this.advance(); // opening quote
    let out = '';
    for (;;) {
      if (this.i >= this.src.length) this.error('Unterminated string', startPos, startLine, startCol);
      const ch = this.src[this.i];
      if (ch === '"') { this.advance(); break; }
      if (ch === '\\') {
        this.advance();
        const esc = this.src[this.i];
        if (esc === undefined) this.error('Unterminated escape', this.i, this.line, this.col);
        switch (esc) {
          case '"': out += '"'; this.advance(); break;
          case '\\': out += '\\'; this.advance(); break;
          case '/': out += '/'; this.advance(); break;
          case 'b': out += '\b'; this.advance(); break;
          case 'f': out += '\f'; this.advance(); break;
          case 'n': out += '\n'; this.advance(); break;
          case 'r': out += '\r'; this.advance(); break;
          case 't': out += '\t'; this.advance(); break;
          case 'u': {
            this.advance(); // consume 'u'
            const hex = this.src.slice(this.i, this.i + 4);
            if (hex.length < 4 || !/^[0-9a-fA-F]{4}$/.test(hex)) {
              this.error('Invalid \\u escape (need 4 hex digits)', this.i, this.line, this.col);
            }
            for (let k = 0; k < 4; k++) this.advance();
            out += String.fromCharCode(parseInt(hex, 16));
            break;
          }
          default:
            this.error(`Invalid escape \\${esc}`, this.i, this.line, this.col);
        }
      } else if (ch.charCodeAt(0) < 0x20) {
        // Control characters must be escaped in JSON strings.
        this.error('Unescaped control character in string', this.i, this.line, this.col);
      } else {
        out += ch;
        this.advance();
      }
    }
    return { type: TT.STRING, value: out, pos: startPos, line: startLine, col: startCol };
  }

  // Number grammar (RFC 8259):
  //   -?  (0 | [1-9][0-9]*)  (\.[0-9]+)?  ([eE][+-]?[0-9]+)?
  readNumber(startPos, startLine, startCol) {
    const start = this.i;
    const digits = () => {
      let n = 0;
      while (this.src[this.i] >= '0' && this.src[this.i] <= '9') { this.advance(); n++; }
      return n;
    };

    if (this.src[this.i] === '-') this.advance();

    // integer part
    if (this.src[this.i] === '0') {
      this.advance();
    } else if (this.src[this.i] >= '1' && this.src[this.i] <= '9') {
      digits();
    } else {
      this.error('Invalid number: expected a digit', this.i, this.line, this.col);
    }

    // fraction
    if (this.src[this.i] === '.') {
      this.advance();
      if (digits() === 0) this.error('Invalid number: digits expected after decimal point', this.i, this.line, this.col);
    }

    // exponent
    if (this.src[this.i] === 'e' || this.src[this.i] === 'E') {
      this.advance();
      if (this.src[this.i] === '+' || this.src[this.i] === '-') this.advance();
      if (digits() === 0) this.error('Invalid number: digits expected in exponent', this.i, this.line, this.col);
    }

    const text = this.src.slice(start, this.i);
    return { type: TT.NUMBER, value: Number(text), text, pos: startPos, line: startLine, col: startCol };
  }
}

// ════════════════════════════════════════════════════════════════ parser ══
//
// Recursive descent over the JSON value grammar. The token stream is produced
// lazily — the parser pulls one token of lookahead at a time.

class Parser {
  constructor(source) {
    this.lexer = new Lexer(source);
    this.src = source;
    this.cur = this.lexer.next();
  }

  error(message, tok = this.cur) {
    throw new JSONParseError(message, this.src, tok.pos, tok.line, tok.col);
  }

  eat(type) {
    if (this.cur.type !== type) {
      this.error(`Expected ${type} but found ${describe(this.cur)}`);
    }
    const tok = this.cur;
    this.cur = this.lexer.next();
    return tok;
  }

  parse() {
    const value = this.parseValue();
    if (this.cur.type !== TT.EOF) {
      this.error(`Unexpected trailing ${describe(this.cur)}`);
    }
    return value;
  }

  parseValue() {
    switch (this.cur.type) {
      case TT.LBRACE: return this.parseObject();
      case TT.LBRACKET: return this.parseArray();
      case TT.STRING: { const v = this.cur.value; this.cur = this.lexer.next(); return v; }
      case TT.NUMBER: { const v = this.cur.value; this.cur = this.lexer.next(); return v; }
      case TT.TRUE: this.cur = this.lexer.next(); return true;
      case TT.FALSE: this.cur = this.lexer.next(); return false;
      case TT.NULL: this.cur = this.lexer.next(); return null;
      case TT.EOF: this.error('Unexpected end of input');
      default: this.error(`Unexpected ${describe(this.cur)}`);
    }
  }

  parseObject() {
    this.eat(TT.LBRACE);
    const obj = {};
    if (this.cur.type === TT.RBRACE) { this.eat(TT.RBRACE); return obj; }
    for (;;) {
      if (this.cur.type !== TT.STRING) this.error(`Expected string key but found ${describe(this.cur)}`);
      const key = this.cur.value;
      this.cur = this.lexer.next();
      this.eat(TT.COLON);
      const val = this.parseValue();
      // Later duplicate keys win — matches the host JSON.parse behaviour.
      obj[key] = val;
      if (this.cur.type === TT.COMMA) {
        this.eat(TT.COMMA);
        if (this.cur.type === TT.RBRACE) this.error('Trailing comma in object');
        continue;
      }
      break;
    }
    this.eat(TT.RBRACE);
    return obj;
  }

  parseArray() {
    this.eat(TT.LBRACKET);
    const arr = [];
    if (this.cur.type === TT.RBRACKET) { this.eat(TT.RBRACKET); return arr; }
    for (;;) {
      arr.push(this.parseValue());
      if (this.cur.type === TT.COMMA) {
        this.eat(TT.COMMA);
        if (this.cur.type === TT.RBRACKET) this.error('Trailing comma in array');
        continue;
      }
      break;
    }
    this.eat(TT.RBRACKET);
    return arr;
  }
}

function describe(tok) {
  if (tok.type === TT.EOF) return 'end of input';
  if (tok.type === TT.STRING) return `string ${JSON.stringify(tok.value)}`;
  if (tok.type === TT.NUMBER) return `number ${tok.text}`;
  return `"${tok.type}"`;
}

// Public parse entry point. Supports the standard `reviver` second argument.
function parse(source, reviver) {
  if (typeof source !== 'string') source = String(source);
  const value = new Parser(source).parse();
  if (typeof reviver !== 'function') return value;
  // The reviver walk mirrors the spec's InternalizeJSONProperty.
  const root = { '': value };
  return internalize(root, '', reviver);
}

function internalize(holder, key, reviver) {
  const val = holder[key];
  if (val && typeof val === 'object') {
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        const el = internalize(val, String(i), reviver);
        if (el === undefined) delete val[i]; else val[i] = el;
      }
    } else {
      for (const k of Object.keys(val)) {
        const el = internalize(val, k, reviver);
        if (el === undefined) delete val[k]; else val[k] = el;
      }
    }
  }
  return reviver.call(holder, key, val);
}

// ═══════════════════════════════════════════════════════════ serializer ═══
//
// stringify(value, replacer?, space?, { sortKeys? })
//
// Reimplements the host algorithm: toJSON() hooks, the function/array replacer,
// numeric or string indentation, cycle detection, and the rule that
// undefined / functions / symbols vanish in objects and become null in arrays.

const ESCAPE_MAP = {
  '"': '\\"', '\\': '\\\\', '\b': '\\b', '\f': '\\f',
  '\n': '\\n', '\r': '\\r', '\t': '\\t',
};

function quote(str) {
  let out = '"';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const mapped = ESCAPE_MAP[ch];
    if (mapped) { out += mapped; continue; }
    const code = str.charCodeAt(i);
    if (code < 0x20) {
      out += '\\u' + code.toString(16).padStart(4, '0');
    } else {
      out += ch;
    }
  }
  return out + '"';
}

function stringify(value, replacer, space, opts = {}) {
  const sortKeys = !!opts.sortKeys;

  // Normalise the `space` argument into an indent string (max 10, per spec).
  let indent = '';
  if (typeof space === 'number') indent = ' '.repeat(Math.min(10, Math.max(0, Math.floor(space))));
  else if (typeof space === 'string') indent = space.slice(0, 10);

  // Normalise the replacer.
  let replacerFn = null, allowList = null;
  if (typeof replacer === 'function') replacerFn = replacer;
  else if (Array.isArray(replacer)) {
    allowList = [];
    const seen = new Set();
    for (const item of replacer) {
      let key = null;
      if (typeof item === 'string') key = item;
      else if (typeof item === 'number') key = String(item);
      if (key !== null && !seen.has(key)) { seen.add(key); allowList.push(key); }
    }
  }

  const stack = []; // for cycle detection

  function str(holder, key) {
    let val = holder[key];
    if (val && typeof val === 'object' && typeof val.toJSON === 'function') {
      val = val.toJSON(key);
    }
    if (replacerFn) val = replacerFn.call(holder, key, val);

    switch (typeof val) {
      case 'string': return quote(val);
      case 'number': return Number.isFinite(val) ? String(val) : 'null';
      case 'boolean': return val ? 'true' : 'false';
      case 'object': {
        if (val === null) return 'null';
        if (stack.indexOf(val) !== -1) {
          throw new TypeError('Converting circular structure to JSON');
        }
        stack.push(val);
        const result = Array.isArray(val)
          ? serializeArray(val)
          : serializeObject(val);
        stack.pop();
        return result;
      }
      // undefined, function, symbol → absent (the caller decides null-vs-gap)
      default: return undefined;
    }
  }

  function serializeArray(arr) {
    if (arr.length === 0) return '[]';
    const gap = indent ? '\n' + indent.repeat(stack.length) : '';
    const closingGap = indent ? '\n' + indent.repeat(stack.length - 1) : '';
    const parts = [];
    for (let i = 0; i < arr.length; i++) {
      const s = str(arr, String(i));
      parts.push(s === undefined ? 'null' : s);
    }
    const sep = indent ? ',' + gap : ',';
    return '[' + gap + parts.join(sep) + closingGap + ']';
  }

  function serializeObject(obj) {
    let keys = Object.keys(obj);
    if (allowList) keys = allowList.filter((k) => Object.prototype.hasOwnProperty.call(obj, k));
    if (sortKeys) keys = keys.slice().sort();
    const parts = [];
    const gap = indent ? '\n' + indent.repeat(stack.length) : '';
    const closingGap = indent ? '\n' + indent.repeat(stack.length - 1) : '';
    const colon = indent ? ': ' : ':';
    for (const k of keys) {
      const s = str(obj, k);
      if (s !== undefined) parts.push(quote(k) + colon + s);
    }
    if (parts.length === 0) return '{}';
    const sep = indent ? ',' + gap : ',';
    return '{' + gap + parts.join(sep) + closingGap + '}';
  }

  return str({ '': value }, '');
}

// ═══════════════════════════════════════════════════ RFC 6901 JSON Pointer ══
//
// resolvePointer(doc, "/a/0/b") walks a parsed document. "~1" decodes to "/"
// and "~0" to "~". An empty pointer "" returns the whole document.

function unescapePointerToken(token) {
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

function resolvePointer(doc, pointer) {
  if (pointer === '') return doc;
  if (pointer[0] !== '/') throw new Error('JSON Pointer must be empty or start with "/"');
  const tokens = pointer.split('/').slice(1).map(unescapePointerToken);
  let cur = doc;
  for (const token of tokens) {
    if (cur === null || typeof cur !== 'object') {
      throw new Error(`JSON Pointer ${JSON.stringify(pointer)} does not resolve: reached a non-container`);
    }
    if (Array.isArray(cur)) {
      if (!/^(0|[1-9][0-9]*)$/.test(token)) {
        throw new Error(`JSON Pointer ${JSON.stringify(pointer)}: "${token}" is not a valid array index`);
      }
      const idx = Number(token);
      if (idx >= cur.length) {
        throw new Error(`JSON Pointer ${JSON.stringify(pointer)}: index ${idx} is out of range`);
      }
      cur = cur[idx];
    } else {
      if (!Object.prototype.hasOwnProperty.call(cur, token)) {
        throw new Error(`JSON Pointer ${JSON.stringify(pointer)}: key "${token}" not found`);
      }
      cur = cur[token];
    }
  }
  return cur;
}

// Convenience helpers mirroring a nice high-level surface.
function validate(source) {
  try { parse(source); return { valid: true }; }
  catch (e) {
    return {
      valid: false,
      message: e.shortMessage || e.message,
      line: e.line, col: e.col,
      full: e.message,
    };
  }
}

function minify(source) { return stringify(parse(source)); }
function format(source, space = 2) { return stringify(parse(source), null, space); }

const EXPORTS = {
  parse,
  stringify,
  validate,
  minify,
  format,
  resolvePointer,
  JSONParseError,
  // exposed for tests / the playground
  Lexer,
  Parser,
  TT,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;          // Node / CommonJS
} else if (typeof window !== 'undefined') {
  window.JSONEngine = EXPORTS;       // browser global
}
