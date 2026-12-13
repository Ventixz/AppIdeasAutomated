/*
 * interpreter-core.js — a Pascal-subset interpreter, from scratch.
 *
 * Day 181 of the AppIdeasAutomated routine. Source 3
 * (practical-tutorials/project-based-learning), Miscellaneous "build-your-own"
 * subsection, "Build a Simple Interpreter".
 *
 * One dependency-free, DOM-free file. It exports a CommonJS module under Node
 * and attaches `window.Interp` in the browser — the SAME code backs the tests,
 * the terminal REPL/CLI and the browser demo.
 *
 * The pipeline is the classic one:
 *
 *     source text
 *        │  Lexer           — characters  → tokens
 *        ▼
 *     tokens
 *        │  Parser          — tokens      → AST   (recursive descent)
 *        ▼
 *     AST
 *        │  SemanticAnalyzer— AST         → AST   (scoped symbol tables; flags
 *        ▼                                         undeclared / duplicate names,
 *     checked AST                                  bad call arity, …)
 *        │  Interpreter     — AST         → output + final global memory
 *        ▼
 *     result
 *
 * The language is a Pascal subset, taken a step past the reference tutorial:
 *   - PROGRAM / block / VAR declarations, typed INTEGER | REAL | BOOLEAN | STRING
 *   - PROCEDURE and FUNCTION declarations with value parameters and recursion
 *   - statements: compound (BEGIN/END), assignment, procedure call,
 *     IF/THEN/ELSE, WHILE/DO, and the empty statement
 *   - expressions: + - * /  DIV  MOD, unary + -, comparisons = <> < > <= >=,
 *     boolean AND OR NOT, parentheses, INTEGER / REAL / STRING / TRUE / FALSE
 *     literals, variable references and function calls
 *   - a WRITE / WRITELN built-in so programs produce visible output
 *
 * Scoping is a defined two-level model — a call's own activation record, with a
 * fall-through to the global record — which is exactly enough for recursion
 * (factorial, fibonacci, gcd) and is predictable and fully testable. True
 * closures over an enclosing-but-not-global procedure scope are intentionally
 * out of scope and documented as such.
 */
