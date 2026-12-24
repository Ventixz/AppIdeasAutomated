# Lume — a search engine from scratch (build-your-own-x)

**Lume** is a small but real **full-text search engine written from scratch** in
one dependency-free JavaScript file: a text **analyzer** with a faithful
**Porter stemmer**, a **positional inverted index**, **Okapi BM25** ranking, and
a hand-written **query language** (boolean `AND`/`OR`/`NOT`, `"phrases"`,
`field:scopes`, and `prefix*` wildcards) tokenized and parsed into an AST that is
evaluated as real set algebra. This is a project of **Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **Build your own Search
Engine** category.

Most "build your own search" tutorials stop at `text.includes(query)` or a
`Map<word, docs>` with no ranking. Lume goes to the routine's usual bar instead:

- **No dependencies, no `eval`, no `new Function`.** The stemmer, the index, the
  ranker and the query parser are all written by hand.
- **Real relevance ranking.** Results are scored with Okapi **BM25** (the same
  family of formula behind Lucene/Elasticsearch), so a document *about* a term
  outranks one that merely mentions it, and rarer terms carry more weight.
- **A real query language.** Not a bag of words — a lexer + recursive-descent
  parser builds an AST that supports grouping, negation, phrases, field scoping
  and prefix wildcards, and the engine evaluates it as set algebra.
- **Positional phrases.** `"borrow checker"` matches only where those words are
  **adjacent and in order**, using the positions stored in the postings list.

## The pipeline

```
          ┌─ analyzer ─────────────────────────────┐
 text ───▶│ lowercase → split → stopwords → Porter  │──▶ tokens (term, position, offset)
          └────────────────────────────────────────┘           │
                                                                ▼
                                   positional inverted index:  term ▶ { df, docs: id ▶ {tf, positions} }
                                                                │
 query ─▶ query lexer ─▶ recursive-descent parser ─▶ AST ──▶ evaluate (set algebra) + BM25 ─▶ ranked hits
                                                                                               + highlighted snippets
```

## What's in the box

| Piece | What it does |
| --- | --- |
| **Porter stemmer** | The full Porter (1980) algorithm — steps 1a–5b — so `connect`/`connected`/`connecting`/`connection` all collapse to one stem. Longest-matching-suffix-per-step semantics; leaves numbers and non-ASCII words untouched. |
| **Analyzer** | Unicode-aware tokenizer (keeps char offsets for snippets), lowercasing, optional stopword removal, optional stemming. |
| **Inverted index** | `term → { df, docs: id → { tf, positions } }`, with per-document field ranges so `field:term` queries work, incremental `add` / `remove` / `update`, and `avgdl` bookkeeping for BM25. |
| **BM25 ranking** | `idf · tf·(k1+1) / (tf + k1·(1−b + b·|d|/avgdl))`, with configurable `k1` and `b`. |
| **Query language** | `rust AND (fast OR safe) -python title:memory "borrow checker" alloc*` — lexed and parsed into an AST; `AND`/`OR`/`NOT`/`-`, parentheses, phrases, `field:` scopes, `prefix*`, configurable default operator. |
| **Snippets** | Windowed around the first match with `<mark>` highlight spans; HTML-escaped. |

## Run it

```bash
node cli.js --demo                        # index a built-in corpus, run sample queries
node cli.js --stem running connection     # show Porter stems
node cli.js --analyze "The Quick Foxes"   # show the analyzed token stream
node cli.js --parse 'a AND (b OR c*)'     # dump the parsed query AST
node cli.js index ./some/dir -q "memory"  # index .txt/.md files, run one query
node cli.js index ./some/dir --repl       # interactive search REPL
```

Open [`index.html`](./index.html) for the **browser playground**: an editable
corpus, a live search box, BM25-ranked results with highlighted snippets, and
side panels showing the parsed query AST, the analyzed query terms, and live
index stats.

### Library

```js
const { SearchEngine } = require('./lume-core.js');
const engine = new SearchEngine({ fields: ['title', 'body'], k1: 1.2, b: 0.75 });
engine.addAll([
  { id: 1, title: 'Rust', body: 'memory safety without a garbage collector' },
  { id: 2, title: 'Python', body: 'managed by a garbage collector' },
]);
engine.search('"garbage collector" -rust');   // → { total, hits: [{ id, score, doc, snippet, highlights }] }
```

## Tests

```bash
node tests.js   # 84 assertions: stemmer vs Porter's word→stem pairs, exact
                # postings & BM25 arithmetic, the query parser, boolean/phrase/
                # field/prefix semantics, snippets, ranking, and edge cases.
node e2e.js     # 18 Playwright checks driving the playground in a real browser.
```

Because a search engine has no single host oracle to diff against, the suite
leans on three anchors: the **Porter stemmer is checked against Porter's own
published word→stem pairs**, the **index structure and BM25 scores are computed
by hand** in the test, and ranking is verified on **known-answer corpora** where
the correct order is obvious.

---

_Part of [AppIdeasAutomated](https://github.com/Ventixz/AppIdeasAutomated) — an
automated Claude Code routine that builds one project a day._
