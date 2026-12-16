/*
 * regex-core.js — a regular-expression engine built from scratch, in pure
 * JavaScript, with no dependencies and no DOM/IO.
 *
 * This is the engine behind the "Build your own Regex Engine" project. It does
 * NOT call out to JavaScript's own `RegExp`; it implements the matcher itself,
 * end to end:
 *
 *     pattern string
 *        │  tokenize()        → a flat list of regex tokens
 *        ▼
 *     parse()                 → an AST (Concat / Alt / Repeat / Group / …)
 *        ▼
 *     compile()               → a flat NFA program (Thompson construction)
 *        ▼
 *     Pike VM  (pikeExec)     → linear-time match + capture groups
 *     backtracker (btExec)    → a recursive reference engine (+ backreferences)
 *
 * The whole point of the project — the thing a naive `new RegExp` version can
 * never show — is WHY there are two engines:
 *
 *   • The backtracking engine is what Perl, Python and JavaScript's own RegExp
 *     use. It is simple and supports backreferences, but on a pathological
 *     pattern like  (a+)+$  against a long non-matching string it explores an
 *     EXPONENTIAL number of paths and hangs. (Try it in a browser console:
 *     /(a+)+$/.test("a".repeat(30) + "!")  freezes the tab.)
 *
 *   • The Pike VM runs the Thompson NFA by keeping a *set* of states alive at
 *     once, so each input character is processed once against each NFA state:
 *     O(n·m), guaranteed, no catastrophic backtracking — the same idea behind
 *     grep and RE2. It still recovers capture groups, via per-thread save slots
 *     ordered by priority (greedy vs lazy).
 *
 * Supported syntax (a faithful subset of JS RegExp, non-`u` / code-unit mode):
 *   literals, . (any but newline)        \d \D \w \W \s \S
 *   [abc] [a-z] [^…] character classes   escapes  \n \t \r \f \v \0 \\ \. …
 *   a|b alternation   (…) capture        (?:…) non-capturing group
 *   * + ? greedy      *? +? ?? lazy       {m} {m,} {m,n}  (+ lazy)
 *   ^ $ anchors (multiline-aware)         \b \B word boundaries
 *   \1 … backreferences  (backtracking engine only — not a regular language)
 * Flags: i (ignore case)   s (dotall)   m (multiline)   g (global, for matchAll)
 *
 * Public API at the bottom.
 */
'use strict';

/* ====================================================================== *
 * Errors
 * ====================================================================== */

class RegexError extends Error {
  constructor(message, index) {
    super(index == null ? message : `${message} (at index ${index})`);
    this.name = 'RegexError';
    this.index = index;
  }
}

/* ====================================================================== *
 * Character predicates — all operate on a single UTF-16 code unit (a
 * one-character string), matching JS RegExp's default (non-`u`) semantics.
 * ====================================================================== */

// JS \s set, spelled out so we match the built-in exactly.
const WS = ' \t\n\v\f\r                 　﻿';
const WS_SET = new Set(WS.split(''));

function isDigit(ch) { return ch >= '0' && ch <= '9'; }
function isWord(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') ||
         (ch >= '0' && ch <= '9') || ch === '_';
}
function isSpace(ch) { return WS_SET.has(ch); }

/* ====================================================================== *
 * Tokenizer
 *
 * Produces a flat token stream. Character classes are tokenized as a single
 * `class` token carrying its parsed item list, so the parser never has to peek
 * inside `[ … ]`.
 * ====================================================================== */