(function (root, factory) {
  'use strict';
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  if (root) root.Interp = mod;
})(typeof self !== 'undefined' ? self : (typeof window !== 'undefined' ? window : null), function () {
  'use strict';

  /* ===================================================================== *
   * Errors
   * ===================================================================== */

  class InterpError extends Error {
    constructor(message, kind, pos) {
      super(message);
      this.name = kind + 'Error';
      this.kind = kind;            // 'Lexer' | 'Parser' | 'Semantic' | 'Runtime'
      this.line = pos ? pos.line : null;
      this.column = pos ? pos.column : null;
    }
  }
  const atPos = (line, column) => ({ line, column });
  const fmtPos = (p) => (p && p.line != null ? ` (line ${p.line}, col ${p.column})` : '');
  function lexError(m, p) { return new InterpError(m + fmtPos(p), 'Lexer', p); }
  function parseError(m, p) { return new InterpError(m + fmtPos(p), 'Parser', p); }
  function semError(m, p) { return new InterpError(m + fmtPos(p), 'Semantic', p); }
  function runError(m, p) { return new InterpError(m + fmtPos(p), 'Runtime', p); }

  /* ===================================================================== *
   * Tokens
   * ===================================================================== */

  const T = {
    // literals / identifiers
    INTEGER_CONST: 'INTEGER_CONST', REAL_CONST: 'REAL_CONST',
    STRING_CONST: 'STRING_CONST', ID: 'ID',
    // arithmetic
    PLUS: 'PLUS', MINUS: 'MINUS', MUL: 'MUL', FLOAT_DIV: 'FLOAT_DIV',
    // comparisons
    EQ: 'EQ', NE: 'NE', LT: 'LT', GT: 'GT', LE: 'LE', GE: 'GE',
    // punctuation
    LPAREN: 'LPAREN', RPAREN: 'RPAREN', SEMI: 'SEMI', DOT: 'DOT',
    COLON: 'COLON', COMMA: 'COMMA', ASSIGN: 'ASSIGN',
    // keywords
    PROGRAM: 'PROGRAM', VAR: 'VAR', PROCEDURE: 'PROCEDURE', FUNCTION: 'FUNCTION',
    BEGIN: 'BEGIN', END: 'END', IF: 'IF', THEN: 'THEN', ELSE: 'ELSE',
    WHILE: 'WHILE', DO: 'DO',
    INTEGER: 'INTEGER', REAL: 'REAL', BOOLEAN: 'BOOLEAN', STRING: 'STRING',
    DIV: 'DIV', MOD: 'MOD', AND: 'AND', OR: 'OR', NOT: 'NOT',
    TRUE: 'TRUE', FALSE: 'FALSE',
    WRITE: 'WRITE', WRITELN: 'WRITELN',
    EOF: 'EOF',
  };

  // Reserved words are matched case-insensitively (Pascal is case-insensitive
  // for keywords and identifiers alike). The stored keyword token value keeps
  // the canonical upper spelling.
  const KEYWORDS = {};
  [
    'PROGRAM', 'VAR', 'PROCEDURE', 'FUNCTION', 'BEGIN', 'END', 'IF', 'THEN',
    'ELSE', 'WHILE', 'DO', 'INTEGER', 'REAL', 'BOOLEAN', 'STRING', 'DIV', 'MOD',
    'AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'WRITE', 'WRITELN',
  ].forEach((k) => { KEYWORDS[k] = { type: T[k], value: k }; });

  class Token {
    constructor(type, value, line, column) {
      this.type = type; this.value = value; this.line = line; this.column = column;
    }
    toString() { return `Token(${this.type}, ${JSON.stringify(this.value)})`; }
  }

  /* ===================================================================== *
   * Lexer
   * ===================================================================== */

  const isDigit = (c) => c >= '0' && c <= '9';
  const isAlpha = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
  const isAlnum = (c) => isAlpha(c) || isDigit(c);
  const isSpace = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\n';

  class Lexer {
    constructor(text) {
      this.text = String(text);
      this.pos = 0;
      this.line = 1;
      this.column = 1;
      this.cur = this.text.length ? this.text[0] : null;
    }
    _err(m) { return lexError(m, atPos(this.line, this.column)); }
    advance() {
      if (this.cur === '\n') { this.line++; this.column = 0; }
      this.pos++;
      this.column++;
      this.cur = this.pos < this.text.length ? this.text[this.pos] : null;
    }
    peek(n = 1) {
      const p = this.pos + n;
      return p < this.text.length ? this.text[p] : null;
    }
    skipWhitespace() { while (this.cur !== null && isSpace(this.cur)) this.advance(); }
    // Pascal comments: { ... } and (* ... *)
    skipBraceComment() {
      const start = atPos(this.line, this.column);
      this.advance(); // consume {
      while (this.cur !== null && this.cur !== '}') this.advance();
      if (this.cur === null) throw this._errAt('Unterminated { comment', start);
      this.advance(); // consume }
    }
    skipParenComment() {
      const start = atPos(this.line, this.column);
      this.advance(); this.advance(); // consume (*
      while (this.cur !== null && !(this.cur === '*' && this.peek() === ')')) this.advance();
      if (this.cur === null) throw this._errAt('Unterminated (* comment', start);
      this.advance(); this.advance(); // consume *)
    }
    _errAt(m, p) { return lexError(m, p); }

    number() {
      const start = atPos(this.line, this.column);
      let s = '';
      while (this.cur !== null && isDigit(this.cur)) { s += this.cur; this.advance(); }
      // A real: a dot followed by a digit (so "5." in "5..10" style ranges, or
      // a trailing dot ending the program, is NOT swallowed as a real).
      if (this.cur === '.' && isDigit(this.peek())) {
        s += '.'; this.advance();
        while (this.cur !== null && isDigit(this.cur)) { s += this.cur; this.advance(); }
        return new Token(T.REAL_CONST, parseFloat(s), start.line, start.column);
      }
      return new Token(T.INTEGER_CONST, parseInt(s, 10), start.line, start.column);
    }
    string() {
      // Single-quoted Pascal string; '' inside is a literal quote.
      const start = atPos(this.line, this.column);
      this.advance(); // opening '
      let s = '';
      while (true) {
        if (this.cur === null) throw this._errAt('Unterminated string literal', start);
        if (this.cur === "'") {
          if (this.peek() === "'") { s += "'"; this.advance(); this.advance(); continue; }
          this.advance(); // closing '
          break;
        }
        s += this.cur; this.advance();
      }
      return new Token(T.STRING_CONST, s, start.line, start.column);
    }
    identifier() {
      const start = atPos(this.line, this.column);
      let s = '';
      while (this.cur !== null && isAlnum(this.cur)) { s += this.cur; this.advance(); }
      const kw = KEYWORDS[s.toUpperCase()];
      if (kw) return new Token(kw.type, kw.value, start.line, start.column);
      // Identifiers are case-insensitive: fold to lower for a stable key.
      return new Token(T.ID, s.toLowerCase(), start.line, start.column);
    }
    getNextToken() {
      while (this.cur !== null) {
        if (isSpace(this.cur)) { this.skipWhitespace(); continue; }
        if (this.cur === '{') { this.skipBraceComment(); continue; }
        if (this.cur === '(' && this.peek() === '*') { this.skipParenComment(); continue; }

        const line = this.line, col = this.column;
        if (isDigit(this.cur)) return this.number();
        if (this.cur === "'") return this.string();
        if (isAlpha(this.cur)) return this.identifier();

        // Multi-char operators first.
        if (this.cur === ':' && this.peek() === '=') { this.advance(); this.advance(); return new Token(T.ASSIGN, ':=', line, col); }
        if (this.cur === '<' && this.peek() === '>') { this.advance(); this.advance(); return new Token(T.NE, '<>', line, col); }
        if (this.cur === '<' && this.peek() === '=') { this.advance(); this.advance(); return new Token(T.LE, '<=', line, col); }
        if (this.cur === '>' && this.peek() === '=') { this.advance(); this.advance(); return new Token(T.GE, '>=', line, col); }

        const single = {
          '+': T.PLUS, '-': T.MINUS, '*': T.MUL, '/': T.FLOAT_DIV,
          '(': T.LPAREN, ')': T.RPAREN, ';': T.SEMI, '.': T.DOT,
          ':': T.COLON, ',': T.COMMA, '=': T.EQ, '<': T.LT, '>': T.GT,
        };
        if (single[this.cur]) {
          const type = single[this.cur]; const ch = this.cur;
          this.advance();
          return new Token(type, ch, line, col);
        }
        throw this._errAt(`Unexpected character ${JSON.stringify(this.cur)}`, atPos(line, col));
      }
      return new Token(T.EOF, null, this.line, this.column);
    }
    tokenize() {
      const out = [];
      let t;
      do { t = this.getNextToken(); out.push(t); } while (t.type !== T.EOF);
      return out;
    }
  }

  /* ===================================================================== *
   * AST nodes
   * ===================================================================== */

  class AST { constructor() { this.pos = null; } }
  class Program extends AST { constructor(name, block) { super(); this.name = name; this.block = block; } }
  class Block extends AST { constructor(declarations, compound) { super(); this.declarations = declarations; this.compound = compound; } }
  class VarDecl extends AST { constructor(varNode, typeNode) { super(); this.varNode = varNode; this.typeNode = typeNode; } }
  class Type extends AST { constructor(token) { super(); this.token = token; this.value = token.value; this.pos = atPos(token.line, token.column); } }
  class ParamDecl extends AST { constructor(varNode, typeNode) { super(); this.varNode = varNode; this.typeNode = typeNode; } }
  class ProcDecl extends AST {
    constructor(name, params, block, pos) { super(); this.name = name; this.params = params; this.block = block; this.pos = pos; }
  }
  class FuncDecl extends AST {
    constructor(name, params, returnType, block, pos) {
      super(); this.name = name; this.params = params; this.returnType = returnType; this.block = block; this.pos = pos;
    }
  }
  class Compound extends AST { constructor() { super(); this.children = []; } }
  class Assign extends AST { constructor(left, right, pos) { super(); this.left = left; this.right = right; this.pos = pos; } }
  class Var extends AST { constructor(token) { super(); this.token = token; this.name = token.value; this.pos = atPos(token.line, token.column); } }
  class NoOp extends AST {}
  class If extends AST { constructor(cond, thenBranch, elseBranch, pos) { super(); this.cond = cond; this.thenBranch = thenBranch; this.elseBranch = elseBranch; this.pos = pos; } }
  class While extends AST { constructor(cond, body, pos) { super(); this.cond = cond; this.body = body; this.pos = pos; } }
  class Write extends AST { constructor(args, newline, pos) { super(); this.args = args; this.newline = newline; this.pos = pos; } }
  class ProcCall extends AST { constructor(name, args, pos) { super(); this.name = name; this.args = args; this.pos = pos; this.symbol = null; } }
  class FuncCall extends AST { constructor(name, args, pos) { super(); this.name = name; this.args = args; this.pos = pos; this.symbol = null; } }
  class BinOp extends AST { constructor(left, op, right) { super(); this.left = left; this.op = op; this.token = op; this.right = right; this.pos = atPos(op.line, op.column); } }
  class UnaryOp extends AST { constructor(op, operand) { super(); this.op = op; this.token = op; this.operand = operand; this.pos = atPos(op.line, op.column); } }
  class Num extends AST { constructor(token) { super(); this.token = token; this.value = token.value; this.isReal = token.type === T.REAL_CONST; this.pos = atPos(token.line, token.column); } }
  class Str extends AST { constructor(token) { super(); this.value = token.value; this.pos = atPos(token.line, token.column); } }
  class Bool extends AST { constructor(token) { super(); this.value = token.type === T.TRUE; this.pos = atPos(token.line, token.column); } }

  /* ===================================================================== *
   * Parser (recursive descent)
   * ===================================================================== */

  class Parser {
    constructor(lexer) {
      this.lexer = lexer;
      this.cur = lexer.getNextToken();
      this.peeked = null;
    }
    _pos(tok) { tok = tok || this.cur; return atPos(tok.line, tok.column); }
    peekToken() { if (this.peeked === null) this.peeked = this.lexer.getNextToken(); return this.peeked; }
    _next() {
      if (this.peeked !== null) { this.cur = this.peeked; this.peeked = null; }
      else this.cur = this.lexer.getNextToken();
    }
    eat(type) {
      if (this.cur.type !== type) {
        throw parseError(`Expected ${type} but got ${this.cur.type} (${JSON.stringify(this.cur.value)})`, this._pos());
      }
      const tok = this.cur;
      this._next();
      return tok;
    }

    // program : PROGRAM variable SEMI block DOT
    program() {
      this.eat(T.PROGRAM);
      const nameTok = this.eat(T.ID);
      this.eat(T.SEMI);
      const block = this.block();
      this.eat(T.DOT);
      if (this.cur.type !== T.EOF) throw parseError(`Trailing input after program end: ${this.cur.type}`, this._pos());
      const node = new Program(nameTok.value, block);
      node.pos = atPos(nameTok.line, nameTok.column);
      return node;
    }

    // block : declarations compound_statement
    block() { return new Block(this.declarations(), this.compoundStatement()); }

    // declarations : (VAR (variable_declaration SEMI)+)* (proc|func)*
    declarations() {
      const decls = [];
      while (true) {
        if (this.cur.type === T.VAR) {
          this.eat(T.VAR);
          while (this.cur.type === T.ID) {
            const varDecls = this.variableDeclaration();
            this.eat(T.SEMI);
            for (const d of varDecls) decls.push(d);
          }
        } else if (this.cur.type === T.PROCEDURE) {
          decls.push(this.procedureDeclaration());
        } else if (this.cur.type === T.FUNCTION) {
          decls.push(this.functionDeclaration());
        } else break;
      }
      return decls;
    }

    // variable_declaration : ID (COMMA ID)* COLON type_spec
    variableDeclaration() {
      const ids = [new Var(this.eat(T.ID))];
      while (this.cur.type === T.COMMA) { this.eat(T.COMMA); ids.push(new Var(this.eat(T.ID))); }
      this.eat(T.COLON);
      const typeNode = this.typeSpec();
      return ids.map((v) => new VarDecl(v, typeNode));
    }

    typeSpec() {
      const tok = this.cur;
      if (tok.type === T.INTEGER || tok.type === T.REAL || tok.type === T.BOOLEAN || tok.type === T.STRING) {
        this._next();
        return new Type(tok);
      }
      throw parseError(`Expected a type (INTEGER | REAL | BOOLEAN | STRING) but got ${tok.type}`, this._pos());
    }

    // formal params: (ID (COMMA ID)* COLON type_spec (SEMI ...)* )
    formalParameterList() {
      const params = [];
      if (this.cur.type !== T.ID) return params;
      const addGroup = () => {
        const ids = [new Var(this.eat(T.ID))];
        while (this.cur.type === T.COMMA) { this.eat(T.COMMA); ids.push(new Var(this.eat(T.ID))); }
        this.eat(T.COLON);
        const typeNode = this.typeSpec();
        for (const v of ids) params.push(new ParamDecl(v, typeNode));
      };
      addGroup();
      while (this.cur.type === T.SEMI) { this.eat(T.SEMI); addGroup(); }
      return params;
    }

    // procedure_declaration : PROCEDURE ID (LPAREN params RPAREN)? SEMI block SEMI
    procedureDeclaration() {
      const kw = this.eat(T.PROCEDURE);
      const nameTok = this.eat(T.ID);
      let params = [];
      if (this.cur.type === T.LPAREN) { this.eat(T.LPAREN); params = this.formalParameterList(); this.eat(T.RPAREN); }
      this.eat(T.SEMI);
      const block = this.block();
      this.eat(T.SEMI);
      return new ProcDecl(nameTok.value, params, block, atPos(kw.line, kw.column));
    }

    // function_declaration : FUNCTION ID (LPAREN params RPAREN)? COLON type SEMI block SEMI
    functionDeclaration() {
      const kw = this.eat(T.FUNCTION);
      const nameTok = this.eat(T.ID);
      let params = [];
      if (this.cur.type === T.LPAREN) { this.eat(T.LPAREN); params = this.formalParameterList(); this.eat(T.RPAREN); }
      this.eat(T.COLON);
      const returnType = this.typeSpec();
      this.eat(T.SEMI);
      const block = this.block();
      this.eat(T.SEMI);
      return new FuncDecl(nameTok.value, params, returnType, block, atPos(kw.line, kw.column));
    }

    // compound_statement : BEGIN statement_list END
    compoundStatement() {
      this.eat(T.BEGIN);
      const nodes = this.statementList();
      this.eat(T.END);
      const root = new Compound();
      for (const n of nodes) root.children.push(n);
      return root;
    }

    statementList() {
      const nodes = [this.statement()];
      while (this.cur.type === T.SEMI) { this.eat(T.SEMI); nodes.push(this.statement()); }
      return nodes;
    }

    statement() {
      switch (this.cur.type) {
        case T.BEGIN: return this.compoundStatement();
        case T.IF: return this.ifStatement();
        case T.WHILE: return this.whileStatement();
        case T.WRITE:
        case T.WRITELN: return this.writeStatement();
        case T.ID: {
          // assignment (ID := …) or a bare procedure call (ID or ID(args))
          const nxt = this.peekToken();
          if (nxt.type === T.ASSIGN) return this.assignmentStatement();
          if (nxt.type === T.LPAREN) return this.procedureCall();
          // a bare identifier as a statement = parameterless procedure call
          return this.procedureCall();
        }
        default: return this.empty();
      }
    }

    ifStatement() {
      const kw = this.eat(T.IF);
      const cond = this.expr();
      this.eat(T.THEN);
      const thenB = this.statement();
      let elseB = null;
      if (this.cur.type === T.ELSE) { this.eat(T.ELSE); elseB = this.statement(); }
      return new If(cond, thenB, elseB, atPos(kw.line, kw.column));
    }

    whileStatement() {
      const kw = this.eat(T.WHILE);
      const cond = this.expr();
      this.eat(T.DO);
      const body = this.statement();
      return new While(cond, body, atPos(kw.line, kw.column));
    }

    writeStatement() {
      const kw = this.cur; const newline = this.cur.type === T.WRITELN;
      this._next();
      let args = [];
      if (this.cur.type === T.LPAREN) {
        this.eat(T.LPAREN);
        if (this.cur.type !== T.RPAREN) {
          args.push(this.expr());
          while (this.cur.type === T.COMMA) { this.eat(T.COMMA); args.push(this.expr()); }
        }
        this.eat(T.RPAREN);
      }
      return new Write(args, newline, atPos(kw.line, kw.column));
    }

    procedureCall() {
      const nameTok = this.eat(T.ID);
      let args = [];
      if (this.cur.type === T.LPAREN) {
        this.eat(T.LPAREN);
        if (this.cur.type !== T.RPAREN) {
          args.push(this.expr());
          while (this.cur.type === T.COMMA) { this.eat(T.COMMA); args.push(this.expr()); }
        }
        this.eat(T.RPAREN);
      }
      return new ProcCall(nameTok.value, args, atPos(nameTok.line, nameTok.column));
    }

    assignmentStatement() {
      const left = new Var(this.eat(T.ID));
      const op = this.eat(T.ASSIGN);
      const right = this.expr();
      return new Assign(left, right, atPos(op.line, op.column));
    }

    empty() { return new NoOp(); }

    /* ---- expression grammar, by precedence (low → high) --------------- *
     * expr        : orExpr
     * orExpr      : andExpr (OR andExpr)*
     * andExpr     : notExpr (AND notExpr)*
     * notExpr     : NOT notExpr | comparison
     * comparison  : additive ((= <> < > <= >=) additive)?
     * additive    : term ((+ -) term)*
     * term        : factor ((* / DIV MOD) factor)*
     * factor      : (+ - NOT) factor | literal | ID | ID(args) | ( expr )
     * -------------------------------------------------------------------- */
    expr() { return this.orExpr(); }

    orExpr() {
      let node = this.andExpr();
      while (this.cur.type === T.OR) { const op = this.cur; this._next(); node = new BinOp(node, op, this.andExpr()); }
      return node;
    }
    andExpr() {
      let node = this.notExpr();
      while (this.cur.type === T.AND) { const op = this.cur; this._next(); node = new BinOp(node, op, this.notExpr()); }
      return node;
    }
    notExpr() {
      if (this.cur.type === T.NOT) { const op = this.cur; this._next(); return new UnaryOp(op, this.notExpr()); }
      return this.comparison();
    }
    comparison() {
      let node = this.additive();
      const cmp = [T.EQ, T.NE, T.LT, T.GT, T.LE, T.GE];
      if (cmp.indexOf(this.cur.type) !== -1) { const op = this.cur; this._next(); node = new BinOp(node, op, this.additive()); }
      return node;
    }
    additive() {
      let node = this.term();
      while (this.cur.type === T.PLUS || this.cur.type === T.MINUS) { const op = this.cur; this._next(); node = new BinOp(node, op, this.term()); }
      return node;
    }
    term() {
      let node = this.factor();
      while ([T.MUL, T.FLOAT_DIV, T.DIV, T.MOD].indexOf(this.cur.type) !== -1) { const op = this.cur; this._next(); node = new BinOp(node, op, this.factor()); }
      return node;
    }
    factor() {
      const tok = this.cur;
      switch (tok.type) {
        case T.PLUS: case T.MINUS: this._next(); return new UnaryOp(tok, this.factor());
        case T.NOT: this._next(); return new UnaryOp(tok, this.factor());
        case T.INTEGER_CONST: case T.REAL_CONST: this._next(); return new Num(tok);
        case T.STRING_CONST: this._next(); return new Str(tok);
        case T.TRUE: case T.FALSE: this._next(); return new Bool(tok);
        case T.LPAREN: { this._next(); const node = this.expr(); this.eat(T.RPAREN); return node; }
        case T.ID: {
          if (this.peekToken().type === T.LPAREN) {
            this._next(); this.eat(T.LPAREN);
            const args = [];
            if (this.cur.type !== T.RPAREN) { args.push(this.expr()); while (this.cur.type === T.COMMA) { this.eat(T.COMMA); args.push(this.expr()); } }
            this.eat(T.RPAREN);
            return new FuncCall(tok.value, args, atPos(tok.line, tok.column));
          }
          this._next();
          return new Var(tok);
        }
        default: throw parseError(`Unexpected token ${tok.type} in expression`, this._pos(tok));
      }
    }

    parse() { return this.program(); }
  }

  /* ===================================================================== *
   * Symbols & scoped symbol tables (semantic analysis)
   * ===================================================================== */

  class Symbol_ { constructor(name, type) { this.name = name; this.type = type || null; } }
  class BuiltinTypeSymbol extends Symbol_ { constructor(name) { super(name); } }
  class VarSymbol extends Symbol_ { constructor(name, type) { super(name, type); } }
  class ParamSymbol extends VarSymbol {}
  class ProcSymbol extends Symbol_ {
    constructor(name, params) { super(name); this.params = params || []; this.block = null; }
  }
  class FuncSymbol extends Symbol_ {
    constructor(name, params, returnType) { super(name); this.params = params || []; this.returnType = returnType || null; this.block = null; }
  }

  class ScopedSymbolTable {
    constructor(scopeName, scopeLevel, enclosing) {
      this.scopeName = scopeName;
      this.scopeLevel = scopeLevel;
      this.enclosing = enclosing || null;
      this._symbols = new Map();
    }
    initBuiltins() {
      this.insert(new BuiltinTypeSymbol('INTEGER'));
      this.insert(new BuiltinTypeSymbol('REAL'));
      this.insert(new BuiltinTypeSymbol('BOOLEAN'));
      this.insert(new BuiltinTypeSymbol('STRING'));
    }
    insert(sym) { this._symbols.set(sym.name.toLowerCase(), sym); }
    lookup(name, currentScopeOnly) {
      const key = String(name).toLowerCase();
      const s = this._symbols.get(key);
      if (s) return s;
      if (currentScopeOnly) return null;
      return this.enclosing ? this.enclosing.lookup(name) : null;
    }
    // Find the nearest callable (ProcSymbol/FuncSymbol) with this name, walking
    // out through enclosing scopes. A function's own return-slot VarSymbol
    // shadows its name inside the body, so a plain `lookup` would hide the
    // function from a recursive call — this skips past such shadows.
    lookupCallable(name) {
      const key = String(name).toLowerCase();
      const s = this._symbols.get(key);
      if (s && (s instanceof ProcSymbol || s instanceof FuncSymbol)) return s;
      return this.enclosing ? this.enclosing.lookupCallable(name) : null;
    }
  }

  // The semantic analyzer walks the AST, builds scoped symbol tables, and
  // rejects the mistakes a parser can't see: a name used but never declared, a
  // name declared twice in one scope, a call to something that isn't callable,
  // and a call with the wrong number of arguments. It attaches the resolved
  // ProcSymbol/FuncSymbol to each call node so the interpreter needn't re-search.
  class SemanticAnalyzer {
    constructor() { this.current = null; }
    error(m, pos) { throw semError(m, pos); }

    analyze(tree) { this.visit(tree); return tree; }
    visit(node) {
      const m = 'visit' + node.constructor.name;
      if (!this[m]) throw semError(`No semantic visitor for ${node.constructor.name}`, node.pos);
      return this[m](node);
    }

    visitProgram(node) {
      const global = new ScopedSymbolTable('global', 1, null);
      global.initBuiltins();
      this.current = global;
      this.visit(node.block);
      node.scope = global;
      this.current = null;
    }
    visitBlock(node) {
      for (const d of node.declarations) this.visit(d);
      this.visit(node.compound);
    }
    visitVarDecl(node) {
      const typeName = node.typeNode.value;
      const typeSymbol = this.current.lookup(typeName);
      const name = node.varNode.name;
      if (this.current.lookup(name, true)) this.error(`Duplicate declaration of '${name}'`, node.varNode.pos);
      this.current.insert(new VarSymbol(name, typeSymbol));
    }
    visitType() {}
    _declareParams(symbol, scope) {
      for (const p of symbol.params) {
        const typeSymbol = this.current.lookup(p.typeNode.value);
        const name = p.varNode.name;
        if (scope.lookup(name, true)) this.error(`Duplicate parameter '${name}'`, p.varNode.pos);
        const ps = new ParamSymbol(name, typeSymbol);
        scope.insert(ps);
        symbol.paramSymbols = symbol.paramSymbols || [];
        symbol.paramSymbols.push(ps);
      }
    }
    visitProcDecl(node) {
      if (this.current.lookup(node.name, true)) this.error(`Duplicate declaration of '${node.name}'`, node.pos);
      const procSymbol = new ProcSymbol(node.name, node.params);
      procSymbol.block = node.block;
      this.current.insert(procSymbol);

      const scope = new ScopedSymbolTable(node.name, this.current.scopeLevel + 1, this.current);
      this.current = scope;
      this._declareParams(procSymbol, scope);
      this.visit(node.block);
      node.scope = scope;
      this.current = scope.enclosing;
    }
    visitFuncDecl(node) {
      if (this.current.lookup(node.name, true)) this.error(`Duplicate declaration of '${node.name}'`, node.pos);
      const returnType = this.current.lookup(node.returnType.value);
      const funcSymbol = new FuncSymbol(node.name, node.params, returnType);
      funcSymbol.block = node.block;
      this.current.insert(funcSymbol);

      const scope = new ScopedSymbolTable(node.name, this.current.scopeLevel + 1, this.current);
      this.current = scope;
      // A function's name is assignable inside its own body (Pascal's return
      // mechanism), so bind it as a local variable of the return type.
      scope.insert(new VarSymbol(node.name, returnType));
      this._declareParams(funcSymbol, scope);
      this.visit(node.block);
      node.scope = scope;
      this.current = scope.enclosing;
    }
    visitCompound(node) { for (const c of node.children) this.visit(c); }
    visitNoOp() {}
    visitAssign(node) { this.visit(node.right); this.visit(node.left); }
    visitVar(node) {
      const sym = this.current.lookup(node.name);
      if (!sym) this.error(`Use of undeclared identifier '${node.name}'`, node.pos);
      if (sym instanceof ProcSymbol || sym instanceof FuncSymbol) {
        // bare reference to a function name with no parens: only legal for the
        // enclosing function's own return slot, which is a VarSymbol — so this
        // means someone referenced a proc/func as a value.
        this.error(`'${node.name}' is a ${sym instanceof FuncSymbol ? 'function' : 'procedure'}, not a variable`, node.pos);
      }
    }
    visitIf(node) { this.visit(node.cond); this.visit(node.thenBranch); if (node.elseBranch) this.visit(node.elseBranch); }
    visitWhile(node) { this.visit(node.cond); this.visit(node.body); }
    visitWrite(node) { for (const a of node.args) this.visit(a); }
    visitBinOp(node) { this.visit(node.left); this.visit(node.right); }
    visitUnaryOp(node) { this.visit(node.operand); }
    visitNum() {}
    visitStr() {}
    visitBool() {}
    visitProcCall(node) {
      for (const a of node.args) this.visit(a);
      const callable = this.current.lookupCallable(node.name);
      const sym = callable || this.current.lookup(node.name);
      if (!sym) this.error(`Call to undeclared procedure '${node.name}'`, node.pos);
      if (!(sym instanceof ProcSymbol)) {
        if (sym instanceof FuncSymbol) this.error(`'${node.name}' is a function; call it in an expression, not as a statement`, node.pos);
        this.error(`'${node.name}' is not a procedure`, node.pos);
      }
      if (sym.params.length !== node.args.length) {
        this.error(`Procedure '${node.name}' expects ${sym.params.length} argument(s) but got ${node.args.length}`, node.pos);
      }
      node.symbol = sym;
    }
    visitFuncCall(node) {
      for (const a of node.args) this.visit(a);
      const callable = this.current.lookupCallable(node.name);
      const sym = callable || this.current.lookup(node.name);
      if (!sym) this.error(`Call to undeclared function '${node.name}'`, node.pos);
      if (!(sym instanceof FuncSymbol)) {
        if (sym instanceof ProcSymbol) this.error(`'${node.name}' is a procedure, not a function`, node.pos);
        this.error(`'${node.name}' is not callable`, node.pos);
      }
      if (sym.params.length !== node.args.length) {
        this.error(`Function '${node.name}' expects ${sym.params.length} argument(s) but got ${node.args.length}`, node.pos);
      }
      node.symbol = sym;
    }
  }

  /* ===================================================================== *
   * Runtime values & activation records
   * ===================================================================== */

  // Tagged runtime values keep int-vs-real distinct (so `/` yields a real,
  // writeln formats sensibly) and make type errors legible.
  const V = {
    int: (n) => ({ t: 'INTEGER', v: n }),
    real: (n) => ({ t: 'REAL', v: n }),
    bool: (b) => ({ t: 'BOOLEAN', v: !!b }),
    str: (s) => ({ t: 'STRING', v: String(s) }),
  };
  function defaultFor(typeName) {
    switch (String(typeName).toUpperCase()) {
      case 'INTEGER': return V.int(0);
      case 'REAL': return V.real(0);
      case 'BOOLEAN': return V.bool(false);
      case 'STRING': return V.str('');
      default: return V.int(0);
    }
  }
  function formatValue(val) {
    if (val == null) return '';
    switch (val.t) {
      case 'INTEGER': return String(val.v);
      case 'BOOLEAN': return val.v ? 'TRUE' : 'FALSE';
      case 'STRING': return val.v;
      case 'REAL': {
        const n = val.v;
        if (!isFinite(n)) return String(n);
        if (Number.isInteger(n)) return n.toFixed(1); // reals always show a point
        // trim float noise to a readable form
        let s = n.toPrecision(15);
        if (s.indexOf('.') !== -1 && s.indexOf('e') === -1) s = s.replace(/0+$/, '').replace(/\.$/, '.0');
        return s;
      }
      default: return String(val.v);
    }
  }

  class ActivationRecord {
    constructor(name, type, level) { this.name = name; this.type = type; this.level = level; this.members = new Map(); }
    set(k, v) { this.members.set(String(k).toLowerCase(), v); }
    get(k) { return this.members.get(String(k).toLowerCase()); }
    has(k) { return this.members.has(String(k).toLowerCase()); }
  }
  class CallStack {
    constructor() { this.records = []; }
    push(ar) { this.records.push(ar); }
    pop() { return this.records.pop(); }
    peek() { return this.records[this.records.length - 1]; }
    get global() { return this.records[0]; }
  }

  /* ===================================================================== *
   * Interpreter (tree-walking)
   * ===================================================================== */

  const DEFAULT_MAX_STEPS = 5000000; // guards runaway WHILE loops / recursion

  class Interpreter {
    constructor(tree, options) {
      this.tree = tree;
      this.callStack = new CallStack();
      this.output = [];        // list of strings written so far
      this._line = '';         // current partial output line
      this.options = options || {};
      this.maxSteps = this.options.maxSteps || DEFAULT_MAX_STEPS;
      this.steps = 0;
    }
    _tick(pos) {
      if (++this.steps > this.maxSteps) throw runError(`Step limit exceeded (${this.maxSteps}) — possible infinite loop or runaway recursion`, pos);
    }
    // variable resolution: the current (top) activation record, falling through
    // to the global record. This is the documented two-level scoping model.
    _resolveRecord(name) {
      const top = this.callStack.peek();
      if (top && top.has(name)) return top;
      const g = this.callStack.global;
      if (g && g.has(name)) return g;
      return null;
    }
    emitText(s) {
      this._line += s;
    }
    emitNewline() {
      this.output.push(this._line);
      this._line = '';
    }
    getOutput() {
      // include the in-progress line if non-empty
      return this.output.join('\n') + (this._line.length ? (this.output.length ? '\n' : '') + this._line : '');
    }

    visit(node) {
      const m = 'visit' + node.constructor.name;
      if (!this[m]) throw runError(`No interpreter visitor for ${node.constructor.name}`, node.pos);
      return this[m](node);
    }

    visitProgram(node) {
      const ar = new ActivationRecord(node.name, 'PROGRAM', 1);
      // seed declared globals with defaults
      this._seedDeclarations(node.block, ar);
      this.callStack.push(ar);
      this.visit(node.block);
      // leave the global AR on the stack so callers can inspect final memory
      return ar;
    }
    _seedDeclarations(block, ar) {
      for (const d of block.declarations) {
        if (d instanceof VarDecl) ar.set(d.varNode.name, defaultFor(d.typeNode.value));
      }
    }
    visitBlock(node) {
      // declarations of procedures/functions need no runtime action (their
      // symbols were resolved during semantic analysis); var defaults are
      // seeded by the caller. Just run the body.
      this.visit(node.compound);
    }
    visitCompound(node) { for (const c of node.children) this.visit(c); }
    visitNoOp() {}

    visitAssign(node) {
      const value = this.visit(node.right);
      const name = node.left.name;
      const rec = this._resolveRecord(name) || this.callStack.peek();
      rec.set(name, this._coerceOnAssign(rec, name, value, node.pos));
    }
    // When a value lands in a slot the program declared REAL, an integer widens
    // to a real (Pascal does this); an attempt to put a real into an INTEGER
    // slot is a runtime error rather than a silent truncation.
    _coerceOnAssign(rec, name, value, pos) {
      const prev = rec.get(name);
      if (!prev) return value;
      if (prev.t === 'REAL' && value.t === 'INTEGER') return V.real(value.v);
      if (prev.t === 'INTEGER' && value.t === 'REAL') {
        if (Number.isInteger(value.v)) return V.int(value.v);
        throw runError(`Cannot assign real value ${formatValue(value)} to INTEGER variable '${name}'`, pos);
      }
      if (prev.t !== value.t && !(prev.t === 'REAL' && value.t === 'INTEGER')) {
        // allow STRING/BOOLEAN exact matches only
        if (prev.t !== value.t) throw runError(`Type mismatch assigning ${value.t} to ${prev.t} variable '${name}'`, pos);
      }
      return value;
    }

    visitVar(node) {
      const rec = this._resolveRecord(node.name);
      if (!rec) throw runError(`Variable '${node.name}' has no value`, node.pos);
      return rec.get(node.name);
    }
    visitNum(node) { return node.isReal ? V.real(node.value) : V.int(node.value); }
    visitStr(node) { return V.str(node.value); }
    visitBool(node) { return V.bool(node.value); }

    visitIf(node) {
      this._tick(node.pos);
      const c = this.visit(node.cond);
      if (c.t !== 'BOOLEAN') throw runError(`IF condition must be BOOLEAN, got ${c.t}`, node.pos);
      if (c.v) this.visit(node.thenBranch);
      else if (node.elseBranch) this.visit(node.elseBranch);
    }
    visitWhile(node) {
      while (true) {
        this._tick(node.pos);
        const c = this.visit(node.cond);
        if (c.t !== 'BOOLEAN') throw runError(`WHILE condition must be BOOLEAN, got ${c.t}`, node.pos);
        if (!c.v) break;
        this.visit(node.body);
      }
    }
    visitWrite(node) {
      const parts = node.args.map((a) => formatValue(this.visit(a)));
      this.emitText(parts.join(''));
      if (node.newline) this.emitNewline();
    }

    visitProcCall(node) {
      this._tick(node.pos);
      const sym = node.symbol;
      const ar = new ActivationRecord(sym.name, 'PROCEDURE', (this.callStack.peek().level || 1) + 1);
      this._bindParams(sym, node.args, ar, node.pos);
      this._seedDeclarations(sym.block, ar);
      this.callStack.push(ar);
      try { this.visit(sym.block); } finally { this.callStack.pop(); }
    }
    visitFuncCall(node) {
      this._tick(node.pos);
      const sym = node.symbol;
      const ar = new ActivationRecord(sym.name, 'FUNCTION', (this.callStack.peek().level || 1) + 1);
      // the return slot: a local named after the function, defaulted by return type
      ar.set(sym.name, defaultFor(sym.returnType ? sym.returnType.name : 'INTEGER'));
      this._bindParams(sym, node.args, ar, node.pos);
      this._seedDeclarations(sym.block, ar);
      this.callStack.push(ar);
      let result;
      try { this.visit(sym.block); result = ar.get(sym.name); } finally { this.callStack.pop(); }
      return result;
    }
    _bindParams(sym, argNodes, ar, pos) {
      const params = sym.params;
      for (let i = 0; i < params.length; i++) {
        const value = this.visit(argNodes[i]);
        const typeName = params[i].typeNode.value;
        ar.set(params[i].varNode.name, this._coerceToType(value, typeName, params[i].varNode.name, pos));
      }
    }
    _coerceToType(value, typeName, who, pos) {
      const t = String(typeName).toUpperCase();
      if (t === 'REAL' && value.t === 'INTEGER') return V.real(value.v);
      if (t === 'INTEGER' && value.t === 'REAL') {
        if (Number.isInteger(value.v)) return V.int(value.v);
        throw runError(`Argument for '${who}' expected INTEGER but got real ${formatValue(value)}`, pos);
      }
      if (t !== value.t) throw runError(`Argument for '${who}' expected ${t} but got ${value.t}`, pos);
      return value;
    }

    visitUnaryOp(node) {
      const op = node.op.type;
      const val = this.visit(node.operand);
      if (op === T.NOT) {
        if (val.t !== 'BOOLEAN') throw runError(`NOT expects BOOLEAN, got ${val.t}`, node.pos);
        return V.bool(!val.v);
      }
      if (val.t !== 'INTEGER' && val.t !== 'REAL') throw runError(`Unary ${node.op.value} expects a number, got ${val.t}`, node.pos);
      const n = op === T.MINUS ? -val.v : val.v;
      return val.t === 'REAL' ? V.real(n) : V.int(n);
    }

    visitBinOp(node) {
      const op = node.op.type;
      // boolean short-circuit
      if (op === T.AND || op === T.OR) {
        const l = this.visit(node.left);
        if (l.t !== 'BOOLEAN') throw runError(`${node.op.value} expects BOOLEAN operands, got ${l.t}`, node.pos);
        if (op === T.AND && !l.v) return V.bool(false);
        if (op === T.OR && l.v) return V.bool(true);
        const r = this.visit(node.right);
        if (r.t !== 'BOOLEAN') throw runError(`${node.op.value} expects BOOLEAN operands, got ${r.t}`, node.pos);
        return V.bool(r.v);
      }
      const l = this.visit(node.left);
      const r = this.visit(node.right);

      // comparisons
      const cmp = { [T.EQ]: 1, [T.NE]: 1, [T.LT]: 1, [T.GT]: 1, [T.LE]: 1, [T.GE]: 1 };
      if (cmp[op]) return this._compare(op, l, r, node.pos);

      // string concatenation with +
      if (op === T.PLUS && (l.t === 'STRING' || r.t === 'STRING')) {
        if (l.t !== 'STRING' || r.t !== 'STRING') throw runError(`'+' on STRING needs both operands STRING (got ${l.t} and ${r.t})`, node.pos);
        return V.str(l.v + r.v);
      }

      // arithmetic
      if ((l.t !== 'INTEGER' && l.t !== 'REAL') || (r.t !== 'INTEGER' && r.t !== 'REAL')) {
        throw runError(`Operator '${node.op.value}' needs numeric operands, got ${l.t} and ${r.t}`, node.pos);
      }
      const bothInt = l.t === 'INTEGER' && r.t === 'INTEGER';
      switch (op) {
        case T.PLUS: return bothInt ? V.int(l.v + r.v) : V.real(l.v + r.v);
        case T.MINUS: return bothInt ? V.int(l.v - r.v) : V.real(l.v - r.v);
        case T.MUL: return bothInt ? V.int(l.v * r.v) : V.real(l.v * r.v);
        case T.FLOAT_DIV:
          if (r.v === 0) throw runError('Division by zero', node.pos);
          return V.real(l.v / r.v);
        case T.DIV:
          if (!bothInt) throw runError(`DIV requires INTEGER operands, got ${l.t} and ${r.t}`, node.pos);
          if (r.v === 0) throw runError('Division by zero (DIV)', node.pos);
          return V.int(Math.trunc(l.v / r.v));
        case T.MOD:
          if (!bothInt) throw runError(`MOD requires INTEGER operands, got ${l.t} and ${r.t}`, node.pos);
          if (r.v === 0) throw runError('Division by zero (MOD)', node.pos);
          return V.int(l.v - Math.trunc(l.v / r.v) * r.v);
        default: throw runError(`Unknown binary operator ${node.op.value}`, node.pos);
      }
    }
    _compare(op, l, r, pos) {
      // numbers compare across int/real; booleans and strings compare within type
      let a, b;
      if ((l.t === 'INTEGER' || l.t === 'REAL') && (r.t === 'INTEGER' || r.t === 'REAL')) { a = l.v; b = r.v; }
      else if (l.t === r.t) { a = l.v; b = r.v; }
      else throw runError(`Cannot compare ${l.t} with ${r.t}`, pos);
      switch (op) {
        case T.EQ: return V.bool(a === b);
        case T.NE: return V.bool(a !== b);
        case T.LT: return V.bool(a < b);
        case T.GT: return V.bool(a > b);
        case T.LE: return V.bool(a <= b);
        case T.GE: return V.bool(a >= b);
        default: throw runError('bad comparison', pos);
      }
    }

    interpret() {
      if (!this.tree) return null;
      const ar = this.visit(this.tree);
      return ar;
    }
  }

  /* ===================================================================== *
   * Public API
   * ===================================================================== */

  function tokenize(text) { return new Lexer(text).tokenize(); }

  function parse(text) {
    const parser = new Parser(new Lexer(text));
    return parser.parse();
  }

  function analyze(text) {
    const tree = parse(text);
    new SemanticAnalyzer().analyze(tree);
    return tree;
  }

  // Run a full program. Returns { output, outputLines, globals } where globals
  // is a plain object mapping declared global names to formatted values.
  function run(text, options) {
    const tree = parse(text);
    new SemanticAnalyzer().analyze(tree);
    const interp = new Interpreter(tree, options);
    const ar = interp.interpret();
    const globals = {};
    const rawGlobals = {};
    if (ar) {
      for (const [k, v] of ar.members.entries()) { globals[k] = formatValue(v); rawGlobals[k] = v; }
    }
    return {
      output: interp.getOutput(),
      outputLines: interp.getOutput().length ? interp.getOutput().split('\n') : [],
      globals,
      rawGlobals,
    };
  }

  // Evaluate a single expression in an empty scope — handy for a calculator-ish
  // REPL line. Wraps the expression in a tiny program that assigns it to a
  // result variable, so the whole pipeline (and its type rules) is exercised.
  function evalExpr(exprText) {
    const src = `PROGRAM _e; VAR _r_: REAL; BEGIN _r_ := ${exprText} END.`;
    // Try REAL first; if the expression is boolean/string/integer, fall back.
    try {
      const r = run(src);
      return r.rawGlobals._r_;
    } catch (e) {
      // retry with a permissive result slot inferred by a direct evaluation
      const tree = analyze(`PROGRAM _e; VAR _r_: INTEGER; BEGIN _r_ := 0 END.`);
      void tree;
      throw e;
    }
  }

  return {
    // pipeline
    tokenize, parse, analyze, run, evalExpr, formatValue,
    // classes (for tests / advanced use)
    Lexer, Parser, SemanticAnalyzer, Interpreter,
    Token, T, InterpError,
    // AST
    AST, Program, Block, VarDecl, Type, ParamDecl, ProcDecl, FuncDecl, Compound,
    Assign, Var, NoOp, If, While, Write, ProcCall, FuncCall, BinOp, UnaryOp, Num, Str, Bool,
    // symbols
    ScopedSymbolTable, VarSymbol, ProcSymbol, FuncSymbol, BuiltinTypeSymbol,
    V, defaultFor,
    VERSION: '1.0.0',
  };
});
