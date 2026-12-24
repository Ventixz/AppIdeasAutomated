'use strict';
/*
 * tests.js — the assertion suite for Lume, the from-scratch search engine.
 *
 *   node tests.js
 *
 * No test framework: a tiny harness and hand-written assertions. Because a
 * search engine has no single host oracle, the suite leans on three things:
 *   1. The Porter stemmer against Porter's own published word→stem pairs.
 *   2. Exact index/posting structure and BM25 arithmetic computed by hand.
 *   3. Known-answer corpora where the correct ranked order is obvious.
 */

const L = require('./lume-core.js');
const { SearchEngine, stem, analyze, parseQuery, lexQuery } = L;

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; fails.push(msg); console.log('  ✗ ' + msg); }
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  ok(a === e, `${msg}  (got ${a}, want ${e})`);
}
function approx(actual, expected, msg, tol) {
  tol = tol || 1e-9;
  ok(Math.abs(actual - expected) <= tol, `${msg}  (got ${actual}, want ≈${expected})`);
}
function section(name) { console.log('\n── ' + name + ' ──'); }

// ════════════════════════════════════════════════════════════ 1. stemmer ══
section('1. Porter stemmer — published word → stem pairs');
(() => {
  // The *final* Porter (1980) stem for each word — hand-derived rule by rule
  // (note these are the final outputs, not the paper's per-step intermediates:
  //  e.g. "relational" passes through "relate" at step 2 but ends at "relat").
  const pairs = {
    // step 1a/1b/1c
    caresses: 'caress', ponies: 'poni', ties: 'ti', caress: 'caress', cats: 'cat',
    feed: 'feed', agreed: 'agre', plastered: 'plaster', bled: 'bled',
    motoring: 'motor', sing: 'sing', conflated: 'conflat', troubled: 'troubl',
    sized: 'size', hopping: 'hop', tanned: 'tan', falling: 'fall', hissing: 'hiss',
    fizzed: 'fizz', failing: 'fail', filing: 'file', happy: 'happi', sky: 'sky',
    // step 2/3/4
    relational: 'relat', conditional: 'condit', valenci: 'valenc',
    hesitanci: 'hesit', digitizer: 'digit', conformabli: 'conform',
    radicalli: 'radic', differentli: 'differ', vileli: 'vile',
    analogousli: 'analog', vietnamization: 'vietnam', predication: 'predic',
    operator: 'oper', feudalism: 'feudal', decisiveness: 'decis',
    hopefulness: 'hope', callousness: 'callous', formaliti: 'formal',
    sensitiviti: 'sensit', sensibiliti: 'sensibl',
    triplicate: 'triplic', formative: 'form', formalize: 'formal',
    electriciti: 'electr', electrical: 'electr', hopeful: 'hope',
    goodness: 'good', revival: 'reviv', allowance: 'allow', inference: 'infer',
    airliner: 'airlin', gyroscopic: 'gyroscop', adjustable: 'adjust',
    defensible: 'defens', irritant: 'irrit', replacement: 'replac',
    adjustment: 'adjust', dependent: 'depend', adoption: 'adopt',
    homologou: 'homolog', communism: 'commun', activate: 'activ',
    angulariti: 'angular', homologous: 'homolog', effective: 'effect',
    bowdlerize: 'bowdler',
    // step 5
    probate: 'probat', rate: 'rate', cease: 'ceas', controll: 'control',
    roll: 'roll',
  };
  let miss = 0;
  for (const [w, s] of Object.entries(pairs)) {
    if (stem(w) !== s) { miss++; ok(false, `stem("${w}") → "${s}"  (got "${stem(w)}")`); }
  }
  ok(miss === 0, `all ${Object.keys(pairs).length} Porter pairs stem correctly`);

  // Conflation: an inflected family collapses to one stem.
  ok(stem('connect') === stem('connected') && stem('connected') === stem('connecting')
     && stem('connecting') === stem('connection'), 'connect-family conflates');
  eq(stem('123'), '123', 'numbers are left alone');
  eq(stem('a'), 'a', 'very short words are left alone');
  eq(stem('café'), 'café', 'non-ascii words are left alone');
})();