function tokenize(src) {
  const toks = [];
  let i = 0;
  const n = src.length;

  function classEscape(ch) {
    // Inside [ … ]: returns either a predicate ('pred') or a literal code unit.
    switch (ch) {
      case 'd': return { kind: 'pred', test: isDigit, neg: false, label: '\\d' };
      case 'D': return { kind: 'pred', test: isDigit, neg: true, label: '\\D' };
      case 'w': return { kind: 'pred', test: isWord, neg: false, label: '\\w' };
      case 'W': return { kind: 'pred', test: isWord, neg: true, label: '\\W' };
      case 's': return { kind: 'pred', test: isSpace, neg: false, label: '\\s' };
      case 'S': return { kind: 'pred', test: isSpace, neg: true, label: '\\S' };
      case 'n': return { kind: 'char', ch: '\n' };
      case 't': return { kind: 'char', ch: '\t' };
      case 'r': return { kind: 'char', ch: '\r' };
      case 'f': return { kind: 'char', ch: '\f' };
      case 'v': return { kind: 'char', ch: '\v' };
      case '0': return { kind: 'char', ch: '\0' };
      case 'b': return { kind: 'char', ch: '\b' }; // backspace inside a class
      default:  return { kind: 'char', ch }; // \\, \], \-, \^, etc.
    }
  }

  while (i < n) {
    const c = src[i];

    if (c === '[') {
      // Character class.
      const start = i;
      i++; // consume '['
      let neg = false;
      if (src[i] === '^') { neg = true; i++; }
      const items = []; // { type:'char', ch } | { type:'range', lo, hi } | { type:'pred', test, neg }
      // A ']' as the very first class member is a literal ].
      if (src[i] === ']') { items.push({ type: 'char', ch: ']' }); i++; }
      while (i < n && src[i] !== ']') {
        let lo;
        if (src[i] === '\\') {
          i++;
          if (i >= n) throw new RegexError('trailing backslash in class', i);
          const esc = classEscape(src[i]); i++;
          if (esc.kind === 'pred') { items.push({ type: 'pred', test: esc.test, neg: esc.neg }); continue; }
          lo = esc.ch;
        } else {
          lo = src[i]; i++;
        }
        // Range?  a-z  (but a trailing '-' or '-]' is a literal '-')
        if (src[i] === '-' && i + 1 < n && src[i + 1] !== ']') {
          i++; // consume '-'
          let hi;
          if (src[i] === '\\') {
            i++;
            if (i >= n) throw new RegexError('trailing backslash in class', i);
            const esc = classEscape(src[i]); i++;
            if (esc.kind === 'pred') {
              // e.g. [a-\d] — treat '-' as literal, push lo, '-', then pred
              items.push({ type: 'char', ch: lo });
              items.push({ type: 'char', ch: '-' });
              items.push({ type: 'pred', test: esc.test, neg: esc.neg });
              continue;
            }
            hi = esc.ch;
          } else {
            hi = src[i]; i++;
          }
          if (lo.charCodeAt(0) > hi.charCodeAt(0)) {
            throw new RegexError(`class range out of order: ${lo}-${hi}`, start);
          }
          items.push({ type: 'range', lo, hi });
        } else {
          items.push({ type: 'char', ch: lo });
        }
      }
      if (src[i] !== ']') throw new RegexError('unterminated character class', start);
      i++; // consume ']'
      toks.push({ type: 'class', neg, items, pos: start });
      continue;
    }

    if (c === '\\') {
      i++;
      if (i >= n) throw new RegexError('trailing backslash', i);
      const e = src[i]; i++;
      switch (e) {
        case 'd': toks.push({ type: 'pred', test: isDigit, neg: false, label: '\\d', pos: i }); break;
        case 'D': toks.push({ type: 'pred', test: isDigit, neg: true,  label: '\\D', pos: i }); break;
        case 'w': toks.push({ type: 'pred', test: isWord,  neg: false, label: '\\w', pos: i }); break;
        case 'W': toks.push({ type: 'pred', test: isWord,  neg: true,  label: '\\W', pos: i }); break;
        case 's': toks.push({ type: 'pred', test: isSpace, neg: false, label: '\\s', pos: i }); break;
        case 'S': toks.push({ type: 'pred', test: isSpace, neg: true,  label: '\\S', pos: i }); break;
        case 'b': toks.push({ type: 'anchor', kind: 'wordb', pos: i }); break;
        case 'B': toks.push({ type: 'anchor', kind: 'nwordb', pos: i }); break;
        case 'n': toks.push({ type: 'char', ch: '\n', pos: i }); break;
        case 't': toks.push({ type: 'char', ch: '\t', pos: i }); break;
        case 'r': toks.push({ type: 'char', ch: '\r', pos: i }); break;
        case 'f': toks.push({ type: 'char', ch: '\f', pos: i }); break;
        case 'v': toks.push({ type: 'char', ch: '\v', pos: i }); break;
        case '0': toks.push({ type: 'char', ch: '\0', pos: i }); break;
        default:
          if (e >= '1' && e <= '9') {
            // Backreference \1 .. \99
            let num = e;
            while (i < n && src[i] >= '0' && src[i] <= '9') { num += src[i]; i++; }
            toks.push({ type: 'backref', num: parseInt(num, 10), pos: i });
          } else {
            toks.push({ type: 'char', ch: e, pos: i }); // escaped literal: \. \* \\ \( …
          }
      }
      continue;
    }

    switch (c) {
      case '(': {
        if (src[i + 1] === '?' && src[i + 2] === ':') {
          toks.push({ type: 'lparen', capturing: false, pos: i }); i += 3;
        } else if (src[i + 1] === '?') {
          throw new RegexError('unsupported group syntax (only (?:…) is supported)', i);
        } else {
          toks.push({ type: 'lparen', capturing: true, pos: i }); i++;
        }
        break;
      }
      case ')': toks.push({ type: 'rparen', pos: i }); i++; break;
      case '|': toks.push({ type: 'alt', pos: i }); i++; break;
      case '*': toks.push({ type: 'star', pos: i }); i++; break;
      case '+': toks.push({ type: 'plus', pos: i }); i++; break;
      case '?': toks.push({ type: 'quest', pos: i }); i++; break;
      case '.': toks.push({ type: 'dot', pos: i }); i++; break;
      case '^': toks.push({ type: 'anchor', kind: 'bol', pos: i }); i++; break;
      case '$': toks.push({ type: 'anchor', kind: 'eol', pos: i }); i++; break;
      case '{': {
        // Try to read {m}, {m,}, {m,n}; if it isn't a valid count, it's a literal '{'.
        const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
        if (m) {
          const min = parseInt(m[1], 10);
          let max;
          if (m[2] === undefined) max = min;
          else if (m[3] === '') max = Infinity;
          else max = parseInt(m[3], 10);
          if (max < min) throw new RegexError(`quantifier out of order {${min},${max}}`, i);
          toks.push({ type: 'repeat', min, max, pos: i });
          i += m[0].length;
        } else {
          toks.push({ type: 'char', ch: '{', pos: i }); i++;
        }
        break;
      }
      default:
        toks.push({ type: 'char', ch: c, pos: i }); i++;
    }
  }
  return toks;
}

