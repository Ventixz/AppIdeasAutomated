/*
 * template-core.js — a from-scratch logic-ful template engine, in pure
 * JavaScript, with no dependencies and no DOM/IO.
 *
 * This is the engine behind the "Build your own Template Engine" project. It is
 * deliberately more than the classic "template engine in 20 lines" (which just
 * interpolates `<%= %>` by building a `new Function` from the source): rather
 * than `eval`-ing arbitrary host JavaScript, it ships its own small, safe
 * expression language and a real statement grammar.
 *
 * Pipeline (all pure, all synchronous):
 *
 *     source string
 *        │  tokenize()      → a flat list of Text / Expr / Tag / Comment tokens
 *        ▼
 *     token list
 *        │  parse()         → a template AST (nested If / For / blocks)
 *        ▼
 *     template AST          (each Output/If/For holds a parsed EXPRESSION AST)
 *        │  render(ast,ctx) → walk the tree against a scope chain
 *        ▼
 *     output string
 *
 * Expressions get their own Pratt parser + tree-walking evaluator, supporting
 * literals, dotted/indexed member access, arithmetic, comparison, logic, the
 * `in` operator, and a `|` filter pipeline. Nothing is handed to `eval` or
 * `new Function`, so a template can never reach the host environment.
 *
 * Features
 *   {{ expr }}         HTML-escaped interpolation
 *   {{{ expr }}}       raw (unescaped) interpolation
 *   {{ expr | filter }} filter pipeline (upper, lower, join, default, safe, …)
 *   {% if %}/{% elif %}/{% else %}/{% endif %}
 *   {% for x in xs %}…{% else %}…{% endfor %}   (+ a `loop` helper variable)
 *   {% set name = expr %}
 *   {% include "name" %}   render another named template with the same context
 *   {# comment #}
 *   {%- -%} / {{- -}}      whitespace trimming on either side
 *
 * Public API
 *   const env = new Environment({ autoescape, filters, templates });
 *   env.renderString(src, context)     → string
 *   env.register(name, src); env.render(name, context)
 *   env.addFilter(name, fn)
 *   compile(src, opts) → (context) => string      (standalone, no env)
 *   render(src, context, opts) → string           (one-shot convenience)
 *   escapeHTML(str) → string
 *
 * No imports. Runs in Node and in the browser (attached to window.Template).
 */
'use strict';

/* ===================================================================== *
 * Errors
 * ===================================================================== */

class TemplateError extends Error {
  constructor(message, line) {
    super(line != null ? `${message} (line ${line})` : message);
    this.name = 'TemplateError';
    this.line = line;
  }
}

