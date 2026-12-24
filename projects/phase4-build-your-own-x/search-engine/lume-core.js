'use strict';
/*
 * lume-core.js — a from-scratch full-text search engine.
 *
 * Source 4 of the AppIdeasAutomated routine — build-your-own-x, the
 * "Build your own Search Engine" category. This file is DOM-free and IO-free:
 * it is the engine itself, usable from Node (CommonJS) or a browser
 * (window.Lume). No dependencies, no `eval`, no `new Function`.
 *
 * What it is, end to end:
 *
 *   text ──▶ analyzer ──▶ tokens ──▶ positional inverted index
 *                │                        │
 *                │ (lowercase, split,     │ term ▶ { df, docs: id ▶ {tf, positions} }
 *                │  stopwords, Porter      │
 *                │  stemmer)               ▼
 *   query ─▶ query lexer ─▶ recursive-descent parser ─▶ AST
 *                                                        │
 *                               boolean set algebra + BM25 ranking
 *                                                        ▼
 *                                          ranked hits (+ highlighted snippets)
 *
 * Nothing here is a thin `indexOf` wrapper: matching is driven by an inverted
 * index, ranking is Okapi BM25, phrases use the positional postings, and the
 * query language ("rust AND (fast OR safe) -python title:memory \"borrow
 * checker\" alloc*") is tokenized and parsed by hand into an AST that is then
 * evaluated as real set algebra.
 */

// ════════════════════════════════════════════════════════════════════════
// 1. The Porter stemmer (Porter, 1980), from scratch.
//    Reduces inflected words to a common root so "connect", "connected",
//    "connecting", "connection" all collapse to "connect". Implemented
//    faithfully with the longest-matching-suffix-per-step rule.
// ════════════════════════════════════════════════════════════════════════

// A letter is a consonant unless it is a/e/i/o/u, or a 'y' preceded by a consonant.
function isCons(b, i) {
  const c = b[i];
  if (c === 'a' || c === 'e' || c === 'i' || c === 'o' || c === 'u') return false;
  if (c === 'y') return i === 0 ? true : !isCons(b, i - 1);
  return true;
}

// measure m: the number of VC sequences in the word form [C](VC)^m[V].
function measure(b) {
  let n = 0, i = 0;
  const L = b.length;
  while (i < L && isCons(b, i)) i++;      // skip leading consonants
  while (i < L) {
    while (i < L && !isCons(b, i)) i++;   // skip the vowel run
    if (i >= L) break;
    while (i < L && isCons(b, i)) i++;    // skip the consonant run
    n++;                                   // counted one VC
  }
  return n;
}

function hasVowel(b) {                     // *v* : the stem contains a vowel
  for (let i = 0; i < b.length; i++) if (!isCons(b, i)) return true;
  return false;
}

function endsDoubleCons(b) {               // *d : ends with a double consonant
  const L = b.length;
  if (L < 2) return false;
  if (b[L - 1] !== b[L - 2]) return false;
  return isCons(b, L - 1);
}

function endsCVC(b) {                       // *o : ends c-v-c, last c not w/x/y
  const L = b.length;
  if (L < 3) return false;
  if (isCons(b, L - 3) && !isCons(b, L - 2) && isCons(b, L - 1)) {
    const c = b[L - 1];
    return !(c === 'w' || c === 'x' || c === 'y');
  }
  return false;
}

function ends(b, s) { return b.length >= s.length && b.endsWith(s); }

// Apply the first rule whose suffix matches (rules MUST be ordered longest
// suffix first). Once a suffix matches, that is the rule for this step: if its
// condition fails the word is left unchanged and no shorter rule is tried.
function applyRules(b, rules) {
  for (const r of rules) {
    if (ends(b, r[0])) {
      const stem = b.slice(0, b.length - r[0].length);
      if (r[2](stem)) return stem + r[1];
      return b;
    }
  }
  return b;
}

const mGt0 = (s) => measure(s) > 0;
const mGt1 = (s) => measure(s) > 1;