/* ====================================================================== *
 * Parser — recursive descent, token stream → AST.
 *
 * Grammar:
 *   alt     := concat ('|' concat)*
 *   concat  := quantified*
 *   quant   := atom (('*'|'+'|'?'|'{m,n}') '?'?)?
 *   atom    := '(' alt ')' | class | pred | dot | anchor | char | backref
 * ====================================================================== */

function parse(toks, flags) {
  let p = 0;
  let groupCount = 0;
  const ignoreCase = flags.includes('i');

  function peek() { return toks[p]; }
  function next() { return toks[p++]; }
  function eof() { return p >= toks.length; }

  // Build a single-code-unit matcher honoring the `i` flag.
  function litMatcher(ch) {
    if (ignoreCase) {
      const lo = ch.toLowerCase(), up = ch.toUpperCase();
      if (lo !== up) return { test: (c) => c === lo || c === up, label: ch };
    }
    return { test: (c) => c === ch, label: ch };
  }

  function classMatcher(tok) {
    // Pre-fold case by expanding each item's case variants into the test.
    const items = tok.items;
    const inRange = (c) => {
      for (const it of items) {
        if (it.type === 'char') { if (c === it.ch) return true; }
        else if (it.type === 'range') {
          const cc = c.charCodeAt(0);
          if (cc >= it.lo.charCodeAt(0) && cc <= it.hi.charCodeAt(0)) return true;
        } else if (it.type === 'pred') {
          const r = it.test(c);
          if (it.neg ? !r : r) return true;
        }
      }
      return false;
    };
    const base = ignoreCase
      ? (c) => inRange(c) || inRange(c.toLowerCase()) || inRange(c.toUpperCase())
      : inRange;
    const test = tok.neg ? (c) => !base(c) : base;
    return { test, label: `[${tok.neg ? '^' : ''}…]` };
  }

  function predMatcher(tok) {
    const t = tok.test, neg = tok.neg;
    return { test: neg ? (c) => !t(c) : (c) => t(c), label: tok.label };
  }

  function parseAlt() {
    const opts = [parseConcat()];
    while (!eof() && peek().type === 'alt') { next(); opts.push(parseConcat()); }
    return opts.length === 1 ? opts[0] : { type: 'Alt', options: opts };
  }

  function parseConcat() {
    const parts = [];
    while (!eof() && peek().type !== 'alt' && peek().type !== 'rparen') {
      parts.push(parseQuant());
    }
    if (parts.length === 0) return { type: 'Empty' };
    if (parts.length === 1) return parts[0];
    return { type: 'Concat', parts };
  }

  function parseQuant() {
    let node = parseAtom();
    while (!eof()) {
      const t = peek();
      if (t.type === 'star' || t.type === 'plus' || t.type === 'quest' || t.type === 'repeat') {
        next();
        let min, max;
        if (t.type === 'star')  { min = 0; max = Infinity; }
        else if (t.type === 'plus')  { min = 1; max = Infinity; }
        else if (t.type === 'quest') { min = 0; max = 1; }
        else { min = t.min; max = t.max; }
        let lazy = false;
        if (!eof() && peek().type === 'quest') { next(); lazy = true; }
        if (node.type === 'Empty' || node.type === 'Anchor') {
          throw new RegexError('nothing to repeat', t.pos);
        }
        node = { type: 'Repeat', node, min, max, lazy };
      } else break;
    }
    return node;
  }

  function parseAtom() {
    const t = peek();
    if (!t) return { type: 'Empty' };
    switch (t.type) {
      case 'lparen': {
        next();
        const capturing = t.capturing;
        const index = capturing ? ++groupCount : null;
        const body = parseAlt();
        if (eof() || peek().type !== 'rparen') throw new RegexError('unterminated group', t.pos);
        next(); // ')'
        return { type: 'Group', index, node: body };
      }
      case 'rparen': throw new RegexError('unmatched )', t.pos);
      case 'char':   next(); return { type: 'Char', ...litMatcher(t.ch) };
      case 'dot':    next(); return { type: 'Char', test: dotTest(flags), label: '.' };
      case 'class':  next(); return { type: 'Char', ...classMatcher(t) };
      case 'pred':   next(); return { type: 'Char', ...predMatcher(t) };
      case 'anchor': next(); return { type: 'Anchor', kind: t.kind };
      case 'backref':next(); return { type: 'Backref', num: t.num };
      case 'alt':    return { type: 'Empty' };
      default: throw new RegexError('unexpected token ' + t.type, t.pos);
    }
  }

  const ast = parseAlt();
  if (!eof()) throw new RegexError('unexpected token ' + peek().type, peek().pos);
  return { ast, groupCount };
}