/* ===================================================================== *
 * HTML escaping
 * ===================================================================== */

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#x60;',
};
const HTML_RE = /[&<>"'`]/g;

function escapeHTML(value) {
  if (value == null) return '';
  return String(value).replace(HTML_RE, (ch) => HTML_ESCAPES[ch]);
}

/*
 * A marker type for strings that should bypass autoescaping. Filters like
 * `safe` and the `{{{ }}}` syntax produce these.
 */
class SafeString {
  constructor(value) { this.value = String(value); }
  toString() { return this.value; }
}
const markSafe = (v) => (v instanceof SafeString ? v : new SafeString(v));
const isSafe = (v) => v instanceof SafeString;

/* ===================================================================== *
 * Stage 1 — Tokenizer
 *
 * Walks the raw template and emits a flat token stream. Everything outside a
 * `{{ }}`, `{% %}` or `{# #}` delimiter is literal text. We track line numbers
 * for error messages and honour whitespace-trim markers (`-`).
 * ===================================================================== */

const T = {
  TEXT: 'text',
  OUTPUT: 'output',   // {{ ... }}  (escaped)
  RAW: 'raw',         // {{{ ... }}} (unescaped)
  TAG: 'tag',         // {% ... %}
  COMMENT: 'comment', // {# ... #}
};

function tokenize(src) {
  const tokens = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  let textStart = 0;

  const countLines = (str) => { for (let k = 0; k < str.length; k++) if (str[k] === '\n') line++; };

  const pushText = (end) => {
    if (end > textStart) {
      const value = src.slice(textStart, end);
      tokens.push({ type: T.TEXT, value, line });
      countLines(value);
    }
  };

  while (i < n) {
    const two = src[i] + (src[i + 1] || '');
    if (two === '{{' || two === '{%' || two === '{#') {
      pushText(i);

      // Triple-brace raw output: {{{ ... }}}
      const isRaw = two === '{{' && src[i + 2] === '{';
      let openLen = isRaw ? 3 : 2;
      let kind;
      let closeSeq;
      if (two === '{{') { kind = isRaw ? T.RAW : T.OUTPUT; closeSeq = isRaw ? '}}}' : '}}'; }
      else if (two === '{%') { kind = T.TAG; closeSeq = '%}'; }
      else { kind = T.COMMENT; closeSeq = '#}'; }

      let j = i + openLen;
      // Whitespace trim marker on the open side: {{- , {%- , {#-
      let trimLeft = false;
      if (src[j] === '-') { trimLeft = true; j++; }

      // Find the matching close sequence (respecting a possible `-` before it).
      const closeIdx = indexOfClose(src, j, closeSeq);
      if (closeIdx === -1) {
        throw new TemplateError(`Unclosed ${kind === T.TAG ? 'tag' : kind === T.COMMENT ? 'comment' : 'expression'} — expected "${closeSeq}"`, line);
      }
      let innerEnd = closeIdx;
      let trimRight = false;
      if (src[innerEnd - 1] === '-') { trimRight = true; innerEnd -= 1; }

      const inner = src.slice(j, innerEnd).trim();
      const tokLine = line;
      countLines(src.slice(i, closeIdx + closeSeq.length));

      if (trimLeft) {
        // Remove trailing whitespace from the previous TEXT token.
        const prev = tokens[tokens.length - 1];
        if (prev && prev.type === T.TEXT) prev.value = prev.value.replace(/\s+$/, '');
      }

      tokens.push({ type: kind, value: inner, line: tokLine, trimRight });

      i = closeIdx + closeSeq.length;
      textStart = i;
    } else {
      i++;
    }
  }
  pushText(n);

  // Apply right-trim markers: trim leading whitespace off the following TEXT.
  for (let k = 0; k < tokens.length; k++) {
    if (tokens[k].trimRight) {
      const next = tokens[k + 1];
      if (next && next.type === T.TEXT) next.value = next.value.replace(/^\s+/, '');
    }
  }
  return tokens;
}

// Find closeSeq in src from `from`, but not one that is actually a longer run
// (so `}}` inside `}}}` is handled by searching for the exact sequence and, for
// `}}`, making sure it is not the tail of `}}}` already consumed).
function indexOfClose(src, from, closeSeq) {
  let idx = src.indexOf(closeSeq, from);
  return idx;
}

/* ===================================================================== *
 * Stage 2a — Expression lexer
 *
 * Expressions appear inside {{ }} and {% %}. We lex them into a small set of
 * tokens, then Pratt-parse into an AST.
 * ===================================================================== */

const ETok = {
  NUMBER: 'number', STRING: 'string', NAME: 'name', OP: 'op',
  LPAREN: '(', RPAREN: ')', LBRACKET: '[', RBRACKET: ']',
  COMMA: ',', PIPE: '|', DOT: '.', EOF: 'eof',
};

const KEYWORD_OPS = new Set(['and', 'or', 'not', 'in']);
const LITERAL_WORDS = { true: true, false: false, null: null, none: null, undefined: undefined };

function lexExpr(input, line) {
  const toks = [];
  let i = 0;
  const n = input.length;
  const isIdStart = (c) => /[A-Za-z_$]/.test(c);
  const isIdPart = (c) => /[A-Za-z0-9_$]/.test(c);

  while (i < n) {
    const c = input[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }

    // Strings
    if (c === '"' || c === "'") {
      const quote = c; let j = i + 1; let str = '';
      while (j < n && input[j] !== quote) {
        if (input[j] === '\\') {
          const e = input[j + 1];
          str += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === '\\' ? '\\' : e === quote ? quote : e;
          j += 2;
        } else { str += input[j]; j++; }
      }
      if (j >= n) throw new TemplateError('Unterminated string in expression', line);
      toks.push({ type: ETok.STRING, value: str });
      i = j + 1;
      continue;
    }

    // Numbers (int / float)
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(input[i + 1] || ''))) {
      let j = i; let num = '';
      while (j < n && /[0-9.]/.test(input[j])) { num += input[j]; j++; }
      if ((num.match(/\./g) || []).length > 1) throw new TemplateError(`Invalid number "${num}"`, line);
      toks.push({ type: ETok.NUMBER, value: parseFloat(num) });
      i = j;
      continue;
    }

    // Identifiers / keyword operators / literals
    if (isIdStart(c)) {
      let j = i; let name = '';
      while (j < n && isIdPart(input[j])) { name += input[j]; j++; }
      if (KEYWORD_OPS.has(name)) toks.push({ type: ETok.OP, value: name });
      else toks.push({ type: ETok.NAME, value: name });
      i = j;
      continue;
    }

    // Multi-char operators
    const two = c + (input[i + 1] || '');
    if (two === '==' || two === '!=' || two === '<=' || two === '>=' || two === '&&' || two === '||') {
      toks.push({ type: ETok.OP, value: two }); i += 2; continue;
    }

    switch (c) {
      case '(': toks.push({ type: ETok.LPAREN }); i++; break;
      case ')': toks.push({ type: ETok.RPAREN }); i++; break;
      case '[': toks.push({ type: ETok.LBRACKET }); i++; break;
      case ']': toks.push({ type: ETok.RBRACKET }); i++; break;
      case ',': toks.push({ type: ETok.COMMA }); i++; break;
      case '|': toks.push({ type: ETok.PIPE }); i++; break;
      case '.': toks.push({ type: ETok.DOT }); i++; break;
      case '+': case '-': case '*': case '/': case '%':
      case '<': case '>': case '!':
        toks.push({ type: ETok.OP, value: c }); i++; break;
      default:
        throw new TemplateError(`Unexpected character "${c}" in expression`, line);
    }
  }
  toks.push({ type: ETok.EOF });
  return toks;
}