// ════════════════════════════════════════════════════════════ 2. analyzer ══
section('2. Analyzer — lowercase / split / stopwords / stemming / positions');
(() => {
  const a = analyze('The Quick, Brown Cats jumped!');
  eq(a.map((t) => t.term), ['quick', 'brown', 'cat', 'jump'], 'tokenize + stopword + stem');
  eq(a.map((t) => t.position), [0, 1, 2, 3], 'positions are the surviving ordinals');
  // "The" is a stopword and dropped, so "quick" starts at char 4 (offset kept).
  eq(a[0].start, 4, 'char offset preserved for snippets');

  const noStop = analyze('the cat sat', { stopwords: false });
  eq(noStop.map((t) => t.term), ['the', 'cat', 'sat'], 'stopword removal can be turned off');

  const noStem = analyze('running dogs', { stemming: false });
  eq(noStem.map((t) => t.term), ['running', 'dogs'], 'stemming can be turned off');

  eq(analyze('   ').length, 0, 'whitespace analyzes to nothing');
  eq(analyze('foo_bar baz.qux', { stopwords: false }).map((t) => t.term),
     ['foo', 'bar', 'baz', 'qux'], 'punctuation & underscores split tokens');
})();

// ══════════════════════════════════════════════════════ 3. index structure ══
section('3. Inverted index — exact postings & bookkeeping');
(() => {
  const e = new SearchEngine({ fields: ['body'], stopwords: false, stemming: false });
  e.add({ id: 1, body: 'cat dog cat' });
  e.add({ id: 2, body: 'dog bird' });

  const cat = e.index.get('cat');
  eq(cat.df, 1, 'df(cat) = 1 (one doc)');
  eq(cat.docs.get(1).tf, 2, 'tf(cat, doc1) = 2');
  eq(cat.docs.get(1).positions, [0, 2], 'positions of cat in doc1');

  const dog = e.index.get('dog');
  eq(dog.df, 2, 'df(dog) = 2 (both docs)');
  eq(dog.docs.get(2).positions, [0], 'positions of dog in doc2');

  eq(e.size, 2, 'size tracks document count');
  eq(e._docLen(1), 3, 'doc1 length = 3 tokens');
  approx(e.avgdl(), 2.5, 'avgdl = (3+2)/2');
  const st = e.stats();
  eq(st.terms, 3, 'three distinct terms: cat dog bird');

  // Update replaces cleanly.
  e.update({ id: 1, body: 'cat' });
  eq(e.index.get('cat').docs.get(1).tf, 1, 'update re-indexes tf');
  ok(!e.index.has('bird') || e.index.get('bird').df === 1, 'bird still only in doc2');

  // Remove unlinks the doc and drops now-empty terms.
  e.remove(2);
  eq(e.size, 1, 'remove decrements size');
  ok(!e.index.has('bird'), 'bird term removed when its last doc goes');
  eq(e.index.get('dog'), undefined, 'dog term removed too');
})();

// ══════════════════════════════════════════════════════════════ 4. BM25 ══
section('4. BM25 ranking arithmetic');
(() => {
  // A controlled corpus where we compute BM25 by hand.
  const e = new SearchEngine({ fields: ['body'], stopwords: false, stemming: false, k1: 1.2, b: 0.75 });
  e.add({ id: 'A', body: 'x x x y' });   // len 4, tf(x)=3
  e.add({ id: 'B', body: 'x y' });       // len 2, tf(x)=1
  e.add({ id: 'C', body: 'y y y y' });   // len 4, tf(x)=0
  // N=3, df(x)=2, avgdl=(4+2+4)/3 = 10/3
  const N = 3, df = 2, avg = 10 / 3, k1 = 1.2, b = 0.75;
  const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
  const bm = (tf, dl) => idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * dl / avg));

  const r = e.search('x', { snippet: false });
  eq(r.total, 2, 'x matches two docs');
  eq(r.hits.map((h) => h.id), ['A', 'B'], 'A outranks B (more term frequency)');
  approx(r.hits.find((h) => h.id === 'A').score, bm(3, 4), 'BM25(x, A) matches hand calc');
  approx(r.hits.find((h) => h.id === 'B').score, bm(1, 2), 'BM25(x, B) matches hand calc');

  // A rarer term scores higher (idf): give each doc a unique term.
  const e2 = new SearchEngine({ fields: ['body'], stopwords: false, stemming: false });
  e2.add({ id: 1, body: 'common common rare' });
  e2.add({ id: 2, body: 'common common common' });
  const rare = e2.search('rare', { snippet: false }).hits[0].score;
  const common = e2.search('common', { snippet: false }).hits[0].score;
  ok(rare > common, 'rarer term carries more weight (higher idf)');
})();