const STEP2 = [
  ['ational', 'ate', mGt0], ['tional', 'tion', mGt0], ['enci', 'ence', mGt0],
  ['anci', 'ance', mGt0], ['izer', 'ize', mGt0], ['abli', 'able', mGt0],
  ['alli', 'al', mGt0], ['entli', 'ent', mGt0], ['eli', 'e', mGt0],
  ['ousli', 'ous', mGt0], ['ization', 'ize', mGt0], ['ation', 'ate', mGt0],
  ['ator', 'ate', mGt0], ['alism', 'al', mGt0], ['iveness', 'ive', mGt0],
  ['fulness', 'ful', mGt0], ['ousness', 'ous', mGt0], ['aliti', 'al', mGt0],
  ['iviti', 'ive', mGt0], ['biliti', 'ble', mGt0],
].sort((a, b) => b[0].length - a[0].length);

const STEP3 = [
  ['icate', 'ic', mGt0], ['ative', '', mGt0], ['alize', 'al', mGt0],
  ['iciti', 'ic', mGt0], ['ical', 'ic', mGt0], ['ful', '', mGt0],
  ['ness', '', mGt0],
].sort((a, b) => b[0].length - a[0].length);

const STEP4 = [
  ['al', '', mGt1], ['ance', '', mGt1], ['ence', '', mGt1], ['er', '', mGt1],
  ['ic', '', mGt1], ['able', '', mGt1], ['ible', '', mGt1], ['ant', '', mGt1],
  ['ement', '', mGt1], ['ment', '', mGt1], ['ent', '', mGt1],
  // ION only when m>1 AND the stem ends in s or t
  ['ion', '', (s) => mGt1(s) && (ends(s, 's') || ends(s, 't'))],
  ['ou', '', mGt1], ['ism', '', mGt1], ['ate', '', mGt1], ['iti', '', mGt1],
  ['ous', '', mGt1], ['ive', '', mGt1], ['ize', '', mGt1],
].sort((a, b) => b[0].length - a[0].length);

function stem(word) {
  // Only stem plain ASCII-letter words; leave anything else (numbers, unicode)
  // untouched so it still indexes exactly as written.
  if (!/^[a-z]+$/.test(word)) return word;
  if (word.length <= 2) return word;
  let b = word;

  // ── Step 1a ──
  if (ends(b, 'sses')) b = b.slice(0, -2);
  else if (ends(b, 'ies')) b = b.slice(0, -2);
  else if (ends(b, 'ss')) { /* keep */ }
  else if (ends(b, 's')) b = b.slice(0, -1);

  // ── Step 1b ──
  let step1bHit = false;
  if (ends(b, 'eed')) {
    if (measure(b.slice(0, -3)) > 0) b = b.slice(0, -1);   // eed → ee
  } else if (ends(b, 'ed') && hasVowel(b.slice(0, -2))) {
    b = b.slice(0, -2); step1bHit = true;
  } else if (ends(b, 'ing') && hasVowel(b.slice(0, -3))) {
    b = b.slice(0, -3); step1bHit = true;
  }
  if (step1bHit) {
    if (ends(b, 'at') || ends(b, 'bl') || ends(b, 'iz')) b = b + 'e';
    else if (endsDoubleCons(b) && !(ends(b, 'l') || ends(b, 's') || ends(b, 'z'))) {
      b = b.slice(0, -1);
    } else if (measure(b) === 1 && endsCVC(b)) b = b + 'e';
  }

  // ── Step 1c ──  (*v*) Y → I
  if (ends(b, 'y') && hasVowel(b.slice(0, -1))) b = b.slice(0, -1) + 'i';

  // ── Steps 2, 3, 4 ──
  b = applyRules(b, STEP2);
  b = applyRules(b, STEP3);
  b = applyRules(b, STEP4);

  // ── Step 5a ──  remove a final e
  if (ends(b, 'e')) {
    const s = b.slice(0, -1);
    if (measure(s) > 1 || (measure(s) === 1 && !endsCVC(s))) b = s;
  }
  // ── Step 5b ──  collapse a final double 'll'
  if (measure(b) > 1 && endsDoubleCons(b) && ends(b, 'l')) b = b.slice(0, -1);

  return b;
}