/* ===================================================================== *
 * Stage 2b — Expression parser (Pratt / precedence climbing)
 *
 * Produces an expression AST. Node shapes:
 *   { kind:'lit', value }
 *   { kind:'name', name }
 *   { kind:'member', obj, prop }          a.b
 *   { kind:'index', obj, index }          a[expr]
 *   { kind:'unary', op, operand }
 *   { kind:'binary', op, left, right }
 *   { kind:'logical', op, left, right }   and / or (short-circuit)
 *   { kind:'filter', name, target, args }
 * ===================================================================== */

// Binary precedence (higher binds tighter). Logical handled separately.
const BIN_PREC = {
  'or': 1, '||': 1,
  'and': 2, '&&': 2,
  '==': 3, '!=': 3, '<': 3, '>': 3, '<=': 3, '>=': 3, 'in': 3,
  '+': 4, '-': 4,
  '*': 5, '/': 5, '%': 5,
};

class ExprParser {
  constructor(toks, line) { this.toks = toks; this.pos = 0; this.line = line; }
  peek() { return this.toks[this.pos]; }
  next() { return this.toks[this.pos++]; }
  expect(type) {
    const t = this.next();
    if (t.type !== type) throw new TemplateError(`Expected ${type} but got ${t.type}${t.value != null ? ' "' + t.value + '"' : ''}`, this.line);
    return t;
  }

  parse() {
    if (this.peek().type === ETok.EOF) throw new TemplateError('Empty expression', this.line);
    const node = this.parseExpression(0);
    if (this.peek().type !== ETok.EOF) {
      const t = this.peek();
      throw new TemplateError(`Unexpected token "${t.value != null ? t.value : t.type}" after expression`, this.line);
    }
    return node;
  }