function dotTest(flags) {
  const dotAll = flags.includes('s');
  return dotAll
    ? (_c) => true
    : (c) => c !== '\n' && c !== '\r' && c !== ' ' && c !== ' ';
}

/* ====================================================================== *
 * NFA compilation — Thompson construction into a flat instruction array.
 *
 * Instructions:
 *   { op:'char',  test, label }     consume one unit if test(ch) else thread dies
 *   { op:'split', x, y }            fork into two threads; x has higher priority
 *   { op:'jmp',   x }               goto
 *   { op:'save',  slot }            record current string position into slot
 *   { op:'assert',kind }            zero-width assertion (bol/eol/wordb/nwordb)
 *   { op:'match' }                  accept
 *
 * Bounded repeats {m,n} are desugared by cloning the sub-AST, so the NFA never
 * needs counters. Unbounded repeats compile to the classic split-loop.
 * ====================================================================== */

const MAX_EXPANSION = 2000; // guard against {0,100000}-style blowups

function compile(ast, groupCount, flags) {
  const prog = [];
  const emit = (inst) => { prog.push(inst); return prog.length - 1; };

  function gen(node) {
    switch (node.type) {
      case 'Empty': return;
      case 'Char': emit({ op: 'char', test: node.test, label: node.label }); return;
      case 'Anchor': emit({ op: 'assert', kind: node.kind }); return;
      case 'Backref':
        throw new RegexError('backreferences are not supported by the NFA engine (use the backtracking engine)');
      case 'Concat': for (const part of node.parts) gen(part); return;
      case 'Group': {
        if (node.index != null) emit({ op: 'save', slot: node.index * 2 });
        gen(node.node);
        if (node.index != null) emit({ op: 'save', slot: node.index * 2 + 1 });
        return;
      }
      case 'Alt': {
        // split L1, L2 ; L1: opt0 ; jmp END ; L2: split… ; END
        const jmps = [];
        for (let k = 0; k < node.options.length; k++) {
          const last = k === node.options.length - 1;
          if (!last) {
            const s = emit({ op: 'split', x: 0, y: 0 });
            prog[s].x = prog.length;
            gen(node.options[k]);
            jmps.push(emit({ op: 'jmp', x: 0 }));
            prog[s].y = prog.length;
          } else {
            gen(node.options[k]);
          }
        }
        for (const j of jmps) prog[j].x = prog.length;
        return;
      }
      case 'Repeat': return genRepeat(node);
      default: throw new RegexError('cannot compile node ' + node.type);
    }
  }

  function genRepeat(node) {
    const { min, max, lazy } = node;
    // Mandatory copies: node repeated `min` times.
    if (min > MAX_EXPANSION || (max !== Infinity && max > MAX_EXPANSION)) {
      throw new RegexError(`repeat bound too large to compile ({${min},${max === Infinity ? '' : max}})`);
    }
    for (let k = 0; k < min; k++) gen(node.node);

    if (max === Infinity) {
      if (min === 0) {
        // star:  L1: split BODY, END ; BODY: node ; jmp L1 ; END
        const l1 = emit({ op: 'split', x: 0, y: 0 });
        if (lazy) { prog[l1].y = prog.length; } else { prog[l1].x = prog.length; }
        gen(node.node);
        emit({ op: 'jmp', x: l1 });
        if (lazy) { prog[l1].x = prog.length; } else { prog[l1].y = prog.length; }
      } else {
        // plus-like tail on the last mandatory copy:  already emitted min copies;
        // add a loop that can repeat the node zero-or-more additional times.
        const l1 = emit({ op: 'split', x: 0, y: 0 });
        if (lazy) { prog[l1].y = prog.length; } else { prog[l1].x = prog.length; }
        gen(node.node);
        emit({ op: 'jmp', x: l1 });
        if (lazy) { prog[l1].x = prog.length; } else { prog[l1].y = prog.length; }
      }
    } else {
      // optional copies: (max - min) of  split BODY, END ; BODY: node
      const splits = [];
      for (let k = 0; k < max - min; k++) {
        const s = emit({ op: 'split', x: 0, y: 0 });
        splits.push(s);
        if (lazy) { prog[s].y = prog.length; } else { prog[s].x = prog.length; }
        gen(node.node);
      }
      // All splits' "skip" branch jumps to the end.
      const end = prog.length;
      for (const s of splits) { if (lazy) prog[s].x = end; else prog[s].y = end; }
    }
  }

  emit({ op: 'save', slot: 0 });
  gen(ast);
  emit({ op: 'save', slot: 1 });
  emit({ op: 'match' });
  return prog;
}