// ════════════════════════════════════════════════════════════════════════
// 2. The analyzer: raw text → a stream of tokens with char offsets.
// ════════════════════════════════════════════════════════════════════════

// A small, classic English stopword list.
const DEFAULT_STOPWORDS = new Set((
  'a an and are as at be but by for if in into is it no not of on or such ' +
  'that the their then there these they this to was will with'
).split(' '));

// Split on runs of Unicode letters/digits, keeping char offsets.
function rawTokens(text) {
  const out = [];
  const re = /[\p{L}\p{N}]+/gu;
  let m;
  while ((m = re.exec(text)) !== null) {
    out.push({ word: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/*
 * analyze(text, opts) → [{ term, position, start, end }]
 *   - lowercases
 *   - drops stopwords (when a stopword set is given and removal is on)
 *   - applies the Porter stemmer (when stemming is on)
 *   - `position` is the ordinal of the surviving token in the stream, so
 *     phrase queries line up with what the index stored.
 */
function analyze(text, opts) {
  opts = opts || {};
  const stemming = opts.stemming !== false;
  const removeStop = opts.stopwords !== false;
  const stops = opts.stopwordSet || DEFAULT_STOPWORDS;
  const out = [];
  let pos = 0;
  for (const t of rawTokens(String(text))) {
    let w = t.word.toLowerCase();
    if (removeStop && stops.has(w)) continue;
    if (stemming) w = stem(w);
    out.push({ term: w, position: pos++, start: t.start, end: t.end });
  }
  return out;
}

// Analyze a single query word down to its one indexed form (or null).
function analyzeOne(word, opts) {
  const a = analyze(word, opts);
  return a.length ? a[0].term : null;
}

// ════════════════════════════════════════════════════════════════════════
// 3. The query language: lexer + recursive-descent parser → AST.
//
//   OrExpr   := AndExpr ( OR AndExpr )*
//   AndExpr  := Unary ( (AND | «implicit») Unary )*      // implicit = default op
//   Unary    := (NOT | '-') Unary | Primary
//   Primary  := '(' OrExpr ')' | Field | Phrase | Term
//   Field    := WORD ':' (Phrase | Term | '(' OrExpr ')')
//   Term     := WORD ['*']
//   Phrase   := '"' WORD* '"'
// ════════════════════════════════════════════════════════════════════════

function lexQuery(s) {
  const toks = [];
  let i = 0;
  const L = s.length;
  const isWord = (c) => /[\p{L}\p{N}_]/u.test(c);
  while (i < L) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(') { toks.push({ t: 'lparen' }); i++; continue; }
    if (c === ')') { toks.push({ t: 'rparen' }); i++; continue; }
    if (c === ':') { toks.push({ t: 'colon' }); i++; continue; }
    if (c === '-' ) { toks.push({ t: 'minus' }); i++; continue; }
    if (c === '+') { i++; continue; }                 // '+term' → just a term
    if (c === '"') {                                   // phrase
      i++; let buf = '';
      while (i < L && s[i] !== '"') { buf += s[i]; i++; }
      if (i < L) i++;                                  // closing quote
      toks.push({ t: 'phrase', v: buf });
      continue;
    }
    if (isWord(c)) {
      let buf = '';
      while (i < L && isWord(s[i])) { buf += s[i]; i++; }
      let prefix = false;
      if (i < L && s[i] === '*') { prefix = true; i++; }
      const up = buf.toUpperCase();
      if (up === 'AND' || up === 'OR' || up === 'NOT') toks.push({ t: up.toLowerCase() });
      else toks.push({ t: 'word', v: buf, prefix });
      continue;
    }
    i++;                                               // skip anything else
  }
  return toks;
}

function parseQuery(s, opts) {
  opts = opts || {};
  const defaultOp = (opts.defaultOperator || 'or').toLowerCase() === 'and' ? 'and' : 'or';
  const toks = lexQuery(s);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];

  function parseOr() {
    let left = parseAnd();
    while (peek() && peek().t === 'or') { next(); left = { type: 'or', left, right: parseAnd() }; }
    return left;
  }
  function parseAnd() {
    let left = parseUnary();
    while (peek()) {
      const tk = peek();
      if (tk.t === 'or' || tk.t === 'rparen') break;
      let op = defaultOp, explicit = false;
      if (tk.t === 'and') { next(); op = 'and'; explicit = true; }
      if (!peek() || peek().t === 'or' || peek().t === 'rparen') break;
      const right = parseUnary();
      // A bare exclusion (`cat -dog`, `-dog cat`) is a MUST-NOT filter: it
      // intersects, never unions, whatever the default operator is.
      if (!explicit && (right.type === 'not' || left.type === 'not')) op = 'and';
      left = { type: op, left, right };
    }
    return left;
  }
  function parseUnary() {
    const tk = peek();
    if (tk && (tk.t === 'not' || tk.t === 'minus')) { next(); return { type: 'not', child: parseUnary() }; }
    return parsePrimary();
  }
  function parsePrimary() {
    const tk = peek();
    if (!tk) return { type: 'empty' };
    if (tk.t === 'lparen') {
      next();
      const e = parseOr();
      if (peek() && peek().t === 'rparen') next();
      return e;
    }
    if (tk.t === 'phrase') { next(); return { type: 'phrase', value: tk.v }; }
    if (tk.t === 'word') {
      next();
      // field scope?  word ':' (...)
      if (peek() && peek().t === 'colon') {
        next();
        const child = parseFieldArg();
        return { type: 'field', field: tk.v.toLowerCase(), child };
      }
      return { type: 'term', value: tk.v, prefix: !!tk.prefix };
    }
    // stray colon/minus etc. — consume and produce empty
    next();
    return { type: 'empty' };
  }
  function parseFieldArg() {
    const tk = peek();
    if (!tk) return { type: 'empty' };
    if (tk.t === 'lparen') { next(); const e = parseOr(); if (peek() && peek().t === 'rparen') next(); return e; }
    if (tk.t === 'phrase') { next(); return { type: 'phrase', value: tk.v }; }
    if (tk.t === 'word') { next(); return { type: 'term', value: tk.v, prefix: !!tk.prefix }; }
    return { type: 'empty' };
  }

  const ast = parseOr();
  return ast || { type: 'empty' };
}

// ════════════════════════════════════════════════════════════════════════
// 4. The engine: a positional inverted index + BM25 ranking.
// ════════════════════════════════════════════════════════════════════════

class SearchEngine {
  constructor(opts) {
    opts = opts || {};
    this.fields = opts.fields || ['title', 'body'];
    this.analyzerOpts = {
      stemming: opts.stemming !== false,
      stopwords: opts.stopwords !== false,
      stopwordSet: opts.stopwordSet || DEFAULT_STOPWORDS,
    };
    this.defaultOperator = (opts.defaultOperator || 'or').toLowerCase() === 'and' ? 'and' : 'or';
    this.k1 = opts.k1 == null ? 1.2 : opts.k1;
    this.b = opts.b == null ? 0.75 : opts.b;

    // term → { df, docs: Map<docId, { tf, positions: number[] }> }
    this.index = new Map();
    // docId → { id, doc, length, fieldRanges: {field:{start,end}}, text: {field:string} }
    this.docs = new Map();
    this.order = [];           // insertion order of docIds
    this._totalLen = 0;        // Σ document lengths, for avgdl
  }

  get size() { return this.docs.size; }

  avgdl() { return this.docs.size ? this._totalLen / this.docs.size : 0; }

  add(doc) {
    if (doc == null || doc.id == null) throw new Error('add(doc): doc.id is required');
    const id = doc.id;
    if (this.docs.has(id)) this.remove(id);

    // Analyze every field into one positional stream, remembering which span
    // of positions belongs to which field (so field:term queries work).
    let pos = 0;
    const fieldRanges = {};
    const text = {};
    const docPostings = new Map(); // term → { tf, positions: [] }
    for (const field of this.fields) {
      const raw = doc[field] == null ? '' : String(doc[field]);
      text[field] = raw;
      const start = pos;
      for (const tok of analyze(raw, this.analyzerOpts)) {
        const cur = pos++;
        let e = docPostings.get(tok.term);
        if (!e) { e = { tf: 0, positions: [] }; docPostings.set(tok.term, e); }
        e.tf++; e.positions.push(cur);
      }
      fieldRanges[field] = { start, end: pos };
    }
    const length = pos;

    for (const [term, e] of docPostings) {
      let p = this.index.get(term);
      if (!p) { p = { df: 0, docs: new Map() }; this.index.set(term, p); }
      p.df++;
      p.docs.set(id, e);
    }

    this.docs.set(id, { id, doc, length, fieldRanges, text });
    this.order.push(id);
    this._totalLen += length;
    return this;
  }

  addAll(docs) { for (const d of docs) this.add(d); return this; }

  remove(id) {
    const rec = this.docs.get(id);
    if (!rec) return false;
    // Walk every term this doc contributed and unlink it.
    for (const [term, p] of this.index) {
      if (p.docs.has(id)) {
        p.docs.delete(id);
        p.df--;
        if (p.df <= 0) this.index.delete(term);
      }
    }
    this._totalLen -= rec.length;
    this.docs.delete(id);
    const i = this.order.indexOf(id);
    if (i >= 0) this.order.splice(i, 1);
    return true;
  }

  update(doc) { return this.add(doc); }

  // ── BM25 for one (term, doc) ──
  _bm25(df, tf, dl) {
    const N = this.docs.size;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    const avg = this.avgdl() || 1;
    const denom = tf + this.k1 * (1 - this.b + this.b * (dl / avg));
    return idf * (tf * (this.k1 + 1)) / denom;
  }

  _docLen(id) { const r = this.docs.get(id); return r ? r.length : 0; }

  // Does this posting entry have any position inside `field`'s span?
  _inField(id, positions, field) {
    if (!field) return true;
    const r = this.docs.get(id);
    if (!r) return false;
    const rng = r.fieldRanges[field];
    if (!rng) return false;
    for (const pz of positions) if (pz >= rng.start && pz < rng.end) return true;
    return false;
  }

  _fieldPositions(id, positions, field) {
    if (!field) return positions;
    const r = this.docs.get(id);
    const rng = r && r.fieldRanges[field];
    if (!rng) return [];
    return positions.filter((pz) => pz >= rng.start && pz < rng.end);
  }

  // ── evaluate one AST node → Map<docId, score> ──
  _eval(node, field) {
    switch (node.type) {
      case 'empty': return new Map();
      case 'field': return this._eval(node.child, node.field);
      case 'term':
        return node.prefix ? this._matchPrefix(node.value, field) : this._matchTerm(node.value, field);
      case 'phrase': return this._matchPhrase(node.value, field);
      case 'and': return this._combine(this._eval(node.left, field), this._eval(node.right, field), 'and');
      case 'or': return this._combine(this._eval(node.left, field), this._eval(node.right, field), 'or');
      case 'not': {
        const sub = this._eval(node.child, field);
        const out = new Map();
        for (const id of this.order) if (!sub.has(id)) out.set(id, 0);
        return out;
      }
      default: return new Map();
    }
  }

  _combine(a, b, op) {
    const out = new Map();
    if (op === 'and') {
      for (const [id, sa] of a) if (b.has(id)) out.set(id, sa + b.get(id));
    } else {
      for (const [id, s] of a) out.set(id, s);
      for (const [id, s] of b) out.set(id, (out.get(id) || 0) + s);
    }
    return out;
  }

  _matchTerm(word, field) {
    const t = analyzeOne(word, this.analyzerOpts);
    const out = new Map();
    if (!t) return out;
    const p = this.index.get(t);
    if (!p) return out;
    for (const [id, e] of p.docs) {
      if (!this._inField(id, e.positions, field)) continue;
      out.set(id, this._bm25(p.df, e.tf, this._docLen(id)));
    }
    return out;
  }

  _matchPrefix(word, field) {
    const pre = String(word).toLowerCase();
    const out = new Map();
    if (!pre) return out;
    for (const [term, p] of this.index) {
      if (!term.startsWith(pre)) continue;
      for (const [id, e] of p.docs) {
        if (!this._inField(id, e.positions, field)) continue;
        out.set(id, (out.get(id) || 0) + this._bm25(p.df, e.tf, this._docLen(id)));
      }
    }
    return out;
  }

  _matchPhrase(text, field) {
    const terms = analyze(text, this.analyzerOpts).map((x) => x.term);
    const out = new Map();
    if (terms.length === 0) return out;
    if (terms.length === 1) return this._matchTerm(terms[0], field);

    const postings = terms.map((t) => this.index.get(t));
    if (postings.some((p) => !p)) return out;

    // Candidate docs = those that contain *every* term.
    let candidates = null;
    for (const p of postings) {
      const ids = new Set(p.docs.keys());
      if (candidates === null) candidates = ids;
      else candidates = new Set([...candidates].filter((x) => ids.has(x)));
    }
    for (const id of candidates) {
      const posLists = postings.map((p, k) =>
        new Set(this._fieldPositions(id, p.docs.get(id).positions, field)));
      // A phrase occurs if some start position s has term0 at s, term1 at s+1, …
      let matched = false;
      for (const s of posLists[0]) {
        let ok = true;
        for (let k = 1; k < posLists.length; k++) {
          if (!posLists[k].has(s + k)) { ok = false; break; }
        }
        if (ok) { matched = true; break; }
      }
      if (!matched) continue;
      let score = 0;
      for (let k = 0; k < terms.length; k++) {
        score += this._bm25(postings[k].df, postings[k].docs.get(id).tf, this._docLen(id));
      }
      out.set(id, score);
    }
    return out;
  }

  /*
   * search(query, opts) → { total, hits: [{ id, score, doc, snippet, highlights }] }
   *   opts: { limit=10, offset=0, field, snippet=true, snippetLength=160 }
   */
  search(query, opts) {
    opts = opts || {};
    const ast = typeof query === 'string'
      ? parseQuery(query, { defaultOperator: this.defaultOperator })
      : query;
    const scored = this._eval(ast, opts.field || null);

    const ids = [...scored.keys()];
    const rank = new Map(this.order.map((id, i) => [id, i]));
    ids.sort((x, y) => {
      const d = scored.get(y) - scored.get(x);
      if (d !== 0) return d;
      return (rank.get(x) || 0) - (rank.get(y) || 0);   // stable by insertion order
    });

    const total = ids.length;
    const offset = opts.offset || 0;
    const limit = opts.limit == null ? 10 : opts.limit;
    const page = ids.slice(offset, offset + limit);

    const wantSnippet = opts.snippet !== false;
    const terms = wantSnippet ? collectTerms(ast, this.analyzerOpts) : null;

    const hits = page.map((id) => {
      const rec = this.docs.get(id);
      const hit = { id, score: scored.get(id), doc: rec.doc };
      if (wantSnippet) {
        const snip = this._snippet(rec, terms, opts.field || null, opts.snippetLength || 160);
        hit.snippet = snip.text;
        hit.highlights = snip.highlights;
      }
      return hit;
    });
    return { total, hits };
  }

  // Build a highlighted snippet around the first matched token.
  _snippet(rec, terms, field, length) {
    const fieldsToScan = field ? [field] : this.fields;
    let best = null;
    for (const f of fieldsToScan) {
      const raw = rec.text[f] || '';
      const toks = rawTokens(raw);
      const marks = [];
      let firstHit = -1;
      for (const tk of toks) {
        const low = tk.word.toLowerCase();
        const st = this.analyzerOpts.stemming ? stem(low) : low;
        let hit = terms.stems.has(st);
        if (!hit) { for (const pre of terms.prefixes) { if (low.startsWith(pre)) { hit = true; break; } } }
        if (hit) { marks.push({ start: tk.start, end: tk.end }); if (firstHit < 0) firstHit = tk.start; }
      }
      if (marks.length && (best === null || firstHit < best.firstHit)) {
        best = { raw, marks, firstHit };
      }
      if (best && field) break;
    }
    if (!best) {
      // No match in text (e.g. a pure NOT); return a leading excerpt.
      const raw = rec.text[fieldsToScan[0]] || '';
      return { text: raw.slice(0, length) + (raw.length > length ? '…' : ''), highlights: [] };
    }
    // Window the snippet around the first hit.
    const half = Math.floor(length / 2);
    let from = Math.max(0, best.firstHit - half);
    let to = Math.min(best.raw.length, from + length);
    from = Math.max(0, to - length);
    const prefix = from > 0 ? '…' : '';
    const suffix = to < best.raw.length ? '…' : '';
    const text = prefix + best.raw.slice(from, to) + suffix;
    const highlights = best.marks
      .filter((m) => m.start >= from && m.end <= to)
      .map((m) => ({ start: m.start - from + prefix.length, end: m.end - from + prefix.length }));
    return { text, highlights };
  }

  stats() {
    return {
      docs: this.docs.size,
      terms: this.index.size,
      avgdl: this.avgdl(),
      postings: [...this.index.values()].reduce((n, p) => n + p.docs.size, 0),
    };
  }
}

// Collect the positive (non-negated) terms/prefixes of an AST, for highlighting.
function collectTerms(node, analyzerOpts, negated, acc) {
  acc = acc || { stems: new Set(), prefixes: [] };
  negated = negated || false;
  if (!node) return acc;
  switch (node.type) {
    case 'term':
      if (!negated) {
        if (node.prefix) acc.prefixes.push(String(node.value).toLowerCase());
        else { const t = analyzeOne(node.value, analyzerOpts); if (t) acc.stems.add(t); }
      }
      break;
    case 'phrase':
      if (!negated) for (const x of analyze(node.value, analyzerOpts)) acc.stems.add(x.term);
      break;
    case 'field': collectTerms(node.child, analyzerOpts, negated, acc); break;
    case 'not': collectTerms(node.child, analyzerOpts, !negated, acc); break;
    case 'and': case 'or':
      collectTerms(node.left, analyzerOpts, negated, acc);
      collectTerms(node.right, analyzerOpts, negated, acc);
      break;
  }
  return acc;
}

// ── Highlight helper: turn text + highlight spans into an HTML string. ──
function highlightHtml(text, highlights) {
  if (!highlights || !highlights.length) return escapeHtml(text);
  const sorted = highlights.slice().sort((a, b) => a.start - b.start);
  let out = '', cur = 0;
  for (const h of sorted) {
    if (h.start < cur) continue;
    out += escapeHtml(text.slice(cur, h.start));
    out += '<mark>' + escapeHtml(text.slice(h.start, h.end)) + '</mark>';
    cur = h.end;
  }
  out += escapeHtml(text.slice(cur));
  return out;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ════════════════════════════════════════════════════════════════════════
// exports — Node (CommonJS) and browser (window.Lume)
// ════════════════════════════════════════════════════════════════════════
const Lume = {
  SearchEngine,
  stem, measure, analyze, analyzeOne, rawTokens,
  lexQuery, parseQuery, collectTerms, highlightHtml, escapeHtml,
  DEFAULT_STOPWORDS,
};

if (typeof module !== 'undefined' && module.exports) module.exports = Lume;
if (typeof window !== 'undefined') window.Lume = Lume;