// ═══════════════════════════════════════════════════ 5. query lexer/parser ══
section('5. Query language — lexer & parser AST');
(() => {
  eq(lexQuery('a AND b').map((t) => t.t), ['word', 'and', 'word'], 'AND keyword lexed');
  eq(lexQuery('-x +y').map((t) => t.t), ['minus', 'word', 'word'], '- is minus, + dropped');
  eq(lexQuery('mem*').map((t) => [t.t, t.prefix]), [['word', true]], 'trailing * marks a prefix');
  eq(lexQuery('"a b"').map((t) => t.v), ['a b'], 'phrase captured verbatim');

  const ast = parseQuery('a AND (b OR c)');
  eq(ast.type, 'and', 'top node is AND');
  eq(ast.right.type, 'or', 'grouped OR under AND');

  const d = parseQuery('a b', { defaultOperator: 'and' });
  eq(d.type, 'and', 'implicit operator honours defaultOperator=and');
  const dor = parseQuery('a b', { defaultOperator: 'or' });
  eq(dor.type, 'or', 'implicit operator honours defaultOperator=or');

  const neg = parseQuery('cat -dog');
  eq(neg.type === 'and' || neg.type === 'or', true, 'cat -dog combines two nodes');
  const notNode = neg.right;
  eq(notNode.type, 'not', 'the -dog becomes a NOT node');

  const f = parseQuery('title:rust body:"borrow checker"');
  eq(f.left.type, 'field', 'field scope parsed');
  eq(f.left.field, 'title', 'field name captured');
  eq(f.right.child.type, 'phrase', 'field-scoped phrase parsed');

  const pre = parseQuery('alloc*');
  eq([pre.type, pre.prefix], ['term', true], 'prefix term parsed');
})();

// ══════════════════════════════════════════════ 6. boolean search semantics ══
section('6. Search — boolean set algebra');
(() => {
  const e = new SearchEngine({ fields: ['body'], defaultOperator: 'or' });
  e.addAll([
    { id: 1, body: 'rust is fast and safe' },
    { id: 2, body: 'python is slow but safe' },
    { id: 3, body: 'rust has no garbage collector' },
    { id: 4, body: 'go is fast and simple' },
  ]);
  const ids = (q, o) => e.search(q, Object.assign({ snippet: false, limit: 100 }, o)).hits.map((h) => h.id).sort();

  eq(ids('rust'), [1, 3], 'term match');
  eq(ids('rust AND fast'), [1], 'AND intersects');
  eq(ids('rust OR python'), [1, 2, 3], 'OR unions');
  eq(ids('safe AND NOT python'), [1], 'NOT excludes');
  eq(ids('safe -python'), [1], '- is NOT (minus)');
  eq(ids('(rust OR python) AND safe'), [1, 2], 'grouping + intersection');
  eq(ids('fast AND (rust OR go)'), [1, 4], 'distributes correctly');
  eq(ids('nonexistent'), [], 'no match → empty');
})();

// ═════════════════════════════════════════════════ 7. phrase & positions ══
section('7. Search — phrase queries use positions');
(() => {
  const e = new SearchEngine({ fields: ['body'], stopwords: false });
  e.addAll([
    { id: 1, body: 'the quick brown fox' },
    { id: 2, body: 'brown the quick fox' },       // same words, wrong order
    { id: 3, body: 'a quick brown bear' },
  ]);
  const ids = (q) => e.search(q, { snippet: false, limit: 100 }).hits.map((h) => h.id).sort();
  eq(ids('"quick brown"'), [1, 3], 'phrase matches only adjacent, in order');
  eq(ids('"brown quick"'), [], 'wrong order does not match');
  eq(ids('quick brown'), [1, 2, 3], 'loose (non-phrase) matches all');
  eq(ids('"quick brown fox"'), [1], 'three-word phrase');
})();

// ═══════════════════════════════════════════════════ 8. fields & prefix ══
section('8. Search — field scoping & prefix queries');
(() => {
  const e = new SearchEngine({ fields: ['title', 'body'] });
  e.addAll([
    { id: 1, title: 'Memory safety', body: 'rust prevents data races' },
    { id: 2, title: 'Fast allocation', body: 'memory pools and arenas' },
    { id: 3, title: 'Concurrency', body: 'async await allocators' },
  ]);
  const ids = (q) => e.search(q, { snippet: false, limit: 100 }).hits.map((h) => h.id).sort();

  eq(ids('title:memory'), [1], 'field:term restricts to the field');
  eq(ids('memory'), [1, 2], 'unscoped term matches across fields');
  eq(ids('alloc*'), [2, 3], 'prefix matches allocation & allocators');
  eq(ids('title:"fast allocation"'), [2], 'field-scoped phrase');
  eq(ids('body:memory AND title:fast'), [2], 'two field scopes combined');
})();