/* ====================================================================== *
 * Zero-width assertions
 * ====================================================================== */

function isLineTerm(ch) {
  return ch === '\n' || ch === '\r' || ch === ' ' || ch === ' ';
}

function assertHolds(kind, str, sp, flags) {
  const multiline = flags.includes('m');
  switch (kind) {
    case 'bol':
      if (sp === 0) return true;
      return multiline && isLineTerm(str[sp - 1]);
    case 'eol':
      if (sp === str.length) return true;
      return multiline && isLineTerm(str[sp]);
    case 'wordb': {
      const a = sp > 0 && isWord(str[sp - 1]);
      const b = sp < str.length && isWord(str[sp]);
      return a !== b;
    }
    case 'nwordb': {
      const a = sp > 0 && isWord(str[sp - 1]);
      const b = sp < str.length && isWord(str[sp]);
      return a === b;
    }
    default: return false;
  }
}

/* ====================================================================== *
 * Pike VM — run the Thompson NFA, keeping a prioritized set of threads so the
 * whole thing is O(n·m) with capture-group support. (Russ Cox, "Regular
 * Expression Matching: the Virtual Machine Approach".)
 * ====================================================================== */

function pikeMatch(prog, nslots, str, startAt, flags) {
  let clist = [];
  let nlist = [];
  // Add a thread (and all threads reachable from it through zero-width ops) to
  // `list`, recursively so that higher-priority (split.x) threads land first.
  // `seen[pc] === sp+1` marks a pc already added at this input position, which
  // both dedupes work and breaks loops on empty matches.
  const add = (list, seen, pc, saved, sp) => {
    if (seen[pc] === sp + 1) return;
    seen[pc] = sp + 1;
    const inst = prog[pc];
    switch (inst.op) {
      case 'jmp': add(list, seen, inst.x, saved, sp); break;
      case 'split':
        add(list, seen, inst.x, saved, sp);
        add(list, seen, inst.y, saved, sp);
        break;
      case 'save': {
        const s = saved.slice(); s[inst.slot] = sp;
        add(list, seen, pc + 1, s, sp);
        break;
      }
      case 'assert':
        if (assertHolds(inst.kind, str, sp, flags)) add(list, seen, pc + 1, saved, sp);
        break;
      default:
        list.push({ pc, saved });
    }
  };

  const seenC = new Int32Array(prog.length).fill(0);
  const seenN = new Int32Array(prog.length).fill(0);
  let matched = null;
  const len = str.length;

  const emptySaved = new Array(nslots).fill(-1);
  let started = false;

  for (let sp = startAt; sp <= len; sp++) {
    // Seed a start thread at sp (for unanchored search) only until we match.
    if (!matched) {
      add(clist, seenC, 0, emptySaved, sp);
      started = true;
    }
    if (clist.length === 0 && matched) break;

    let ch = sp < len ? str[sp] : null;
    for (let t = 0; t < clist.length; t++) {
      const { pc, saved } = clist[t];
      const inst = prog[pc];
      if (inst.op === 'char') {
        if (ch !== null && inst.test(ch)) add(nlist, seenN, pc + 1, saved, sp + 1);
      } else if (inst.op === 'match') {
        matched = saved;
        // Lower-priority threads in clist are abandoned (this one wins).
        break;
      }
    }
    // swap
    const tmp = clist; clist = nlist; nlist = tmp;
    nlist.length = 0;
    seenN.fill(0);
    if (matched && clist.length === 0) break;
  }
  void started;
  return matched; // array of slots, or null
}