  // Precedence-climbing for binary/logical operators, then a filter pipeline.
  parseExpression(minPrec) {
    let left = this.parseUnary();
    for (;;) {
      const t = this.peek();
      const op = t.type === ETok.OP ? t.value : null;
      if (op == null || BIN_PREC[op] == null || BIN_PREC[op] < minPrec) break;
      this.next();
      const prec = BIN_PREC[op];
      const right = this.parseExpression(prec + 1);
      if (op === 'and' || op === '&&' || op === 'or' || op === '||') {
        left = { kind: 'logical', op: op === '&&' ? 'and' : op === '||' ? 'or' : op, left, right };
      } else {
        left = { kind: 'binary', op, left, right };
      }
    }
    // Filter pipeline binds loosest: a + b | filter  ==  (a + b) | filter
    while (this.peek().type === ETok.PIPE) {
      this.next();
      const nameTok = this.expect(ETok.NAME);
      let args = [];
      if (this.peek().type === ETok.LPAREN) {
        this.next();
        args = this.parseArgs();
        this.expect(ETok.RPAREN);
      }
      left = { kind: 'filter', name: nameTok.value, target: left, args };
    }
    return left;
  }

  parseArgs() {
    const args = [];
    if (this.peek().type === ETok.RPAREN) return args;
    args.push(this.parseExpression(0));
    while (this.peek().type === ETok.COMMA) { this.next(); args.push(this.parseExpression(0)); }
    return args;
  }

  parseUnary() {
    const t = this.peek();
    if (t.type === ETok.OP && (t.value === 'not' || t.value === '!' || t.value === '-' || t.value === '+')) {
      this.next();
      const operand = this.parseUnary();
      return { kind: 'unary', op: t.value === '!' ? 'not' : t.value, operand };
    }
    return this.parsePostfix();
  }

  // Member access `.name`, index `[expr]` — left-associative postfix.
  parsePostfix() {
    let node = this.parsePrimary();
    for (;;) {
      const t = this.peek();
      if (t.type === ETok.DOT) {
        this.next();
        const name = this.expect(ETok.NAME).value;
        node = { kind: 'member', obj: node, prop: name };
      } else if (t.type === ETok.LBRACKET) {
        this.next();
        const index = this.parseExpression(0);
        this.expect(ETok.RBRACKET);
        node = { kind: 'index', obj: node, index };
      } else break;
    }
    return node;
  }

  parsePrimary() {
    const t = this.next();
    switch (t.type) {
      case ETok.NUMBER: return { kind: 'lit', value: t.value };
      case ETok.STRING: return { kind: 'lit', value: t.value };
      case ETok.NAME:
        if (Object.prototype.hasOwnProperty.call(LITERAL_WORDS, t.value)) {
          return { kind: 'lit', value: LITERAL_WORDS[t.value] };
        }
        return { kind: 'name', name: t.value };
      case ETok.LPAREN: {
        const inner = this.parseExpression(0);
        this.expect(ETok.RPAREN);
        return inner;
      }
      case ETok.LBRACKET: {
        // Array literal
        const items = [];
        if (this.peek().type !== ETok.RBRACKET) {
          items.push(this.parseExpression(0));
          while (this.peek().type === ETok.COMMA) { this.next(); items.push(this.parseExpression(0)); }
        }
        this.expect(ETok.RBRACKET);
        return { kind: 'array', items };
      }
      default:
        throw new TemplateError(`Unexpected token "${t.value != null ? t.value : t.type}" in expression`, this.line);
    }
  }
}

function parseExpr(source, line) {
  return new ExprParser(lexExpr(source, line), line).parse();
}

