'use strict';
/*
 * regex-core.js — a regular-expression engine written from scratch.
 *
 * Pipeline:
 *
 *   pattern string
 *      │  parse()        → a regex AST (Alt / Concat / Star / Group / Class / …)
 *      ▼
 *   AST
 *      │  compile()      → a flat instruction program (Thompson's construction):
 *      │                   char / any / class / save / split / jmp / assert / match
 *      ▼
 *   program
 *      │  pikevm()       → simulate ALL threads in lock-step (Pike's VM), carrying
 *      │                   capture slots, so matching is LINEAR in the input length
 *      ▼                   and never backtracks catastrophically
 *   match + submatches
 *
 * No `new Function`, no host `RegExp`, no dependencies. This is a genuine
 * NFA-simulation engine, so it only accepts the regular subset (no
 * backreferences, which are provably not regular) — the trade is a hard
 * linear-time guarantee: patterns like /(a+)+$/ that hang a backtracking
 * engine for seconds run here in microseconds.
 *
 * DOM/IO-free: safe to require() from Node, a worker, or the browser.
 */

// ───────────────────────────────────────────────────────────── char helpers ──
function isDigit(c) { return c >= '0' && c <= '9'; }
function isWord(c) {
  return c != null &&
    (isDigit(c) || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_');
}
function isSpace(c) {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r' ||
    c === '\f' || c === '\v' || c === '\u00a0';
}

// ───────────────────────────────────────────────────────────────── parser ──
//
// Grammar (recursive descent):
//   alternation := concat ('|' concat)*
//   concat      := repetition*
//   repetition  := atom quantifier?
//   quantifier  := ('*' | '+' | '?' | '{m}' | '{m,}' | '{m,n}') '?'?   (trailing ? = lazy)
//   atom        := group | class | '.' | '^' | '$' | escape | literal

class Parser {
  constructor(src) {
    this.src = src;
    this.i = 0;
    this.groupCount = 0;   // number of CAPTURING groups seen
    this.names = {};       // name → group index
  }
  peek() { return this.src[this.i]; }
  next() { return this.src[this.i++]; }
  eof() { return this.i >= this.src.length; }
  error(msg) { throw new SyntaxError(`Invalid regex at ${this.i}: ${msg}`); }

  parse() {
    const node = this.parseAlternation();
    if (!this.eof()) this.error(`unexpected '${this.peek()}'`);
    return node;
  }

  parseAlternation() {
    const options = [this.parseConcat()];
    while (this.peek() === '|') {
      this.next();
      options.push(this.parseConcat());
    }
    return options.length === 1 ? options[0] : { type: 'Alt', options };
  }

  parseConcat() {
    const parts = [];
    while (!this.eof() && this.peek() !== '|' && this.peek() !== ')') {
      parts.push(this.parseRepetition());
    }
    if (parts.length === 0) return { type: 'Empty' };
    if (parts.length === 1) return parts[0];
    return { type: 'Concat', parts };
  }

  parseRepetition() {
    let atom = this.parseAtom();
    while (true) {
      const c = this.peek();
      let quant = null;
      if (c === '*') { this.next(); quant = { type: 'Star' }; }
      else if (c === '+') { this.next(); quant = { type: 'Plus' }; }
      else if (c === '?') { this.next(); quant = { type: 'Quest' }; }
      else if (c === '{') {
        const saved = this.i;
        const rep = this.tryParseBraces();
        if (rep) quant = rep;
        else { this.i = saved; break; } // '{' that isn't a valid counter is a literal
      } else break;

      // greedy by default; a trailing '?' makes it lazy
      let greedy = true;
      if (this.peek() === '?') { this.next(); greedy = false; }

      if (quant.type === 'Star') atom = { type: 'Star', node: atom, greedy };
      else if (quant.type === 'Plus') atom = { type: 'Plus', node: atom, greedy };
      else if (quant.type === 'Quest') atom = { type: 'Quest', node: atom, greedy };
      else atom = { type: 'Repeat', node: atom, min: quant.min, max: quant.max, greedy };

      // A second quantifier on the same atom (e.g. a**) is invalid.
      const d = this.peek();
      if (d === '*' || d === '+' || (d === '?' && quant.type !== 'Quest') || d === '{') {
        // allow 'a??' handled above; otherwise reject stacked quantifiers
        if (d !== '?') this.error('nothing to repeat');
      }
      break;
    }
    return atom;
  }

  tryParseBraces() {
    // assumes current char is '{'; returns {min,max} or null
    if (this.next() !== '{') return null;
    let min = '';
    while (isDigit(this.peek())) min += this.next();
    let max;
    if (this.peek() === ',') {
      this.next();
      let m = '';
      while (isDigit(this.peek())) m += this.next();
      max = m === '' ? Infinity : parseInt(m, 10);
    } else {
      max = min === '' ? null : parseInt(min, 10);
    }
    if (this.peek() !== '}') return null;
    if (min === '') return null;
    this.next(); // consume '}'
    const lo = parseInt(min, 10);
    if (max !== Infinity && max < lo) this.error('quantifier out of order');
    return { type: 'Repeat', min: lo, max };
  }

  parseAtom() {
    const c = this.peek();
    if (c === '(') return this.parseGroup();
    if (c === '[') return this.parseClass();
    if (c === '.') { this.next(); return { type: 'Any' }; }
    if (c === '^') { this.next(); return { type: 'Anchor', kind: 'start' }; }
    if (c === '$') { this.next(); return { type: 'Anchor', kind: 'end' }; }
    if (c === '\\') return this.parseEscape(false);
    if (c === '*' || c === '+' || c === '?') this.error('nothing to repeat');
    if (c === ')') this.error('unmatched )');
    this.next();
    return { type: 'Char', ch: c };
  }

  parseGroup() {
    this.next(); // '('
    let capturing = true;
    let index = 0;
    let name = null;
    if (this.peek() === '?') {
      this.next();
      const t = this.peek();
      if (t === ':') { this.next(); capturing = false; }
      else if (t === '<' || t === 'P') {
        if (t === 'P') this.next(); // (?P<name>…) python style
        this.next(); // '<'
        name = '';
        while (!this.eof() && this.peek() !== '>') name += this.next();
        if (this.next() !== '>') this.error('malformed group name');
      } else {
        this.error(`unsupported group '(?${t}'`);
      }
    }
    if (capturing) {
      index = ++this.groupCount;
      if (name) this.names[name] = index;
    }
    const inner = this.parseAlternation();
    if (this.next() !== ')') this.error('missing )');
    return { type: 'Group', node: inner, capturing, index, name };
  }

  parseClass() {
    this.next(); // '['
    let negate = false;
    if (this.peek() === '^') { this.next(); negate = true; }
    const items = [];
    // a literal ']' is allowed as the first character
    if (this.peek() === ']') { items.push({ kind: 'char', ch: ']' }); this.next(); }
    while (!this.eof() && this.peek() !== ']') {
      let lo = this.readClassAtom();
      if (lo.kind === 'shorthand') { items.push(lo); continue; }
      // range?  a-z   (but not if '-' is the last char before ']')
      if (this.peek() === '-' && this.src[this.i + 1] !== ']' && this.src[this.i + 1] !== undefined) {
        this.next(); // '-'
        const hi = this.readClassAtom();
        if (hi.kind === 'shorthand') this.error('bad character range');
        if (hi.ch.codePointAt(0) < lo.ch.codePointAt(0)) this.error('range out of order');
        items.push({ kind: 'range', from: lo.ch.codePointAt(0), to: hi.ch.codePointAt(0) });
      } else {
        items.push({ kind: 'char', ch: lo.ch });
      }
    }
    if (this.next() !== ']') this.error('unterminated character class');
    return { type: 'Class', negate, items };
  }

  readClassAtom() {
    if (this.peek() === '\\') {
      const esc = this.parseEscape(true);
      if (esc.type === 'Class') return esc.items[0]; // the {kind:'shorthand',…}
      return { kind: 'char', ch: esc.ch };
    }
    return { kind: 'char', ch: this.next() };
  }

  parseEscape(inClass) {
    const shClass = (which, neg) =>
      ({ type: 'Class', negate: false, items: [{ kind: 'shorthand', which, neg }] });
    this.next(); // backslash
    if (this.eof()) this.error('trailing backslash');
    const c = this.next();
    switch (c) {
      case 'd': return shClass('d', false);
      case 'D': return shClass('d', true);
      case 'w': return shClass('w', false);
      case 'W': return shClass('w', true);
      case 's': return shClass('s', false);
      case 'S': return shClass('s', true);
      case 'n': return { type: 'Char', ch: '\n' };
      case 'r': return { type: 'Char', ch: '\r' };
      case 't': return { type: 'Char', ch: '\t' };
      case 'f': return { type: 'Char', ch: '\f' };
      case 'v': return { type: 'Char', ch: '\v' };
      case '0': return { type: 'Char', ch: '\0' };
      case 'b': return inClass ? { type: 'Char', ch: '\b' } : { type: 'Anchor', kind: 'wordb' };
      case 'B': if (inClass) this.error('bad escape \\B'); return { type: 'Anchor', kind: 'nonwordb' };
      case 'x': {
        const h = this.src.slice(this.i, this.i + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(h)) this.error('bad \\x escape');
        this.i += 2;
        return { type: 'Char', ch: String.fromCharCode(parseInt(h, 16)) };
      }
      case 'u': {
        const h = this.src.slice(this.i, this.i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(h)) this.error('bad \\u escape');
        this.i += 4;
        return { type: 'Char', ch: String.fromCharCode(parseInt(h, 16)) };
      }
      default:
        if (c >= '1' && c <= '9') this.error('backreferences are not supported (this is a true NFA engine)');
        return { type: 'Char', ch: c }; // escaped metacharacter → literal
    }
  }
}

// ──────────────────────────────────────────────────────────────── compiler ──
// Thompson's construction, emitted as a flat instruction array.

function compile(ast, groupCount) {
  const prog = [];
  const emit = (inst) => { prog.push(inst); return prog.length - 1; };

  // whole match occupies slots 0,1; group k occupies 2k, 2k+1
  emit({ op: 'save', slot: 0 });
  compileNode(ast);
  emit({ op: 'save', slot: 1 });
  emit({ op: 'match' });
  return { prog, slots: (groupCount + 1) * 2 };

  function compileNode(node) {
    switch (node.type) {
      case 'Empty': return;
      case 'Char': emit({ op: 'char', ch: node.ch }); return;
      case 'Any': emit({ op: 'any' }); return;
      case 'Class': emit({ op: 'class', negate: node.negate, items: node.items }); return;
      case 'Anchor': emit({ op: 'assert', kind: node.kind }); return;
      case 'Concat': node.parts.forEach(compileNode); return;
      case 'Group': {
        if (node.capturing) emit({ op: 'save', slot: 2 * node.index });
        compileNode(node.node);
        if (node.capturing) emit({ op: 'save', slot: 2 * node.index + 1 });
        return;
      }
      case 'Alt': {
        const jmps = [];
        const opts = node.options;
        for (let k = 0; k < opts.length; k++) {
          if (k < opts.length - 1) {
            const s = emit({ op: 'split', x: 0, y: 0 });
            prog[s].x = prog.length;
            compileNode(opts[k]);
            jmps.push(emit({ op: 'jmp', x: 0 }));
            prog[s].y = prog.length;
          } else {
            compileNode(opts[k]);
          }
        }
        for (const j of jmps) prog[j].x = prog.length;
        return;
      }
      case 'Star': {
        const l1 = emit({ op: 'split', x: 0, y: 0 });
        const body = prog.length;
        compileNode(node.node);
        emit({ op: 'jmp', x: l1 });
        const after = prog.length;
        if (node.greedy) { prog[l1].x = body; prog[l1].y = after; }
        else { prog[l1].x = after; prog[l1].y = body; }
        return;
      }
      case 'Plus': {
        const body = prog.length;
        compileNode(node.node);
        const s = emit({ op: 'split', x: 0, y: 0 });
        const after = prog.length;
        if (node.greedy) { prog[s].x = body; prog[s].y = after; }
        else { prog[s].x = after; prog[s].y = body; }
        return;
      }
      case 'Quest': {
        const s = emit({ op: 'split', x: 0, y: 0 });
        const body = prog.length;
        compileNode(node.node);
        const after = prog.length;
        if (node.greedy) { prog[s].x = body; prog[s].y = after; }
        else { prog[s].x = after; prog[s].y = body; }
        return;
      }
      case 'Repeat': {
        const { node: inner, min, max, greedy } = node;
        for (let k = 0; k < min; k++) compileNode(inner);
        if (max === Infinity) {
          // trailing star
          const l1 = emit({ op: 'split', x: 0, y: 0 });
          const body = prog.length;
          compileNode(inner);
          emit({ op: 'jmp', x: l1 });
          const after = prog.length;
          if (greedy) { prog[l1].x = body; prog[l1].y = after; }
          else { prog[l1].x = after; prog[l1].y = body; }
        } else {
          compileOptionals(inner, max - min, greedy);
        }
        return;
      }
      default: throw new Error('unknown node ' + node.type);
    }
  }

  // n nested optional copies of `inner`, so greedy preference is preserved
  function compileOptionals(inner, n, greedy) {
    if (n <= 0) return;
    const s = emit({ op: 'split', x: 0, y: 0 });
    const body = prog.length;
    compileNode(inner);
    compileOptionals(inner, n - 1, greedy);
    const after = prog.length;
    if (greedy) { prog[s].x = body; prog[s].y = after; }
    else { prog[s].x = after; prog[s].y = body; }
  }
}

// ─────────────────────────────────────────────────────── class matching ──
function classItemMatches(item, c, ic) {
  switch (item.kind) {
    case 'char':
      if (item.ch === c) return true;
      if (ic && item.ch.toLowerCase() === c.toLowerCase()) return true;
      return false;
    case 'range': {
      const cp = c.codePointAt(0);
      if (cp >= item.from && cp <= item.to) return true;
      if (ic) {
        const lo = c.toLowerCase().codePointAt(0);
        const up = c.toUpperCase().codePointAt(0);
        if (lo >= item.from && lo <= item.to) return true;
        if (up >= item.from && up <= item.to) return true;
      }
      return false;
    }
    case 'shorthand': {
      let m;
      if (item.which === 'd') m = isDigit(c);
      else if (item.which === 'w') m = isWord(c);
      else m = isSpace(c);
      return item.neg ? !m : m;
    }
  }
  return false;
}

function classMatches(inst, c, ic) {
  let matched = false;
  for (const item of inst.items) {
    if (classItemMatches(item, c, ic)) { matched = true; break; }
  }
  return inst.negate ? !matched : matched;
}

function charMatches(target, c, ic) {
  if (target === c) return true;
  if (ic && target.toLowerCase() === c.toLowerCase()) return true;
  return false;
}

function checkAssert(kind, input, sp, multiline) {
  const len = input.length;
  switch (kind) {
    case 'start':
      return sp === 0 || (multiline && input[sp - 1] === '\n');
    case 'end':
      return sp === len || (multiline && input[sp] === '\n');
    case 'wordb': {
      const a = sp > 0 ? isWord(input[sp - 1]) : false;
      const b = sp < len ? isWord(input[sp]) : false;
      return a !== b;
    }
    case 'nonwordb': {
      const a = sp > 0 ? isWord(input[sp - 1]) : false;
      const b = sp < len ? isWord(input[sp]) : false;
      return a === b;
    }
  }
  return false;
}

// ───────────────────────────────────────────────────────────── Pike's VM ──
// Simulates every NFA thread in lock-step. Each thread carries its capture
// slots. Priority is encoded by the order split pushes its targets, which is
// how greedy / lazy and leftmost-first alternation fall out for free.

class ThreadList {
  constructor(n) { this.dense = []; this.seen = new Int32Array(n).fill(-1); this.gen = 0; }
  clear() { this.gen++; this.dense.length = 0; }
  has(pc) { return this.seen[pc] === this.gen; }
  mark(pc) { this.seen[pc] = this.gen; }
}

function pikevm(compiled, input, startAt, flags) {
  const prog = compiled.prog;
  const ic = flags.ignoreCase, ml = flags.multiline, dotall = flags.dotAll;
  const len = input.length;
  let clist = new ThreadList(prog.length);
  let nlist = new ThreadList(prog.length);
  let matched = null;

  // epsilon-closure that preserves split's "x before y" priority (which is how
  // greedy/lazy and leftmost-first alternation fall out). Recursive so sibling
  // order is faithful; the `seen` set bounds total work to O(program size).
  function addThreadRec(list, pc, sp, saved) {
    if (list.has(pc)) return;
    list.mark(pc);
    const inst = prog[pc];
    switch (inst.op) {
      case 'jmp': addThreadRec(list, inst.x, sp, saved); break;
      case 'split':
        addThreadRec(list, inst.x, sp, saved);
        addThreadRec(list, inst.y, sp, saved);
        break;
      case 'save': {
        const ns = saved.slice();
        ns[inst.slot] = sp;
        addThreadRec(list, pc + 1, sp, ns);
        break;
      }
      case 'assert':
        if (checkAssert(inst.kind, input, sp, ml)) addThreadRec(list, pc + 1, sp, saved);
        break;
      default:
        list.dense.push({ pc, saved });
    }
  }

  const initial = new Array(compiled.slots).fill(-1);

  for (let sp = startAt; ; sp++) {
    if (matched === null) addThreadRec(clist, 0, sp, initial);
    if (clist.dense.length === 0 && matched !== null) break;
    if (clist.dense.length === 0 && sp > len) break;

    const c = sp < len ? input[sp] : null;
    for (let i = 0; i < clist.dense.length; i++) {
      const t = clist.dense[i];
      const inst = prog[t.pc];
      switch (inst.op) {
        case 'char':
          if (c !== null && charMatches(inst.ch, c, ic)) addThreadRec(nlist, t.pc + 1, sp + 1, t.saved);
          break;
        case 'any':
          if (c !== null && (dotall || c !== '\n')) addThreadRec(nlist, t.pc + 1, sp + 1, t.saved);
          break;
        case 'class':
          if (c !== null && classMatches(inst, c, ic)) addThreadRec(nlist, t.pc + 1, sp + 1, t.saved);
          break;
        case 'match':
          matched = t.saved;
          i = clist.dense.length; // cut lower-priority threads
          break;
      }
    }
    const tmp = clist; clist = nlist; nlist = tmp;
    nlist.clear();
    if (sp > len) break;
  }
  return matched;
}

// ───────────────────────────────────────────────────────── public Regex ──
class Regex {
  constructor(pattern, flags = '') {
    this.source = pattern;
    this.flags = flags;
    const f = {};
    for (const ch of flags) {
      if (ch === 'i') f.ignoreCase = true;
      else if (ch === 'g') f.global = true;
      else if (ch === 'm') f.multiline = true;
      else if (ch === 's') f.dotAll = true;
      else throw new SyntaxError(`unknown flag '${ch}'`);
    }
    this._flags = f;
    const parser = new Parser(pattern);
    this.ast = parser.parse();
    this.groupCount = parser.groupCount;
    this.names = parser.names;
    this.compiled = compile(this.ast, this.groupCount);
  }

  _buildMatch(saved, input) {
    const start = saved[0], end = saved[1];
    const groups = [input.slice(start, end)];
    for (let g = 1; g <= this.groupCount; g++) {
      const s = saved[2 * g], e = saved[2 * g + 1];
      groups.push(s === -1 || e === -1 ? undefined : input.slice(s, e));
    }
    const named = {};
    for (const name in this.names) named[name] = groups[this.names[name]];
    const m = groups.slice();
    m.index = start;
    m.input = input;
    m.groups = Object.keys(named).length ? named : undefined;
    return m;
  }

  /** First match at or after `startAt`, or null. */
  match(input, startAt = 0) {
    const saved = pikevm(this.compiled, input, startAt, this._flags);
    return saved ? this._buildMatch(saved, input) : null;
  }

  /** Boolean: does the pattern match anywhere? */
  test(input) {
    return pikevm(this.compiled, input, 0, this._flags) !== null;
  }

  /** Every non-overlapping match (zero-width matches advance by one). */
  findAll(input) {
    const out = [];
    let pos = 0;
    while (pos <= input.length) {
      const m = this.match(input, pos);
      if (!m) break;
      out.push(m);
      pos = m.index + (m[0].length === 0 ? 1 : m[0].length);
    }
    return out;
  }

  /** Replace — global if the `g` flag is set, else first match only. */
  replace(input, replacement) {
    const matches = this._flags.global ? this.findAll(input) : (() => {
      const m = this.match(input, 0); return m ? [m] : [];
    })();
    if (matches.length === 0) return input;
    let out = '';
    let last = 0;
    for (const m of matches) {
      out += input.slice(last, m.index);
      out += typeof replacement === 'function'
        ? String(replacement(...m, m.index, input))
        : expandReplacement(replacement, m, input);
      last = m.index + m[0].length;
    }
    out += input.slice(last);
    return out;
  }

  /** Split the string on matches (like String.prototype.split with a RegExp). */
  split(input, limit = Infinity) {
    const out = [];
    let last = 0;
    const matches = this.findAll(input);
    for (const m of matches) {
      if (m.index === last && m[0].length === 0) continue; // skip empty at cursor
      if (out.length >= limit) break;
      out.push(input.slice(last, m.index));
      for (let g = 1; g <= this.groupCount; g++) {
        if (out.length >= limit) break;
        out.push(m[g]);
      }
      last = m.index + m[0].length;
    }
    if (out.length < limit) out.push(input.slice(last));
    return out;
  }
}

function expandReplacement(repl, m, input) {
  let out = '';
  for (let i = 0; i < repl.length; i++) {
    if (repl[i] !== '$') { out += repl[i]; continue; }
    const n = repl[i + 1];
    if (n === '$') { out += '$'; i++; }
    else if (n === '&') { out += m[0]; i++; }
    else if (n === '`') { out += input.slice(0, m.index); i++; }
    else if (n === "'") { out += input.slice(m.index + m[0].length); i++; }
    else if (n === '<') {
      const close = repl.indexOf('>', i + 2);
      if (close !== -1) {
        const name = repl.slice(i + 2, close);
        out += (m.groups && m.groups[name]) || '';
        i = close;
      } else out += '$';
    } else if (n >= '0' && n <= '9') {
      // try two-digit then one-digit group number
      let num = n, adv = 1;
      const two = repl.slice(i + 1, i + 3);
      if (/^\d\d$/.test(two) && Number(two) <= m.length - 1) { num = two; adv = 2; }
      const gi = Number(num);
      if (gi >= 1 && gi <= m.length - 1) { out += m[gi] || ''; i += adv; }
      else out += '$';
    } else {
      out += '$';
    }
  }
  return out;
}

// Convenience one-shots mirroring the RegExp-ish surface
function compilePattern(pattern, flags) { return new Regex(pattern, flags); }

const EXPORTS = {
  Regex,
  compilePattern,
  // exposed for tests / the playground
  Parser,
  compile,
  pikevm,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EXPORTS;          // Node / CommonJS
} else if (typeof window !== 'undefined') {
  window.RegexEngine = EXPORTS;      // browser global
}