// ═══════════════════════════════════════════════ 9. snippets & highlights ══
section('9. Snippets & highlighting');
(() => {
  const e = new SearchEngine({ fields: ['body'] });
  const long = 'Introduction. '.repeat(10) + 'The borrow checker enforces ownership. ' + 'More text. '.repeat(10);
  e.add({ id: 1, body: long });
  const r = e.search('borrow checker', { snippetLength: 80 });
  const h = r.hits[0];
  ok(h.snippet.includes('borrow'), 'snippet is windowed around the match');
  ok(h.snippet.length <= 90, 'snippet respects the requested length');
  ok(h.highlights.length >= 2, 'both matched terms are highlighted');
  // Offsets point at the right words inside the snippet text.
  for (const hl of h.highlights) {
    const w = h.snippet.slice(hl.start, hl.end).toLowerCase();
    ok(w === 'borrow' || w === 'checker', `highlight span lands on a query word (${w})`);
  }
  const html = L.highlightHtml(h.snippet, h.highlights);
  ok(html.includes('<mark>'), 'highlightHtml wraps matches in <mark>');
  ok(!html.includes('<script'), 'highlightHtml escapes HTML');
  eq(L.escapeHtml('<a>&"'), '&lt;a&gt;&amp;&quot;', 'escapeHtml escapes the five chars');
})();

// ════════════════════════════════════════════════ 10. ranking known-answer ══
section('10. Ranking — a realistic corpus, obvious winners');
(() => {
  const e = new SearchEngine({ fields: ['title', 'body'] });
  e.addAll([
    { id: 'a', title: 'The Rust Programming Language', body: 'Rust is a systems programming language focused on safety and speed. Rust, rust, rust.' },
    { id: 'b', title: 'Python Basics', body: 'Python is a high-level language. It mentions rust only once in passing.' },
    { id: 'c', title: 'Gardening', body: 'How to prevent rust on your tomato plants in the garden.' },
    { id: 'd', title: 'Cooking', body: 'A recipe for pasta with tomato sauce.' },
  ]);
  const r = e.search('rust', { snippet: false });
  eq(r.hits[0].id, 'a', 'the doc most about rust ranks first');
  ok(!r.hits.some((h) => h.id === 'd'), 'unrelated doc is not in results');

  const r2 = e.search('rust programming language', { snippet: false });
  eq(r2.hits[0].id, 'a', 'multi-term query still ranks the right doc first');

  // Pagination.
  const p1 = e.search('language OR rust OR tomato', { snippet: false, limit: 2, offset: 0 });
  const p2 = e.search('language OR rust OR tomato', { snippet: false, limit: 2, offset: 2 });
  ok(p1.hits.length === 2 && p1.total === p2.total, 'pagination: limit + offset split a stable list');
  const union = new Set([...p1.hits, ...p2.hits].map((h) => h.id));
  eq(union.size, p1.hits.length + p2.hits.length, 'pages do not overlap');
})();

// ═══════════════════════════════════════════════ 11. robustness / edges ══
section('11. Robustness & edge cases');
(() => {
  const e = new SearchEngine();
  eq(e.search('anything').hits.length, 0, 'search on an empty index is empty, not an error');
  eq(e.avgdl(), 0, 'avgdl of empty index is 0');
  e.add({ id: 1, title: 'hello world', body: '' });
  eq(e.search('   ', { snippet: false }).total, 0, 'blank query matches nothing');
  eq(e.search('"', { snippet: false }).total, 0, 'an unbalanced quote does not throw');
  eq(e.search('()', { snippet: false }).total, 0, 'empty group does not throw');
  eq(e.search(') OR (', { snippet: false }).total >= 0, true, 'malformed query degrades, not throws');

  let threw = false;
  try { e.add({ body: 'no id' }); } catch (_) { threw = true; }
  ok(threw, 'add without an id throws a clear error');

  // Stemming makes queries robust to inflection.
  const e2 = new SearchEngine({ fields: ['body'] });
  e2.add({ id: 1, body: 'he was running and jumping' });
  eq(e2.search('run', { snippet: false }).total, 1, 'query "run" finds "running" (stemmed)');
  eq(e2.search('jump', { snippet: false }).total, 1, 'query "jump" finds "jumping" (stemmed)');
})();

// ════════════════════════════════════════════════════════════════ report ══
console.log(`\nlume (search engine) tests: ${passed} passed, ${failed} failed  (total ${passed + failed})`);
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  ✗ ' + f);
  process.exit(1);
} else {
  console.log('All assertions passed. ✓');
}