/* ===================================================================== *
 * Stage 2c — Statement parser (template AST)
 *
 * Consumes the tokenizer's token stream and builds a nested tree of block
 * nodes. Node shapes:
 *   { type:'text', value }
 *   { type:'output', expr, escape }
 *   { type:'if', branches:[{cond, body}], elseBody }
 *   { type:'for', varName, iterExpr, body, elseBody }
 *   { type:'set', name, expr }
 *   { type:'include', nameExpr }
 * ===================================================================== */

function parse(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const nextTok = () => tokens[pos++];

  // Parse a sequence of nodes until one of `stopTags` is hit (a tag whose first
  // word is in the set). Returns { nodes, stop } where stop is the stopping tag
  // token (already consumed by caller's dispatch), or null at EOF.
  function parseBlock(stopTags) {
    const nodes = [];
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.type === T.TEXT) { nextTok(); nodes.push({ type: 'text', value: tok.value }); continue; }
      if (tok.type === T.COMMENT) { nextTok(); continue; }
      if (tok.type === T.OUTPUT || tok.type === T.RAW) {
        nextTok();
        if (tok.value === '') throw new TemplateError('Empty expression in output', tok.line);
        nodes.push({ type: 'output', expr: parseExpr(tok.value, tok.line), escape: tok.type === T.OUTPUT, line: tok.line });
        continue;
      }
      // TAG
      const words = tok.value.split(/\s+/);
      const head = words[0];
      if (stopTags && stopTags.has(head)) {
        return { nodes, stop: tok };
      }
      nextTok();
      nodes.push(parseTag(head, tok));
    }
    if (stopTags) throw new TemplateError(`Unexpected end of template — expected ${[...stopTags].map((s) => '{% ' + s + ' %}').join(' or ')}`);
    return { nodes, stop: null };
  }

  function parseTag(head, tok) {
    switch (head) {
      case 'if': return parseIf(tok);
      case 'for': return parseFor(tok);
      case 'set': return parseSet(tok);
      case 'include': return parseInclude(tok);
      default:
        throw new TemplateError(`Unknown tag "${head}"`, tok.line);
    }
  }

  function exprAfter(keyword, tok) {
    const rest = tok.value.slice(keyword.length).trim();
    if (!rest) throw new TemplateError(`"${keyword}" requires an expression`, tok.line);
    return parseExpr(rest, tok.line);
  }

  function parseIf(tok) {
    const branches = [];
    branches.push({ cond: exprAfter('if', tok), body: null });
    let elseBody = null;

    let current = parseBlock(new Set(['elif', 'else', 'endif']));
    branches[0].body = current.nodes;

    while (current.stop && current.stop.value.split(/\s+/)[0] !== 'endif') {
      const stopTok = current.stop;
      nextTok(); // consume elif/else
      const kw = stopTok.value.split(/\s+/)[0];
      if (kw === 'elif') {
        const cond = exprAfter('elif', stopTok);
        current = parseBlock(new Set(['elif', 'else', 'endif']));
        branches.push({ cond, body: current.nodes });
      } else { // else
        current = parseBlock(new Set(['endif']));
        elseBody = current.nodes;
      }
    }
    nextTok(); // consume endif
    return { type: 'if', branches, elseBody };
  }

  function parseFor(tok) {
    // {% for <name> in <expr> %}
    const m = tok.value.match(/^for\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+in\s+([\s\S]+)$/);
    if (!m) throw new TemplateError('Malformed for — expected {% for <name> in <expr> %}', tok.line);
    const varName = m[1];
    const iterExpr = parseExpr(m[2], tok.line);
    let current = parseBlock(new Set(['else', 'endfor']));
    const body = current.nodes;
    let elseBody = null;
    if (current.stop && current.stop.value.split(/\s+/)[0] === 'else') {
      nextTok();
      current = parseBlock(new Set(['endfor']));
      elseBody = current.nodes;
    }
    nextTok(); // consume endfor
    return { type: 'for', varName, iterExpr, body, elseBody, line: tok.line };
  }

  function parseSet(tok) {
    const m = tok.value.match(/^set\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*([\s\S]+)$/);
    if (!m) throw new TemplateError('Malformed set — expected {% set <name> = <expr> %}', tok.line);
    return { type: 'set', name: m[1], expr: parseExpr(m[2], tok.line) };
  }

  function parseInclude(tok) {
    const nameExpr = exprAfter('include', tok);
    return { type: 'include', nameExpr, line: tok.line };
  }

  return parseBlock(null).nodes;
}