/* ====================================================================== *
 * Backtracking engine — a recursive reference matcher, in continuation-passing
 * style. Supports everything the AST can express INCLUDING backreferences.
 * Carries a step budget so a caller can prove catastrophic backtracking.
 * ====================================================================== */

function backtrack(ast, groupCount, str, startAt, flags, budget) {
  const caps = new Array((groupCount + 1) * 2).fill(-1);
  let steps = 0;
  let depth = 0;
  const maxSteps = budget == null ? Infinity : budget;
  // Cap recursion so pathological backtracking surfaces as a clean budget
  // signal rather than crashing the host with a native stack overflow — which
  // is exactly how a real recursive backtracker (Perl/JS) dies on deep input.
  const DEPTH_CAP = 1200;
  const len = str.length;

  function tick() { if (++steps > maxSteps) throw new RegexError('BUDGET_EXCEEDED'); }

  // m(node, pos, cont) → end position (number) on success, or -1 on failure.
  function m(node, pos, cont) {
    tick();
    if (++depth > DEPTH_CAP) { depth--; throw new RegexError('BUDGET_EXCEEDED'); }
    try { return m_(node, pos, cont); }
    finally { depth--; }
  }
  function m_(node, pos, cont) {
    switch (node.type) {
      case 'Empty': return cont(pos);
      case 'Char':
        if (pos < len && node.test(str[pos])) return cont(pos + 1);
        return -1;
      case 'Anchor':
        return assertHolds(node.kind, str, pos, flags) ? cont(pos) : -1;
      case 'Concat': {
        const parts = node.parts;
        const step = (idx, p) => idx === parts.length ? cont(p) : m(parts[idx], p, (p2) => step(idx + 1, p2));
        return step(0, pos);
      }
      case 'Alt': {
        for (const opt of node.options) {
          const r = m(opt, pos, cont);
          if (r !== -1) return r;
        }
        return -1;
      }
      case 'Group': {
        const idx = node.index;
        return m(node.node, pos, (p) => {
          if (idx == null) return cont(p);
          const s0 = caps[idx * 2], s1 = caps[idx * 2 + 1];
          caps[idx * 2] = pos; caps[idx * 2 + 1] = p;
          const r = cont(p);
          if (r === -1) { caps[idx * 2] = s0; caps[idx * 2 + 1] = s1; }
          return r;
        });
      }
      case 'Backref': {
        const idx = node.num;
        const s = caps[idx * 2], e = caps[idx * 2 + 1];
        if (s === -1 || e === -1) return cont(pos); // unset backref matches empty (JS)
        const sub = str.slice(s, e);
        let q = pos;
        for (let k = 0; k < sub.length; k++) {
          let a = str[q + k], b = sub[k];
          if (flags.includes('i')) { a = a && a.toLowerCase(); b = b.toLowerCase(); }
          if (q + k >= len || a !== b) return -1;
        }
        return cont(pos + sub.length);
      }
      case 'Repeat': {
        const { min, max, lazy } = node;
        const go = (count, p) => {
          const canMore = count < max;
          const canStop = count >= min;
          const more = () => canMore
            ? m(node.node, p, (p2) => {
                if (p2 === p && count >= min) return -1; // empty iteration guard
                return go(count + 1, p2);
              })
            : -1;
          const stop = () => canStop ? cont(p) : -1;
          if (lazy) { const r = stop(); return r !== -1 ? r : more(); }
          else      { const r = more(); return r !== -1 ? r : stop(); }
        };
        return go(0, pos);
      }
      default: throw new RegexError('cannot backtrack node ' + node.type);
    }
  }

  for (let sp = startAt; sp <= len; sp++) {
    caps.fill(-1);
    const end = m(ast, sp, (p) => p);
    if (end !== -1) {
      caps[0] = sp; caps[1] = end;
      return { caps: caps.slice(), steps };
    }
  }
  return { caps: null, steps };
}