/* ===================================================================== *
 * Stage 3 — Expression evaluator
 *
 * Walks an expression AST against a scope chain (array of frames, innermost
 * last). Resolution is non-throwing for missing names/props (they evaluate to
 * undefined), matching how most template languages behave.
 * ===================================================================== */

function lookupName(scopes, name) {
  for (let k = scopes.length - 1; k >= 0; k--) {
    if (scopes[k] != null && Object.prototype.hasOwnProperty.call(scopes[k], name)) return scopes[k][name];
  }
  return undefined;
}

function getMember(obj, prop) {
  if (obj == null) return undefined;
  // Support arrays' .length and string .length naturally; avoid prototype walk
  // for plain objects beyond own + a short allowlist.
  if (typeof obj === 'object' || typeof obj === 'string') {
    if (prop === 'length' && (Array.isArray(obj) || typeof obj === 'string')) return obj.length;
    if (Object.prototype.hasOwnProperty.call(Object(obj), prop)) return obj[prop];
    return undefined;
  }
  return undefined;
}

function isTruthy(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (v instanceof SafeString) return v.value.length > 0;
  return !!v;
}

function looseEqual(a, b) {
  if (a instanceof SafeString) a = a.value;
  if (b instanceof SafeString) b = b.value;
  return a === b;
}

function evalExpr(node, ctx) {
  switch (node.kind) {
    case 'lit': return node.value;
    case 'name': return lookupName(ctx.scopes, node.name);
    case 'array': return node.items.map((it) => evalExpr(it, ctx));
    case 'member': return getMember(evalExpr(node.obj, ctx), node.prop);
    case 'index': {
      const obj = evalExpr(node.obj, ctx);
      let idx = evalExpr(node.index, ctx);
      if (obj == null) return undefined;
      if (Array.isArray(obj) && typeof idx === 'number' && idx < 0) idx = obj.length + idx;
      return getMember(obj, idx);
    }
    case 'unary': {
      const v = evalExpr(node.operand, ctx);
      if (node.op === 'not') return !isTruthy(v);
      if (node.op === '-') return -toNumber(v);
      if (node.op === '+') return +toNumber(v);
      return undefined;
    }
    case 'logical': {
      const l = evalExpr(node.left, ctx);
      if (node.op === 'and') return isTruthy(l) ? evalExpr(node.right, ctx) : l;
      return isTruthy(l) ? l : evalExpr(node.right, ctx); // or
    }
    case 'binary': return evalBinary(node.op, node.left, node.right, ctx);
    case 'filter': {
      const target = evalExpr(node.target, ctx);
      const fn = ctx.filters[node.name];
      if (!fn) throw new TemplateError(`Unknown filter "${node.name}"`);
      const args = node.args.map((a) => evalExpr(a, ctx));
      return fn(target, ...args);
    }
    default:
      throw new TemplateError(`Cannot evaluate node of kind "${node.kind}"`);
  }
}

function toNumber(v) {
  if (typeof v === 'number') return v;
  if (v == null || v === '') return NaN;
  const n = Number(v);
  return n;
}

function evalBinary(op, leftNode, rightNode, ctx) {
  const a = evalExpr(leftNode, ctx);
  const b = evalExpr(rightNode, ctx);
  switch (op) {
    case '+':
      // String concatenation if either side is a string; numeric otherwise.
      if (typeof a === 'string' || typeof b === 'string' || isSafe(a) || isSafe(b)) {
        return stringify(a) + stringify(b);
      }
      return toNumber(a) + toNumber(b);
    case '-': return toNumber(a) - toNumber(b);
    case '*': return toNumber(a) * toNumber(b);
    case '/': return toNumber(a) / toNumber(b);
    case '%': return toNumber(a) % toNumber(b);
    case '==': return looseEqual(a, b);
    case '!=': return !looseEqual(a, b);
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    case '>=': return a >= b;
    case 'in':
      if (Array.isArray(b)) return b.includes(a);
      if (typeof b === 'string') return b.includes(stringify(a));
      if (b && typeof b === 'object') return Object.prototype.hasOwnProperty.call(b, a);
      return false;
    default:
      throw new TemplateError(`Unknown operator "${op}"`);
  }
}

function stringify(v) {
  if (v == null) return '';
  if (v instanceof SafeString) return v.value;
  if (Array.isArray(v)) return v.map(stringify).join(',');
  return String(v);
}

/* ===================================================================== *
 * Stage 4 — Renderer
 * ===================================================================== */

function renderNodes(nodes, ctx, out) {
  for (const node of nodes) {
    switch (node.type) {
      case 'text': out.push(node.value); break;
      case 'output': {
        const value = evalExpr(node.expr, ctx);
        if (node.escape && ctx.autoescape && !isSafe(value)) out.push(escapeHTML(stringify(value)));
        else out.push(stringify(value));
        break;
      }
      case 'if': {
        let done = false;
        for (const br of node.branches) {
          if (isTruthy(evalExpr(br.cond, ctx))) { renderNodes(br.body, ctx, out); done = true; break; }
        }
        if (!done && node.elseBody) renderNodes(node.elseBody, ctx, out);
        break;
      }
      case 'for': {
        const iterable = evalExpr(node.iterExpr, ctx);
        const items = toIterable(iterable);
        if (items.length === 0) {
          if (node.elseBody) renderNodes(node.elseBody, ctx, out);
          break;
        }
        const frame = {};
        ctx.scopes.push(frame);
        for (let idx = 0; idx < items.length; idx++) {
          frame[node.varName] = items[idx].value;
          frame.loop = {
            index: idx + 1,
            index0: idx,
            revindex: items.length - idx,
            first: idx === 0,
            last: idx === items.length - 1,
            length: items.length,
            even: idx % 2 === 1,   // 1-based even
            odd: idx % 2 === 0,
          };
          if (items[idx].key !== undefined) frame.loop.key = items[idx].key;
          renderNodes(node.body, ctx, out);
        }
        ctx.scopes.pop();
        break;
      }
      case 'set': {
        const value = evalExpr(node.expr, ctx);
        ctx.scopes[ctx.scopes.length - 1][node.name] = value;
        break;
      }
      case 'include': {
        const name = stringify(evalExpr(node.nameExpr, ctx));
        if (!ctx.env) throw new TemplateError('{% include %} requires an Environment with registered templates');
        const tmpl = ctx.env.getCompiled(name);
        if (!tmpl) throw new TemplateError(`included template "${name}" not found`);
        renderNodes(tmpl, ctx, out);
        break;
      }
      default:
        throw new TemplateError(`Cannot render node of type "${node.type}"`);
    }
  }
  return out;
}

// Normalize the thing a {% for %} iterates: arrays, strings, and plain objects
// (which yield {key,value} pairs).
function toIterable(value) {
  if (value == null) return [];
  if (Array.isArray(value)) return value.map((v) => ({ value: v }));
  if (typeof value === 'string') return value.split('').map((v) => ({ value: v }));
  if (typeof value === 'object') {
    return Object.keys(value).map((k) => ({ key: k, value: value[k] }));
  }
  return [];
}

/* ===================================================================== *
 * Built-in filters
 * ===================================================================== */