/* ====================================================================== *
 * Public Regex class — ties it together with a JS-RegExp-like surface.
 * ====================================================================== */

class Regex {
  constructor(pattern, flags = '') {
    for (const f of flags) if (!'gimsy'.includes(f)) throw new RegexError('unknown flag: ' + f);
    this.source = pattern;
    this.flags = flags;
    const toks = tokenize(pattern);
    const { ast, groupCount } = parse(toks, flags);
    this.ast = ast;
    this.groupCount = groupCount;
    this.nslots = (groupCount + 1) * 2;
    this.hasBackref = containsBackref(ast);
    // The NFA engine can't express backreferences; fall back to backtracking.
    this.prog = this.hasBackref ? null : compile(ast, groupCount, flags);
  }

  // Build a JS-RegExp-style match object from capture slots.
  _toMatch(saved, str) {
    if (!saved) return null;
    const out = [];
    out.index = saved[0];
    out.input = str;
    for (let g = 0; g <= this.groupCount; g++) {
      const s = saved[g * 2], e = saved[g * 2 + 1];
      out[g] = (s === -1 || e === -1) ? undefined : str.slice(s, e);
    }
    return out;
  }

  /** Find the leftmost match at or after `startAt`. Returns a match array or null. */
  exec(str, startAt = 0, engine) {
    // A pattern with backreferences has no NFA program, so it must use the
    // backtracking engine whatever the caller asked for.
    const useBt = this.prog === null || engine === 'backtrack';
    if (useBt) {
      const { caps } = backtrack(this.ast, this.groupCount, str, startAt, this.flags, null);
      return this._toMatch(caps, str);
    }
    const saved = pikeMatch(this.prog, this.nslots, str, startAt, this.flags);
    return this._toMatch(saved, str);
  }

  /** True iff the pattern matches anywhere in `str`. */
  test(str, engine) { return this.exec(str, 0, engine) !== null; }

  /** All non-overlapping matches (like a `/g/` scan). */
  matchAll(str, engine) {
    const out = [];
    let pos = 0;
    const len = str.length;
    while (pos <= len) {
      const m = this.exec(str, pos, engine);
      if (!m) break;
      out.push(m);
      // Advance past the match; for a zero-width match, step one unit forward.
      pos = m.index + (m[0].length === 0 ? 1 : m[0].length);
    }
    return out;
  }

  /** Replace every match using a string (with $1,$2,$& support) or a function. */
  replace(str, replacement) {
    const matches = this.matchAll(str);
    let out = '', last = 0;
    for (const m of matches) {
      out += str.slice(last, m.index);
      if (typeof replacement === 'function') {
        out += String(replacement(...m, m.index, str));
      } else {
        out += replacement.replace(/\$(\d+|&|\$)/g, (whole, g) => {
          if (g === '$') return '$';
          if (g === '&') return m[0];
          const n = parseInt(g, 10);
          return n <= this.groupCount ? (m[n] ?? '') : whole;
        });
      }
      last = m.index + m[0].length;
    }
    out += str.slice(last);
    return out;
  }

  /** Run BOTH engines with a step budget and report cost — the headline demo. */
  race(str, budget = 1e6) {
    const result = { pattern: this.source, flags: this.flags, input: str };
    // Pike VM
    const t0 = now();
    const saved = this.prog ? pikeMatch(this.prog, this.nslots, str, 0, this.flags) : null;
    result.nfa = {
      supported: !!this.prog,
      matched: !!saved,
      ms: now() - t0,
      // The NFA's work is bounded by programLength × inputLength.
      bound: this.prog ? this.prog.length * (str.length + 1) : null,
    };
    // Backtracker (budgeted)
    const t1 = now();
    try {
      const { caps, steps } = backtrack(this.ast, this.groupCount, str, 0, this.flags, budget);
      result.backtrack = { matched: !!caps, steps, ms: now() - t1, exceeded: false };
    } catch (e) {
      // Either our own budget tripped, or the native call stack overflowed —
      // both are the catastrophic-backtracking failure this demo exists to show.
      if (e.message === 'BUDGET_EXCEEDED' || e instanceof RangeError) {
        result.backtrack = { matched: null, steps: budget, ms: now() - t1, exceeded: true };
      } else throw e;
    }
    return result;
  }
}

function now() {
  if (typeof process !== 'undefined' && process.hrtime) {
    const [s, ns] = process.hrtime();
    return s * 1e3 + ns / 1e6;
  }
  return Date.now();
}

function containsBackref(node) {
  switch (node.type) {
    case 'Backref': return true;
    case 'Concat': return node.parts.some(containsBackref);
    case 'Alt': return node.options.some(containsBackref);
    case 'Group': case 'Repeat': return containsBackref(node.node);
    default: return false;
  }
}

/* Convenience factory mirroring `new RegExp(...)`. */
function compileRegex(pattern, flags = '') { return new Regex(pattern, flags); }

/* ====================================================================== *
 * Exports
 * ====================================================================== */

const API = {
  Regex,
  compileRegex,
  RegexError,
  // Lower-level stages, exposed for tests / tooling / the playground:
  tokenize,
  parse,
  compile,
  pikeMatch,
  backtrack,
  isWord, isDigit, isSpace,
};

if (typeof module !== 'undefined' && module.exports) module.exports = API;
if (typeof window !== 'undefined') window.RegexEngine = API;