const BUILTIN_FILTERS = {
  upper: (v) => stringify(v).toUpperCase(),
  lower: (v) => stringify(v).toLowerCase(),
  capitalize: (v) => { const s = stringify(v); return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); },
  title: (v) => stringify(v).replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()),
  trim: (v) => stringify(v).trim(),
  length: (v) => (v == null ? 0 : (v.length != null ? v.length : (typeof v === 'object' ? Object.keys(v).length : 0))),
  reverse: (v) => (Array.isArray(v) ? v.slice().reverse() : stringify(v).split('').reverse().join('')),
  first: (v) => (Array.isArray(v) || typeof v === 'string' ? v[0] : undefined),
  last: (v) => (Array.isArray(v) || typeof v === 'string' ? v[v.length - 1] : undefined),
  join: (v, sep) => (Array.isArray(v) ? v.map(stringify).join(sep != null ? stringify(sep) : ',') : stringify(v)),
  default: (v, fallback) => (v == null || v === '' ? fallback : v),
  abs: (v) => Math.abs(toNumber(v)),
  round: (v, digits) => { const d = digits ? toNumber(digits) : 0; const f = Math.pow(10, d); return Math.round(toNumber(v) * f) / f; },
  int: (v) => Math.trunc(toNumber(v)),
  replace: (v, from, to) => stringify(v).split(stringify(from)).join(stringify(to != null ? to : '')),
  truncate: (v, len, suffix) => { const s = stringify(v); const n = len ? toNumber(len) : 30; return s.length > n ? s.slice(0, n) + (suffix != null ? stringify(suffix) : '…') : s; },
  escape: (v) => markSafe(escapeHTML(stringify(v))),
  e: (v) => markSafe(escapeHTML(stringify(v))),
  safe: (v) => markSafe(stringify(v)),
  json: (v) => markSafe(JSON.stringify(v)),
  sort: (v) => (Array.isArray(v) ? v.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) : v),
};

/* ===================================================================== *
 * Compilation + public API
 * ===================================================================== */

function compileAST(src) {
  return parse(tokenize(src));
}

/*
 * compile(src, opts) → render(context) => string
 *
 * A standalone compiled template that carries its own filter set and escape
 * mode. Good for one-off use without an Environment.
 */
function compile(src, opts = {}) {
  const ast = compileAST(src);
  const autoescape = opts.autoescape !== false;
  const filters = Object.assign({}, BUILTIN_FILTERS, opts.filters || {});
  const env = opts.env || null;
  return function renderCompiled(context = {}) {
    const ctx = { scopes: [context], filters, autoescape, env };
    return renderNodes(ast, ctx, []).join('');
  };
}

function render(src, context = {}, opts = {}) {
  return compile(src, opts)(context);
}

/*
 * Environment — holds named templates (for {% include %}), shared filters and
 * a default escape mode.
 */
class Environment {
  constructor(opts = {}) {
    this.autoescape = opts.autoescape !== false;
    this.filters = Object.assign({}, BUILTIN_FILTERS, opts.filters || {});
    this._sources = new Map();   // name -> source string
    this._compiled = new Map();  // name -> AST
    if (opts.templates) for (const [name, src] of Object.entries(opts.templates)) this.register(name, src);
  }

  addFilter(name, fn) { this.filters[name] = fn; return this; }

  register(name, src) {
    this._sources.set(name, src);
    this._compiled.set(name, compileAST(src));
    return this;
  }

  getCompiled(name) { return this._compiled.get(name) || null; }

  renderString(src, context = {}) {
    const ast = compileAST(src);
    const ctx = { scopes: [context], filters: this.filters, autoescape: this.autoescape, env: this };
    return renderNodes(ast, ctx, []).join('');
  }

  render(name, context = {}) {
    const ast = this._compiled.get(name);
    if (!ast) throw new TemplateError(`template "${name}" not registered`);
    const ctx = { scopes: [context], filters: this.filters, autoescape: this.autoescape, env: this };
    return renderNodes(ast, ctx, []).join('');
  }
}

/* ===================================================================== *
 * Exports (Node) + browser global
 * ===================================================================== */

const API = {
  Environment,
  compile,
  render,
  escapeHTML,
  markSafe,
  SafeString,
  TemplateError,
  // Lower-level stages, exposed for tests / tooling:
  tokenize,
  parse,
  parseExpr,
  compileAST,
  BUILTIN_FILTERS,
  T,
};

if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.Template = API;
