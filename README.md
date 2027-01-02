# AppIdeasAutomated

> 🤖 **An automated [Claude Code](https://claude.com/claude-code) routine.**
> Every day, Claude builds one project — on its own, start to finish.

This repository is not maintained by hand. It is grown one app at a time by a
scheduled Claude Code routine that runs **once a day**. On each run, Claude:

1. Opens [`PROGRESS.md`](./PROGRESS.md) and finds the topmost unchecked project.
2. Reads that project's specification from the current source list.
3. Builds the app (code, styling, a short README, and a quick sanity check).
4. Checks the box in `PROGRESS.md` with the date, then commits and pushes.

The first source, worked from beginning to end, was
[florinpop17/app-ideas](https://github.com/florinpop17/app-ideas). With all
three of its tiers finished, the routine moved on to a **second source**,
[karan/Projects](https://github.com/karan/Projects), and finished that too; then
a **third source**,
[practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning),
built to completion for every project it could verify in-run. It is now on its
**fourth source**,
[codecrafters-io/build-your-own-x](https://github.com/codecrafters-io/build-your-own-x),
and keeps going (see [_What's next_](#whats-next) below).

## The rules of the routine

- **Start at the easiest level.** Within a source, the routine works through the
  entire beginner list before touching anything harder.
- **One level at a time.** It only moves up once *every* project in the level
  below is finished.
- **One project per day.** No skipping ahead, no batching.
- **When a source runs out, find another.** Once every project in a source list
  is built, the routine picks a new "list of projects to build" repo and carries
  on from the top.

## Progress

See [`PROGRESS.md`](./PROGRESS.md) for the live checklist. Quick snapshot:

**Source 1 — [app-ideas](https://github.com/florinpop17/app-ideas) — ✅ COMPLETE (88 / 88)**

| Tier | Level | Status |
| --- | --- | --- |
| 1 | Beginner | ✅ Complete — **35 / 35** |
| 2 | Intermediate | ✅ Complete — **33 / 33** |
| 3 | Advanced | ✅ Complete — **20 / 20** |

**Source 2 — [karan/Projects](https://github.com/karan/Projects) — ✅ COMPLETE (85 / 85)**

| Category | Status |
| --- | --- |
| Numbers | ✅ Complete — **22 / 22** |
| Classic Algorithms | ✅ Complete — **4 / 4** |
| Graph | ✅ Complete — **5 / 5** |
| Data Structures | ✅ Complete — **1 / 1** |
| Text | ✅ Complete — **12 / 12** |
| Networking | ✅ Complete — **7 / 7** |
| Classes (OOP) | ✅ Complete — **10 / 10** |
| Threading | ✅ Complete — **2 / 2** |
| Web | ✅ Complete — **9 / 9** |
| Files | ✅ Complete — **6 / 6** |
| Databases | ✅ Complete — **7 / 7** |

**Source 3 — [project-based-learning](https://github.com/practical-tutorials/project-based-learning) — ✅ COMPLETE (to this routine's bar)**

| Section | Status |
| --- | --- |
| HTML and CSS | ✅ **3 / 3** vanilla HTML/CSS/JS projects + a 2026-12-10 Breakout one-off (Game Dev, vanilla) |
| Miscellaneous (build-your-own) | ✅ Complete — **4 / 4** (incl. the AWS GraphQL entry, reimplemented with no AWS) |

Every project of Source 3 that can be built to the routine's bar — vanilla,
dependency-free, fully tested and verified in-run — is done. The remaining
sections are framework/stack tutorials (React, Vue, Angular, Node, Phaser,
Electron, …) or the Python list, each needing a toolchain, a third-party
framework, or an external account that can't be verified headless here.

**Source 4 — [build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — 🔨 IN PROGRESS**

| Category | Status |
| --- | --- |
| Template Engine | ✅ **1 / 1** — a from-scratch, safe-expression template engine (2026-12-15) |
| Regex Engine | ✅ **1 / 1** — a from-scratch NFA regex engine, linear-time, no backtracking (2026-12-17) |
| JSON Parser | ✅ **1 / 1** — a from-scratch JSON parser & serializer, precise errors, RFC 6901 pointers (2026-12-18) |
| Programming Language | ✅ **1 / 1** — **Mica**, a small language: lexer + Pratt parser + tree-walking interpreter, real closures, no `eval` (2026-12-19) |
| Physics Engine | ✅ **1 / 1** — **Pop**, a 2D rigid-body engine: SAT collision + impulse solver with friction & restitution, deterministic, no deps (2026-12-21) |
| Lisp Interpreter | ✅ **1 / 1** — **Sprig**, a tiny Lisp: reader + cons cells + evaluator with real closures, proper tail calls, quasiquote & macros, no `eval` (2026-12-22) |
| Search Engine | ✅ **1 / 1** — **Lume**, a full-text search engine: Porter stemmer + positional inverted index + BM25 ranking + a hand-written boolean/phrase/field/prefix query parser, no deps (2026-12-24) |
| Emulator / VM | ✅ **1 / 1** — **Blip**, a CHIP-8 emulator: all 35 opcodes (XOR sprites + collision, BCD, font, timers, switchable quirks) + a two-pass assembler & disassembler, no deps (2026-12-25) |
| Version Control System | ✅ **1 / 1** — **Twig**, a content-addressable VCS: from-scratch SHA-1 + git's exact object framing (blobs/trees/commits, ids match real git) + index + branches + merge-base + three-way merge + LCS diff, no deps (2026-12-26) |
| Database / key-value store | ✅ **1 / 1** — **Keg**, a log-structured KV store (Bitcask model): append-only log + in-memory keydir index + CRC-32 records + tombstone deletes + crash recovery + compaction, verified by a 4000-op `Map` property test, no deps (2026-12-28) |
| Shell | ✅ **1 / 1** — **Husk**, a POSIX-style shell: lexer (quoting/operators/comments) + recursive-descent parser (pipelines, `&&`/`||`, redirections) + expansion (`$VAR`, tilde, IFS field splitting, globbing) + in-memory VFS + interpreter + ~25 builtins, every case anchored to a hand-computed POSIX oracle, no deps/`eval` (2026-12-29) |
| Probabilistic Data Structures | ✅ **1 / 1** — **Sift**, a library of five: Bloom filter (proven zero false negatives) + counting Bloom + Count–Min sketch (proven never-underestimate) + HyperLogLog (≈1.04/√m error, fixed memory) + MinHash (Jaccard), over hand-written MurmurHash3 (checked vs published vectors) & FNV-1a, no deps/`eval` (2027-01-01) |
| Virtual Machine | ✅ **1 / 1** — **Cog**, a stack-based bytecode VM: a two-pass assembler → real little-endian bytecode → a stack machine with a call stack, per-frame locals & subroutines (`CALL`/`RET`), plus a byte-identical disassembler round-trip and a single-step debugger; programs compute hand-checked numbers (`10!`, `fib(20)`, `gcd`), no deps/`eval` (2027-01-02) |

> 🎉 **app-ideas is finished — every one of its 88 projects is built** (35
> Beginner + 33 Intermediate + 20 Advanced). The final one, **Survey App**, went
> in on 2026-09-01, completing Tier 3.
>
> <a name="whats-next"></a>**What's next — and now underway.** Having run out of
> app-ideas, the routine picked a new source:
> [karan/Projects](https://github.com/karan/Projects), the "Mega Project List" —
> a big curated set of practical projects grouped by category. It is now working
> down that list one project per day, beginning with the **Numbers** category.
> The first entry, **Find PI to the Nth Digit**, went in on 2026-09-02, its
> companion **Find e to the Nth Digit** followed on 2026-09-03, the
> **Fibonacci Sequence** — three generators over exact `BigInt`, with fast
> doubling for distant terms — landed on 2026-09-04, **Prime
> Factorization** — trial division handing off to Pollard's rho and
> Miller–Rabin, so 20-digit numbers factor in milliseconds — landed on
> 2026-09-05, **Next Prime Number** — deterministic Miller–Rabin walked
> along a 2·3·5 wheel, so the next prime after a 40-digit number comes back in
> single-digit milliseconds — landed on 2026-09-06, and the **Tile Cost
> Calculator** (*Find Cost of Tile to Cover a W×H Floor*) — counting whole tiles
> two honest ways over exact `BigInt` rationals, so decimal rooms, prices, waste
> and tax stay correct to the cent — landed on 2026-09-07, and the **Mortgage
> Calculator** — not the textbook payment formula but the real amortization run
> month by month with per-cent interest rounding, so the balance lands on exactly
> `$0.00` and extra payments visibly cut the term — landed on 2026-09-08, and the
> **Change Return Program** — change worked in exact integer cents (never a
> float) and broken into the fewest bills and coins, with the greedy answer
> checked against a minimum-coin search because "biggest coin first" is optimal
> only for _canonical_ systems like U.S. money — landed on 2026-09-09, and the
> **Binary to Decimal and Back Converter** — both directions over `BigInt` so a
> 200-bit number converts exactly where `parseInt(s, 2)` silently rounds past
> bit 53, with binary fractions always exact and decimal fractions honestly
> flagged as _rounded_ when (like `0.1`) they have no finite binary form —
> landed on 2026-09-10, and the **Calculator** — a hand-written expression
> parser (not `eval`, which both runs arbitrary code and does lying float math)
> that evaluates `+ - * / % ^` on exact `BigInt` fractions, so `0.1 + 0.2` is
> exactly `0.3` and `2^100` is a 31-digit integer, with `sqrt`/`sin`/`ln`/`pi`
> and friends falling back to floats and honestly flagged _approximate_ — landed
> on 2026-09-11, and the **Unit Converter** — temperature, length, mass, volume,
> area, speed, time, digital storage and currency, every factor held as an exact
> `BigInt` ratio (`1 in = 2.54 cm`, `1 gal = 3.785411784 L`) so `100 mi → km →
> mi` returns exactly `100` where floats drift, with temperature handled as a
> proper affine scale-and-offset (so `-40 °C` is `-40 °F` and there's an
> absolute-zero guard) and currency on an editable offline snapshot flagged
> _approximate_ — landed on 2026-09-12, and the **Alarm Clock** — clock-time
> alarms (once, daily, weekdays, weekends or custom days) plus countdown timers,
> whose scheduling brain is a DOM-free core that takes every "now" as an argument
> so the tests fast-forward through days and weeks in milliseconds; the ring
> detector reports each alarm exactly once over a half-open `(lastTick, now]`
> window and still catches every missed ring after a sleeping tab — landed on
> 2026-09-13, and **Distance Between Two Cities** — the shortest path over a
> globe is a great-circle arc, not a straight line on a flat map, so it measures
> the distance both on a sphere (haversine) and on the WGS-84 ellipsoid
> (Vincenty, the model GPS uses, which disagrees by a real 15 km on New
> York→London and honestly returns `null` for the near-antipodal points where
> its iteration won't converge, falling back to the sphere); an offline
> gazetteer of 40 cities means no API key, and the initial bearing, midpoint and
> a projected great-circle arc round it out — landed on 2026-09-14, and the
> **Credit Card Validator** — the Luhn checksum every card number carries,
> patented at IBM in 1960 to catch the typos a *human* makes copying a number
> off a card; it names the network from the leading digits (Visa, Mastercard,
> Amex, Discover, Diners, JCB, UnionPay, Maestro), checks the length, and its
> property tests prove the two facts that made the algorithm worth standardising
> — every single-digit typo is caught, and every adjacent transposition except
> the pair `0↔9` — while a generator emits Luhn-valid *fakes* so nothing here
> ever touches a real card — landed on 2026-09-15, and the **Tax Calculator** —
> which does the plain thing the brief asks (a cost plus a rate gives a total)
> and then two things it doesn't: it runs the sum *backwards* out of a
> tax-inclusive receipt (where you can't just multiply the total by the rate, so
> the base is `total × 10000 / (10000+bps)` and the tax is the remainder, keeping
> `base + tax` exact to the cent), and it runs an income through a **progressive
> bracket** schedule, taxing each slice at its own rate to show how a *20%
> marginal* rate can be an *11.67% effective* one — all of it in integer cents
> and basis points, never a float, because `19.99 × 8.25%` in floating point is
> already wrong before you round it — landed on 2026-09-16, and the **Factorial
> Finder** — `n!` computed the two ways the brief asks
> (a loop and recursion) plus a fast **product tree** that balances every bignum
> multiply, so `50000!` comes back in ~20 ms where the linear loop takes ~410 ms,
> all in exact `BigInt` because `21!` already overflows a JavaScript number and
> `100!` is a 158-digit wall a float can only show as `9.33e157`; it also reports
> the **trailing zeros** (Legendre's formula) and **digit count** (a sum of logs)
> of `n!` *without ever building the number* — so it states `1,000,000!` has
> `5,565,709` digits in milliseconds — and runs the sum backwards to say whether a
> value is some `n!` — landed on 2026-09-17, and **Complex Number Algebra** — the
brief's "show co-ordinates on a coordinate plane" grown into a full algebra
(add, subtract, multiply, divide, conjugate, powers, √, and the `n` nth-roots)
that plots operands and result as vectors on an **Argand diagram**, with
division done by **Smith's algorithm** and the modulus by `hypot` so that
`1e200 + 1e200i` divides correctly where the schoolbook `c²+d²` formula
overflows to `NaN` — landed on 2026-09-18, and **Happy Numbers** — replace a
number by the sum of the squares of its digits and repeat: reach `1` and it's
_happy_, fall into a loop and it's _unhappy_; the app traces the whole path,
plots it, flags happy primes, and classifies even a 302-digit input instantly
because a `d`-digit number maps to at most `81·d`, so the first step (taken
straight from the digit string, never a float) collapses any number below 1000 —
landed on 2026-09-19, and **Number Names** — spelling a number out in words
(`1234` → _one thousand two hundred thirty-four_) over exact `BigInt`, whose
scale words never run out: past the everyday million/billion the Latin _-illion_
names are _generated_ by the Conway–Wechsler system (so index 100 is a
`centillion` at 10³⁰³ and index 23 a `tresvigintillion`), with negatives,
decimals, ordinals and money on top, and a reverse parser that reads the words
back to an integer — which is how the suite proves the naming, by round-tripping
every value through both halves — landed on 2026-09-20, and **Coin Flip
Simulation** — flip a coin _n_ times and count heads and tails, but driven by a
_seeded_ generator (mulberry32, word-seeds hashed by xmur3) rather than
`Math.random()`, so a seed is a promise: seed 42 over 1000 fair flips is
_always_ 480 heads and 520 tails with a longest streak of 9, which is what lets
the suite assert exact counts instead of hand-waving about "roughly half"; one
`O(1)`-memory pass also tracks the longest run of each face, the number of runs,
and the heads-proportion at 1, 10, 100, … flips so the **Law of Large Numbers**
is visible pulling it toward the coin's true bias, all measured against the
binomial theory (expected `n·p`, SD `√(n·p·(1−p))`, a z-score, and an expected
longest run of ~`log₂ n`) — a ten-million-flip run finishes in under 200 ms —
landed on 2026-09-21, and the **Limit Calculator** — type a function of `x` and
a point to approach and it estimates the limit _numerically_, creeping in from
both sides over a shrinking ladder of offsets and accelerating the guess with
**Richardson/Neville extrapolation** (so `sin(x)/x → 1` and `(1−cos x)/x² → ½`
come out to eight-plus digits without ever sampling in the floating-point danger
zone), then comparing the two sides to report a finite value, **±∞**, or an
honest **does-not-exist** (`1/x`, `|x|/x`, the oscillating `sin(1/x)`); limits at
`∞` fall out of the same machinery via `x = 1/t`, so `(1+1/x)ˣ → e`, and a small
recogniser names answers like `½`, `π/2` or `ln 2` — landed on 2026-09-22, and
the **Fast Exponentiation** demo — raising a number to a power by
**squaring and multiplying** along the exponent's binary digits (about
`2·log₂(e)` operations, so `2¹⁰⁰⁰` takes **14** multiplications instead of
**999**), all over exact `BigInt`, with the whole square-and-multiply ladder
shown step by step; the same core does **modular exponentiation** (reducing
`mod m` after every step, so `7¹⁰⁰⁰⁰⁰⁰ mod 13` is instant though the true power
has 800,000+ digits — the operation behind RSA and Diffie–Hellman) and, as a
second payoff of the identical trick over a 2×2 matrix, computes `F(1,000,000)`
in under 60 matrix multiplies — landed on 2026-09-23. That was the **22nd and
final Numbers project**, so the routine unlocked the source's next section,
**Classic Algorithms**. Its first entry, the **Collatz Conjecture** — pick a
number, halve it if even or `3n+1` it if odd, and (the famous unproven claim)
you always crash to 1 — went in on 2026-09-24: it plays out the whole
**hailstone sequence** over exact `BigInt` (so `27`'s climb to `9,232` and
`63,728,127`'s soar to `966,616,035,460` are precise, not rounded), plots the
climbs and plunges on a **log scale** because a single orbit spans a dozen orders
of magnitude, offers the accelerated shortcut map `(3n+1)/2` that number
theorists actually study, and hunts a whole range for the record-holders — the
longest orbit and the highest altitude — with a **memoised** sweep that exploits
the way orbits merge, so scanning 100,000 starts costs about as much as one long
walk. Its companion **Sorting** — six classic sorts (bubble, insertion,
selection, merge, quick and heap) run through one shared instrumented primitive
so their comparison and write counts are directly comparable, then either
animated bar-by-bar or raced side by side — landed on 2026-09-25: it turns the
textbook "O(n²) vs. O(n log n)" claim into something you can *count* (on 2,000
random values, ~22,000 comparisons for the fast sorts against ~2 million for the
slow ones), shows insertion sort going linear on nearly-sorted data, and uses a
median-of-three pivot so quicksort doesn't blow up on sorted or reversed input.
And the category's third entry, the **Closest Pair of Points** — given _n_
points, find the two nearest — landed on 2026-09-26: it puts brute force (check
all `n(n−1)/2` pairs, O(n²)) beside the classic **divide-and-conquer** algorithm
(O(n log n)), which presorts the points, splits at the median, and — the clever
part — only has to scan a thin **strip** around the split line where a packing
argument caps each point to at most ~7 neighbours. Both route every distance
through one shared counter, so on 400 points brute force's 79,800 evaluations
against divide-and-conquer's few hundred is a number on the table, not a claim;
comparisons stay on exact integer squared distances (no float decides a tie),
and the recursion's split line and strip animate live on a point canvas. And the
category's fourth and final entry, the **Sieve of Eratosthenes** — find every
prime up to _n_ — landed on 2026-09-27: it runs the ancient sieve across a grid
of numbers (each prime striking out its own multiples from _p²_ on, live in
colour) and races it against trial division, **Euler's linear sieve** (which
crosses each composite _exactly once_ and drops out a smallest-prime-factor table
for free), and a **segmented sieve** (same answer in O(√n) memory). One shared
counter makes the O(n·√n) vs. O(n log log n) vs. O(n) gap a number on the table,
and the tests pin all four against an independent oracle including the
easy-to-miss "start at p², not 2p" optimisation. That was the **4th and final
Classic Algorithms project**, so the routine unlocked the source's next section,
**Graph**. Its first entry, **Graph from links** — turn a series of links into a
network — landed on 2026-09-28: type one connection per line (`home -> about`,
`paris -- london`, or a lone word for an isolated node) and it parses them into a
real graph, draws it with a **from-scratch, seeded force-directed layout** (so
the same links always land in the same place, a property the tests actually
assert), and reads off its shape — connected components via union–find,
reachability as a live breadth-first walk, cycle detection, and a topological
order when the directed graph is a DAG. Every measurement is checked against an
independent brute-force oracle (a flood fill for components, a transitive closure
for reachability), and keeping the stored graph *simple* is what makes the
handshake lemma hold exactly. That opened the **Graph** category (1 / 5). Its
second entry, **Eulerian Path** — find a route that crosses every edge exactly
once — landed on 2026-09-29: type a list of links and it answers Euler's 1736
Königsberg question *before drawing anything*, by counting degrees — a **circuit**
(all even / all balanced), a **path** (exactly two odd vertices, or one `+1`
source and one `−1` sink), or **none** — then, when a trail exists, walks one out
with **Hierholzer's algorithm** in O(V + E) and **animates it**, numbering each
edge in crossing order. The one design choice everything rests on: this is a
**multigraph** — Königsberg's twin bridges, and every self-loop, are kept as
distinct edges that must each be crossed, the opposite of the sibling project's
*simple* graph. Every trail is re-walked by an **independent verifier**, and the
tests pit the solver against a **brute-force backtracking oracle** over 400
random multigraphs. That took the **Graph** category to 2 / 5. Its third entry,
**Connected Graph** — take a graph and answer whether every node is connected —
landed on 2026-09-30: it gives the headline yes/no, but then shows *why*. For an
undirected graph it finds the **single points of failure** with **Tarjan's
low-link DFS** — the **cut vertices** (remove one and the graph splits) and
**bridges** (cut edges), the difference between merely connected and
*2-connected* / *2-edge-connected*. For a directed graph it separates **weak**
from **strong** connectivity and colours the **strongly-connected components**
(Tarjan's SCC, linear time). Click any node to watch an animated **flood fill**
prove reachability one hop at a time. The one design choice everything rests on:
the stored graph is *simple*, but `buildGraph` records the true **multiplicity**
of each pair so the bridge finder never calls a *doubled* edge a bridge — two
roads between the same towns means neither can be a single point of failure.
Every claim — connectivity, cut vertices, bridges, SCCs — is confirmed against an
**independent brute-force oracle** (a second flood fill, remove-and-recount, and
all-pairs reachability), with a fuzz loop of 600 random graphs. That took the
**Graph** category to 3 / 5. Its fourth entry, **Dijkstra's Algorithm** — find
the shortest path between two nodes of a graph — landed on 2026-10-01. Give it a
**weighted** graph and a source and it computes, in one pass, the cheapest cost
to *every* reachable node and the route to each: it settles the nearest unsettled
node, **relaxes** its edges, and repeats, driven by a **binary min-heap** with
lazy deletion (O((V + E) log V)). The whole **shortest-path tree** is drawn with
each node's distance labelled; pick a target and its path lights up; and *Watch
it settle* animates the algorithm finalising nodes in distance order, the
frontier always one hop ahead — which is the intuition for *why* it is correct,
and for why it needs **non-negative weights** (a settled node is final only
because no later path can undercut it). Every distance is checked against
**Bellman–Ford**, a wholly different algorithm, and against the **relaxation
invariant** (a labelling is optimal exactly when no edge can still be relaxed);
small graphs are also checked against brute-force all-paths, and every
reconstructed path is re-walked edge by edge — all pinned by a 500-graph fuzz
loop. That took the **Graph** category to 4 / 5. Its fifth and final entry,
**Minimum Spanning Tree** — Prim's and Kruskal's algorithms — landed on
2026-10-02. Give it a **weighted** graph and it finds the cheapest set of edges
that keeps every node connected with no redundant loop: **Kruskal's** sorts all
edges and adds the lightest that doesn't close a cycle (the cycle test run by a
**union-find** structure), while **Prim's** grows one tree outward, always taking
the cheapest edge leaving it (via a **binary min-heap**). Two different routes,
one identical total — and the page checks they agree. The chosen tree is drawn in
green with the dropped edges faded, an edge table marks each link *kept* or
*dropped*, and *Watch it build* animates the sweep, rejected edges flashing red as
they'd close a loop; a disconnected graph honestly yields a minimum spanning
**forest** instead. Minimality is **proved**, not asserted: the totals are cross-
checked between the two algorithms and against brute-force enumeration of every
spanning forest on small graphs, and the **cycle property** (no non-tree edge is
lighter than the heaviest edge on the tree path it would close) is verified with
no violation — all pinned by a 600-graph fuzz loop, with a deliberately-wrong
tree in the tests confirming the check actually fires. That **completed the Graph
category — 5 / 5 — and with it finished the third karan/Projects category.** Per
the routine's rule, it moved straight on to the next section, **Data
Structures**, whose sole entry, **Inverted Index** — the data structure behind
full-text search — landed on 2026-10-03. Drop in a set of text files and it
builds, in memory, the map from every word to the sorted list of files that
contain it (that word's **postings list**), with per-file term frequencies and
positions. A query is then answered by merging a few short sorted lists —
**AND** is a linear intersection, **OR** a union, **NOT** a difference against
all files, and a `"quoted phrase"` an intersection refined by a positional check
that the words land adjacent and in order — never by re-reading the corpus.
Matches are ranked by **TF-IDF**, shown with keyword-in-context snippets, and the
`term → files` table is drawn live with the query's terms lit up. Correctness is
**proved**, not asserted: answering through the index must return exactly the
files a brute-force per-document scan would, and a **4,000-trial fuzz loop** over
random corpora and random boolean/phrase queries fails to drive the two apart.
That **completed the Data Structures category — 1 / 1 — the fourth
karan/Projects category finished.** Per the same rule, the routine moved on to
the **Text** category, and its first entry, **Fizz Buzz** — the classic
interview warm-up — landed on 2026-10-04. Rather than hard-code "3 → Fizz,
5 → Buzz", it makes the rules **data**: a rule is a `{ divisor, word }` pair,
and a number becomes the words of every rule that divides it (joined in order)
or stays itself when none match — so classic Fizz Buzz is just the two rules
`3 → Fizz` and `5 → Buzz`, and `15` prints `FizzBuzz` because both concatenate.
The playground lets you edit the rules live, add a third or fourth, and run any
range — ascending, descending, or across zero — with each word colour-coded in
the output grid and a tally of what the range did. The conventions a one-liner
never has to decide are pinned by tests: `0` is a multiple of everything,
divisibility ignores sign, rule order is output order, and a zero or non-integer
divisor is rejected rather than guessed. Correctness is **verified**, not
asserted: the engine's output must match an **independent re-statement** of the
rules — on the canonical 1→100 game and across a randomised fuzz loop over
hundreds of rule sets and ranges — and the same check runs live in the browser as
a ✓ Verified line. The Text category's second entry, **Reverse a String**,
landed on 2026-10-05 — and it takes the genre's most famous one-liner,
`s.split("").reverse().join("")`, and shows it *failing*. A JavaScript string is
a sequence of UTF-16 **code units**, not of the characters a reader sees, so
that line tears emoji in half and floats accents onto the wrong letter. The
playground reverses your text at three honestly-labelled granularities — code
units (fast, and wrong for anything astral: a torn surrogate pair shows as �),
code points (`[...s]`: keeps emoji whole but still mangles a `e`+◌́ accent, a 🇺🇸
flag or a 👨‍👩‍👧 family), and **grapheme clusters** (the characters you mean) —
badging each ✓ safe or ✗ corrupting for *your* input, beside the three counts
and a per-cluster breakdown. The correct level needs real Unicode text
segmentation, implemented here from the [UAX #29](https://unicode.org/reports/tr29/)
grapheme rules **by hand** (combining marks, ZWJ emoji sequences,
regional-indicator flag pairs, skin-tone modifiers, CRLF) with **no dependency
on `Intl.Segmenter`** — which frees the test suite to use `Intl.Segmenter` as a
fully **independent oracle**: the two must agree on segmentation *and* reversal
across a curated corpus and ~1,500 fuzzed strings, every level is proven an
**involution** (`reverse(reverse(s)) === s`) over ~2,000 more, and the same
oracle runs live in the browser as the ✓ Verified line. The Text category's
third entry, **Pig Latin**, landed on 2026-10-06 — and like Reverse a String it
starts from the one-liner everyone remembers, *"move the first letter to the end
and add `ay`"*, and shows the rule is bigger than that. What actually moves is
the **onset** — the run of consonants before the first vowel — so
`smile → ilesmay` and `string → ingstray`; and "vowel" is slippery: **y** is a
consonant at the *start* of a word (`yellow → ellowyay`) but a vowel inside it
(`rhythm → ythmrhay`), while the **qu** digraph travels as one unit
(`quiet → ietquay`). Vowel-initial words take a different suffix
(`apple → appleway`), capitalisation is carried onto the result
(`Pig → Igpay`), and punctuation, spaces and digits are left exactly where they
sat (`Hello, world! → Ellohay, orldway!`). The playground shows the work for
every word — onset, rest and suffix colour-coded — with a census of the tricky
cases. Its sharpest idea is the mirror image of Reverse a String's involution:
Pig Latin **loses information**. The consonant rule rotates a word's letters and
appends a fixed suffix, recording nothing about *how far* it rotated, so undoing
it means guessing — `appleway` decodes to both `apple` and `wapple`, `antpay` to
`pant`, `tpan` and `ntpa`. The page exhibits that **non-invertibility** live, and
with no platform oracle to borrow, the suite grows its own: the onset rule is
written **twice, two different ways** (a forward scan and a first-vowel search
with a qu fix-up) that must agree across a 20,000-word fuzz, alongside a text
round-trip, an anagram invariant, decoder-soundness, and a concrete collision —
the same cross-check running live as the ✓ Verified line. The Text category's
fourth entry, **Count Vowels**, landed on 2026-10-07 — and it takes the genre's
most innocent-looking one-liner, `str.match(/[aeiou]/gi).length`, and shows it
is quietly wrong the moment text looks like text people actually write. It
scores `café` as **one** vowel, missing the `é` entirely; the honest fix is to
fold every character to its base letter (Unicode **NFD**: `é → e` + a combining
accent that's then dropped) before judging it, so `café → 2`, `naïve → 3`,
`résumé → 3`, and `jalapeño → 4` (the `ñ` folds to `n`, correctly *not*
counted). **y** is the same sometimes-vowel Pig Latin wrestled with, here a
toggle reported in its own column; counting is done by Unicode **code point**,
not UTF-16 unit, so an astral maths-bold `𝐚` is one character, not two; and an
optional **compatibility** fold (NFKD) unpacks ligatures and styled letters
(`ﬁ → f i`, `𝐚 → a`) so the vowels hiding inside them count too. The page shows
the total, a per-vowel histogram, the text with every counted vowel highlighted,
and — the point of the whole thing — the naive one-liner's answer right beside
the correct one, so the gap is visible, not asserted. The count rule is written
**twice** (a per-code-point scan that builds the histogram, and a whole-string
normalise-and-regex pass) that must agree across a 40,000-string Unicode fuzz;
both are grounded against the naive oracle on the ASCII subset where it's
genuinely right, and the suite proves a small law — the count is
**normalisation-invariant**, identical whether `é` arrives pre-composed or
decomposed — with the scan-vs-regex and invariance checks running live as the
✓ Verified line. The Text category's fifth entry, **Check if Palindrome**,
landed on 2026-10-08 — and it takes the genre's most famous one-liner,
`s === s.split("").reverse().join("")`, and shows it is quietly wrong before the
reversal even runs. `split("")` cuts between **UTF-16 units**, not characters, so
it tears an emoji's surrogate pair in half: the single character `"😀"` comes
back *not* a palindrome — a one-character string that isn't equal to itself
reversed. The honest unit is the **grapheme cluster** (via `Intl.Segmenter`), so
`"é"` typed as `e` + a combining accent reverses as one unit and the accent
stays put. "A palindrome of *what*?" is then a set of explicit choices — ignore
case (`RaceCar`), ignore spaces and punctuation (the only way
`A man, a plan, a canal: Panama` works), fold accents to the base letter, or drop
to the buggy code-point middle ground to *watch* a combining accent float off.
The page shows a big YES/NO, the string folded to its comparison form with
dropped characters dimmed, a **mirror** that lines each kept character against
its partner and reddens the first break, and — the point of the whole thing —
the naive one-liner's verdict right beside the correct one, so you can watch them
diverge the moment an emoji or a filter is in play. The check is written
**twice** (a two-pointer scan in from both ends, and a reverse-the-array compare)
that must agree on both the verdict and the first-mismatch index — enforced at
runtime and across a 40,000-string Unicode fuzz; the suite uses a palindrome
**generator** as an oracle (`s + reverse(s)` is always a palindrome) and proves
the verdict is **normalisation-invariant** under folding, with the two-impl and
NFC/NFD checks running live as the ✓ Verified line. The Text category's sixth
entry, **Count Words in a String**, landed on 2026-10-09 — and it takes the
genre's most reached-for one-liner, `str.trim().split(/\s+/).length`, and shows
it is wrong in three ways at once. It scores the **empty string as one word**
(`"".split(/\s+/)` is `[""]`, length `1`) — the single most common word-count
bug there is; it counts pure punctuation like `:)` and `!!!` as words; and its
`\s` misses half of Unicode's real separators. The honest rule splits on the
whole `\p{White_Space}` property and keeps a token only if it carries a letter
or digit (`\p{L}` or `\p{N}`), so `"hi -- there :) !!!"` is **two** words, not
five, and `"   "` is **zero**. But the project's real lesson is the ceiling
above even that fix: **no whitespace rule can count words in a script that
doesn't use whitespace** — `你好世界` is four words with no separator anywhere —
so the page carries a third number, Unicode text segmentation (UAX #29) via
`Intl.Segmenter`, as the exhibit that sees the words whitespace literally
cannot. All three answers — honest, naive, and segmenter — sit side by side so
the gaps are visible, not asserted. The count is written **twice** (a
per-code-point scan that banks a word at each boundary, and a whole-string
whitespace split-and-filter) that must agree on both the count and the ordered
token list across a 40,000-string Unicode fuzz; both are grounded against the
naive oracle on clean ASCII where it's genuinely right, and the suite proves the
render segments **tile the input exactly** and the count is **stable under
whitespace normalisation**, with the scan-vs-regex check running live as the ✓
Verified line. The Text category's seventh entry, **Text Editor**, landed on
2026-10-10 — a Notepad that opens, writes and saves a document, but built around
the two things that actually make a text box an *editor*. First, an `input`
event only ever hands you the textarea's **new value**, never what changed, so
the editor **diffs** old against new (a common-prefix/suffix peel, in code
points so an emoji is never split) to recover the minimal edit — and from that
edit's inverse, undo runs on the very same machinery. Second, undo is **not one
step per keystroke**: a run of typing or of backspacing **coalesces** into a
single undo step and breaks on a newline, a pause, a caret jump or a type↔delete
switch, so one <kbd>Ctrl</kbd>+<kbd>Z</kbd> takes back a word, not a letter. The
page draws the undo steps as a live strip and shows the coalesced count beside
the per-keystroke count a naive editor would keep, so typing `hello` reads as
**1** step against **5**. Both hard parts are proved as **round-trip laws over a
20,000-edit Unicode fuzz** — the diff is faithful (`applyEdit(old, diff) ===
new`), the inverse inverts, and undo-all/redo-all plus any random interleaving
stay equal to an independent forward reconstruction — with that same exactness
check running live as the ✓ Verified line. The Text category's eighth entry,
**RSS Feed Creator**, landed on 2026-10-12 — "given a link to an RSS/Atom feed,
get all posts and display them," where the two words that carry the whole
project are RSS *and* Atom: two different XML vocabularies, with two different
date formats (RFC-822 `pubDate` vs RFC-3339 `<updated>`), two link conventions
(`<link>` text vs a `<link href rel>` attribute), and the usual `dc:`/`content:`
namespaced extensions, all reconciled into **one** post model so "get all posts"
means the same shape whichever format the feed speaks. Because there is no
`DOMParser` in Node, the XML is parsed **by hand** — CDATA kept literal,
comments and PIs skipped, self-closing and namespaced tags, and numeric
character references (decimal *and* hex, astral code points included) all
handled, because real feeds contain every one. The reader's **writer** is its
inverse: `toRss` re-emits a canonical RSS 2.0 document, and that inverse is how
the whole thing is proved — `parseFeed(toRss(feed))` reproduces a random feed
field-for-field over an **8,000-feed fuzz** whose palette mixes `< > & " '`, a
literal `]]>`, an astral emoji and a combining mark, pinning the parser, the
serialiser, the entity table and the date format all at once, with that same
round-trip law running live in the browser as the ✓ Verified line. The Text
category's ninth entry, **Quote Tracker**, landed on 2026-10-13 — "gather and
store quotes along with their attributions," where the whole project is the four
questions a kept collection has to answer that `array.push(string)` gets wrong:
*where does the quote end and the author begin* (a `parseAttribution` that splits
`"…" — Author` across straight and curly quote marks and the em/en/double/single
dash, never on the hyphen inside `well-being`, and only on the **last** separator
so a dashed aside stays in the quote), *is this the same quote I already saved*
(a canonical identity key — NFC, wrapping-glyph-stripped, whitespace-collapsed,
case-folded — so the same saying pasted with different quotes or casing is stored
once, while the same words by a different author are kept), *which quote do I show
today, fairly* (a seeded per-cycle shuffle so every quote appears exactly once
before any repeats, deterministic per day and needing no "last shown"
bookkeeping), and *can I get my quotes back out* (a field-for-field JSON
round-trip with idempotent, deduping import). All four are proved as laws over a
fuzz — the attribution round-trip over 20,000 pairs mixing an astral emoji and a
combining mark, the rotation a verified permutation for every store size 1–100,
the serialisation over 400 random stores — with the same four laws running live
in the browser as the ✓ Verified line. The Text category's tenth entry,
**Guestbook / Journal**, landed on 2026-10-14 — "a place where people can add
comments or journal entries; it can allow or disallow comments, timestamp each
one, and work as a shout box" — where the whole project is the four questions a
guestbook has to answer that `entries.push(text)` gets wrong, because the text
comes from *other people*: *what happens when a visitor types `<script>`* (an
`escapeHtml` + `linkify` that renders every body as text, never markup, turning a
bare `https://…` into a safe link in one pass so the only tags the output can
contain are the `<a>` wrappers the engine wrote), *how long ago was that, said
like a human* (a `relativeTime` with correct pluralisation and **calendar-day**
boundaries — *yesterday*, not "two hours ago", across midnight — that is
monotonic and never runs into the future), *is the book open, closed, or
moderated* (a mode that shows posts immediately, queues them for approval, or
refuses them, plus a consecutive-duplicate flood guard that still keeps the same
words from a different author), and *where does one day end and the next begin* (a
`groupByDay` that partitions the entries into Today / Yesterday / dated sections
with every entry in exactly one group and the input order preserved). All four
are proved as laws over a fuzz — the rendering injection-proof and lossless over
20,000 hostile strings, the timestamps monotonic over 20,000 pairs, the day
partition over 2,000 spreads, the serialisation over 400 random books — with the
core of them running live in the browser as the ✓ Verified line. The Text
category's eleventh entry, **Vigenere / Vernam / Caesar Ciphers**, landed on
2026-10-15 — "encrypts a message using one of these ciphers" — built around the
insight that the three are *one idea at three scales*: Caesar adds a fixed number
to every letter, Vigenère changes that number every letter with a repeating
keyword, and Vernam (the one-time pad) stretches the key to the message's full
length over XOR'd bytes. So the engine is **one** Vigenère routine, with Caesar
implemented by *calling* it with a one-letter key (`caesar(s) ===
vigenere(keyForShift(s))`, pinned across all 26 shifts) — and the honest part is
that it doesn't stop at encrypting: it **breaks** two of the three on the same
page. `crackVigenere` recovers the key and plaintext from ciphertext alone, using
the index of coincidence to find the key length (English ≈ 0.0667, random ≈
0.0385) and chi-squared frequency analysis to solve each column as a Caesar;
`caesar.bruteForce` floats the English answer to the top of all 25 shifts; and
`twoTimePad` shows the one-time pad's fatal failure — reuse one key for two
messages and `C1 ⊕ C2 = P1 ⊕ P2`, the key cancelling itself out. The engine even
refuses to encrypt a Vernam message with a too-short key, because a repeated pad
is no longer a one-time pad. All of it is proved as laws over a fuzz — Caesar and
Vigenère round-tripping over 400 random texts, Vernam over full Unicode, the key
recovered exactly from a Hamlet passage with no key supplied — 81 checks in all,
the same code running live in the browser. The Text category's twelfth and final
entry, **Regex Query Tool**, landed on 2026-10-16 — "extracts regexp syntax from
the user and a search string from the user and displays the results of matching."
The three-line version (`new RegExp` + `matchAll`) is wrong in three ways, and
each is a function in the engine: `matchAll` reports *what* matched but not where
the capture groups are, so the tool forces the `d` flag (`hasIndices`) and reports
a real `[start, end)` for every group, named or numbered; zero-width matches
(`/^/gm`, `/\b/g`, lookahead) break both the naive scan loop (it never terminates)
and the naive highlighter (it draws nothing), so the scan bumps `lastIndex` past
empty matches and the segmenter emits explicit zero-width markers; and because JS
has **no regex timeout**, a pattern like `(a+)+$` can hang the page forever, so a
static `analyze` pass flags the catastrophic-backtracking shapes (nested
quantifiers, overlapping quantified alternation) *before* the pattern runs on
untrusted text. An `explain` pass reads the pattern back token by token in
English, its tokens reconstructing the source exactly. 69 checks pin down the
corpus, the group positions, the zero-width cases, the ReDoS analyzer (both the
patterns it must flag and the safe ones it must not), the explainer and the error
guardrails. **That completes the Text category — all 12 projects built.** Per the
"one level at a time" rule, the routine unlocked the next karan/Projects
category, **Networking**, whose first entry, **FTP Program**, landed on
2026-10-17 — "transfer files to and from a remote computer using the FTP
protocol." The thing that makes FTP *FTP*, and the thing a naive "send a file"
version gets wrong, is that it uses **two** connections: a persistent *control*
channel carrying text commands and 3-digit reply codes, and a *data* channel
opened fresh for every single `LIST`/`RETR`/`STOR` and closed when that transfer
ends. So a full [RFC 959](https://www.rfc-editor.org/rfc/rfc959) client **and**
server were written from scratch — transport-agnostic and DOM-free in
`ftp-core.js` — and modelled honestly: the "reply, transfer, reply" dance (a
transfer gets a preliminary `150`, then the bytes, then a completion `226`, and
a client that reads one reply or reads the `226` before draining the data
deadlocks or truncates); passive mode, where the server opens a port and spells
its address out as six bytes in a `227` reply with the port split high-byte-first
(`195,80` → `195×256+80`), round-tripped across the whole port range; multi-line
replies that end only on a line beginning with *the same code and a space*; and a
path-normalising in-memory filesystem where `..` can never climb above the root.
The browser page wires the client and server together over an in-memory "wire"
(no sockets) and shows the live control-channel transcript — every command and
reply, colour-coded by class, with data connections called out as they open and
close — beside a working file browser (navigate, download, upload, mkdir,
delete). And because an engine that only talks to itself proves nothing,
`ftp-node.js` binds the *same* cores to real 127.0.0.1 TCP sockets; the 39-check
test suite runs the pure protocol units, a full in-memory session, **and** a
complete session (login, `LIST`, `RETR`, `STOR`→`RETR` round-trip, `QUIT`) over
genuine loopback TCP. The Networking category's second entry, **Bandwidth
Monitor**, landed on 2026-10-18 — "monitor your Internet bandwidth and keep
track of it over several days." It sounds trivial ("show me my speed"), but an
interface never gives you a speed — only a **cumulative byte counter** that
counts up forever, and the whole task is turning that into a rate, a daily total
and a week of history while surviving the counter's two nasty habits. It
**wraps**: a 32-bit counter rolls over to 0 every ~4.3 GB, and a naive
`(now − before) / seconds` paints a spike that never happened; the
`RateSampler` recognises the rollover (accepting the wrapped delta only if the
implied rate is physically plausible) and the demo's "32-bit wrap" source lets
you watch the rate stay flat *through* the rollover. And it **resets**: take the
interface down and up and the counter restarts from 0 — which also looks like a
backwards step, but isn't a wrap, so the engine tells them apart and, on a reset,
records the bytes it can account for while reporting the rate as *unknown* rather
than inventing one. Counters are held as `BigInt` so modern **64-bit** values
(past `2⁵³`) stay exact, `formatBytes`/`formatRate` keep the bits-vs-bytes
confusion honest (an 8 MB/s download is a 64 Mbit/s link), and a `DailyLedger`
buckets traffic by calendar day with a rolling 30-day window — the "over several
days" part. As ever the engine is DOM-free in `bandwidth-core.js`, and
`bandwidth-node.js` binds it to **real** Linux `/proc/net/dev` counters; the
24-check suite covers the rate math (wrap, reset, 64-bit exactness), the ledger
and buffers, `/proc/net/dev` parsing, and a live read of the host's actual
interface counters when run on Linux. The Networking category's third entry,
**Port Scanner**, landed on 2026-10-20 — "attempt to open a socket on a range of
ports to see which are **open**, **closed**, or **filtered**." The lesson hides
in that one sentence: a scan's value isn't "open vs. shut", it's the *three-way*
split, and the hard distinction is **closed vs. filtered**. A *closed* port is a
fast, definite "no" — the host sends a TCP `RST` (`ECONNREFUSED`), so you know
it's reachable but nothing is listening there. A *filtered* port is **silence** —
your `SYN` goes out and *nothing* comes back, because a firewall quietly dropped
it. A naive scanner lumps both into "not open" and throws away the single most
useful signal a scan produces: whether a port answered you or ignored you. The
difference comes down to *who owns the clock*, so the engine — not the probe —
holds a timeout: `withTimeout` races the probe against a deadline, and when the
deadline wins with no answer, that silence *is* the verdict (the engine aborts
the probe so no real socket leaks). Host-unreachable and DNS failures are a
fourth thing, **error**, because they aren't a verdict about the port at all. A
bounded-concurrency `runPool` keeps exactly N probes in flight (one at a time is
glacial, all at once melts the host), and a strict `parsePortSpec` turns
`22,80,8000-8100` into a sorted, de-duplicated port list while rejecting typos
loudly. As ever the engine is DOM-free in `portscan-core.js`, and
`portscan-node.js` binds it to **real** TCP sockets via Node's `net` module — a
plain unprivileged connect scan, honest about its scope; the 28-check suite
covers the parser, the open/closed/filtered/error classifier (with the
*filtered* verdict coming from the scanner's real timeout firing), the
concurrency bound, cancellation, and real loopback sockets scanning as open,
closed and never-falsely-open. The Networking category's fourth entry, **Mail
Checker (POP3 / IMAP)**, landed on 2026-10-21 — "take a username and password and
check POP3 / IMAP mail." The one-sentence task hides a real lesson: the two
protocols answer "do I have new mail?" in fundamentally different ways. POP3 is a
download-and-forget spool with **no concept of read vs. unread** — `STAT` gives a
count and a total size, and that's the whole story — so the checker returns
`unseen: null` (*unknown*), never a dishonest `0`. IMAP keeps messages on the
server with per-message flags, so it reports real **unseen** and **recent**
counts, asked for with `STATUS` (which, unlike `SELECT`, doesn't disturb the
`\Recent` flags). The engine normalises both into one status without ever
pretending one protocol knows what the other can't. It also carries each
protocol's signature framing trick, because that's where naive clients break:
POP3's **dot-stuffing** (a body line beginning `.` is sent as `..`, and must be
un-stuffed, or a message with a leading-dot line is silently corrupted) and
IMAP's byte-counted **`{literal}`s** (a `{114}` means "the next 114 bytes are
data, not lines" — so the engine reads them with `readExact`, honouring the count
even when the bytes contain CRLFs or parens). And because credentials go onto a
newline-delimited wire, an unescaped CR/LF would **inject a second command**, so
POP3 credentials are refused if they carry control bytes and IMAP ones are
properly quoted-and-escaped (the demo's IMAP password is `p@ss "word"` on
purpose). TLS is the default in the Node binding (POP3S:995 / IMAPS:993), because
plaintext hands your password to the network. As ever the engine is DOM-free in
`mailcheck-core.js`, `mailcheck-node.js` binds the same client *and* the same
simulated servers to **real** `net`/`tls` sockets, and the 31-check suite covers
the parsers, the credential guards, the dot-stuffed and `{literal}` multi-line
paths, and real loopback sockets. The Networking category's fifth entry,
**Country from IP Lookup**, landed on 2026-10-22 — "enter an IP address and find
the country that IP is **registered** in." The one sentence hides three honest
problems, and the build cheats on none of them. It **parses** both families for
real — strict IPv4 (leading-zero octets refused, so `010` is never read as octal)
and full IPv6 with `::` compression, embedded IPv4, and the one-`::`/8-group
rules — mapping both into one 128-bit `BigInt` so a single sorted table serves
v4 and v6 alike. It **classifies special-use space first** (RFC 6890: private,
loopback, link-local, CGNAT, the TEST-NET documentation blocks, multicast, ULA),
because a lookup that returns a flag for `10.0.0.1` or `::1` is lying — those
belong to no country, and an IPv4-mapped `::ffff:10.0.0.1` can't sneak a private
address through in v6 clothing. And it **binary-searches a `RangeTable`** that is
sorted and validated **non-overlapping** on construction (an ambiguous table is
refused outright), returning the matching country — or `null` in a gap, an
**unknown** that stays unknown rather than a nearest-neighbour guess. The word
*registered* is load-bearing: the answer is the economy a block was **delegated
to by its Regional Internet Registry**, which is exactly what the RIRs publish in
their delegated-extended statistics files — not a GPS fix, and the engine never
pretends otherwise. `parseRirDelegated` turns those real files
(`apnic|JP|ipv4|133.0.0.0|16777216|…`) straight into table ranges, and it's the
*same* code path that builds the tiny illustrative demo snapshot, so demo and
registry file can't drift apart. As ever the engine is DOM-free in
`geoip-core.js`; `geoip-node.js` loads a CSV or a real RIR file and reads IPs from
argv or stdin; and the 54-check suite covers strict dual-family parsing, CIDR
math, every special-use class, the range table's sort/overlap/boundary/gap
behaviour (including a 10 000-range search), the RIR parser, and that the
snapshot, a CSV and a parsed RIR file all agree. The Networking category's sixth
entry, **Whois Search Tool**, landed on 2026-10-23 — "perform a WHOIS lookup on a
domain or IP and show the result in a readable format." The trivial-looking task
hides three honest problems, and the build cheats on none of them. It **works out
which server to ask** — there is no single WHOIS server, so it parses the target
first (a pasted URL stripped to its host, a non-ASCII label refused until it's
punycoded, strict IPv4/IPv6) and maps the TLD to its registry, falling back to
the IANA root (which refers onward) for anything unknown. It **follows the
referral** — `.com`/`.net` are *thin*, meaning the registry hands back only the
sponsoring registrar and a pointer to *its* server where the real record lives,
so a correct client makes the second hop and **merges** the two answers (registry
fields first, registrar's layered on, name servers and statuses unioned, each
field remembering which server it came from), with a loop guard, a hop cap, and a
dead-end referral downgraded to a note rather than a lost lookup. And it **parses
free-form text** that every registry formats differently: dozens of field-name
spellings folded to one record, four date grammars (ISO, date-only, Nominet's
`05-Dec-1996`, `.jp`'s `2023.08.14`) normalised to ISO 8601 with an impossible
date *rejected* not rolled over, EPP status codes split off their URLs and
explained in plain English, `.uk`'s indented name-server block handled, GDPR
redaction and `No match` surfaced honestly, and legal boilerplate stripped so it
never poses as a field. As ever the engine is network- and DOM-free in
`whois-core.js` — the socket is injected as a `resolver(server, query)`, so
`whois-node.js` binds it to real TCP/43, the browser binds it to bundled
snapshots, and the 72-check suite binds it to fakes (including a self-referrer
that proves the loop guard). The Networking category's seventh and final entry,
**Site Checker with Time Scheduling**, landed on 2026-10-24 — "check whether a
site is up or down, on a timer, and report uptime over time." "Ping a site every
N seconds" is the one-sentence version, and the build does none of the three
things it hides by eye. The **scheduling is drift-free**: ticks are anchored to a
start time (tick *k* = `start + k·interval`), never `now + interval`, so a slow
check can't push every future check later — and after a sleep gap it *skips the
stale backlog* instead of firing a dozen catch-up requests at a site that may
already be hurting. A flip to "down" is only **confirmed** after N consecutive
failures (anti-flap), so one dropped packet isn't an outage — and when an outage
*is* confirmed it's dated honestly to the *first* of the failing run, the moment
the site really went down, not the check that happened to confirm it. And
**uptime is time-weighted**: it builds a segment timeline from the confirmed
transitions and weighs each segment by its duration (including the still-open one
up to "now"), because "90 of 100 checks passed" quietly lies the moment checks
aren't evenly spaced — the tests prove a run where counting says 75% but the
honest answer is 50%. As ever the engine is network- and DOM-free in
`checker-core.js` — the probe is injected as `url → {ok,status,ms,error}`, so
`checker-node.js` binds it to real HTTP `HEAD` requests on a real clock, the
browser replays scripted scenarios in simulated time, and the 92-check suite
drives it with explicit results at explicit timestamps (no clock, no network).
That completes the Networking category (7 / 7), so — by the "one level at a
time" rule — the routine unlocked the next karan/Projects category, **Classes**
(Object-Oriented Programming), whose first entry, **Product Inventory Project**,
landed on 2026-10-25 — "manage an inventory of products: a product class with a
price, id and quantity, and an inventory class that holds products and sums their
value." This category is about *design*, not features, and "a product has a
price and a quantity; an inventory sums them" hides three things a naïve version
gets wrong. The build does none of them by eye. **Money is integer cents, never
a float** — `0.1 + 0.2` is `0.30000000000000004`, and an inventory's whole job
is to add prices up, so a `Product` stores `priceCents` and dollars exist only at
the parsed-in / formatted-out edges; the suite proves `3 × $0.10` is exactly
`$0.30`. **The invariants live in the object**: you can't build a product with a
negative price or blank id, `quantity` is a getter with no setter, and `ship()`
*refuses to oversell* (`cannot ship 999999 of A-100 — only 240 on hand`) rather
than going negative. And **the inventory is an aggregate with one index of
truth** — products live in a `Map` keyed by id, duplicate ids are an error not a
silent overwrite, and every rollup (total value, unit count, low-stock report) is
derived from that one Map, so the summary can't disagree with the line items. As
ever one engine backs three front ends: `inventory-core.js` is DOM- and
I/O-free, `inventory-node.js` binds it to a CLI (report + REPL), the browser
drives a live stock table, and `tests.js` runs 41 checks — including the float
trap, proved absent. The second Classes entry, the **Airline / Hotel Reservation
System**, landed on 2026-10-26 — "book airline seats or hotel rooms, charging
various rates for sections: first class over coach, a suite over a standard
room." Modelled as a hotel (a fare class is a `RoomType`, a seat a `Room`, a
flight a one-night stay), its design turns on the one state a booking system must
never enter: **a room cannot be double-booked**. The guard lives in `Room`, so
`book()` refuses an overlapping stay and names the clash (`room 101 is already
booked 2026-11-01 → 2026-11-04 … cannot also book 2026-11-03 → 2026-11-05`) no
matter which front end calls it. Dates are **half-open** `[checkIn, checkOut)`,
the off-by-one that sinks naïve code: a checkout and a *same-day* check-in are
not a conflict — the room turns over, exactly as a real hotel does — and
`DateRange` keeps dates as integer UTC day-numbers so overlap is plain integer
math and `2026-02-30` is rejected, not rolled into March. Money stays integer
cents and a `Reservation`'s total is **derived** (`rate × nights`), so it can't
drift; the `Hotel` keeps rooms and reservations in `Map`s and derives every
rollup (availability, occupancy, revenue) on demand. One DOM- and network-free
engine backs the CLI (room roster + booking REPL), the browser (a booking form,
an availability search, a live reservations table), and `tests.js` — **52
checks**, the half-open turnover and the double-booking refusal among them. The
third Classes entry, **Company Manager**, landed on 2026-10-27 — "an hierarchy of
classes: abstract `Employee` and subclasses `HourlyEmployee`, `SalariedEmployee`,
`Manager` and `Executive`, each paid differently." This task *names* its design:
inheritance where the one thing that varies down the chain is **how pay is
computed**, the textbook setup for polymorphism — `employee.calculatePay(period)`
dispatching to a different rule per class. The engine enforces three things a
naïve version fumbles. **The base class is abstract, and so is the pay rule**:
`new Employee()` throws, and a subclass that forgets to override `calculatePay()`
throws too, so you can't create an employee whose pay is undefined. **Each
subclass really pays differently — and correctly**: hourly with *real weekly
overtime* (past 40 hours *in a week* is 1.5×, settled per week — 45h then 35h is
40+5(OT) then 35, not 80 pooled), salary sliced into pay periods, a manager's
salaried base plus a bonus, an executive's that plus a share of the company's
profit — a genuine four-deep chain where `super.calculatePay()` does real work.
And **money is integer cents** with every unavoidable fraction (1.5×, salary ÷
periods, a profit percentage) rounded once to the cent, while the `Company`
aggregate derives every rollup (a pay run, headcount by kind, the annual wage
bill) from one `Map` and detaches a fired employee from every manager's reports
so the org chart can't dangle. One DOM- and network-free engine backs the CLI
(roster + org chart + a hire/fire/raise/pay REPL), the browser (a live payroll
table with per-kind pay breakdowns and a rendered org tree), and `tests.js` —
**57 checks**, the weekly-overtime trap and the abstract-instantiation refusal
among them. The fourth Classes entry, **Bank Account Manager**, landed on
2026-10-28 — the task spells the hierarchy out: "an abstract `Account` for three
classes, `CheckingAccount`, `SavingsAccount` and `BusinessAccount`, with credits
and debits managed ATM-style." The one thing that varies down the chain is **how
a debit is allowed and charged** — polymorphism again, this time behind
`account.withdraw(amount)`. The engine enforces three things a naïve version
fumbles. **The base class is abstract, and so is the debit policy**:
`new Account()` throws, and so does a subclass that never defined its policy
hooks, so no account exists whose overdraft rule is undefined. **Each subclass
really debits differently — and correctly**: a checking account overdraws down to
a limit and charges a *one-time* overdraft fee the first time it dips negative (an
already-overdrawn account isn't re-charged), a savings account never overdraws,
earns interest, and *caps the number of withdrawals per cycle* (the (N+1)th is
refused, Regulation-D style), and a business account charges a *flat
per-transaction fee on every debit* — three rules reached through one `withdraw()`
template that consults two overridable hooks (`minimumBalanceCents` and
`feeFor()`). And **money is integer cents with the balance derived from the
ledger** — the balance is the signed sum of every transaction, never a stored
field that could drift from the statement — while the `Bank` aggregate makes
every transfer *atomic*: it attempts the debit first and credits the destination
only if that succeeds, so a transfer a savings account can't fund (or has capped)
leaves both sides untouched and money is never created or lost in flight. One
DOM- and network-free engine backs the CLI (accounts, statements, and an
open/deposit/withdraw/transfer/interest/close REPL), the browser (a teller panel
with a live accounts table and per-account statement), and `tests.js` — **70
checks**, the one-time overdraft fee, the withdrawal cap, and the half-moved-money
trap among them. The fifth Classes entry, **Patient / Doctor Scheduler**, landed
on 2026-10-29 — the task reads "a patient class and a doctor class; a doctor
handles several patients; a scheduling program where a doctor can only handle
**16 patients in an 8-hour work day**." That cap is the whole design hiding in
plain sight: an 8-hour day at 30 minutes a visit is **exactly 16 slots**, so the
engine is built around a discrete, exact slot grid rather than a floating clock.
**`Person` is abstract and the role is the subclass**: `new Person()` throws,
`Patient` and `Doctor` are the only concrete kinds, and each answers `role` its
own way (a subclass that forgets still can't be used). **Time is integer minutes
on a half-hour grid**: `"09:30"` *is* slot 1, while `"09:15"` (off the grid) and
`"17:00"` (past the last slot, clinic closed) are *refused* rather than silently
rounded — so "no two appointments overlap" collapses to a trivially correct
integer comparison. And **the invariants are the objects' job, with every
booking atomic**: a `Doctor` refuses a second patient in a held slot and refuses
more than its daily cap (default 16; a shorter clinic can set a lower one, and a
5th booking is refused even with slots still open), the `Scheduler` adds the rule
a lone doctor can't see — *a patient can't be in two places at the same instant* —
and a rejected booking or a bad reschedule leaves both sides untouched, because
every check passes before anything is written and a move validates its target
before releasing the old slot. A patient's appointments are *derived* by scanning
the doctors' day books, so the two views can never disagree. One DOM- and
network-free engine backs the CLI (a printed day grid plus a
book/booknext/cancel/move/who REPL), the browser (a live day grid you click to
book a free cell or cancel a filled one, cap shown per doctor), and `tests.js` —
**77 checks**, the off-grid-time refusal, the daily cap with slots to spare, the
one-patient-two-places trap, and the atomic reschedule among them. The sixth
Classes entry, **Recipe Creator and Manager**, landed on 2026-10-30 — the task
reads "create a recipe class with ingredients, then a manager that stores them
and categorises them by category or by main ingredient." That one sentence hides
three things a naive version gets wrong. **A quantity is an exact amount with a
unit, not a float**: amounts are exact rationals over `BigInt` and units convert
by exact ratios (`1 cup = 236.5882365 ml`, from `1 gallon = 3.785411784 L`), so
scaling a 4-serving recipe to 6 multiplies every amount by exactly `3/2` — `1½`
cups of flour become exactly `2¼`, and scaling up then back down returns the
original to the last digit, where floats would drift. "To taste" lines carry a
`null` quantity so they're never treated as zero or dropped. **The manager's
categories are a *derived* index, not a second copy**: the recipes are the single
source of truth, and the by-category, by-ingredient and by-main-ingredient
indexes are rebuilt from them and kept in lock-step on every add and remove, so a
lookup can never show a recipe the book no longer holds — a test asserts the live
indexes always equal a full reindex. And **"what can I make?" is unit-aware and
honest**: given a `Pantry`, it compares quantities in a shared unit and refuses to
guess across incompatible dimensions — "6 tomatoes" against a recipe asking for
"800 g" comes back *can't compare* rather than a silent pass or fail, alongside
*missing*, *short* and *have*. One DOM- and network-free engine backs the CLI
(the cookbook grouped by category or main ingredient, plus show/scale/find/make),
the browser (browse and filter, open a recipe and scale it live to any serving
count, watch the pantry's verdicts update as you stock it), and `tests.js` —
**94 checks**, the exact scale round-trip, the index-equals-reindex invariant,
and the honest cross-dimension refusal among them. The seventh Classes entry,
**Image Gallery**, landed on 2026-11-01 — the task reads "create an image
abstract class and then a class that inherits from it for each image type," then
a gallery to hold them. The one sentence hides three things a naive version gets
wrong, all about *where behaviour should live*. **The abstract class owns the
invariant; subclasses declare capabilities, not branches**: `ImageAsset` is
genuinely abstract (constructing one throws) and holds identity, dimensions,
tags and the transform pipeline, while `JpegImage` / `PngImage` / `GifImage` /
`SvgImage` supply only what differs — a `{ alpha, animation, lossy, vector }`
capability profile and a byte estimate. Nothing in the gallery switches on a
format string or `instanceof`, so adding WebP is one new class and zero edits
elsewhere; a visible payoff is that an SVG's estimated size doesn't grow when
scaled up while a PNG's does, from the same `estimatedBytes()` call. **Transforms
compose exactly and lazily**: crop/resize/scale/rotate/flip fold through an
immutable pipeline as exact rationals over `BigInt`, so scaling a 4000×3000 photo
by `3/2` then `2/3` returns 4000×3000 to the pixel, four 90° turns are the
identity, and an oversized crop is refused against the *post-scale* dimensions —
no pixels touched until a count is actually needed. And **conversion is honest
about loss**: `convertTo` compares the two capability profiles and reports
exactly what the target can't keep — *alpha flattened*, *animation reduced to the
first frame*, *vector rasterized*, *re-encoded lossy* — with an empty loss list
iff nothing is lost, never a silent drop. The `Gallery` keeps the images as the
single source of truth and rebuilds its by-tag / by-format indexes in lock-step.
One DOM- and network-free engine backs the CLI (list/show/convert/transform/album
commands over stdin), the browser (a filterable, sortable grid you click to open
an image, transform it and watch the dimensions and estimated size change
exactly, and convert it to see the capability losses), and `tests.js` — **67
checks**, the abstract-base refusal, the scale round-trip, the four-rotation
identity, the four conversion-loss cases, and the index-equals-reindex invariant
among them. The eighth Classes entry, **Shape Area &amp; Perimeter Classes**,
landed on 2026-11-02 — the task reads "create an abstract class Shape and then
inherit from it other shapes like diamond, rectangle, circle, triangle etc., and
define the respective methods to compute area and perimeter." The naive version is
one `area(type, ...dims)` with a `switch` inside, and it gets three things wrong.
**The abstract class owns the invariant; subclasses supply only what differs**:
`Shape` is genuinely abstract (constructing one throws) and holds the name, the
once-validated positive dimensions and the promise of `area()`/`perimeter()`,
while `Circle`, `Rectangle`/`Square`, `RightTriangle`/`EquilateralTriangle`/
`Triangle`, `Rhombus`, `RegularPolygon` and `Ellipse` each supply only their two
formulas. Nothing ever switches on a type string or uses `instanceof` to pick an
answer — the collection sorts and totals by calling `area()` — so adding a
trapezoid is one new class and zero edits, and `scaled()` is defined once on the
base from each subclass's declared dimension order. **A measurement is an exact
value, not a float**: areas and perimeters flow through a `Quantity` type — a
rational part plus rational multiples of π and of square-root surds, all over
`BigInt` — so a circle of radius 7 has area exactly `49π`, a 3-4-5 triangle has
perimeter exactly `12`, an equilateral triangle of side 2 has area `√3`, a
13-14-15 triangle has Heron area exactly `84` (the `√112896` reduces to `336`,
then `/4`), and a rectangle `8 × 5/2` has area `20`; floats appear only at
`.toNumber()`. And **the design is honest about what can't be exact**: a regular
pentagon's area and an ellipse's perimeter have no closed form here, so those
quantities are flagged inexact and carry a numeric approximation only — the
pentagon reports an exact perimeter but an `≈` area, the ellipse an exact `15π`
area but an `≈` perimeter, and a collection's total is exact only if every member
is and says so. One engine backs the CLI (compute a shape, or build a collection
with running totals and an exact/approximate split), the browser (pick a shape,
type fractions, see the exact form beside a proportioned sketch), and `tests.js` —
**108 checks**, the abstract-base refusal, surd reduction (`√50 = 5√2`), Heron's
exact `84`, the area-scales-by-the-square law for every shape, the inexact flags,
and the triangle-inequality refusal among them. The ninth Classes entry,
**Flower Shop — Ordering To Go**, landed on 2026-11-03 — the task reads "create a
flower shop application which deals in flower objects and use those flower objects
in a bouquet object," tracking stock as orders go out. The naive version is a cart
that branches on `item.type`, sums `price` floats and decrements a stock dict as
it goes, and it gets three things wrong — each about *where behaviour and
invariants belong*. **A flower and a bouquet are the same kind of thing
(Composite)**: `Saleable` is abstract (constructing one throws) and promises only
`price()` and `stems()`; `Flower` is the leaf (one priced stem) and `Bouquet` the
composite (a list of saleables, an arrangement fee, an optional discount).
Nothing switches on which kind a line is — the cart totals by calling `price()`,
the shop checks stock by calling `stems()` — and because a bouquet's items are
themselves `Saleable`, a bouquet can *contain another bouquet* (the "Anniversary
Grand" wraps the whole "Dozen Red Roses" plus more flowers, and its price and
29-stem demand fall out of the same recursion), so a gift basket tomorrow is one
new subclass and zero edits. **Money is an exact value, not a float**: a `Money`
value object stores integer cents, so `$2.50 + 3×$0.10` is exactly `$2.80` and a
dozen roses — `12×$2.50 + 6×$0.60 + $4.00` fee, then 10% off — is exactly `$33.84`
with a `$3.76` saving; the one unavoidable rounding (a percentage) is done half-up
to the cent explicitly, and `Money` is frozen so a price can't be mutated. And
**an order is an atomic transaction**: `Shop` owns the invariant that stock is
never negative and the register and shelves always agree, so `checkout` totals the
entire stem demand and checks every flower up front — if one stem is short it
throws `OutOfStockError` (carrying the shortfalls) and *nothing* mutates, no
decrement and no charge; only a fully-fulfillable order changes anything, and
`lowStock()` flags what's fallen to its reorder level. One engine backs the CLI
(a menu, a cart, and atomic checkout over stdin), the browser (click flowers and
bouquets onto an order, watch the total, check out to a receipt or an in-full
refusal with the shelves untouched), and `tests.js` — **53 checks**, exact money
and half-up rounding, two-level composite pricing and stem recursion, a mixed
cart that never branches, and the atomicity test that a refused order leaves
stock and register byte-for-byte unchanged among them. The tenth and final
Classes entry, **Family Tree Creator**, landed on 2026-11-04 — the task reads
"create a class called Person with a name, birth and (if any) death year, then
set up relationships and query the tree to find who is X's grandfather, who are
Y's cousins." The naive version hangs a `parent` string and a `children` list on
each person, hand-writes a method per relationship, and gets "second cousin once
removed" wrong; it gets three things wrong, each about *where facts should
live*. **Relationships are derived, not stored**: a `Person` is a frozen value
object that holds *no* relatives — the only stored fact is an atomic parent→child
edge owned by the `FamilyTree`, and siblings, grandparents, aunts and cousins are
all *computed* by walking those edges, so adding one relative updates every query
with no stale lists (a test adds a child and the far branch's "first cousin once
removed" answers correctly with zero bookkeeping). **The tree enforces its own
invariants**: every edge goes through the one `connect()` chokepoint, which
updates both directions at once and refuses a self-parent, a third parent, a
duplicate, a stranger, or a link that would make someone their own ancestor
(`CycleError`) — a malformed family is simply unconstructable. And **one kinship
algorithm names every blood relationship** rather than a special case per name:
find the lowest common ancestor of two people, measure how many generations each
sits below it, and the distance pair `(dA, dB)` *is* the relationship — `(1,1)`
siblings, `(2,2)` first cousins, `(2,3)` first cousin once removed, `(1,2)`
aunt/uncle, `(0,k)` a direct ancestor — with cousin degree `min−1`, "removed"
`|dA−dB|`, and sex choosing only the word. One engine backs the CLI (`who`,
`rel`, `ancestors`, an indented tree), the browser (pick any two people, see the
label with the LCA and `(dA, dB)` it used; click a name for all their relatives),
and `tests.js` — **70 checks**, the invariant refusals, a newly added relative
appearing in derived queries with no sync, and the whole kinship table from
great-grandparent to second cousin to marriage-only "no blood relation" among
them. **That completes the Classes category — all 10 projects built.** Per the
"one level at a time" rule, the routine unlocked the next karan/Projects
category, **Threading**, and now works down it one project per day. The first
Threading entry, **Download Progress Bar**, landed on 2026-11-05 — the task reads
"download a file from a server and show a progress bar as the download goes." The
bar itself is trivial; the task sits in *Threading* because a real download runs
**several transfers at once** (split the file into ranges, fetch them in
parallel) and all of them want to move the *same* bar. The naive design keeps one
shared counter and lets each worker do `shared.done += chunk.length` — but `+=`
is a **read-modify-write**, so when two workers' chunks land at the same moment
both read the old value and one write is lost; the download finishes on disk but
**the bar never reaches 100%**, and wrapping the `+=` in a lock just serialises
every worker and still breaks on a duplicated or dropped update. The fix changes
*what* a worker reports rather than guarding the write: **each worker reports its
own cumulative bytes so far — an absolute, monotonic position, never a delta —
and one `ProgressAggregator` owns the sum**. Absolute updates are **idempotent
and order-independent**, so a duplicated update is a no-op, a dropped update is
undone by the next one (self-healing), a reordered stale update is ignored by a
monotonic guard, and a worker can't overflow the whole — the same principle that
makes idempotent writes the backbone of reliable distributed systems. On top of
that an **EWMA-smoothed rate** (one half-life knob, no history buffer, correct for
irregular I/O spacing) keeps the ETA from flickering, and an **unknown total**
(a chunked response with no `Content-Length`) is an explicit `null` that renders
an indeterminate bar rather than a divide-by-zero or a fake 100%. One engine
backs the CLI (real N-way concurrent HTTP range-downloads with a live terminal
bar), the browser (a **Chaos mode** that randomly drops, duplicates and reorders
every update and watches the bar still land on exactly 100%), and `tests.js` —
**21 checks** that replay, drop, duplicate and scramble updates and assert the
aggregate stays exact. The second and final Threading entry, **Bulk Thumbnail
Creator**, landed on 2026-11-06 — the task reads "generate thumbnails from a
batch of images; use the threading and multiprocessing libraries to compare
performance." Making one thumbnail is trivial; making *thousands* is the
Threading problem, and the job being embarrassingly parallel is exactly the
trap. The textbook "parallel" answer, `await Promise.all(files.map(makeThumbnail))`,
doesn't process the batch — it **starts every file at once**, so a large batch
holds thousands of decode buffers and file handles live together, throughput
**collapses** under the thrash, the process dies on `EMFILE`/out-of-memory, and
`Promise.all`'s **fail-fast** means the first corrupt image rejects the whole
batch and discards every thumbnail that already succeeded. The fix is the
thread-pool pattern: a **fixed crew of workers pulls jobs from a shared queue**,
so in-flight work is **capped at the worker count regardless of batch size**,
load **self-balances** (a worker that draws a slow job just pulls its next one
later, unlike a static partition that stalls on its slowest chunk), and each job
is wrapped in its own try/catch so a **bad file is isolated** as a settled
`rejected` record while the batch rolls on. The only shared mutable state is a
single cursor (`const i = cursor++`) — which JS's one event loop increments
atomically for free, which is *why* pulling from a tiny counter beats locking a
big shared result set. The honest payoff is the one karan's task points at:
resizing is **CPU-bound**, so in-process concurrency (JS's single thread, or
Python's GIL) **overlaps the file I/O but can't run two resizes at once** — the
Node benchmark shows throughput rising a little then flattening — and **true CPU
parallelism needs real parallelism** (`worker_threads`, or `multiprocessing`'s
separate processes), a backend you can swap *under the same pool* precisely
because the queue/worker shape doesn't care what a worker is. The per-job work
is real: a dependency-free **area-averaging box resampler** with contain/cover/
stretch fit modes. One engine backs the CLI (thumbnails real **PPM** files and
benchmarks throughput across pool sizes), the browser (real **canvas** resizes
with live worker lanes, a bad-file injector, and a one-click comparison against
unbounded `Promise.all` fan-out), and `tests.js` — **17 checks** on the
concurrency cap, pull-balancing, failure isolation, ordering and the resampler
math. **That completes the Threading category — both projects built.** Per the
"one level at a time" rule, the routine unlocked the next karan/Projects
category, **Web**, and begins working down it (Page Scraper, Online White Board,
Fetch Current Weather, …) one project per day.

The first Web entry, **Page Scraper**, landed on 2026-11-08 — the task reads
"connect to a site and pull out all links, or images, and save them to a list."
The trap is that this sounds like a one-liner (find every `href`, done) when the
real work is **resolving** each reference into a usable URL. The `href` you pull
out of a tag is almost never fetchable as-is: it's `../about`, `/logo.png`,
`//cdn.example/app.js`, `?page=2`, or `#top`, and the `base + href` string-join
everyone writes first mangles all of those — `/` becomes `.../catalog//`,
`../about` becomes `.../catalog/../about`, a protocol-relative CDN URL and an
already-absolute external link both come out garbage. So the engine implements
the actual **RFC 3986 §5** reference-resolution algorithm — parse into the five
components (keeping *absent* distinct from *empty*), `remove_dot_segments` to
interpret `.`/`..`, merge, recompose — and its test suite is anchored on the
**RFC's own §5.4 "normal" and "abnormal" vector tables**, the exact cases every
URL library is validated against (the naive join fails about a third of them).
The other half is finding the references in tag soup without a DOM: a tolerant
scanner that reads URL-bearing attributes across `a`/`img`/`link`/`script`/
`source`/… while **skipping `<script>`/`<style>`/comment bodies**, decodes
`&amp;` so query strings survive, honours a document's own `<base href>`, and
parses `srcset` by the WHATWG rules (not a naive comma-split). Results come back
de-duplicated, classified internal vs external, and tagged with their source
element. One engine (`scraper-core.js`) backs all three faces: the CLI (fetches
over `http`/`https` following redirects, then **saves** `links.txt`/`images.txt`/
`assets.txt`), the browser demo (paste markup, see every reference resolved,
with a one-click side-by-side against the naïve join so you can watch it break),
and `tests.js` — **25 checks** led by the RFC vectors.

The second Web entry, the **Online White Board**, landed on 2026-11-09 — the
task asks for an app to "draw pictures, write notes and use various colors,"
with the optional stretch to "invite friends to collaborate on a white board
online." A whiteboard looks like a weekend `<canvas>` project right up until
every hard thing shows up at once, and the build is organized around the three
that matter. **First: a whiteboard is a *document*, not a bitmap.** The naive
save — `canvas.toDataURL()` — stores pixels and so throws away everything that
makes a whiteboard one: no undo, no erasing a single shape without scarring the
rest, no scalable export. So the board is a *list of vector elements* and pixels
are only ever a rendering of it — which makes undo/redo, a geometry-based eraser
(point-to-segment hit-testing), `.wbd` save/load, and **PNG *and* real SVG**
export all fall out for free. **Second: freehand strokes need smoothing**, drawn
as quadratic Béziers through the midpoint of each pair of samples rather than
`lineTo` between raw points (which shows every corner) — and the canvas drawing
and the SVG export run the *same* algorithm, so what you export is curve-for-curve
what you drew. **Third — the collaboration — is a convergence problem.** Naively
broadcasting "draw this now" does not guarantee two screens end up alike: messages
reorder, duplicate, and race. So every editor is a *replica* with a Lamport clock,
every edit is an immutable operation in an append-only log, and the visible board
is a pure function of the *set* of operations ordered by `(lamport, siteId)`.
That makes the board converge: any replicas that have seen the same edits compute
a byte-identical document, whatever order those edits arrived in — which `tests.js`
proves by delivering a set of edits to two replicas in shuffled, duplicated order
and asserting the results are identical. The transport is deliberately swappable;
the browser app wires the op-log to a `BroadcastChannel`, so **opening the room
link in a second tab is real, live, multi-user collaboration with no server** —
point the same engine at a WebSocket and it works across the internet unchanged.
One engine (`whiteboard-core.js`, no DOM/canvas/network) backs the browser app,
a headless CLI that builds and **saves** a board and exports SVG without a
browser, and `tests.js` — **45 checks** led by the convergence property.

The third Web entry, **Get Atomic Time from an Internet Clock**, landed on
2026-11-10 — the task asks for an app that "provides the exact time from an atomic
clock on the internet," which is the **Network Time Protocol** (NTP / SNTP, RFC
5905). It sounds like a one-liner (open a socket, read the number, set the clock),
and the trap is that *the number is already stale by the time you read it*: the
server's timestamp spent a network trip reaching you, so you're now that far
behind — and you don't know how far. NTP's answer is to record **four**
timestamps around one request/reply — `T1` client-send, `T2` server-receive,
`T3` server-send, `T4` client-receive — and from them compute the clock offset
`θ = ((T2−T1) + (T3−T4)) / 2` and round-trip delay `δ = (T4−T1) − (T3−T2)`. The
algebra cancels the travel time *if the two legs are symmetric*, so your own
(wrong) clock drops out and the corrected time is `T4 + θ`; the browser demo
makes this visible with sliders, hitting **exact** on a symmetric path while the
naive "just trust the server's `T3`" answer stays wrong by the reply's trip home,
and showing the residual error reappear — exactly half the asymmetry — when you
pull the legs apart. The second hard part is NTP's own clock format: a 64-bit
timestamp of **seconds since 1900** plus a **1/2³²-second fraction**, with the
32-bit seconds field first rolling over on **2036-02-07** — so the engine does
era-aware conversion, checked against a post-2036 value. One engine
(`ntp-core.js`, no sockets) backs the browser demo, a real Node **UDP/123**
client (`dgram`, zero dependencies, with an offline `--demo`), and `tests.js` —
**17 checks** led by the RFC §8 offset/delay worked example, the epoch math, the
2036 rollover, and a full packet round-trip.

The fourth Web entry, **Fetch Current Weather**, landed on 2026-11-11 — the task
reads "get the current weather for a specified location." It sounds like one API
call; it is at least two, and the number it returns is not the number a person
wants. First, there is no "weather for a place name" endpoint — weather is indexed
by coordinates, so the name is *geocoded* to a lat/lon, and because names are
ambiguous (there are dozens of Springfields) geocoding returns a **list of
candidates** to pick from, not an answer. Then comes the real work: a thermometer
reads **air temperature**, which is almost never what the air *feels* like — wind
strips warmth off your skin (**wind chill**) and humidity stops sweat evaporating
(**heat index**), i.e. exactly the cold-snap and heat-wave conditions people check
the weather *for*. So the engine computes the apparent temperature with the real
formulas (Environment Canada wind chill, the NWS Rothfusz heat-index regression) —
and the correctness trap is not the algebra but the **domain**: wind chill is only
defined for ≤ 10 °C and wind > 4.8 km/h, heat index only for ≥ 27 °C, so each
returns `null` outside its range and a dispatcher picks wind chill, heat index, or
*neither* (apparent = air temp). Apply the wrong one — heat index on a cold
morning, wind chill on a warm breeze — and you get confident nonsense; the browser
demo's slider lab makes those switch-off boundaries visible. The condition itself
arrives as a bare integer (**WMO code table 4677**), decoded to words and a glyph
with graceful handling of codes it has never seen, and coordinate rounding doubles
as the forecast cache key. Built on [Open-Meteo](https://open-meteo.com) (free, no
API key); one DOM/network-free engine (`weather-core.js`) backs a zero-dependency
Node CLI (`weather-node.js`, with an offline `--demo`), a live-search browser demo
with graceful offline fallback, and `tests.js` — **61 checks** anchored on the
published wind-chill/heat-index reference values and a full geocode→forecast
round-trip.

The fifth Web entry, **Scheduled Auto Login and Action**, landed on 2026-11-12 —
the task asks for "a program that will automatically log in to a site on a
specified schedule and perform an action." The naïve version is ten lines
(`setInterval`, send credentials, do the thing) and is wrong in three specific,
testable ways, so the build is organised around those three — and, deliberately,
around a **mock** site, because the hard parts need no real third party. **First:
"every day at 09:00" is not "now + 24h."** Adding a flat period drifts and breaks
outright across a clock change (the spring-forward day is 23 hours long, so `+24h`
fires at the wrong time), so the engine recomputes the *next wall-clock occurrence*
every time — strictly after the moment you pass, which is the off-by-one that
double-fires schedulers — with the honest DST caveat that a fixed offset has no
transitions and a real zone needs the IANA database, though the *shape* of the fix
is identical. **Second: the site will say "no."** A login or action fails, a
session silently expires — and a tight retry loop is how you get blocked and how a
fleet of clients synchronises into a spike. So there's a **session state machine**
(whether you're logged in is a function of the current time, not a startup flag;
a mid-action expiry is normal lifecycle, re-auth not backoff) plus **exponential
backoff with jitter** (capped, de-synchronised), distinguishing a transient failure
(back off, up to a give-up limit) from a hard credential **rejection** (never
retry). **Third: the config you log contains the password** — so `redactSecrets`
masks any field whose *name* looks secret, making "log the whole config" safe by
default. A missed-run policy (`skip`/`one`/`all`) makes "what about the fires we
missed while down?" an explicit choice. The whole engine runs on an injected
virtual clock and seeded RNG, so one `scheduler-core.js` backs the browser demo
(a schedule simulator with a live event log, a backoff visualiser, a redaction
panel), a zero-dependency Node CLI (a real `--live` loop, an offline `--demo`,
`--next`, `--config`), and `tests.js` — **68 checks** led by exact next-fire times,
the backoff sequence, and three full scripted simulations asserted event-by-event.
The responsible framing is explicit throughout: for a real service, drive its
official API within its terms of service, and keep credentials in the environment,
never in code.

The sixth Web entry, the **E-Card Generator**, landed on 2026-11-13 — the task
asks for "a site that allows people to generate a digital postcard with a message
and image." The twist that makes it more than a form is that an e-card only
matters if you can *send* it, and the chosen design sends the whole card **in a
link** — no server, no upload, nothing stored — which drags in a famous trap.
**Trap 1: you cannot `btoa` an emoji.** The browser's base64 helper only accepts
Latin-1, so `btoa('🎂')` (and even `btoa('é')`) throws outright — fatal for a
greeting card. The fix is to go through UTF-8 first (each character to its 1–4
bytes) and then **base64url** (the `-`/`_` alphabet, no padding) so the token
drops straight into a URL with nothing to escape; `ecard-core.js` implements both
codecs by hand so the round-trip is deterministic and unit-testable. The token is
**versioned** and `decodeCard` *throws* on anything malformed (a corrupt link
falls back to the default card rather than crashing), and the card rides in the
URL **fragment**, which browsers never send to a server, so the message stays on
the two machines that matter. **Trap 2: text has to fit a fixed rectangle** —
`wrapText` does greedy word wrap, hard-breaks a word too long to ever fit, and
truncates with an ellipsis instead of spilling over; the core wraps by character
count (pure, testable) and the canvas renderer refines it by *measuring* each
line against the real proportional font. **Trap 3: the message is user input** —
`escapeHtml` is in the core and tested, and field lengths are capped by *code
point* so truncation never splits an emoji. One dependency-free core backs the
browser UI (live canvas preview, occasion presets, colour/font pickers, download
PNG, copy share link) and **62 Node checks** led by codec round-trips (emoji,
accents, CJK), bad-token rejection, and the three wrapping behaviours.

The seventh Web entry, a **Content Management System** (*"make a CMS like
WordPress, Blogger etc. and make it easy to install and set up"*), landed on
2026-11-14 — **Flatpress**, a tiny flat-file CMS that runs entirely in the
browser: write posts and pages in Markdown, tag them, keep them as drafts or
publish them, and it renders a complete static website you can preview live.
"Easy to install" is taken literally — open `index.html` and it works; content
lives in `localStorage` with JSON export/import. A CMS is a machine that turns
text written by one person into HTML served to everyone else, so the engine is
built around that danger and three traps cluster on it. **Trap 1: render
Markdown without opening an XSS hole.** The naïve renderer regex-replaces the
raw string and hands it to `innerHTML`, so an author's literal
`<script>alert(document.cookie)</script>` runs in every reader's browser. The
fix is an ordering discipline — pull code spans out first (so `` `*not italic*` ``
stays literal), **escape the entire string**, then re-introduce *only* the tags
we generate ourselves from already-escaped text; the author can never inject a
tag we didn't choose to emit. **Trap 2: a link's scheme is an attack surface** —
`[x](javascript:alert(1))` puts the payload in an attribute we *do* emit and
escaping doesn't touch it, so `sanitizeUrl` is a scheme allowlist that collapses
`javascript:`/`data:`/`vbscript:` (and the tab-obfuscated `java\tscript:` bypass)
to `#`. **Trap 3: slugs must be unique *and* stable** — duplicate titles get
`-2`/`-3` suffixes, but renaming a published post's title deliberately does *not*
change its slug, so existing links never silently break; `slugify` folds accents
to ASCII and falls back to `untitled`. One dependency-free core
(`cms-core.js`) backs both the three-tab admin UI (live preview, publish
workflow, site preview in a sandboxed iframe) and **104 Node checks** — led by
an end-to-end test that renders a deliberately malicious post and asserts no
`<script>` tag and no `javascript:` href survive to the output. **That makes
seven of the nine Web projects** — two remain (Web Board, CAPTCHA Maker).

The eighth Web entry, a **Web Board (Forum)** (*"a simple message board
system"*), landed on 2026-11-15 — a flat-file forum that runs entirely in the
browser: start threads, reply to any post, nest replies arbitrarily deep, pin a
thread, and soft-delete posts, with content in `localStorage` and JSON export. A
forum looks like a two-line CRUD app and is not; the project is built around
three things it actually gets wrong. **Trap 1: the reply tree is stored flat and
breaks three ways.** Posts are a flat list keyed by `parentId`, and the naïve
"recurse from the root" builder drops whole subtrees when a parent is deleted
(orphans), loops forever on an edit-induced cycle (`A → B → A`), and renders
siblings in arbitrary order. `buildTree` resolves each post's *effective* parent
by walking the chain with a `seen` set — re-parenting true orphans and
cycle-trapped posts to the thread root instead of losing them — carries a second
`visited` guard in the final DFS, and sorts siblings by `(createdAt, id)`; the
tests assert the node count is preserved across deleted parents, dangling
parents, cross-thread parents, and an injected cycle. **Trap 2: "latest" is the
wrong sort.** The index orders by *last live activity*, not creation time, and a
**deleted** reply must not float its thread — so `lastActivity` counts only
non-deleted posts (falling back to the thread's own time when all are gone), with
sticky threads pinned above everything. **Trap 3: every post is hostile text** —
`renderBody` escapes the whole raw string first, *then* autolinks bare URLs in
the escaped text, emitting only `http`/`https` anchors it builds itself (so
`javascript:`/`data:` are never linked) and leaving trailing punctuation like
`).` outside the link. One dependency-free core (`forum-core.js`) backs both the
browser UI and **72 Node checks**, and a Playwright smoke test confirms a reply
containing `<script>window.__pwned=1</script>` renders as inert text with zero
`<script>` nodes in the DOM. **That leaves just one Web project** — CAPTCHA Maker
— before Source 2's Web category is complete.

The ninth and final Web entry, a **CAPTCHA Maker** (*"takes a bunch of text and
creates an image used for verification purposes"*), landed on 2026-11-16 — a
self-contained, image-based CAPTCHA that generates a random code, draws it onto a
`<canvas>` with tilt, colour, speckle and distractor lines, and verifies the
answer, all in the browser with no server. It looks like "draw wobbly letters and
compare strings" and is not; the project is built around three things it actually
gets wrong. **Trap 1: readable-for-humans and hard-for-bots fight each other.**
The usual own goal is the alphabet — ship both `O`/`0` or `1`/`I`/`l` and you
force yourself to "accept `O` for `0`" at verify time, which hands bots a free
pass too; the fix is upstream, a 31-symbol alphabet
(`ABCDEFGHJKMNPQRSTUVWXYZ23456789`) with every confusable glyph removed, so
normalization need only fold case and strip whitespace. **Trap 2: the answer must
never reach the client, and a solved code must die.** A `CaptchaStore` stands in
for the server — `issue()` returns an opaque token and the text to *render*, but
the verifiable secret stays server-side keyed by that token; verification is
single-use (a correct guess deletes the challenge so it can't be replayed),
TTL-bounded (expired tokens are burned, boundary tested to the millisecond), and
uses a constant-time compare that leaks neither length nor prefix. **Trap 3: a
short code with unlimited guesses is no CAPTCHA.** Every challenge carries an
attempt budget; the moment it's spent the token is burned — thereafter even the
correct answer is refused, forcing a fresh challenge. One dependency-free core
(`captcha-core.js`) backs both the browser UI and **67 Node checks**, and a
Playwright smoke test confirms the answer appears nowhere in the DOM. **That
completes the Web category — all 9 projects built.** Per the routine's rules it
has unlocked the next karan/Projects category, **Files** (Quiz Maker, Sort
Excel/CSV Utility, Zip File Maker, PDF Generator, Mp3 Tagger, Code Snippet
Manager), and works down it one project per day from here.

The **Files** category opened on 2026-11-17 with a **Quiz Maker** (*"takes
various questions from a file, picked randomly, and puts together a quiz for
students"*) — it reads a plain-text question bank, assembles a randomized quiz,
and grades the submission against an answer key, all in the browser with no
server. Being a Files project, the whole thing is built around the file, and
three things about that are genuinely hard. **Trap 1: the file is the interface,
so the parser must be forgiving *and* strict.** Teacher-authored files are messy
— trailing spaces, Windows line endings, blank lines, comments — and none of that
changes meaning, so the parser tolerates all of it; but the things that *do*
change meaning (an option before any question, a question with no correct answer,
a duplicate option) are rejected loudly, each with its line number, and
`parseBank` returns every problem at once instead of throwing on the first.
**Trap 2: "a different quiz each time" fights "grade it with an answer key".** The
textbook bug is to shuffle the options the student sees but keep the key as
"the answer is option #1" — which is wrong the moment you shuffle. So the key is
produced *by* the assembler, bound to that exact assembly: it shuffles, assigns
the A/B/C letters *after* the shuffle, and only then records which letter is
correct; a test re-runs the assembly across 25 seeds and asserts the key always
points at where the known-correct option landed. And "different each time" is made
reproducible with a seeded PRNG (mulberry32) — same seed, byte-identical quiz and
key — so a teacher can reprint a quiz and the tests have something to pin.
**Trap 3: the student quiz must not carry the answers** — `assembleQuiz` returns
the quiz and the key as two separate objects, and a test serializes the quiz to
JSON and asserts the word `correct` appears nowhere in it. One dependency-free
core (`quiz-core.js`) backs the browser UI and **91 Node checks**.

The Files category's second build, on 2026-11-18, is a **Sort Excel/CSV File
Utility** (*"takes a CSV file and sorts its rows by a column the user chooses,
ascending or descending, and writes the sorted file back"*) — load a CSV, pick
one or more sort keys, and download the sorted result, all in the browser with no
server. Being a Files project it lives or dies by handling the file correctly,
and four things about that are genuinely hard. **Trap 1: you cannot sort a CSV
until you can actually read one.** "Split each line on commas" is the classic
bug — real CSV lets a quoted field hold the delimiter, an escaped `""` quote, and
even newlines, so one record can span several lines of text; `"Smith, John"` is
one field, and a naive split shifts every row below it by a column. So the parser
is a character-level state machine that tracks whether it's inside quotes, and
also absorbs CRLF/lone-CR endings, a leading Excel BOM, and trailing newlines that
must not invent a phantom row. **Trap 2: "sort by a column" is meaningless until
you decide what the column *is*** — sort numbers as text and `10` lands before
`9`; so each column's type is inferred from its values (all-numeric → number,
all-date → date, else text), numbers compare as numbers, dates chronologically,
and text with a natural, case-insensitive collation so `item2` precedes `item10`;
blanks always sink to the bottom. **Trap 3: multi-column sort only works if the
sort is stable** — sort by city, then name, and equal-city rows must keep the
order the previous key left them in, so `sortRows` decorates each row with its
original index and uses that as the final tie-breaker rather than trusting the
engine. **Trap 4: writing it back must be the exact inverse of reading it** — the
serializer quotes a field only when it must and doubles interior quotes, and a
test runs parse → serialize → parse over deliberately messy data and asserts the
rows come back byte-identical. One dependency-free core (`csv-core.js`) backs the
browser UI and **51 Node checks**.

The Files category's third build, on 2026-11-19, is a **Create Zip File Maker**
(*"create a zip file maker — let the user put files in, then zip everything up
into a zip file"*) — drop files into the page, name the archive, and download a
real `.zip`, built entirely in the browser with **no zip library**: it implements
the format from the bytes up. A zip is the most format-heavy file there is — a
small binary database of other files — and three parts are genuinely hard.
**Trap 1: a wrong CRC-32 makes every entry "corrupt."** Each file stores a
CRC-32 of its uncompressed bytes (twice: local header and central directory), and
unzip tools reject the entry if a single bit disagrees; the checksum is the
standard reflected IEEE implementation, pinned in tests to published vectors
(`crc32("123456789") === 0xCBF43926`). **Trap 2: "zip it up" means actually
implementing DEFLATE** — a tool that only stores files is a packager, not a
compressor, so `deflateRaw` does real LZ77 back-reference matching over a 32 KiB
window (found with a zlib-style hash chain, so it isn't quadratic) and encodes
the result with DEFLATE's fixed Huffman codes; the fiddly part is that bits pack
into bytes LSB-first while Huffman codes are defined MSB-first, so every code is
bit-reversed before it's written. The tests refuse to let the compressor grade
itself: they inflate its output with **Node's built-in `zlib`** — a separate
implementation — and assert the bytes come back identical, across empty input,
runs, repeating patterns, 5,000 lines of text, and arbitrary binary. **Trap 3:
the container is a graph of byte offsets that must all agree** — central-directory
records point back at local headers by absolute offset, and the
end-of-central-directory record points at the central directory, all little-endian
integers computed by hand as the file streams out; `buildZip` tracks every offset,
and `readZip` parses the result straight back (EOCD → central dir → local headers)
to confirm names, content, CRCs, directory entries, UTF-8 filenames, and that
compressible entries actually shrank. Each entry also picks its own method —
DEFLATE kept only when it comes out smaller, otherwise stored — so a tiny file is
never grown by a compression header. As a real-world check, the archives it builds
pass `unzip -t` and extract byte-for-byte. One dependency-free core
(`zip-core.js`) backs the drag-and-drop browser UI and **28 Node checks**.

The Files category's fourth build, on 2026-11-20, is a **PDF Generator**
(*"an application which can read in a text file, html file or some other file and
generates a PDF file out of it"*) — drop in a `.txt` or `.html` file (or paste
text), pick a font, page size and alignment, and download a real `.pdf`, built
entirely in the browser with **no PDF library**: it implements PDF 1.7 from the
bytes up. A PDF is one of the most structurally unforgiving files there is,
because a reader walks it by byte offset rather than top to bottom, and three
parts are genuinely hard. **Trap 1: the xref table is a list of byte offsets that
must be exact** — a reader starts at the final `startxref`, reads the
cross-reference table of ten-digit absolute offsets, and jumps straight to each
object; one byte wrong and the document is "damaged," so `buildPdf` records the
offset at the start of every object as it streams out, and an **independent reader**
in the tests (`parsePdf`, which walks `startxref` → xref → objects like a real
one) asserts every offset lands on the `N 0 obj` it claims. **Trap 2: "generate a
PDF" means laying out the text yourself** — PDF has no line breaks or paragraphs,
so the engine word-wraps the input and positions every line, and to wrap correctly
it measures text with the **real Adobe AFM advance widths** of the 14 standard
fonts (nothing embedded); that is what lets right-alignment, centering and full
justification (stretching spaces via the `Tw` operator) land where the reader will
actually paint the glyphs. **Trap 3: strings, streams and encoding all have to
agree** — literal strings must escape `(` `)` `\`, non-ASCII is written in
WinAnsiEncoding as single bytes (never UTF-8, or the offsets drift), and each
content stream's `/Length` must equal the exact byte count between `stream` and
`endstream`. As a real-world check — the tests refuse to let the writer grade
itself — the output is run through poppler's `pdfinfo` and `pdftotext` (a
completely separate PDF implementation), which recover the page count and the text
in order. A small `htmlToText` converter handles the "html file" case with no DOM
or parser dependency. One dependency-free core (`pdf-core.js`) backs a browser UI
with a live in-page preview, and **54 Node checks**.

The Files category's fifth build, on 2026-11-21, is an **MP3 Tagger**
(*"analyze a group of MP3 files and tag them if they are missing the Title,
Artist, Album, Year or other ID3 v1 and v2 fields"*) — drop in a batch of
`.mp3` files, see exactly which standard fields each one is **missing**, fill the
gaps, and write clean tags back, all in the browser with **no tagging library**:
it reads and writes the ID3 formats from the bytes up. Three byte-level traps make
this harder than it looks, and all three live in `id3-core.js`. **Trap 1:
synchsafe integers** — an ID3v2 tag's size is stored 7 bits per byte (top bit
always 0) so it can never contain the MP3 frame-sync word; read it as a normal
32-bit int and you land ~11% past where you should and parse garbage (`0,0,2,1`
means **257**, not 513), so the tests pin the codec to hand-computed spec values
and prove it differs from a naive read. **Trap 2: every ID3v2 version lays its
frames out differently** — v2.2 has 3-character frame IDs (`TT2`) and 3-byte
sizes, v2.3 has 4-character IDs (`TIT2`) and plain 32-bit sizes, and v2.4 keeps
the 4-character IDs but makes the frame sizes **synchsafe too**, so the same tag
is walked three ways; `readV2` detects the version and aliases the old IDs onto
the modern ones, and the tests parse a **hand-built v2.2 tag** (bytes the writer
never emits) to check the reader stands alone, plus the awkward real values —
`"3/12"` → track `3`, `"(17)"` → genre `Rock`, a v2.4 timestamp → a 4-digit year.
**Trap 3: text frames carry their own encoding byte** — `0` ISO-8859-1, `1`
UTF-16+BOM, `2` UTF-16BE, `3` UTF-8; guess wrong and every title turns to
mojibake, so `decodeText` honours the byte and any BOM for all four, and
`encodeText` writes the smallest faithful encoding. The point of the whole thing
is that **the audio is never touched**: `applyTags` slices out the audio between
the existing tags and wraps new ones around it, so re-tagging replaces rather than
stacks — the tests assert the audio comes back byte-identical and still starts on
an MPEG frame-sync (`0xFF 0xFB`). Graded not by self-check but, when installed, by
`id3v2`/`ffprobe` (separate ID3 implementations) reading the written files back.
One dependency-free core behind a multi-file browser UI with per-file
missing-field reports, **61 Node checks**, plus a Playwright end-to-end check
tagging an untagged file in-browser.

The Files category's sixth build, on 2026-11-23, is a **Code Snippet Manager**
(*"a utility for saving functions, classes or other reusable code for later,
organized by snippet type or language, optionally with syntax highlighting"*) — a
local snippet library that saves, tags and searches your code, all in the browser
with **no syntax-highlighting library**: the highlighter is a hand-written lexer.
Three things about it are genuinely hard, and all three live in `snippet-core.js`.
**Trap 1: a syntax highlighter is a lexer, not a bag of regexes** — a `//` inside
a string (`"http://x"`) and a `#` inside a Python string both look like comment
markers, and a `\bfor\b` keyword rule still trips over `formatter`/`information`,
because the right answer depends on *where you already are* in the text; so
`tokenize` is a single character-level scan that tries token kinds in a fixed
priority order (comment → string → number → identifier → operator), recognising a
string as one unit before it ever looks for a comment inside it and reading each
identifier whole before classifying it — the tests pin that `"http://x//y"` yields
no comment, a Python string keeps its `#`, and `var information = formatter` has
exactly one keyword, and that the token stream rejoins to the source byte for byte.
**Trap 2: highlighting must escape HTML exactly once, after tokenizing** — the code
is user text full of `<`, `>` and `&`, so a snippet containing `</span><script>` is
a stored-XSS hole in an innocent-looking viewer; `highlightHtml` tokenizes first
and escapes each token's text once as it wraps it, so the `<script>` becomes inert
visible text — proven by stripping the spans and un-escaping back to the exact
source, and by a Playwright check that types a `<script>` snippet into the page and
confirms it never executes. **Trap 3: search must rank and compose, and the store
must never trust its data** — a snippet *named* `parseDate` outranks one that merely
*calls* it (title hits score far above code hits, terms ANDed), `lang:` and
`tag:`/`#tag` filters narrow and combine, and `deserialize` parses defensively so a
corrupt blob yields an empty store rather than a crash (junk records dropped,
unknown languages coerced, colliding ids de-duped), with the round-trip proven
byte-exact on code full of quotes, backslashes, newlines, unicode and HTML. One
dependency-free core backs a two-pane browser UI with live highlighted preview,
language/tag facet chips and autosave, **112 Node checks**, plus a Playwright
end-to-end check. **That completes the Files category — all 6 projects built.** Per
the routine's rules it has unlocked the next karan/Projects category, **Databases**
(SQL Query Analyzer, Remote SQL Tool, Report Generator, Event Scheduler and
Calendar, Budget Tracker, TV Show Tracker, Travel Planner System), and works down
it one project per day from here.

The **Databases** category opens on 2026-11-24 with a **SQL Query Analyzer**
(*"a utility application which a user can enter a query and have it run against a
local database and look for ways to make it more efficient"*) — a real SQL
database **and** query optimizer that run entirely in the browser with **no SQL
library** (no sql.js, no WASM SQLite, no parser generator): the whole pipeline is
hand-written, `tokenize → parse (recursive descent → AST) → plan + execute →
analyze`. Three things are genuinely hard, all in `sql-core.js`. **Trap 1: SQL is
parsed, not split on keywords** — a keyword can sit inside a string literal
(`note = 'see the WHERE clause'`), `<=` is one operator not two, and `a OR b AND
c` means `a OR (b AND c)` because `AND` binds tighter than `OR`; so there is a
real tokenizer (recognising a string whole before it looks for keywords) and a
recursive-descent parser with precedence encoded in the call chain — the tests
pin that keywords inside a string aren't tokenized as keywords, `'O''Brien'`
round-trips, and `2 + 3 * 4` is `14` not `20`. **Trap 2: "more efficient" must be
measured, not asserted** — the executor is instrumented, counting the rows every
operator reads from storage, so a `WHERE city = 'Berlin'` that full-scans 5,000
rows becomes an index lookup examining only the ~833 matches once you add the
index; the analyzer computes that before/after *from the live data* and ships it
with runnable `CREATE INDEX` DDL, and it knows when an index *won't* help
(`UPPER(city) = …`, `LIKE '%x'`, a range on a hash index) and says why instead of
over-promising. **Trap 3: a join's cost is a product** — a nested loop of n × m
rows collapses to ~n only if the inner side is probed by an index on the join
key, so the planner picks an index join when it can and the analyzer recommends
an index on the exact inner join column when it can't (a 100 × 1,000 join drops
from ~100,000 rows examined to a tenth of that). One dependency-free core behind a
browser UI with a result grid, an annotated execution plan and one-click
**Apply & re-run** suggestions, **69 Node checks**, plus a Playwright end-to-end
check that applies a suggested index in-browser and confirms rows examined fall
from 5,000 to 833. **This starts the Databases category** (next:
Remote SQL Tool, Report Generator, Event Scheduler and Calendar, Budget Tracker,
TV Show Tracker, Travel Planner System), worked one project per day.

Day 168 (2026-11-25) answers the next entry, a **Remote SQL Tool** (*"a utility
that can execute queries on remote servers from your local computer across the
Internet"*). Yesterday's analyzer ran a database *inside* the page; the operative
word today is **remote**, and "remote" means you don't call a function — you
exchange **framed bytes over a socket**. So this is the other half of talking to
a database: the **wire protocol**, PostgreSQL's frontend/backend v3, written
**from the bytes up** with **no `pg`/`libpq`** — even the login crypto (MD5,
SHA-256, HMAC, PBKDF2) is hand-written, so the SCRAM-SHA-256 handshake is real,
not stubbed. Three traps, all pinned by tests. **Trap 1: framing is off-by-four
twice** — a message is `[type][Int32 length][payload]` where the length *counts
its own 4 bytes but not the type byte*, and the very first message
(`StartupMessage`) has *no type byte at all*; add to that TCP delivering bytes in
arbitrary chunks, so the reader buffers and yields only whole messages (a test
feeds it a two-message stream one byte at a time and still recovers both, and
proves payload bytes that happen to equal type codes `D`/`T` don't fake a frame
boundary). **Trap 2: authentication is a protocol, not a string compare** — MD5
salts a double-MD5 so a captured response can't be replayed, and SCRAM-SHA-256
(RFC 5802/7677) is a four-message PBKDF2 challenge where the password is never
sent and the client *must verify the server's signature back* (the MITM guard
people skip) and check the server nonce extends its own; the whole exchange is
pinned byte-for-byte to the RFC 7677 worked example, and the server side is
implemented too so the browser does a genuine round trip. **Trap 3: a row is
bytes, and `NULL` (column length `-1`) is not the empty string (length `0`)** —
you only know a column's type from the `RowDescription`'s type OID that arrived
first, so decoding is OID-driven and keeps `NULL` distinct from `''`. One
dependency-free core (`pg-core.js`) drives three faces: a browser UI with a
connection form, a typed result grid and a **live protocol trace** showing every
message on the wire; a Node CLI (`--demo` offline, or a real TCP connection with
the password read from `PGPASSWORD`, never a flag); and **92 Node checks** led by
the crypto vectors and the RFC SCRAM exchange, plus a Playwright end-to-end run
that connects, queries, renders `NULL`s, and watches a wrong password be rejected
(next: Report Generator, Event Scheduler and Calendar, Budget Tracker, TV Show
Tracker, Travel Planner System).

Day 169 (2026-11-28) answers the next entry, a **Report Generator** (*"a utility
that generates a report based on some tables in a database… a sales report based
on the order / order-details tables, or sums up the day's current database
activity"*). The previous two days *ran* queries; today the question is what you
*do* with the rows — so this is a small **report writer** over a sample sales
database (customers, products, orders, order_items): sales grouped by category
with a grand total, a two-level region→category breakdown with subtotals, a Top-N
customer ranking, monthly revenue with a running total, a category-by-month
pivot, and a one-day activity digest. Each report is built once as a *model* then
rendered to **text, HTML, CSV, Markdown or JSON** — the same figures five ways —
with no dependencies. Three things are genuinely hard, all in `report-core.js`.
**Trap 1: subtotals are a control break, and you cannot average the averages** —
a region subtotal must land *after* its own rows and *before* the next region,
and every subtotal and the grand total are re-aggregated from the **raw rows**
for that prefix, because the average of group-averages is not the overall average
and the same order id in two groups must count once; the tests pin a set whose
group-averages average to 22.5 but whose true average is 20.0, and a distinct id
shared across two groups that totals 2, not 3. **Trap 2: a pivot's columns are
data, and the gaps are zero** — the month columns aren't known until every row is
scanned, so they're discovered then sorted for a stable layout, empty cells are a
real `0` (not blank), and the table reconciles two ways at once (row totals and
column totals sum to the same grand total, both checked). **Trap 3: one model,
many renderers, so the formats can't disagree** — a number is formatted in
exactly one place (`formatValue` in the model) that every renderer calls, so the
CSV, HTML and text all show `$1,234.50` identically; the renderers only lay out
(text measures widths and rules the grand total, CSV does RFC-4180 quoting, HTML
escapes and tags subtotal/grand rows). One dependency-free core drives a browser
UI (report picker, live format switch, inline-SVG bar chart, download) and a Node
CLI (`--list`, `--format`, `--limit`, `--date`, `--out`), with **118 Node checks**
plus a Playwright end-to-end run that confirms the region subtotals and the pivot
grand total render in-browser (next: Event Scheduler and Calendar, Budget
Tracker, TV Show Tracker, Travel Planner System).

Day 170 (2026-12-01) answers the next entry, an **Event Scheduler and Calendar**
(*"create / view / edit / delete calendar events"*). The easy version is a list
of appointments; the honest version is the three things that make a calendar
real, all in one dependency-free engine (`calendar-core.js`). **Trap 1: a
repeating event is one stored row, and COUNT/UNTIL belong to the rule, not the
window you're viewing** — a weekly event is kept as a start date plus a rule and
*expanded* into occurrences on demand, but you cannot just generate inside the
window and cap the list, because "12 times" / "until March" count against the
rule's own sequence from its start; the engine walks that sequence, applies the
limit there, and only then clips to the window, so a daily event with `count: 3`
from Jan 1 shows **zero** occurrences in a window starting Jan 5 (not three),
monthly-on-the-31st skips February rather than rolling to the 1st, and yearly
Feb 29 appears only in leap years. **Trap 2: overlap is a half-open interval test
and midnight isn't special** — two events conflict iff `aStart < bEnd &&
bStart < aEnd` (strict, so back-to-back meetings don't clash), and every
occurrence carries an **absolute minute timestamp** (`day × 1440 + minutes`) so a
23:00–01:00 event correctly clashes with the next morning while two "10:00"
events on different days don't. **Trap 3: editing one occurrence must not edit the
series** — "skip this Tuesday" records an exception date and "edit just this one"
writes an override keyed by the occurrence's original date, both leaving the
master rule intact, while "the whole series" is a separate path. The engine backs
a browser calendar (month grid, day agenda, add/edit form with a live recurrence
preview and a this-one-vs-series choice, conflict highlighting, `localStorage`),
a Node CLI (`add`, `day`, `agenda`, `month`, `conflicts`, `skip`, `delete`,
`seed`), and **170 Node checks** plus a Playwright end-to-end run that seeds a
calendar, detects a conflict, skips one occurrence and confirms the series
survives a reload (next: Budget Tracker, TV Show Tracker, Travel Planner System).

Day 171 (2026-12-02) answers the next entry, a **Budget Tracker** (*"keep track
of expenses and income … allow import/export of data to CSV/Excel"*). The easy
version is a list of amounts you add up; the honest version is the three things
that make a money tool trustworthy, all in one dependency-free engine
(`budget-core.js`). **Trap 1: money is integer cents, never a float** — because
`0.1 + 0.2` is `0.30000000000000004` and `parseFloat("12.34") * 100` is
`1233.9999…`, every amount is stored as a whole number of cents and strings like
`"$1,234.56"` are parsed by splitting on the decimal point and reading the digits,
never by multiplying a float, so **a thousand `$0.10` expenses sum to exactly
`$100.00`** and `parseMoney(formatMoney(c)) === c` for every value. **Trap 2: CSV
must round-trip losslessly (RFC-4180)** — a note like `lunch, "the usual"` has a
comma *and* a quote, so fields that contain a comma, quote or newline are quoted
with embedded quotes doubled, and the importer is a character-by-character state
machine that reverses it exactly (quoted commas, doubled quotes, embedded
newlines, CRLF or LF), so **`import(export(x))` reconstructs `x`**; it also accepts
reordered/aliased headers and reports per-row errors without aborting. **Trap 3:
budget vs. actual is period-aware and a mid-month check must prorate** — comparing
a half-month of spending against a full month's limit lies, so `report 2026-01
--asof 2026-01-15` scales each limit by `15/31` *and* clips spending to the same
date for an honest pace comparison, while income inside a budgeted category is
correctly ignored and a category with spend but no budget shows an `Infinity`
percentage rather than dividing by zero. The engine backs a browser UI (summary
cards, add/edit form, filterable table, budget bars that redden when you blow the
limit, a category breakdown, a monthly-net chart, CSV import/export,
`localStorage`), a Node CLI (`add`, `list`, `balance`, `summary`, `categories`,
`budget`, `report`, `export`, `import`), and **162 Node checks** plus a Playwright
end-to-end run that seeds a budget, confirms the over-budget flag, adds a
transaction and checks it survives a reload (next: TV Show Tracker, Travel Planner
System).

Day 172 (2026-12-04) answers the next entry, a **TV Show Tracker** (*"make an
application which can … locate the shows/times/channels and add them to a database
application [that] can send you email reminders that a show is about to start and
which channel it will be on"*). The easy version is a checklist of titles; the
honest version is the three things that make a TV tracker correct, all in one
dependency-free engine (`tv-core.js`). **Trap 1: episode math across seasons of
different lengths** — the naive tracker stores your spot as an `(season, episode)`
pair and computes "next" as `episode + 1`, walking off the end of a 10-episode
season into a non-existent `S01E11` instead of crossing to `S02E01`; here your
progress is a single **count of episodes watched from the start**, so with seasons
of `[10, 13, 12, 7]` the engine round-trips **all 42 episodes** through
absolute↔`SxxEyy`, gets the season rollover right, and handles an empty (unaired)
middle season. **Trap 2: airtimes are timezone-correct in integer minutes** —
instead of leaning on the host machine's local `Date` (whose answer depends on
where the server runs), every instant is an integer number of **UTC minutes**
computed from the civil calendar directly (Hinnant's algorithm), so "Thursdays
21:00 Eastern" resolves to the right UTC moment and `nextAiringFrom(show, now)`
finds the next slot — rolling to next week when tonight's has passed, still
catching tonight's when it's only Thursday morning. **Trap 3: "about to start"
reminders fire once and name the channel** — a reminder is due only inside the
window `[airtime − lead, airtime)`, and a fired-key log in the database
(`showId@airing`) means a minute-by-minute scheduler emails you *once*, while next
week's airing is a fresh key that fires again. The engine backs a browser UI
(summary cards, an Upcoming panel, an amber "about to start" banner, a filterable
library table with progress bars and one-click **+1 ep**, a "Now" override, CSV
import/export, `localStorage`), a Node CLI (`add`, `list`, `show`, `watched`,
`next`, `upcoming`, `reminders --send`, `export`, `import`), and **188 Node
checks** plus a Playwright end-to-end run that seeds a library, renders the table
and upcoming airings, and advances an episode with no console errors (next: Travel
Planner System — the last entry in the Databases category).

Day 173 (2026-12-05) answers the final Databases entry, a **Travel Planner
System** (*"takes traveling information from the user like what place, how much
money etc and generates a travelling plan telling him where to go and what to
do"*). The easy version is a text box you type an itinerary into; the honest
version is the three things that make a generated plan correct, all in one
dependency-free engine (`planner-core.js`). **Trap 1: the calendar must tile
exactly** — a trip of N nights is N+1 days, and those days must be partitioned
across the cities with *no gap and no overlap* (every date in exactly one city,
the change-over flagged as a transfer); the naive `days / cities` loses the
remainder (a 7-night, 3-city trip silently drops a night), so nights are
apportioned (each city ≥ 1) and `buildDays` walks night-by-night emitting N+1
**contiguous integer epoch-days** (Hinnant's algorithm, never the host `Date`) —
proven over 200 random trips to sum exactly, keep each city a contiguous block,
and cross the year boundary right. **Trap 2: a split always leaves a remainder,
and it must not vanish** — three equal ways of `$100.00` is `$33.33 × 3 =
$99.99`, a cent gone, so the budget is split by the **largest-remainder (Hamilton)
method in integer cents** (floors plus the leftover to the biggest remainders,
deterministic tie-break), summing to *exactly* the total; the same routine spreads
the activities allowance across days by free time and allocates nights across
cities, with a 400-case property test pinning the exact sums. **Trap 3: "what to
do today" is a knapsack with two caps at once** — each day has an hours budget
*and* a money budget, and a greedy "take the highest-scoring thing first" is
provably wrong (it grabs one long headliner and nothing else fits, when two short
activities would score more), so the engine finds the **exact optimum** over the
day's candidate shortlist under *both* constraints, maximising interest-match and
never repeating an activity across the trip. The engine backs a browser UI (trip
form with interest chips, summary cards, a budget panel whose bars show estimated
spend vs each category's allowance, a day-by-day itinerary with transfer tags,
CSV/MD/JSON export, `localStorage`), a Node CLI (`new`, `set`, `show`, `plan` with
text/md/csv/json output, `cities`), and **140 Node checks** plus a Playwright
end-to-end run that plans a 7-day trip, loads a 10-day sample and confirms a tiny
budget is flagged over. **This completes the Databases category — all 7 projects
built — and with it the whole of [karan/Projects](https://github.com/karan/Projects)
(Source 2, 85 projects across 11 categories).** The source is now exhausted; per
the routine's rules the next run picks a **third source** — a new "list of
projects to build" repository — and carries on from the top (see
[`PROGRESS.md`](./PROGRESS.md) for the shortlist).

Day 174 (2026-12-06) opens that **third source**:
[practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning),
the canonical "build real projects" list, starting with its most beginner-friendly
section, **HTML and CSS**, and its first entry — **Build A Loading Screen**. A
loading screen looks like a pure-CSS job, but the easy version (a spinner over an
opacity fade) ducks the four questions a real one has to answer, and those
questions are all *logic*, so they go in one DOM-free engine (`loader-core.js`).
**Question 1: how far along are we, honestly?** "3 of 7 assets" lies when the
assets differ in size, so a `ProgressTracker` holds **weighted** tasks and
reports the weight-weighted mean — finishing a tiny `config.json` next to a heavy
`hero.jpg` (weights 1 and 4) moves the bar 20%, not 50% — and progress is
**forward-only**, because a loading bar that slips backward reads as a crash.
**Question 2: why does the bar lurch?** Each finished asset is a jump, so a
`DisplaySmoother` eases the *shown* value toward the real one with
**framerate-independent exponential smoothing** (`1 − (1−rate)^(dt/frame)`), which
a property test pins to never overshoot, never step backward, and always actually
reach 100% (it snaps the last half-percent so the bar can't asymptote forever).
**Question 3: how long is left?** `estimateRemainingMs` projects the elapsed rate
forward and honestly returns `Infinity` ("—") before there's any measurable
progress, rather than inventing a number. **Question 4: why did it *flash*?** On a
cached load the screen can appear for 40 ms, which looks like a glitch, so a
`canHide(elapsed, complete, minMs)` gate holds it on screen for a minimum time —
proven to keep an already-complete instant load visible until the floor passes.
The pieces compose into a tickable `LoadingScreen` controller, plus an async
`runTasks` runner (concurrency limit, streamed sub-progress). The one engine backs
a **browser demo** (animated bar, four switchable spinners — ring/dots/bars/pulse
— live status and ETA, an ARIA `progressbar`, `prefers-reduced-motion` support,
and a real reveal of the page behind it) and a **Node CLI** that draws the same
load as a live text bar, with **483 dependency-free checks** plus a Playwright
end-to-end run confirming the loader counts up and hands off to the page. This is
the **first of three vanilla projects** in the HTML and CSS section; the next runs
take **Build an HTML Calculator with JS** and **Build Snake**, then the section's
framework subsections.

Day 175 (2026-12-07) takes the section's second entry, **Build an HTML Calculator
with JS**. The lazy version wires `eval()` to the buttons — but `eval()` is the
*wrong model*: it parses a whole expression, whereas a pocket calculator reacts to
one key at a time. So this build is a proper **state machine** (`calculator-core.js`)
using the **immediate-execution** model every physical calculator uses: pressing an
operator evaluates whatever is pending, which is why `2 + 3 × 4 =` is `(2 + 3) × 4
= 20`, not `14`. Four variables carry it — `display`, `accumulator`,
`pendingOperator`, `waitingForOperand` — and each key is a short, tested
transition, covering the fiddly bits (repeated `=` that re-applies the last
operation so `2 + 3 = = =` gives 5, 8, 11; a contextual `%` where `200 + 10 %` is
`220` but a bare `50 %` is `0.5`; `±`, backspace, clear-entry vs all-clear, a
digit cap, and a division-by-zero **Error** state that any new keystroke clears).
Underneath sits **decimal-safe arithmetic**: because `0.1 + 0.2` is
`0.30000000000000004` in IEEE-754, each of `add`/`subtract`/`multiply`/`divide`
scales its operands up to whole numbers, works in integer space, then scales back
and scrubs to 12 significant digits — so the display reads `0.3`, `1.1 × 1.1` is
`1.21`, and `1 ÷ 3` is a clean `0.333333333333`, with formatting that trims
trailing zeros and switches to exponential notation past `10¹²` instead of
overflowing. The one DOM-free engine backs a **browser keypad** (full keyboard
support, a running-operation line, a highlighted pending operator, an ARIA live
display — and `script.js` holds *no math*, only key forwarding) and a **Node CLI**
(one-shot `node cli.js "12 + 3 * 4"` plus an interactive REPL), with **132
dependency-free checks** and a Playwright end-to-end run confirming clicks and
keystrokes both land the right result. One vanilla project remains in the section
— **Build Snake** — before the framework subsections.

Day 176 (2026-12-08) takes that last vanilla entry, **Build Snake using only
JavaScript, HTML & CSS**. Snake looks like a weekend toy, and mostly is — until
you notice the "simple" version is subtly broken four ways, and every bug is
*logic*, not rendering, so all of it lives in one DOM-free, timer-free grid state
machine (`snake-core.js`) that you tick one step at a time. **(1)** You can't
reverse 180° into your own neck — moving right, pressing left walks the head into
the second body segment and ends the game on a harmless-feeling keystroke — so the
refusal is measured against the direction the snake *last moved*, not the last key
pressed. **(2)** Which exposes the real trap: two keypresses between two ticks.
Moving right, press up then left before the next tick and "latest key wins" lets
left through (up made it legal for a moment) and you die — fixed with a small
**input queue** (capped at two) where each turn is validated against the move that
will actually precede it. **(3)** Chasing your own tail is *legal*: on a
non-eating move the tail vacates its cell in the same tick, so entering that
square is fine — checking the new head against the whole body reports a phantom
collision and kills a snake that should have lived, so the tail is solid only on
the tick you grow (`solidUntil = willEat ? bodyLen : bodyLen - 1`). **(4)** Food
placement must be O(free), not "pick a random cell, retry if occupied" — rejection
sampling looks fine and then **hangs** near the end when the board is nearly full,
so the engine indexes the *k*-th empty cell directly, and when there's no empty
cell left the snake has filled the board: you **win**. The one engine (with a
seeded `mulberry32` PRNG so games replay exactly) backs a **browser canvas**
(arrows + WASD, `Space` pause, swipe + an on-screen D-pad for touch, a speed
slider, a wrap-walls toggle, a persisted best score, and ready/paused/over/win
overlays — `script.js` holds *no game rules*, only drawing and key forwarding), a
**Node CLI** (play it, or watch a bundled greedy bot play itself with `--auto`),
and **6,200+ dependency-free checks** — the count is loop-heavy, dominated by a
5,000-draw food-uniformity test and a 1,000-draw PRNG test — plus a Playwright
end-to-end run confirming the real page starts, scores, refuses a reversal, shows
the win state and paints the canvas. This **completes the three vanilla projects**
at the top of the HTML and CSS section.

After those three, the source dives into framework/stack subsections (React
Native, React, Next.js, Angular, Node, Vue, Hapi/Express, D3.js, Phaser, Electron).
Each of those tutorials needs a build toolchain, a third-party framework, or an
external service/account (MongoDB, Firebase, live APIs), and none can be built in
this routine's style — vanilla, dependency-free, and **fully built, tested and
verified inside the run**. So the routine steps past them to the first entries it
*can* build to that bar: the source's **Miscellaneous** "build-your-own"
subsection, which is pure JavaScript with no dependencies.

Day 177 (2026-12-09) opens that subsection with its first entry, **How to Build a
Web Framework (in Less Than 20 Lines of Code)**. The tutorial's hook is a 20-line
Express clone, but twenty lines only answers one URL — every interesting question
(route params, query strings, middleware order, mounted sub-routers, error
handling) is exactly what those lines skip, and that's where a framework is either
right or quietly broken. So this build keeps the from-nothing, dependency-free
spirit and actually answers them. The whole engine is pure logic in one file
(`framework-core.js`) with **no `require('http')` in the hot path** —
`createApp()` returns a plain `(req, res)` function, which is what lets the same
code run against Node's real `ServerResponse`, a fake one in the tests, and a
browser in the e2e. It gets the five things right that a micro-framework usually
botches: **(1)** route matching is a *compiler* — `/users/:id` becomes a named
capture, `/files/*` a slash-spanning wildcard, `/u/:id?` matches both `/u` and
`/u/42` (fold the preceding slash into the optional group or `/u` fails), and a
mount like `/api` is a *prefix* match that stops on a `/` boundary so it never
matches `/apiv2`; **(2)** params and query values are percent-decoded but a
malformed `%ZZ` **never throws** (it comes back raw), repeated query keys collapse
to an array, `+` is a space; **(3)** middleware runs in order and a layer that
skips `next()` short-circuits the request (that's how auth returns 401), driven by
one `next()` closure over a flat layer stack; **(4)** error handling is a second
track through that same stack — arity-4 `(err, req, res, next)` layers, skipped on
the happy path, that fire the moment someone calls `next(err)` *or throws* (every
handler call is wrapped in `try/catch`), and an unhandled 500 does **not** echo
the thrown message back to the client; **(5)** mounting rewrites `req.url` so the
sub-router sees `/users` not `/api/users`, preserves the query string, and
restores the original URL afterwards, with mount + sub-route params merging and
nesting to any depth. It ships **4,500+ dependency-free assertions** (loop-heavy:
1,500-iteration param, query and dispatch fuzz runs), a real `http` **notes JSON
API + HTML client** (`server.js`, with a `--smoke` mode that boots the server and
tests it over real HTTP), and a **Playwright e2e** that loads the page, adds a
note through the form, confirms it survives a reload, and deletes it through the
UI. The routine works down the rest of the Miscellaneous subsection (Build
Yourself a Redux, write your own Virtual DOM, …) one project per day from here.

**A one-off on 2026-12-10 — Breakout (Day 178).** On the same day, a concurrent
run of this routine independently built **Make 2D Breakout Game** from the
section's *Game Development* subsection — reimplemented in vanilla JS with **no
Phaser** — showing that a Game Dev entry *can* in fact be built to this routine's
bar. Rather than throw away working, fully tested code, it is kept as a one-off;
the main line still proceeds through the Miscellaneous subsection above. Breakout
looks like an afternoon's work, and the drawing is — the hard
part is the physics, every bit of it logic rather than rendering, so all of it
lives in one DOM-free, timer-free continuous-space state machine
(`breakout-core.js`) ticked a fixed step at a time. Four traps: **(1)** a fast
ball must not **tunnel** through a brick thinner than its per-tick travel, so each
tick is **sub-stepped** into pieces no longer than half the smallest collidable
dimension and the ball passes *through* contact, not over it. **(2)** On a brick
overlap, bouncing is a choice of flipping `vx` or `vy`; the engine expands the
brick by the ball radius (a Minkowski sum), measures how far the centre has
crossed each edge, and reflects on the **shallowest** crossing — the face it
actually hit — with a real circle-vs-corner test for the corners. **(3)** A ball
straddling two bricks overlaps both, so resolving every overlap at once would kill
two on one touch and reflect the ball twice; the engine clears only the **single
deepest** overlap per sub-step. **(4)** The paddle is for **aiming** — the exit
angle depends on *where* the ball lands, centre straight up and edges steep — and
the velocity is **renormalised** to a constant speed, so a corner clip can't
quietly change how fast the ball moves and a long rally never speeds up or stalls.
Launch angles come from a seeded `mulberry32` PRNG (no `Math.random()`), so a game
replays exactly. The one engine backs a **browser canvas** (arrows + `A`/`D` held
movement, `Space` to launch and pause, drag-to-steer and an on-screen pad for
touch, a speed slider, a persisted best score, ready/paused/over/win overlays —
`script.js` holds *no game rules*), a **Node CLI** (play it, or watch a bundled
paddle-tracking bot clear the board with `--auto`), **128 dependency-free checks**
including a fuzz sweep of invariants, and a Playwright end-to-end run confirming
the real page launches, moves ball and paddle, paints the canvas and honours the
brick-hit and win contract. It stays a one-off; the main line returns to the
Miscellaneous subsection below.

Day 179 (2026-12-11) is the subsection's second entry, **Build Yourself a
Redux**. Redux fits on a napkin — "state is a reducer applied to a stream of
actions" — and that version really is about fifteen lines; what makes Redux
*trusted* is the dozen invariants it wraps around them, and those are exactly
what a short gist leaves out. So the build is the full public API —
`createStore`, `combineReducers`, `applyMiddleware`, `compose`,
`bindActionCreators` — written to honour all of them, in one dependency-free,
DOM-free file (`redux-core.js`, CommonJS for Node and `window.Redux` in the
browser, the *same* code everywhere). It gets right the parts a napkin skips:
**(1)** the store's guards — `getState`/`subscribe`/`dispatch` all throw if
called while a reducer runs, `isDispatching` resets in a `finally` so a throwing
reducer leaves the store usable, and a dispatched value that isn't a plain
object with a string `type` is rejected with a type-named error; **(2)**
**copy-on-write listeners**, so a listener that unsubscribes another mid-pass
neither skips nor crashes the notification (a listener added during a dispatch
fires next pass, one removed still gets the current pass); **(3)**
`combineReducers` returns the **same state object** when no slice changed — the
reference stability a UI leans on — and rejects a slice that returns `undefined`
on init or when probed with a random private action, while allowing `null`;
**(4)** `applyMiddleware` as a real store **enhancer** that rewrites `dispatch`,
with the middleware-facing `dispatch` late-bound so re-dispatching re-enters the
whole chain, and dispatching during construction throwing — enough to write
redux-thunk in one line; **(5)** `compose` (right-to-left), `bindActionCreators`,
`replaceReducer` re-seeding, and TC39 observable interop. It ships **9,600+
dependency-free assertions** (three fuzz runs dominate: 1,500 randomized dispatch
sequences checked against a reference model, 1,500 `compose` chains vs.
hand-applied composition, 1,000 middleware stacks), a **browser demo** (a counter
slice + a todo slice under one `combineReducers`, logger + thunk middleware,
bound creators, a filter, a live state-tree view and action log — `app.js` holds
*no* state, the DOM is a pure function of `getState()`), a **Node CLI** todo app
on the same store with an **undoable** reducer-enhancer (`--smoke` runs a
scripted asserted session), and a **Playwright e2e** that drives every control
and asserts the DOM and `window.__store.getState()` agree. The routine continues
down the Miscellaneous subsection (write your own Virtual DOM next) one project
per day.

Day 180 (2026-12-12) is the subsection's third entry, **How to Write Your Own
Virtual DOM**. The idea is one thing taken seriously: describe the UI as a cheap
tree of plain objects, and when state changes build a new tree and **reconcile**
it against the old one so only the DOM operations that actually changed ever
run — so you write UI as `view(state)` and never touch `document` by hand, yet
the page updates in place instead of being rebuilt. The build is that whole
machinery in one dependency-free file (`vdom-core.js`, CommonJS for Node and
`window.VDOM` in the browser, the *same* code everywhere), and goes a step past
the reference tutorial. It gets right: **(1)** `h(type, props, …children)`
hyperscript that flattens nested arrays, drops `null`/`false`/`undefined`
children and lifts out `key`, so `list.map(...)` and `cond && h(...)` just work;
**(2)** central prop handling shared by create *and* patch — `onClick`-style
listeners added/removed through `add`/`removeEventListener` (so handlers never
leak or double-fire, and an identical handler ref across renders isn't
re-bound), boolean props like `checked` driven as DOM properties *and*
attributes, `value` kept controlled, `className`→`class`, object `style`;
**(3)** a `changed()` test that decides patch-in-place vs. wholesale replace, so
same-type nodes **keep their identity** across renders; **(4)** a positional
child diff that removes surplus children **from the end first** so removals never
shift the indices under the walk (the classic naive-diff bug, pinned by a
regression test); **(5)** a **keyed** child diff that, when every child carries a
`key`, moves existing nodes on reorder with `insertBefore` instead of rebuilding
the list — preserving focus/scroll/transitions; and **(6)** a `createApp`
`state → view → patch` loop. Crucially the core never references `document`: it
talks to an injected document interface, so it ships a correct in-memory DOM
(`MiniDocument`/`MiniElement`/`MiniText`) and the whole reconciler — normally the
most browser-coupled thing imaginable — is **fully unit-testable headless**,
plus `renderToString` for SSR. It ships **~4,000 dependency-free assertions**
(two fuzz runs dominate: 1,500 reconciliations of random trees checked
byte-identical against a from-scratch rebuild of the target, and 800 keyed
shuffle/add/drop runs checked for both correct order and node reuse), a
**browser demo** (counter + keyed todo list with a live "DOM mutations on the
last render" counter — a few ops per update, not a full rebuild), a **Node CLI**
with SSR / reconciliation / app-loop demos driven entirely against `MiniDOM`,
and a **Playwright e2e** that drives every control and asserts the DOM,
`window.__store.getState()`, *and node identity* (a stamped node survives a
sibling's change) all agree. Next in the subsection is a realtime serverless
GraphQL API — which needs AWS and so may fall outside this routine's vanilla,
fully-verifiable-in-run bar; the routine will assess it on its day.

Day 181 (2026-12-14) is the subsection's fourth and final entry, **Build A
Realtime Serverless GraphQL API with WebSockets on AWS** — and the "on AWS" is
the part that can't be stood up or **verified** inside a run (API Gateway
sockets, Lambda resolvers, AppSync/DynamoDB fan-out). So, exactly as the
2026-12-10 Breakout day reimplemented a Phaser tutorial with **no Phaser**, this
day builds the entry's actual substance — a realtime GraphQL API whose
subscriptions push over WebSockets — with **no AWS and no libraries** (no
`graphql`, no `apollo`, no `ws`). Four hand-written layers, each independently
tested: **(1)** a real GraphQL engine in one dependency-free file
(`graphql-core.js`) — a lexer (names/ints/floats/strings-with-escapes/comments,
line-col tracking), a recursive-descent parser (shorthand + named query /
mutation / subscription, aliases, arguments, typed variables with defaults,
list/object/enum/null literals, fragments with cycle detection), an executor
that substitutes variables, runs nested/async resolvers and **projects** the
result down to exactly the requested selection set, and an async **PubSub** bus
whose `subscribe(topic)` returns an async iterator that correctly handles both
publish-before-pull and pull-before-publish; **(2)** the **WebSocket wire
protocol from scratch** (`ws-protocol.js`) with *zero* dependencies — **not even
`crypto`**: a pure-JS **SHA-1** (RFC 3174) + base64 computing the
`Sec-WebSocket-Accept` handshake value, and a streaming **frame codec**
(`encodeFrame`/`FrameDecoder`) handling FIN, opcodes, the 7/16/64-bit length
forms, client mask-reversal, and frames split or merged across TCP chunks;
**(3)** a realtime server (`ws-server.js`) over Node's built-in `http`/`net`
speaking the `graphql-transport-ws` subprotocol (`connection_init`/`ack`,
`subscribe`, `next`, `complete`, `ping`/`pong`), plus a matching from-scratch
client so the CLI and tests drive a real socket with no dependency; and **(4)** a
self-contained browser **chat demo** that runs the same engine in-memory
(channels from a query, send = a `postMessage` mutation, the live feed driven by
a real `messageAdded` subscription), with a raw subscription-stream panel, a
query console, and an auto-chatter bot. The realtime hook is the point: a
`postMessage` mutation **publishes** to the channel topic so `messageAdded`
subscribers receive it live, filtered by channel, with unsubscribe freeing the
server-side PubSub entry. It ships **189 dependency-free assertions** (engine,
pubsub, SHA-1 cross-checked against Node's `crypto` on 50 random inputs and the
RFC 6455 example, frame-codec round-trips at every length boundary masked and
unmasked and across split chunks, **and a real server + real client round-trip
over TCP**), a **Node CLI** (`node cli.js net` drives the real server with two
WS clients), and a **Playwright e2e** in which a browser's **native `WebSocket`**
completes the handshake against the hand-written server and receives a realtime
push over a real socket — the strongest proof the RFC 6455 implementation is
correct. With it the **Miscellaneous subsection is complete (4 / 4)**. Every
project of Source 3 that can be built to the routine's bar is now done; the
remaining sections are framework/stack or Python tutorials needing a toolchain,
a third-party framework or an external account, so the next run picks up from the
first buildable set it can reach to this bar, or selects a fourth source in the
same spirit.

**2026-12-15 — Source 3 exhausted (to this routine's bar); a fourth source
begins.** With no remaining project-based-learning section buildable to the bar,
the routine picked the on-deck candidate it had named,
[codecrafters-io/build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) —
the canonical "Build your own \<technology\>" list. Like Source 3, it is
organised by topic rather than difficulty, so the routine starts with the most
beginner-friendly category that has pure-JS, fully verifiable entries: **Template
Engine**. The two JS tutorials there both build the classic `new Function`-based
interpolator; this routine built the category's substance to its usual bar
instead — a **logic-ful** engine that is *parsed and interpreted, never
`eval`-ed*. It has its own tokenizer, a **Pratt expression parser** (literals,
member/index access, arithmetic, comparison, boolean logic, the `in` operator,
array literals, and a `|` filter pipeline), a statement grammar
(`{{ }}`/`{{{ }}}`, `if`/`elif`/`else`, `for`…`else` with a `loop` helper, `set`,
`{% include %}` partials, comments, whitespace trimming), autoescaping on by
default, and ~20 built-in filters. Because expressions are interpreted against a
scope chain rather than compiled to host JS, a template can read its context and
nothing else — no path to the host environment. It ships a DOM/IO-free core, a
**164-assertion** test suite, a Node CLI (file/stdin/`--set`/partials), a
self-contained browser **playground** (live editor + sandboxed preview), and a
**Playwright e2e** (12 checks) that drives the playground in a real browser.
Lives in
[`projects/phase4-build-your-own-x/template-engine`](./projects/phase4-build-your-own-x/template-engine/).

**2026-12-17 — Regex Engine (Day 183).** The next buildable-to-bar category of
build-your-own-x is **Regex Engine**. Most tutorials in it write a small
*backtracking* matcher — simple, but with the famous ReDoS failure mode where a
pattern like `(a+)+$` goes *exponential* on a non-matching string. This routine
built the category's substance to its usual bar instead: a **true NFA engine**,
the kind `grep` and RE2 use. A recursive-descent **parser** turns the pattern
into an AST; **Thompson's construction** compiles that to a flat instruction
program (`char`/`any`/`class`/`save`/`split`/`jmp`/`assert`/`match`); and
**Pike's VM** simulates every thread in lock-step, each carrying its capture
slots — so matching is **linear in the input length and never backtracks**, while
still reporting submatches. The only nondeterminism is `split`, and the *order*
it enqueues its two targets is what makes a quantifier greedy or lazy and makes
`a|ab` prefer `a` — no separate backtracking logic. It supports greedy/lazy
quantifiers, `{m,n}` counts, alternation, capturing / non-capturing / named
groups, character classes, `\d \w \s` shorthands, anchors and `\b`, escapes, and
the `i`/`g`/`m`/`s` flags, behind a `RegExp`-shaped `match`/`test`/`findAll`/
`replace`/`split` surface. Backreferences are deliberately omitted — they are not
regular, and omitting them is exactly what buys the linear-time guarantee; the
parser rejects them with a clear message. It ships a DOM/IO-free core (Node +
browser), a **183-assertion** test suite that includes **differential tests
against the host `RegExp`** and an explicit ReDoS linear-time check, a grep-style
Node CLI, a self-contained browser **playground** (live match highlighting +
capture-group table), and a **Playwright e2e** (15 checks) driving the playground
in a real browser. Lives in
[`projects/phase4-build-your-own-x/regex-engine`](./projects/phase4-build-your-own-x/regex-engine/).

**2026-12-18 — JSON Parser (Day 184).** The next buildable-to-bar category of
build-your-own-x is **JSON Parser**. The whole exercise is to reimplement what
the host `JSON` object does *by hand*: `json-core.js` never calls `JSON.parse`
or `JSON.stringify` (nor `eval` / `new Function`). A **lexer** turns the raw
characters into positioned tokens (`{ } [ ] : ,`, strings with every escape and
`\uXXXX` including surrogate pairs, the full RFC 8259 number grammar, and the
three keywords); a **recursive-descent parser** walks the value grammar —
`parseValue` / `parseObject` / `parseArray` mirroring the three productions
one-to-one — into ordinary JS values. It strictly rejects everything JSON
forbids (trailing commas, leading zeros, `.5`, unquoted keys, single quotes,
`NaN`/`Infinity`, comments, raw control characters, trailing garbage) and
supports the standard `reviver`. The **serializer** reimplements ECMA-262's
`SerializeJSONProperty` algorithm: `toJSON()` hooks, the function / allowlist
`replacer`, numeric-or-string indentation, the undefined→gap-vs-null rule,
non-finite→`null`, **cycle detection**, and a `sortKeys` canonical mode. One
deliberate improvement on the host: parse errors are **precise**, reporting the
1-based line and column with a caret instead of a terse "Unexpected token".
A bonus **RFC 6901 JSON Pointer** resolver (`/users/0/name`, with `~1`/`~0`
decoding) addresses deep into a parsed document. It ships a DOM/IO-free core
(Node + browser), a **170-assertion** test suite whose differential block checks
every parse/stringify against the host `JSON` as an oracle — including a
**300-case fuzz test** requiring byte-for-byte agreement — a `jq`-lite Node CLI
(format / minify / sort / validate / pointer-query), a self-contained browser
**playground** (live formatting, error caret, pointer resolver), and a
**Playwright e2e** (18 checks) driving the playground in a real browser. Lives in
[`projects/phase4-build-your-own-x/json-parser`](./projects/phase4-build-your-own-x/json-parser/).

**2026-12-19 — Programming Language (Day 185).** The next buildable-to-bar
category of build-your-own-x is **Build your own Programming Language /
Interpreter**. Most tutorials there stop at an arithmetic calculator; this
routine built **Mica** instead — a small but real dynamically-typed language
with a hand-written **lexer**, a **Pratt (precedence-climbing) parser**, and a
**tree-walking interpreter** that has genuine **lexical closures**, all with
**no `eval`, no `new Function`, and no dependencies**. The language has numbers,
strings, bools, `nil`, arrays and first-class functions; `let` and assignment
(incl. `+= -= *= /=`); `if/else`, `while`, C-style `for`, `break`/`continue`,
`return`; short-circuiting `&&`/`||` that return operands; deep array equality;
negative indexing and index assignment; recursion with call-site arity checks;
and a builtin library (`print len push pop str num type floor ceil round abs
sqrt min max upper lower split join slice range clock`). Closures keep private
mutable state — two counters are provably independent in the tests — and
`return`/`break`/`continue` are modeled as thrown signals so the expression
evaluator stays clean. A **step-limit guard** stops runaway loops, and every
stage emits **precise, caret-annotated errors** (line + column via
`MicaError.format`). It ships a DOM/IO-free core (CommonJS + `window.Mica`), a
**128-assertion** test suite (lexer, parser, interpreter, scope, closures,
errors, and whole programs — FizzBuzz, a map/filter/reduce written *in Mica*, a
memoized fib), a CLI that runs files / `-e` one-liners / a `--demo` / `--tokens`
and `--ast` dumps / an interactive REPL, a self-contained browser playground
with runnable examples, and a **Playwright e2e** (25 checks) driving the
playground in a real browser. Lives in
[`projects/phase4-build-your-own-x/mini-lang`](./projects/phase4-build-your-own-x/mini-lang/).

**2026-12-21 — Physics Engine (Day 186).** The next buildable-to-bar category of
build-your-own-x is **Build your own Physics Engine**. Most tutorials in it stop
at bouncing circles; the routine built **Pop** instead — a small but real 2D
rigid-body engine with **no dependencies, no DOM in the core, and no
game/physics library**, just linear algebra. It has `Vec2`/`Mat2` primitives;
two convex shapes (`Circle`, convex `Polygon`, plus a `Box` helper) whose mass,
centre of mass and **moment of inertia are derived from the geometry** and a
density (a solid disk is ½mr²; a polygon integrates area/centroid/second-moment
over its edges and recenters on its centroid — a box lands on the textbook
`m(w²+h²)/12`, asserted); collision **detection** via the **Separating Axis
Theorem**, yielding a contact manifold (normal + penetration + up to two contact
points) for circle/circle, circle/polygon and polygon/polygon (with
reference/incident-face **Sutherland–Hodgman clipping**) behind a cheap AABB
broadphase; and collision **resolution** by **sequential impulses** — mixed
restitution, **Coulomb friction** (static + dynamic), full angular terms at the
contacts, a resting-contact restitution cut-off that stops jitter, and Baumgarte
positional correction with slop. The `World` steps with **semi-implicit
(symplectic) Euler** and is **deterministic** (identical inputs → bit-identical
state). With no host oracle to diff against, the suite asserts **physical
invariants**: exact geometry, momentum conservation, a no-energy-created ceiling
for elastic collisions, bounce height ordered by restitution, friction
decelerating a slide, towers and pyramids staying standing, dropped balls
resting *on* the surface, and deep overlaps relaxing apart rather than exploding
to `NaN`. It ships a DOM/IO-free core (CommonJS + `window.Physics`), a
**67-assertion** unit suite, a headless CLI (`--demo` / `--scene` / `--trace` /
`--json` / a `--verify` invariant check), a self-contained **canvas playground**
(box tower, pyramid, bouncing balls, an elastic pair, mixed rain; click to drop
a shape; live contact points + normals), and a **Playwright e2e** (20 checks
driving the canvas). Lives in
[`projects/phase4-build-your-own-x/physics-engine`](./projects/phase4-build-your-own-x/physics-engine/).

**2026-12-22 — Lisp Interpreter (Day 187).** The next buildable-to-bar category
of build-your-own-x is **Build your own Lisp / Scheme interpreter** — the single
most iconic "build your own X" entry, and genuinely distinct from Day 185's Mica
(that was a C-style imperative language; a Lisp is homoiconic, with
s-expressions and macros). Most tutorials stop at an arithmetic reader and a
dozen-case `switch`; the routine built **Sprig** to the usual bar instead — a
small but real Lisp with **no `eval`, no `new Function`, and no dependencies**.
A hand-written reader (tokenizer that remembers line/column + a recursive
parser) turns characters into s-expressions built from **honest cons cells**, so
`car`/`cdr`/`cons`, dotted pairs `(a . b)`, improper argument lists, and
destructive `set-car!`/`set-cdr!` all behave the way Lisp expects. The evaluator
is a **trampoline**: a `while` loop that *reuses its own frame* in tail position,
giving **proper tail calls** — a tail-recursive loop to a million, or mutual
`even?`/`odd?` to 200,000, runs in constant JS stack where a naive interpreter
overflows around ten thousand frames. It has interned symbols (so `eq?` is
identity), Scheme truthiness (only `#f` is false; `()` is truthy), genuine
**lexical closures**, the special forms `if cond case and or when unless define
set! lambda begin let let* letrec` and **named `let`**, **quasiquote** with
unquote / splicing / dotted tails / nesting, **non-hygienic macros**
(`define-macro`, which see unevaluated code), and ~90 builtins (arithmetic,
list surgery, `map`/`filter`/`fold`/`sort`/`apply`, string & symbol ops,
buffered `display`/`print`, and `eval` so code assembled at runtime runs). With
no host oracle to diff against, the **169-assertion** suite leans on known
results and invariants: factorial/fib/Ackermann/FizzBuzz/quicksort, two counters
keeping provably-independent state, the tail-call stress tests, macros that
expand correctly and short-circuit, and quasiquote templating. It ships a
DOM/IO-free core (CommonJS + `window.Sprig`), a CLI (run files / `-e`
one-liners / `--demo` / `--tokens` / `--read` / a balanced-paren REPL), a
self-contained browser playground (editor + a live REPL that shares state), and
a **Playwright e2e** (22 checks driving the playground). Lives in
[`projects/phase4-build-your-own-x/lisp`](./projects/phase4-build-your-own-x/lisp/).

**2026-12-24 — Search Engine (Day 188).** The next buildable-to-bar category of
build-your-own-x is **Build your own Search Engine**. Most tutorials in it stop
at `text.includes(query)` or a `Map<word, docs>` with no ranking; the routine
built **Lume** to the usual bar instead — a small but real full-text search
engine with **no dependencies, no `eval`, and no `new Function`**, where every
stage of a real search pipeline is written by hand. A text **analyzer** runs a
Unicode-aware tokenizer (keeping char offsets for snippets), lowercasing,
optional stopword removal, and a **faithful Porter (1980) stemmer** — all steps
1a–5b with longest-matching-suffix-per-step semantics, so `connect` /
`connected` / `connecting` / `connection` collapse to one stem (the stemmer is
tested against Porter's own published word→stem pairs, and the suite caught that
several famous examples in the paper are *intermediate* step outputs, not final
stems — e.g. `relational` passes through `relate` but ends at `relat`). Tokens
feed a **positional inverted index** (`term → {df, docs: id → {tf, positions}}`)
with per-document field ranges, incremental `add`/`remove`/`update`, and `avgdl`
bookkeeping. Queries are **lexed and parsed by hand** into an AST that supports
boolean `AND`/`OR`/`NOT` (plus `-` exclusion, which acts as a must-not filter
even under a default-OR), parentheses, `"phrases"` (matched **positionally** —
adjacent and in order), `field:` scopes, and `prefix*` wildcards, then evaluated
as real **set algebra**. Matches are ranked by **Okapi BM25** (the Lucene-family
formula, with configurable `k1`/`b`), so a document *about* a term outranks one
that merely mentions it and rarer terms weigh more, and results come back with
windowed, `<mark>`-highlighted snippets. Because a search engine has no single
host oracle, the **84-assertion** suite leans on three anchors: the stemmer
against Porter's pairs, **exact postings and BM25 arithmetic computed by hand**,
and **known-answer corpora** where the right ranked order is obvious. It ships a
DOM/IO-free core (CommonJS + `window.Lume`), a CLI (`--demo` / `--stem` /
`--analyze` / `--parse` / index a directory of files then query or open a REPL),
a self-contained browser playground (editable corpus, live BM25-ranked results, a
parsed-AST panel, analyzed-term chips, live index stats), and a **Playwright
e2e** (18 checks driving the playground). Lives in
[`projects/phase4-build-your-own-x/search-engine`](./projects/phase4-build-your-own-x/search-engine/).

**2026-12-25 — Emulator / Virtual Machine (Day 189).** The next buildable-to-bar
category of build-your-own-x is **Build your own Emulator / Virtual Machine** —
and its canonical entry is **CHIP-8**, the interpreted 8-bit VM from the 1970s
(the COSMAC VIP) that everyone cuts their emulator teeth on. Most tutorials in it
implement a dozen opcodes and call it done; this routine built **Blip** to the
usual bar instead — a small but **complete** emulator with **no dependencies, no
`eval`, no `new Function`**. A fetch/decode/execute core runs **all 35 opcodes**
(decoding on the top nibble), including the subtle ones tutorials skip: `8XY4`
carry and `8XY5/8XY7` borrow (`VF` = *not*-borrow), the **`VF`-as-destination**
edge case (the flag wins over the arithmetic result, as on real hardware),
`DXYN` **XOR sprite drawing** with a collision flag and edge clipping, `FX33`
**BCD**, `FX29` **font** lookup, and `FX0A` **blocking** on a key. The 4&nbsp;KB
memory map, 16 registers + `I`, the call stack, and the **60&nbsp;Hz
delay/sound timers** are modelled, and the famous interpreter **"quirks"**
(shift, load/store, jump, `FX1E`) are **switchable** to match either the
original VIP or CHIP-48/SCHIP. It ships a hand-written **two-pass assembler**
(labels, `.org`, `.db`, every standard mnemonic) and a **disassembler** that
round-trips. A CPU emulator has an unusually clean oracle — the opcodes are
exactly specified — so the **105-assertion** suite computes expected
register/memory/display state **by hand** per instruction, checks the
assembler's **exact bytes** for all 35 mnemonic forms, round-trips the
disassembler, and runs **known-answer programs** (a loop summing 1..10 to 55; a
BCD render of 137). It ships a DOM/IO-free core (CommonJS + `window.Blip`), a
headless CLI (`--demo` / `--run` a ROM / `--asm` / `--dis` / `--trace`), a
self-contained **canvas playground** (a scaled 64×32 display, a clickable +
keyboard hex keypad, an assembler editor with six example programs, and live
register/disassembly panels), and a **Playwright e2e** (18 checks). Lives in
[`projects/phase4-build-your-own-x/chip8`](./projects/phase4-build-your-own-x/chip8/).
The next run continues down build-your-own-x from the next buildable-to-bar
category (candidates in the same vanilla, dependency-free, headless-verifiable
spirit: a from-scratch command-line / arg-parsing framework, or a date/time or
URL parser).

**2026-12-26 — Version Control System (Day 190).** The next buildable-to-bar
category of build-your-own-x is **Build your own Git** — one of the single most
canonical entries, and one with an unusually clean oracle: git objects are
**content-addressed**, so the "right answer" to every object is a **published
SHA-1 hash**. Most tutorials stop at a key→value blob store; this routine built
**Twig** to the usual bar instead — a small but faithful reimplementation of
git's core with **no dependencies, no `eval`, no `new Function`**. A from-scratch
**SHA-1** (FIPS 180-4: the 512-bit block compression, the 80-round schedule,
length padding across the block boundary) feeds git's **exact object framing**
(`"<type> <len>\0<content>"`), so Twig's object ids *are* real git ids — it
reproduces the **entire Pro Git "Git Objects" chapter bit-for-bit** (the empty
blob `e69de29b…`, the `"version 1\n"` / `"version 2\n"` / `"new file\n"` blobs,
and the two trees they build `d8329fc1…` / `0155eb42…`) plus the universally-
known empty-tree id `4b825dc6…`. On top of the store sit **trees** nested from
`a/b/c.txt` paths with git's exact entry **sort rule** (a directory sorts as if
its name ended in `/`, so tree ids match), **commits** and the **DAG** (parent
links, a `log` ancestry walk, **merge-base**/lowest-common-ancestor, fast-forward
detection), **refs/branches** with a symbolic or detached `HEAD`, a staging
**index**, an LCS line **diff**, and a **three-way merge** that combines disjoint
file changes and falls back to a per-file `diff3`-style content merge, writing
real `<<<<<<<`/`=======`/`>>>>>>>` conflict markers. Because the oracle is
published hashes, the **94-assertion** suite anchors on git's own documented ids,
NIST SHA-1 vectors (including the one-/two-block padding boundary), and
hand-computed diff/merge/ancestry results. It ships a DOM/IO-free core (CommonJS
+ `window.Twig`), a headless CLI (`init` / `hash-object` / `add` / `commit` /
`log` / `status` / `cat-file` / `ls-tree` / `branch` / `checkout` / `diff` /
`merge`, with a `--demo` that reproduces the Pro Git ids), a self-contained
**browser playground** (edit files and watch their blob ids update live, add/
commit, create and checkout branches that restore the working tree, merge with
conflict markers, click objects to `cat-file` them, and a commit graph with HEAD
highlighted, over a live "matches real git" anchor badge), and a **Playwright
e2e** (21 checks). Lives in
[`projects/phase4-build-your-own-x/git`](./projects/phase4-build-your-own-x/git/).

**2026-12-28 — Database / key-value store (Day 191).** The next buildable-to-bar
category of build-your-own-x is **Build your own Database**, and its **key-value
store** entry has an unusually clean oracle: a KV store *is* a `Map`, and the
per-record integrity check is **CRC-32/ISO-HDLC**, which has published check
constants. Most tutorials wrap a hash map and call it a database; this routine
built **Keg** to the usual bar instead — a faithful, dependency-free
reimplementation of the **Bitcask** storage model with **no dependencies, no
`eval`, no `new Function`**, running unchanged in Node and the browser (only
`Uint8Array` + `DataView`). The whole model is "**the log *is* the database**":
every write is a pure **append** of a self-describing record
(`crc32 · flags · tstamp · keyLen · valLen · key · value`, big-endian) to one
immutable log, and an in-memory hash index — the **keydir** — maps each live key
to the byte offset of its newest value, giving O(1) reads (one index hop + one
slice) and O(1) sequential writes. Overwrites leave the old record behind as
garbage and **deletes** append a **tombstone**, so `recover()` rebuilds the whole
keydir purely from the log bytes (last-write-wins, honouring tombstones, stopping
at a torn tail that fails its CRC — a crash can only ever lose the record in
flight), and `compact()` rewrites the log with only the latest live record per
key while preserving every live `get`. The from-scratch **CRC-32** is checked
against the standard vectors (`crc32("123456789") === 0xCBF43926`), and the
**51-assertion** suite is anchored by a **model-based property test**: 4000
random `put`/`delete` ops run against a real `Map`, asserting Keg agrees after
every op, after a full `recover()` from the raw bytes, and after `compact()`. It
ships a DOM/IO-free core (CommonJS + `window.Keg`), a headless **file-backed CLI**
(`init` / `put` / `get` / `del` / `keys` / `dump` / `stats` / `compact`, plus a
`demo`) that rebuilds the keydir with `recover()` on every invocation so each
command genuinely exercises crash recovery from disk, a self-contained **browser
playground** (write console, live keydir table, the append-only log rendered
record-by-record as live/superseded/tombstone, a raw-byte hex view, and
crash-&-recover / compact buttons, over a live CRC integrity-oracle badge), and a
**Playwright e2e** (25 checks). Lives in
[`projects/phase4-build-your-own-x/keg`](./projects/phase4-build-your-own-x/keg/).
The next run continues down build-your-own-x from the next buildable-to-bar
category (candidates in the same vanilla, dependency-free, headless-verifiable
spirit: a from-scratch command-line / arg-parsing framework, a date/time or URL
parser, a bytecode VM / stack machine, or a Bloom filter / probabilistic data
structure).

**2026-12-29 — Shell (Day 192).** The next build-your-own-x category is **Build
your own Shell**, and its oracle is unusually clean: **POSIX itself** specifies
quoting, expansion, field splitting, pipeline semantics and exit status
precisely, so every behaviour can be checked against the shell everyone already
knows. Most "write a shell" tutorials stop at `fork`/`exec` of a single word;
this routine built **Husk** to the usual bar instead — the whole front half of a
Bourne-family shell plus a synchronous execution model, with **no dependencies,
no `eval`, no `new Function`**, the core running unchanged in Node and the
browser (pure strings and `Map`s). A line flows through all five stages by hand:
a **lexer** that honours single quotes (literal), double quotes (vars but no
splitting), backslash escapes, the operators `|  &&  ||  ;  >  >>  <`
(longest-match), `#` comments and `\`-newline continuations, emitting words as
quoting-tagged **fragments**; a **recursive-descent parser** with correct
precedence (`a && b | c` parses as `a && (b | c)`) over the grammar
list → and-or → pipeline → command, pulling out leading `NAME=value`
assignments and `< > >>` redirections; **expansion** that tracks two flags per
character so `$x` field-splits where `"$x"` does not, does tilde → `$HOME`, `$?`,
`${VAR}` and quote removal, and does pathname **globbing** (`*`/`?` matched &
sorted against the filesystem, literal-on-no-match); an in-memory **VFS** so the
shell is fully deterministic and headless; and an **interpreter** that wires a
pipeline's stdout→stdin, reads/writes VFS files for redirections,
short-circuits `&&`/`||`/`;` on `$?`, and scopes `FOO=bar cmd` to one command.
It ships **~25 builtins** (`echo` `printf` `pwd` `cd` `ls` `cat` `export`
`unset` `env` `mkdir` `rm` `touch` `wc` `grep` `head` `tail` `rev` `sort`
`uniq` `seq` `tr` `test`/`[` `true` `false` `exit` `help`) — enough for real
one-liners like `cat fruits.txt | sort | uniq -c`. The **80-assertion** suite is
anchored entirely to hand-computed POSIX oracles (token lists, parse trees,
expansion results, exact program output, and a golden end-to-end transcript):
`echo '$HOME'` → `$HOME`, unquoted `$x` splits where `"$x"` doesn't,
`false || echo hi` runs the RHS, an unknown command exits `127`. It ships a
DOM/IO-free core (CommonJS + `window.Husk`), a headless **CLI** (interactive
REPL, `-c '<cmd>'`, run a script file, `--tokens`/`--ast` inspectors, a `--demo`
walkthrough), a self-contained **browser playground** (an interactive terminal
with command history, live lexer/AST inspectors that light up as you type, the
VFS tree and environment rendered live, over a POSIX behaviour-oracle badge),
and a **Playwright e2e** (16 checks driving the playground in a real browser).
Lives in
[`projects/phase4-build-your-own-x/husk`](./projects/phase4-build-your-own-x/husk/).

**2027-01-01 — Probabilistic Data Structures (Day 193).** The next
build-your-own-x category is **Probabilistic Data Structures** — the sketches
that answer "is it in the set?", "how many distinct?", "how often?" and "how
similar?" in a fraction of the exact memory by trading a little accuracy for a
lot of space. Their appeal for this routine is that each one comes with a
**guarantee it never breaks**, which is an unusually objective oracle. The
routine built **Sift**, a library of five, to the usual bar — **no dependencies,
no `eval`**, one core running unchanged in Node and the browser (typed arrays +
pure arithmetic) — over two **hand-written 32-bit hashes**: **MurmurHash3**,
verified against its *published* test vectors (`murmur3("",1)=0x514E28B7`,
`murmur3("test",0)=0xBA6BD213`, the quick-brown-fox vector), and **FNV-1a**,
combined by **Kirsch–Mitzenmacher double hashing** so `k` bit-indices come from
two hashes with no loss of quality. The **Bloom filter** sizes itself to the
textbook optimum (`m = -n ln p/(ln 2)²`, `k = (m/n)ln 2`) and is proven to have
**zero false negatives** — insert 5 000 items, query all 5 000, miss count
asserted `0` — with a measured false-positive rate that tracks the textbook
`(X/m)^k`; a **counting** variant adds `delete()`; the **Count–Min sketch** (a
`d×w` grid of counters, `count` = row minimum) is proven to **never
underestimate** over a 60 000-event stream counted exactly with a `Map`, its
worst overcount staying within the proven `ε·N` bound; **HyperLogLog** (2ᵖ
one-byte registers, harmonic-mean estimator with the standard small-range linear
counting and large-range corrections) estimates distinct counts within
≈ 1.04/√m relative error in *fixed* memory and **merges** by register-wise max;
and **MinHash** (k-minimum signatures) estimates Jaccard similarity, each checked
against the exact answer from a plain `Set`. The **54-assertion** suite is
anchored to objective oracles throughout — published hash vectors, exact
`Set`/`Map` truth, the proven error bounds — and every input is deterministic so
the bounds hold on every run. It ships a DOM/IO-free core (CommonJS +
`window.Sift`), a headless **CLI** (a `--demo` tour plus `bloom`/`cms`/`hll`/
`minhash`/`hash` commands, each printing the estimate beside the exact answer and
the memory saved), a self-contained **browser playground** (live
Bloom/Count–Min/HLL/MinHash widgets, a bit-array visualiser, and an in-page
guarantee-oracle badge), and a **Playwright e2e** (15 checks driving the
playground in a real browser). Lives in
[`projects/phase4-build-your-own-x/sift`](./projects/phase4-build-your-own-x/sift/).

**2027-01-02 — Virtual Machine (Day 194).** The next build-your-own-x category is
**Build your own Virtual Machine**. Its appeal for this routine is an unusually
clean oracle: a stack machine's output is **fully determined** by its instruction
semantics, so every program has one right answer you can compute by hand. Most
tutorials in it stop at an array of opcodes and a `switch`; the routine built
**Cog** to the usual bar instead — a genuine three-piece toolchain with **no
dependencies, no `eval`, no `new Function`**, one core running unchanged in Node
and the browser (plain arrays + `DataView`). An **assembler** turns human-readable
assembly into real **bytecode** — one opcode byte plus fixed-width **little-endian
int32** operands — in the classic **two pass** (lay out instructions and record
label addresses, then emit bytes resolving label references); a **disassembler**
turns those bytes back into assembly with numeric jump targets, so
`assemble(disassemble(code))` is **byte-for-byte identical**; and a **VM** executes
the bytecode on an **operand stack** with a **call stack of frames**, one
instruction at a time, so it can be single-stepped. The 28-opcode ISA covers stack
shuffles (`PUSH POP DUP SWAP OVER`), arithmetic (`ADD SUB MUL DIV MOD NEG`,
**truncating toward zero** like C), comparisons and logic, absolute jumps
(`JMP JZ JNZ`), **per-frame local slots** (`LOAD`/`STORE`), and **subroutines**
(`CALL addr, argc` pops its args into a fresh frame and jumps; `RET` restores the
caller and pushes the result) — enough to run recursive factorial and Fibonacci as
well as counted loops. The **81-assertion** suite is anchored to objective oracles
throughout: the byte encoding asserted byte-for-byte (`PUSH 6` → `01 06 00 00 00`),
the disassembly round-trip, DIV/MOD truncation across all four sign combinations,
per-frame local scoping, and whole programs computing **hand-computed** numbers
(`6×7=42`, `Σ1..100=5050`, `10!=3628800`, `fib(20)=6765`, `gcd(48,36)=12`), plus
the full set of assembler/runtime error paths (underflow, divide-by-zero, unknown
opcode, runaway recursion, infinite loops). It ships a DOM/IO-free core (CommonJS +
`window.Cog`), a shared `examples.js` so the CLI, tests and playground check the
exact same programs, a headless **CLI** (`--demo`, `run`, `dis`, `hex`, a per-step
`trace`, `ops`, and `-e`), a self-contained **browser playground** (an assembly
editor with live disassembly and hex views, and a **single-step debugger** that
shows the operand stack, locals and output move instruction by instruction, over an
in-browser result-oracle badge), and a **Playwright e2e** (18 checks driving the
playground in a real browser). Lives in
[`projects/phase4-build-your-own-x/cog`](./projects/phase4-build-your-own-x/cog/).
The next run continues down build-your-own-x from the next buildable-to-bar
category (candidates in the same vanilla, dependency-free, headless-verifiable
spirit: a from-scratch command-line / arg-parsing framework, a date/time or URL
parser, or a priority-queue / skip-list-style data structure).

## Projects built so far

| # | Project | Tier | Date |
| --- | --- | --- | --- |
| 1 | [Bin2Dec](./projects/1-beginner/bin2dec/) | Beginner | 2026-06-06 |
| 2 | [Border Radius Previewer](./projects/1-beginner/border-radius-previewer/) | Beginner | 2026-06-06 |
| 3 | [Calculator](./projects/1-beginner/calculator/) | Beginner | 2026-06-07 |
| 4 | [Christmas Lights](./projects/1-beginner/christmas-lights/) | Beginner | 2026-06-08 |
| 5 | [Cause &amp; Effect](./projects/1-beginner/cause-effect-app/) | Beginner | 2026-06-09 |
| 6 | [Color Cycle](./projects/1-beginner/color-cycle/) | Beginner | 2026-06-10 |
| 7 | [Countdown Timer](./projects/1-beginner/countdown-timer/) | Beginner | 2026-06-11 |
| 8 | [CSV2JSON App](./projects/1-beginner/csv2json-app/) | Beginner | 2026-06-12 |
| 9 | [Dollars to Cents](./projects/1-beginner/dollars-to-cents/) | Beginner | 2026-06-13 |
| 10 | [Dynamic CSS Variables](./projects/1-beginner/dynamic-css-variables/) | Beginner | 2026-06-14 |
| 11 | [First DB App](./projects/1-beginner/first-db-app/) | Beginner | 2026-06-15 |
| 12 | [Flip Image](./projects/1-beginner/flip-image/) | Beginner | 2026-06-16 |
| 13 | [GitHub Status](./projects/1-beginner/github-status/) | Beginner | 2026-06-17 |
| 14 | [Hello](./projects/1-beginner/hello/) | Beginner | 2026-06-18 |
| 15 | [IOT Mailbox Simulator](./projects/1-beginner/iot-mailbox-simulator/) | Beginner | 2026-06-19 |
| 16 | [JS Input Validation](./projects/1-beginner/js-input-validation/) | Beginner | 2026-06-20 |
| 17 | [JSON2CSV App](./projects/1-beginner/json2csv-app/) | Beginner | 2026-06-21 |
| 18 | [Key Value](./projects/1-beginner/key-value/) | Beginner | 2026-06-22 |
| 19 | [Lorem Ipsum Generator](./projects/1-beginner/lorem-ipsum-generator/) | Beginner | 2026-06-23 |
| 20 | [Notes App](./projects/1-beginner/notes-app/) | Beginner | 2026-06-24 |
| 21 | [Pearson Regression](./projects/1-beginner/pearson-regression/) | Beginner | 2026-06-25 |
| 22 | [Pomodoro Clock](./projects/1-beginner/pomodoro-clock/) | Beginner | 2026-06-26 |
| 23 | [Product Landing Page](./projects/1-beginner/product-landing-page/) | Beginner | 2026-06-27 |
| 24 | [Quiz App](./projects/1-beginner/quiz-app/) | Beginner | 2026-06-28 |
| 25 | [Recipe App](./projects/1-beginner/recipe-app/) | Beginner | 2026-06-29 |
| 26 | [Random Meal Generator](./projects/1-beginner/random-meal-generator/) | Beginner | 2026-06-30 |
| 27 | [Random Number Generator](./projects/1-beginner/random-number-generator/) | Beginner | 2026-07-01 |
| 28 | [Roman to Decimal Converter](./projects/1-beginner/roman-to-decimal-converter/) | Beginner | 2026-07-02 |
| 29 | [Slider Design](./projects/1-beginner/slider-design/) | Beginner | 2026-07-03 |
| 30 | [Stopwatch App](./projects/1-beginner/stopwatch-app/) | Beginner | 2026-07-04 |
| 31 | [TrueOrFalse](./projects/1-beginner/true-or-false/) | Beginner | 2026-07-05 |
| 32 | [Vigenère Cipher](./projects/1-beginner/vigenere-cipher/) | Beginner | 2026-07-06 |
| 33 | [Windchill](./projects/1-beginner/windchill/) | Beginner | 2026-07-07 |
| 34 | [Word Frequency](./projects/1-beginner/word-frequency/) | Beginner | 2026-07-08 |
| 35 | [Weather App](./projects/1-beginner/weather-app/) | Beginner | 2026-07-09 |
| 36 | [Bit Masks](./projects/2-intermediate/bit-masks/) | Intermediate | 2026-07-10 |
| 37 | [Book Finder](./projects/2-intermediate/book-finder-app/) | Intermediate | 2026-07-11 |
| 38 | [Calculator CLI](./projects/2-intermediate/calculator-cli/) | Intermediate | 2026-07-12 |
| 39 | [Card Memory Game](./projects/2-intermediate/card-memory-game/) | Intermediate | 2026-07-13 |
| 40 | [Charity Finder](./projects/2-intermediate/charity-finder-app/) | Intermediate | 2026-07-14 |
| 41 | [Chrome Theme Extension](./projects/2-intermediate/chrome-theme-extension/) | Intermediate | 2026-07-15 |
| 42 | [Currency Converter](./projects/2-intermediate/currency-converter/) | Intermediate | 2026-07-16 |
| 43 | [Drawing App](./projects/2-intermediate/drawing-app/) | Intermediate | 2026-07-17 |
| 44 | [Emoji Translator](./projects/2-intermediate/emoji-translator-app/) | Intermediate | 2026-07-18 |
| 45 | [Flashcards App](./projects/2-intermediate/flashcards-app/) | Intermediate | 2026-07-19 |
| 46 | [Flip Art](./projects/2-intermediate/flip-art-app/) | Intermediate | 2026-07-20 |
| 47 | [Game Suggestion](./projects/2-intermediate/game-suggestion-app/) | Intermediate | 2026-07-21 |
| 48 | [GitHub Profiles](./projects/2-intermediate/github-profiles/) | Intermediate | 2026-07-23 |
| 49 | [HighStriker Game](./projects/2-intermediate/highstriker-game/) | Intermediate | 2026-07-24 |
| 50 | [Image Scanner](./projects/2-intermediate/image-scanner/) | Intermediate | 2026-07-25 |
| 51 | [Markdown Previewer](./projects/2-intermediate/markdown-previewer/) | Intermediate | 2026-07-26 |
| 52 | [Markdown Table Generator](./projects/2-intermediate/markdown-table-generator/) | Intermediate | 2026-07-27 |
| 53 | [Math Editor](./projects/2-intermediate/math-editor/) | Intermediate | 2026-07-28 |
| 54 | [Meme Generator](./projects/2-intermediate/meme-generator-app/) | Intermediate | 2026-07-29 |
| 55 | [Name Generator (RNN)](./projects/2-intermediate/name-generator-rnn/) | Intermediate | 2026-07-30 |
| 56 | [Password Generator](./projects/2-intermediate/password-generator/) | Intermediate | 2026-07-31 |
| 57 | [Podcast Directory](./projects/2-intermediate/podcast-directory/) | Intermediate | 2026-08-01 |
| 58 | [QRCode Badge Generator](./projects/2-intermediate/qrcode-badge-generator/) | Intermediate | 2026-08-02 |
| 59 | [Regular Expression Helper](./projects/2-intermediate/regexp-helper/) | Intermediate | 2026-08-03 |
| 60 | [Sales Receipts App](./projects/2-intermediate/sales-receipts-app/) | Intermediate | 2026-08-04 |
| 61 | [Simple Online Store](./projects/2-intermediate/simple-online-store/) | Intermediate | 2026-08-05 |
| 62 | [Sports Bracket Generator](./projects/2-intermediate/sports-bracket-generator/) | Intermediate | 2026-08-06 |
| 63 | [String Art](./projects/2-intermediate/string-art/) | Intermediate | 2026-08-07 |
| 64 | [This or That Game](./projects/2-intermediate/this-or-that-game/) | Intermediate | 2026-08-08 |
| 65 | [Timezone Slackbot](./projects/2-intermediate/timezone-slackbot/) | Intermediate | 2026-08-09 |
| 66 | [To-Do App](./projects/2-intermediate/todo-app/) | Intermediate | 2026-08-10 |
| 67 | [Typing Practice](./projects/2-intermediate/typing-practice/) | Intermediate | 2026-08-11 |
| 68 | [Voting App](./projects/2-intermediate/voting-app/) | Intermediate | 2026-08-12 |
| 69 | [Battleship Bot](./projects/3-advanced/battleship-bot/) | Advanced | 2026-08-13 |
| 70 | [Battleship Game Engine](./projects/3-advanced/battleship-game-engine/) | Advanced | 2026-08-14 |
| 71 | [Boole Bots Game](./projects/3-advanced/boole-bots-game/) | Advanced | 2026-08-15 |
| 72 | [Calendar](./projects/3-advanced/calendar/) | Advanced | 2026-08-16 |
| 73 | [Calorie Counter](./projects/3-advanced/calorie-counter/) | Advanced | 2026-08-17 |
| 74 | [Chat App](./projects/3-advanced/chat-app/) | Advanced | 2026-08-18 |
| 75 | [Contribution Tracker](./projects/3-advanced/contribution-tracker/) | Advanced | 2026-08-19 |
| 76 | [Elevator](./projects/3-advanced/elevator/) | Advanced | 2026-08-20 |
| 77 | [Fast Food Simulator](./projects/3-advanced/fast-food-simulator/) | Advanced | 2026-08-21 |
| 78 | [Instagram Clone](./projects/3-advanced/instagram-clone/) | Advanced | 2026-08-22 |
| 79 | [GitHub Timeline](./projects/3-advanced/github-timeline/) | Advanced | 2026-08-23 |
| 80 | [Kudos Slackbot](./projects/3-advanced/kudos-slackbot/) | Advanced | 2026-08-24 |
| 81 | [Movie App](./projects/3-advanced/movie-app/) | Advanced | 2026-08-25 |
| 82 | [MyPodcast Library](./projects/3-advanced/mypodcast-library/) | Advanced | 2026-08-26 |
| 83 | [NASA Exoplanet Query](./projects/3-advanced/nasa-exoplanet-query/) | Advanced | 2026-08-27 |
| 84 | [Shell Game](./projects/3-advanced/shell-game/) | Advanced | 2026-08-28 |
| 85 | [Shuffle Deck](./projects/3-advanced/shuffle-deck/) | Advanced | 2026-08-29 |
| 86 | [Slack Archiver](./projects/3-advanced/slack-archiver/) | Advanced | 2026-08-30 |
| 87 | [Spell-It](./projects/3-advanced/spell-it/) | Advanced | 2026-08-31 |
| 88 | [Survey App](./projects/3-advanced/survey-app/) | Advanced | 2026-09-01 |
| 89 | [Find PI to the Nth Digit](./projects/phase2-numbers/find-pi-nth-digit/) | Numbers · Source 2 | 2026-09-02 |
| 90 | [Find e to the Nth Digit](./projects/phase2-numbers/find-e-nth-digit/) | Numbers · Source 2 | 2026-09-03 |
| 91 | [Fibonacci Sequence](./projects/phase2-numbers/fibonacci-sequence/) | Numbers · Source 2 | 2026-09-04 |
| 92 | [Prime Factorization](./projects/phase2-numbers/prime-factorization/) | Numbers · Source 2 | 2026-09-05 |
| 93 | [Next Prime Number](./projects/phase2-numbers/next-prime-number/) | Numbers · Source 2 | 2026-09-06 |
| 94 | [Tile Cost Calculator](./projects/phase2-numbers/tile-cost-calculator/) | Numbers · Source 2 | 2026-09-07 |
| 95 | [Mortgage Calculator](./projects/phase2-numbers/mortgage-calculator/) | Numbers · Source 2 | 2026-09-08 |
| 96 | [Change Return Program](./projects/phase2-numbers/change-return/) | Numbers · Source 2 | 2026-09-09 |
| 97 | [Binary to Decimal and Back Converter](./projects/phase2-numbers/binary-decimal-converter/) | Numbers · Source 2 | 2026-09-10 |
| 98 | [Calculator](./projects/phase2-numbers/calculator/) | Numbers · Source 2 | 2026-09-11 |
| 99 | [Unit Converter](./projects/phase2-numbers/unit-converter/) | Numbers · Source 2 | 2026-09-12 |
| 100 | [Alarm Clock](./projects/phase2-numbers/alarm-clock/) | Numbers · Source 2 | 2026-09-13 |
| 101 | [Distance Between Two Cities](./projects/phase2-numbers/distance-between-cities/) | Numbers · Source 2 | 2026-09-14 |
| 102 | [Credit Card Validator](./projects/phase2-numbers/credit-card-validator/) | Numbers · Source 2 | 2026-09-15 |
| 103 | [Tax Calculator](./projects/phase2-numbers/tax-calculator/) | Numbers · Source 2 | 2026-09-16 |
| 104 | [Factorial Finder](./projects/phase2-numbers/factorial-finder/) | Numbers · Source 2 | 2026-09-17 |
| 105 | [Complex Number Algebra](./projects/phase2-numbers/complex-number-algebra/) | Numbers · Source 2 | 2026-09-18 |
| 106 | [Happy Numbers](./projects/phase2-numbers/happy-numbers/) | Numbers · Source 2 | 2026-09-19 |
| 107 | [Number Names](./projects/phase2-numbers/number-names/) | Numbers · Source 2 | 2026-09-20 |
| 108 | [Coin Flip Simulation](./projects/phase2-numbers/coin-flip/) | Numbers · Source 2 | 2026-09-21 |
| 109 | [Limit Calculator](./projects/phase2-numbers/limit-calculator/) | Numbers · Source 2 | 2026-09-22 |
| 110 | [Fast Exponentiation](./projects/phase2-numbers/fast-exponentiation/) | Numbers · Source 2 | 2026-09-23 |
| 111 | [Collatz Conjecture](./projects/phase2-classic-algorithms/collatz-conjecture/) | Classic Algorithms · Source 2 | 2026-09-24 |
| 112 | [Sorting](./projects/phase2-classic-algorithms/sorting/) | Classic Algorithms · Source 2 | 2026-09-25 |
| 113 | [Closest Pair of Points](./projects/phase2-classic-algorithms/closest-pair/) | Classic Algorithms · Source 2 | 2026-09-26 |
| 114 | [Sieve of Eratosthenes](./projects/phase2-classic-algorithms/sieve-of-eratosthenes/) | Classic Algorithms · Source 2 | 2026-09-27 |
| 115 | [Graph from Links](./projects/phase2-graph/graph-from-links/) | Graph · Source 2 | 2026-09-28 |
| 116 | [Eulerian Path](./projects/phase2-graph/eulerian-path/) | Graph · Source 2 | 2026-09-29 |
| 117 | [Connected Graph](./projects/phase2-graph/connected-graph/) | Graph · Source 2 | 2026-09-30 |
| 118 | [Dijkstra's Algorithm](./projects/phase2-graph/dijkstra/) | Graph · Source 2 | 2026-10-01 |
| 119 | [Minimum Spanning Tree](./projects/phase2-graph/minimum-spanning-tree/) | Graph · Source 2 | 2026-10-02 |
| 120 | [Inverted Index](./projects/phase2-data-structures/inverted-index/) | Data Structures · Source 2 | 2026-10-03 |
| 121 | [Fizz Buzz](./projects/phase2-text/fizz-buzz/) | Text · Source 2 | 2026-10-04 |
| 122 | [Reverse a String](./projects/phase2-text/reverse-a-string/) | Text · Source 2 | 2026-10-05 |
| 123 | [Pig Latin](./projects/phase2-text/pig-latin/) | Text · Source 2 | 2026-10-06 |
| 124 | [Count Vowels](./projects/phase2-text/count-vowels/) | Text · Source 2 | 2026-10-07 |
| 125 | [Check if Palindrome](./projects/phase2-text/check-if-palindrome/) | Text · Source 2 | 2026-10-08 |
| 126 | [Count Words in a String](./projects/phase2-text/count-words/) | Text · Source 2 | 2026-10-09 |
| 127 | [Text Editor](./projects/phase2-text/text-editor/) | Text · Source 2 | 2026-10-10 |
| 128 | [RSS Feed Creator](./projects/phase2-text/rss-feed-creator/) | Text · Source 2 | 2026-10-12 |
| 129 | [Quote Tracker](./projects/phase2-text/quote-tracker/) | Text · Source 2 | 2026-10-13 |
| 130 | [Guestbook / Journal](./projects/phase2-text/guestbook-journal/) | Text · Source 2 | 2026-10-14 |
| 131 | [Vigenère / Vernam / Caesar Ciphers](./projects/phase2-text/vigenere-vernam-caesar-ciphers/) | Text · Source 2 | 2026-10-15 |
| 132 | [Regex Query Tool](./projects/phase2-text/regex-query-tool/) | Text · Source 2 | 2026-10-16 |
| 133 | [FTP Program](./projects/phase2-networking/ftp-program/) | Networking · Source 2 | 2026-10-17 |
| 134 | [Bandwidth Monitor](./projects/phase2-networking/bandwidth-monitor/) | Networking · Source 2 | 2026-10-18 |
| 135 | [Port Scanner](./projects/phase2-networking/port-scanner/) | Networking · Source 2 | 2026-10-20 |
| 136 | [Mail Checker (POP3 / IMAP)](./projects/phase2-networking/mail-checker/) | Networking · Source 2 | 2026-10-21 |
| 137 | [Country from IP Lookup](./projects/phase2-networking/country-from-ip/) | Networking · Source 2 | 2026-10-22 |
| 138 | [Whois Search Tool](./projects/phase2-networking/whois-search/) | Networking · Source 2 | 2026-10-23 |
| 139 | [Site Checker with Time Scheduling](./projects/phase2-networking/site-checker/) | Networking · Source 2 | 2026-10-24 |
| 140 | [Product Inventory](./projects/phase2-classes/product-inventory/) | Classes (OOP) · Source 2 | 2026-10-25 |
| 141 | [Airline / Hotel Reservation System](./projects/phase2-classes/reservation-system/) | Classes (OOP) · Source 2 | 2026-10-26 |
| 142 | [Company Manager](./projects/phase2-classes/company-manager/) | Classes (OOP) · Source 2 | 2026-10-27 |
| 143 | [Bank Account Manager](./projects/phase2-classes/bank-account-manager/) | Classes (OOP) · Source 2 | 2026-10-28 |
| 144 | [Patient / Doctor Scheduler](./projects/phase2-classes/patient-doctor-scheduler/) | Classes (OOP) · Source 2 | 2026-10-29 |
| 145 | [Recipe Creator and Manager](./projects/phase2-classes/recipe-manager/) | Classes (OOP) · Source 2 | 2026-10-30 |
| 146 | [Image Gallery](./projects/phase2-classes/image-gallery/) | Classes (OOP) · Source 2 | 2026-11-01 |
| 147 | [Shape Area &amp; Perimeter Classes](./projects/phase2-classes/shape-area-perimeter/) | Classes (OOP) · Source 2 | 2026-11-02 |
| 148 | [Flower Shop — Ordering To Go](./projects/phase2-classes/flower-shop/) | Classes (OOP) · Source 2 | 2026-11-03 |
| 149 | [Family Tree Creator](./projects/phase2-classes/family-tree/) | Classes (OOP) · Source 2 | 2026-11-04 |
| 150 | [Download Progress Bar](./projects/phase2-threading/download-progress-bar/) | Threading · Source 2 | 2026-11-05 |
| 151 | [Bulk Thumbnail Creator](./projects/phase2-threading/bulk-thumbnail-creator/) | Threading · Source 2 | 2026-11-06 |
| 152 | [Page Scraper](./projects/phase2-web/page-scraper/) | Web · Source 2 | 2026-11-08 |
| 153 | [Online White Board](./projects/phase2-web/online-white-board/) | Web · Source 2 | 2026-11-09 |
| 154 | [Get Atomic Time from Internet Clock](./projects/phase2-web/atomic-time-ntp/) | Web · Source 2 | 2026-11-10 |
| 155 | [Fetch Current Weather](./projects/phase2-web/fetch-current-weather/) | Web · Source 2 | 2026-11-11 |
| 156 | [Scheduled Auto Login and Action](./projects/phase2-web/scheduled-auto-login/) | Web · Source 2 | 2026-11-12 |
| 157 | [E-Card Generator](./projects/phase2-web/ecard-generator/) | Web · Source 2 | 2026-11-13 |
| 158 | [Content Management System](./projects/phase2-web/content-management-system/) | Web · Source 2 | 2026-11-14 |
| 159 | [Web Board (Forum)](./projects/phase2-web/web-board-forum/) | Web · Source 2 | 2026-11-15 |
| 160 | [CAPTCHA Maker](./projects/phase2-web/captcha-maker/) | Web · Source 2 | 2026-11-16 |
| 161 | [Quiz Maker](./projects/phase2-files/quiz-maker/) | Files · Source 2 | 2026-11-17 |
| 162 | [Sort Excel/CSV File Utility](./projects/phase2-files/sort-csv-utility/) | Files · Source 2 | 2026-11-18 |
| 163 | [Create Zip File Maker](./projects/phase2-files/zip-file-maker/) | Files · Source 2 | 2026-11-19 |
| 164 | [PDF Generator](./projects/phase2-files/pdf-generator/) | Files · Source 2 | 2026-11-20 |
| 165 | [MP3 Tagger](./projects/phase2-files/mp3-tagger/) | Files · Source 2 | 2026-11-21 |
| 166 | [Code Snippet Manager](./projects/phase2-files/code-snippet-manager/) | Files · Source 2 | 2026-11-23 |
| 167 | [SQL Query Analyzer](./projects/phase2-databases/sql-query-analyzer/) | Databases · Source 2 | 2026-11-24 |
| 168 | [Remote SQL Tool](./projects/phase2-databases/remote-sql-tool/) | Databases · Source 2 | 2026-11-25 |
| 169 | [Report Generator](./projects/phase2-databases/report-generator/) | Databases · Source 2 | 2026-11-28 |
| 170 | [Event Scheduler and Calendar](./projects/phase2-databases/event-scheduler/) | Databases · Source 2 | 2026-12-01 |
| 171 | [Budget Tracker](./projects/phase2-databases/budget-tracker/) | Databases · Source 2 | 2026-12-02 |
| 172 | [TV Show Tracker](./projects/phase2-databases/tv-show-tracker/) | Databases · Source 2 | 2026-12-04 |
| 173 | [Travel Planner System](./projects/phase2-databases/travel-planner/) | Databases · Source 2 | 2026-12-05 |
| 174 | [Loading Screen](./projects/phase3-html-css/loading-screen/) | HTML and CSS · Source 3 | 2026-12-06 |
| 175 | [HTML Calculator](./projects/phase3-html-css/html-calculator/) | HTML and CSS · Source 3 | 2026-12-07 |
| 176 | [Snake](./projects/phase3-html-css/snake/) | HTML and CSS · Source 3 | 2026-12-08 |
| 177 | [Web Framework (from scratch)](./projects/phase3-miscellaneous/web-framework/) | Miscellaneous · Source 3 | 2026-12-09 |
| 178 | [Breakout](./projects/phase3-html-css/breakout/) | HTML and CSS · Game Dev (one-off) · Source 3 | 2026-12-10 |
| 179 | [Redux (from scratch)](./projects/phase3-miscellaneous/redux/) | Miscellaneous · Source 3 | 2026-12-11 |
| 180 | [Virtual DOM (from scratch)](./projects/phase3-miscellaneous/vdom/) | Miscellaneous · Source 3 | 2026-12-12 |
| 181 | [Realtime GraphQL API + WebSockets (from scratch, no AWS)](./projects/phase3-miscellaneous/graphql-realtime/) | Miscellaneous · Source 3 | 2026-12-14 |
| 182 | [Template Engine (from scratch, safe expression language)](./projects/phase4-build-your-own-x/template-engine/) | Template Engine · Source 4 | 2026-12-15 |
| 183 | [Regex Engine (from scratch, NFA + Pike VM, linear-time)](./projects/phase4-build-your-own-x/regex-engine/) | Regex Engine · Source 4 | 2026-12-17 |
| 184 | [JSON Parser (from scratch, lexer + recursive descent + serializer)](./projects/phase4-build-your-own-x/json-parser/) | JSON Parser · Source 4 | 2026-12-18 |
| 185 | [Mica — a tiny language (lexer + Pratt parser + tree-walking interpreter)](./projects/phase4-build-your-own-x/mini-lang/) | Programming Language · Source 4 | 2026-12-19 |
| 186 | [Pop — a 2D physics engine (SAT collision + impulse solver, deterministic)](./projects/phase4-build-your-own-x/physics-engine/) | Physics Engine · Source 4 | 2026-12-21 |
| 187 | [Sprig — a tiny Lisp (reader + cons cells + evaluator, proper tail calls, macros)](./projects/phase4-build-your-own-x/lisp/) | Lisp Interpreter · Source 4 | 2026-12-22 |
| 188 | [Lume — a full-text search engine (Porter stemmer + inverted index + BM25 + query parser)](./projects/phase4-build-your-own-x/search-engine/) | Search Engine · Source 4 | 2026-12-24 |
| 189 | [Blip — a CHIP-8 emulator (all 35 opcodes + two-pass assembler + disassembler)](./projects/phase4-build-your-own-x/chip8/) | Emulator / VM · Source 4 | 2026-12-25 |
| 190 | [Twig — a content-addressable VCS (from-scratch SHA-1 + git object store + branches + merge + diff)](./projects/phase4-build-your-own-x/git/) | Version Control System · Source 4 | 2026-12-26 |
| 191 | [Keg — a log-structured key→value store (Bitcask: append-only log + keydir + CRC + recovery + compaction)](./projects/phase4-build-your-own-x/keg/) | Database / key-value store · Source 4 | 2026-12-28 |
| 192 | [Husk — a POSIX-style shell (lexer + recursive-descent parser + expansion + globbing + VFS + ~25 builtins)](./projects/phase4-build-your-own-x/husk/) | Shell · Source 4 | 2026-12-29 |
| 193 | [Sift — probabilistic data structures (Bloom + counting Bloom + Count–Min sketch + HyperLogLog + MinHash, over MurmurHash3 & FNV-1a)](./projects/phase4-build-your-own-x/sift/) | Probabilistic Data Structures · Source 4 | 2027-01-01 |
| 194 | [Cog — a stack-based bytecode VM (two-pass assembler + byte-identical disassembler + stack machine with a call stack, per-frame locals & subroutines, plus a single-step debugger)](./projects/phase4-build-your-own-x/cog/) | Virtual Machine · Source 4 | 2027-01-02 |

## Repository layout

```
projects/
  1-beginner/         # Tier 1 apps
    bin2dec/          # one folder per app
      index.html
      style.css
      script.js
      README.md
  2-intermediate/     # Tier 2 apps
    bit-masks/
  3-advanced/         # Tier 3 apps
    battleship-bot/
    battleship-game-engine/   # a headless engine + CLI *and* browser front ends
    boole-bots-game/          # Boolean-logic combat: a pure engine + a canvas game
    calendar/                 # month-view scheduler: pure date/event engine + drag-to-reschedule UI
    calorie-counter/          # food-calorie search: pure search/wildcard engine + JSON dataset
    chat-app/                 # multi-user chat over BroadcastChannel: pure parser engine + live tabs
    contribution-tracker/     # charitable-giving ledger + SVG dashboard, integer-cents money engine
    elevator/                 # four-floor building sim: pure FIFO+dwell state machine + animated shaft UI
  phase2-numbers/     # Source 2 (karan/Projects) — Numbers category
    find-pi-nth-digit/        # arbitrary-precision π via Machin's formula, in BigInt
    find-e-nth-digit/         # arbitrary-precision e via the Taylor series Σ 1/k!, in BigInt
    fibonacci-sequence/       # three BigInt generators, with fast doubling for distant terms
    prime-factorization/      # trial division → Pollard's rho + Miller–Rabin, all BigInt
    next-prime-number/        # deterministic Miller–Rabin on a 2·3·5 wheel, all BigInt
    tile-cost-calculator/     # whole-tile counting two ways + money, exact BigInt rationals
    mortgage-calculator/      # real amortization run to $0.00 with per-cent rounding, exact rationals
    change-return/            # change in exact integer cents, greedy vs. provably minimal coins
    binary-decimal-converter/ # both directions over BigInt; fractions exact one way, flagged the other
    calculator/               # hand-written expression parser over exact BigInt fractions (not eval)
    unit-converter/           # temp/length/mass/… on exact BigInt ratios; affine temperature scales
    alarm-clock/              # DOM-free scheduling core; half-open tick window, catches missed rings
    distance-between-cities/  # great-circle distance: haversine sphere + Vincenty ellipsoid, offline gazetteer
    credit-card-validator/    # Luhn checksum + network/length detection over digit strings, generates fakes
    tax-calculator/           # sales tax forward/reverse + progressive brackets, exact integer cents & basis points
    factorial-finder/         # n! by loop, recursion & fast product tree, exact BigInt; zeros & digits without the number
  phase2-classic-algorithms/  # Source 2 (karan/Projects) — Classic Algorithms category
    collatz-conjecture/       # hailstone orbits over BigInt, log-scaled chart, memoised record hunt
    sorting/                  # six classic sorts, one instrumented primitive: animate one or race all six
    closest-pair/             # brute force vs. divide-and-conquer, strip scan animated; exact integer distances
    sieve-of-eratosthenes/    # classic sieve on an animated grid; raced vs. trial/linear/segmented, work counted
  phase2-graph/               # Source 2 (karan/Projects) — Graph category
    graph-from-links/         # parse links into a network; seeded force layout, components/reachability/cycles
    eulerian-path/            # Euler's theorem: circuit/path/none by degree; Hierholzer's trail, animated & verified
    connected-graph/          # connected? + cut vertices/bridges (Tarjan) & SCCs; animated flood fill, brute-checked
    dijkstra/                 # single-source shortest paths via binary-heap Dijkstra; tree drawn, Bellman–Ford verified
    minimum-spanning-tree/    # cheapest connecting edges via Kruskal (union-find) & Prim (heap); cycle-property proof
  phase2-data-structures/     # Source 2 (karan/Projects) — Data Structures category
    inverted-index/           # full-text search: postings lists, boolean/phrase queries, TF-IDF; index merge vs. brute-force scan
  phase2-text/                # Source 2 (karan/Projects) — Text category
    fizz-buzz/                # rules-as-data Fizz Buzz: editable divisor→word rules, any range; engine vs. independent oracle
    reverse-a-string/         # Unicode-correct reversal: code units vs. code points vs. graphemes; hand-written UAX #29 segmenter vs. Intl.Segmenter oracle
    pig-latin/                # onset-based Pig Latin: y/qu rules, case & punctuation preserved; non-invertible (decode shows collisions); onset rule verified two ways
    count-vowels/             # vowel counting as a Unicode problem: NFD/NFKD folding of accents & ligatures, code points vs units, y optional; scan vs. regex cross-check, naive one-liner shown failing
    check-if-palindrome/      # palindrome by grapheme not byte: surrogate-pair & combining-mark traps, case/accent/punctuation toggles; two-pointer vs. reverse cross-check, naive one-liner shown failing
    count-words/              # word counting as a Unicode problem: empty-string bug, punctuation isn't a word, full \p{White_Space}; scan vs. regex cross-check, naive one-liner & Intl.Segmenter shown beside the honest count
    text-editor/              # open/write/save Notepad built on a code-point diff + coalescing undo/redo; round-trip laws over a 20k Unicode fuzz, live history strip showing coalesced vs. per-keystroke steps
    rss-feed-creator/         # RSS 2.0 + Atom reader normalised into one post model + canonical RSS writer; hand-written XML parser, two date grammars, parse(write(feed)) round-trip over an 8k fuzz
    quote-tracker/            # attribution parse/format across every dash & quote-mark style, canonical dedup key, fair seeded quote-of-the-day rotation; round-trip, permutation & dedup laws over a fuzz
    guestbook-journal/        # injection-proof escape+linkify, human monotonic relative time, open/moderated/closed store with flood guard, day-grouped journal; laws over a 20k hostile-string fuzz
    vigenere-vernam-caesar-ciphers/  # one Vigenère engine, Caesar as its 1-letter special case, Vernam/OTP over XOR'd bytes; breaks two of the three — IoC + chi-squared key recovery, caesar brute force, two-time-pad leak; 81 checks
    regex-query-tool/         # live regex matcher over the host RegExp: group positions via the d flag, zero-width-safe scan+highlight, static ReDoS detection for (a+)+ shapes, plain-English pattern explainer; 69 checks
  phase2-networking/          # Source 2 (karan/Projects) — Networking category
    ftp-program/              # full RFC 959 FTP client + server from scratch: two-channel control/data design, reply-transfer-reply ordering, PASV byte-encoded ports, multi-line replies, path-safe in-memory FS; in-memory wire for the browser + real 127.0.0.1 TCP under Node; 39 checks
    bandwidth-monitor/        # cumulative byte counter → rate, surviving 32-bit wrap and interface reset; exact 64-bit BigInt counters, bits-vs-bytes formatting, 30-day DailyLedger; live gauges/chart + real /proc/net/dev counters under Node; 24 checks
    port-scanner/             # open/closed/filtered three-way split (refusal vs. silence), engine-owned timeout → filtered, bounded-concurrency pool, strict port-spec parser; simulated-host demo + real net-socket connect scan under Node; 28 checks
    mail-checker/             # POP3 vs. IMAP honestly normalised (POP3 can't know unseen → null, not 0); dot-stuffed POP3 multi-lines + byte-counted IMAP {literal}s; CR/LF credential-injection guards, IMAP quoting, TLS by default; in-page protocol-speaking servers + real net/tls sockets under Node; 31 checks
    country-from-ip/          # IP → registered country as 3 honest steps: strict dual-family parse (IPv4 no-octal, IPv6 ::/embedded-v4) into one 128-bit space, RFC 6890 special-use classified first (private/loopback/… have no country), binary search over a validated non-overlapping RangeTable → cc or honest null; "registered" = RIR delegation, real delegated-stats parser, CSV/RIR loaders under Node; 54 checks
    whois-search/             # domain/IP WHOIS done honestly: classify target → pick registry/RIR server (IANA fallback), follow the thin .com→registrar referral and merge with per-field provenance (loop-guarded, hop-capped), parse free-form text (dozens of field aliases, 4 date grammars, EPP status codes explained, .uk block layout, GDPR redaction, no-match); socket injected as a resolver → real TCP/43 under Node, bundled snapshots in the browser; 72 checks
    site-checker/             # uptime monitor with scheduling done honestly: drift-free ticks anchored to start (skip the stale backlog after a sleep, don't stampede), a flip to down confirmed only after N consecutive fails and dated to the first of them (anti-flap), uptime time-weighted over a segment timeline not counted by checks; probe injected as url→{ok,status,ms,error} → real HTTP HEAD under Node, scripted scenarios in simulated time in the browser; 92 checks
  phase2-classes/             # Source 2 (karan/Projects) — Classes (OOP) category
    product-inventory/        # Product + Inventory classes done right: money as integer cents (the float trap proved absent), invariants in the object (no negative price, quantity is a getter-only, ship() refuses to oversell), inventory as a Map-keyed aggregate with one source of truth (dup ids rejected, every rollup derived); one DOM/IO-free engine behind a CLI+REPL, a live browser stock table, and 41 checks
    reservation-system/       # Hotel/Room/RoomType/Reservation classes done right: a room cannot be double-booked (the guard lives in Room, refuses overlapping stays), dates are half-open [in,out) so a same-day turnover doesn't clash and 2026-02-30 is rejected (integer UTC day-numbers), money as integer cents with the stay total derived (rate × nights), Hotel as Map-keyed aggregate deriving availability/occupancy/revenue on demand; one DOM/IO-free engine behind a CLI+REPL, a live browser booking table, and 52 checks
    company-manager/          # Employee hierarchy done right: abstract base can't be instantiated (nor can a subclass that forgets calculatePay), each subclass pays its own way — hourly with real weekly overtime (40h/wk at 1.5×, settled per week not pooled), salary ÷ periods, manager salary+bonus, executive +profit share — a four-deep chain where super.calculatePay does real work; money as integer cents rounded once, Company as Map-keyed aggregate deriving payroll/headcount/wage-bill and detaching fired reports; one DOM/IO-free engine behind a CLI+REPL, a live browser payroll table + org tree, and 57 checks
    bank-account-manager/     # Account hierarchy done right: abstract base can't be instantiated (nor a subclass missing its policy hooks), each subclass debits its own way through one withdraw() template — checking overdraws to a limit then charges a one-time fee, savings never overdraws but earns interest and caps withdrawals per cycle, business charges a flat per-transaction fee — the rules living in overridable minimumBalanceCents/feeFor hooks; money as integer cents with the balance DERIVED from the ledger (can't drift from the statement) and Bank transfers atomic (debit first, credit only on success); one DOM/IO-free engine behind an ATM CLI+REPL, a live browser teller + statement, and 70 checks
    patient-doctor-scheduler/ # Person→Patient/Doctor hierarchy done right: abstract base can't be instantiated (nor a subclass that forgets role), time as a discrete 16-slot grid (8h / 30min) with every time validated onto it — "09:15" refused not rounded, "17:00" out of hours — so overlap is an integer compare; a Doctor enforces its own two rules (no double-booking, a daily cap ≤16, refused with slots to spare), the Scheduler adds the one a lone doctor can't see (a patient is never in two places at once), booking and reschedule are atomic (every check passes before any write; a move validates its target before freeing the old slot) and a patient's appointments are DERIVED from the doctors' day books; one DOM/IO-free engine behind a day-grid CLI+REPL, a clickable browser day grid, and 77 checks
    family-tree/              # Person + FamilyTree done right: a Person is a frozen value object holding NO relatives — the only stored fact is an atomic parent→child edge, so siblings/grandparents/aunts/cousins are all DERIVED by walking edges (add a relative, every query updates with no stale lists); the tree enforces its own invariants at one connect() chokepoint (no self-parent, no third parent, no duplicate, no stranger, no cycle → CycleError), so a malformed family is unconstructable; and ONE kinship algorithm names every blood relationship — lowest common ancestor + the distance pair (dA,dB) gives sibling/cousin/aunt/removed, sex only picks the word; one DOM/IO-free engine behind a who/rel CLI+REPL, a browser relationship explorer, and 70 checks
  phase2-threading/           # Source 2 (karan/Projects) — Threading category
    download-progress-bar/    # bounded concurrent downloads with a live aggregate progress bar: a pure scheduler drives N workers over a shared queue, progress derived from per-task byte counts, backed by a Node CLI + browser demo + tests
    bulk-thumbnail-creator/   # a fixed worker pool resizes many images at once: a DOM/IO-free pool engine caps concurrency and isolates per-file failures, behind a Node CLI, a canvas browser demo with live worker lanes, and 17 checks
  phase2-web/                 # Source 2 (karan/Projects) — Web category
    page-scraper/             # connect to a site and pull out every link/image: the real work is RFC 3986 §5 reference resolution (parse/remove_dot_segments/merge/recompose), not base+href; a tolerant DOM-free tag scanner (skips script/style, decodes entities, honours <base>, parses srcset); one engine behind a fetch-and-save CLI, a browser demo with a naive side-by-side, and 25 checks led by the RFC §5.4 vectors
    online-white-board/       # draw/note/collaborate: a whiteboard is a vector DOCUMENT not a bitmap (so undo, geometry eraser, PNG+SVG export fall out), freehand smoothed as quadratic Béziers shared by canvas and SVG, and collaboration as a convergence problem — Lamport-clocked op-log replicas converge byte-identical over BroadcastChannel; one engine behind a browser app, a headless CLI, and 45 checks led by the convergence property
    atomic-time-ntp/          # get the EXACT time off the internet = NTP (RFC 5905): the trap is that the server's timestamp is stale on arrival, so four timestamps (T1..T4) give offset θ=((T2−T1)+(T3−T4))/2 and delay δ, cancelling symmetric travel so your wrong clock drops out; plus NTP's 1900-epoch 64-bit fixed-point timestamp with 2036 era-rollover handling; one DOM/socket-free engine behind a real UDP/123 Node client (--demo offline), a slider-driven browser demo + hex packet decoder, and 17 checks led by the RFC §8 worked example
    fetch-current-weather/    # "get the weather for a place" = a 2-step pipeline over a service you don't control: no "weather by name" endpoint, so geocode the (ambiguous) name to coords first, THEN fetch; and the thermometer is the wrong number — wind chill (Environment Canada) and heat index (NWS Rothfusz) give what the air FEELS like, with the real correctness trap being the DOMAIN (wind chill only ≤10°C & wind >4.8km/h, heat index only ≥27°C) so a guarded dispatcher picks wind-chill / heat-index / neither; WMO code 4677 → words+glyph with graceful unknowns, coord rounding as the cache key; Open-Meteo (no key), one DOM/net-free engine behind a zero-dep Node CLI (--demo offline), a live-search browser demo with offline fallback + a feels-like slider lab, and 61 checks on published reference values + a full geocode→forecast round-trip
    scheduled-auto-login/     # log in on a schedule and do something: the ten-liner is wrong three ways, so (against a MOCK site) — "daily at 09:00" is not "now+24h" (recompute the next wall-clock time, strictly-after, with the honest DST caveat); the site says "no", so a session state machine (validity is a function of time; expiry = re-auth not failure) + exponential backoff with jitter (capped, de-synced), transient-failure vs hard-rejection; and redactSecrets keeps the password out of your logs; plus a skip/one/all missed-run policy; injected clock+RNG so one engine backs a browser demo (sim + backoff viz + redaction), a Node CLI (real --live loop, offline --demo), and 68 checks led by three event-by-event scripted simulations — responsibly: real services = official API within ToS, creds from the environment
    ecard-generator/          # generate a digital postcard with a message and image: an e-card only matters if you can SEND it, so the whole card rides in a URL — no server — which drags in the trap that btoa('🎂') (even btoa('é')) THROWS, so UTF-8→base64url by hand with a versioned token that decodeCard rejects on corruption; plus greedy word-wrap that hard-breaks and ellipsis-truncates to a fixed rectangle, and escapeHtml + code-point-capped fields so truncation never splits an emoji; one DOM-free core behind a live-canvas browser UI (presets, pickers, PNG download, share link) and 62 checks led by codec round-trips (emoji/accents/CJK) and bad-token rejection
    content-management-system/ # a CMS like WordPress "easy to install and set up": Flatpress — a flat-file CMS that runs entirely in the browser (localStorage, JSON export/import, open index.html and it works). A CMS turns one person's text into HTML served to everyone, so it's built around that danger: render Markdown WITHOUT an XSS hole (pull code spans out, escape the whole string, then re-emit only the tags we generate — author can't inject a tag we didn't choose), sanitizeUrl as a scheme allowlist that kills javascript:/data:/the java\\tscript: bypass, and slugs that are unique (-2/-3) AND stable (renaming a title never changes a published slug). One dependency-free core behind a three-tab admin (live preview, publish workflow, sandboxed site preview) and 104 checks led by an end-to-end render of a malicious post asserting no <script>/javascript: survives
    web-board-forum/          # a simple message board: a forum looks like two-line CRUD and isn't — the reply tree is stored FLAT (each post keeps a parentId) and the naive "recurse from root" builder breaks three ways, so buildTree re-parents true orphans and cycle-trapped posts to the thread root (seen-set + DFS visited guard) and sorts siblings by (createdAt,id); the index orders by last LIVE activity (a deleted reply must not float its thread, sticky pins above all); and every post is hostile text, so renderBody escapes first then autolinks only http/https anchors it builds itself. One dependency-free core behind a browser UI and 72 checks, plus a Playwright smoke test proving a <script> payload renders inert
    captcha-maker/            # takes text and makes an image for verification: a CAPTCHA looks like "draw wobbly letters, compare strings" and isn't — human-readable vs bot-hostile FIGHT, fixed upstream by a 31-symbol alphabet with every confusable (0/O 1/I/L) removed so normalization only folds case/whitespace; the answer must never reach the client, so a CaptchaStore stands in for the server (issue() returns an opaque token + text to render; the secret stays server-side) with single-use (solved = deleted, no replay), TTL expiry (boundary-tested), and constant-time compare; and a short code with unlimited guesses is no CAPTCHA, so an attempt budget burns the token when spent (even the right answer is then refused). One dependency-free core behind a canvas browser UI and 67 checks, plus a Playwright smoke test proving the answer is nowhere in the DOM
  phase2-files/               # Source 2 (karan/Projects) — Files category
    quiz-maker/               # takes questions from a file, assembles a random quiz, grades it: a Files project built around the file — the parser is forgiving about what doesn't change meaning (trailing spaces, CRLF, blank lines, comments) and strict about what does (option before any question, no correct answer, duplicate option), returning every error with its line number instead of throwing; "a different quiz each time" FIGHTS "grade with an answer key", so the key is produced by the assembler bound to that assembly — letters assigned AFTER the shuffle, correctness recorded then (a test re-runs 25 seeds asserting the key points where the right option landed), made reproducible by a seeded PRNG (mulberry32) so a teacher can reprint; and the student quiz must not carry the answers, so assembleQuiz returns quiz + key as two objects (a test serializes the quiz and asserts "correct" appears nowhere). One dependency-free core behind a browser UI and 91 checks
    sort-csv-utility/         # reads a CSV, sorts its rows by one or more columns, writes the sorted file back: a Files project that lives or dies by handling the file — you can't sort a CSV until you can READ one, so the parser is a character-level state machine (not a comma split) that keeps quoted commas/escaped ""/embedded newlines in one field and absorbs CRLF, a leading BOM, and trailing newlines that must not add a phantom row; "sort by a column" needs to know what the column IS, so each column's type is inferred (all-numeric → number so 10 sorts after 9, all-date → chronological, else natural case-insensitive text so item2 < item10) and blanks always sink; multi-key sort only works if STABLE, so sortRows tie-breaks on the original row index rather than trusting the engine; and the writer is the exact inverse of the reader (quote only when needed, double interior quotes) with a parse→serialize→parse round-trip test asserting byte-identical rows. One dependency-free core behind a browser UI and 51 checks
    zip-file-maker/           # add files, zip them into a real .zip — with NO zip library, the format built from the bytes up: a zip is a binary database of files and three parts are hard — a wrong CRC-32 makes every entry "corrupt" (reflected IEEE, pinned to crc32("123456789")===0xCBF43926), so "zip it up" means actually implementing DEFLATE (LZ77 over a 32 KiB window via a hash chain + fixed Huffman, the gotcha being bits pack LSB-first while Huffman codes are MSB-first so each is bit-reversed) — verified not by self-check but by inflating the output with Node's own zlib; and the container is a graph of little-endian offsets that must all agree (local headers ← central directory ← end-of-central-directory), so buildZip tracks every offset and readZip parses it straight back, with each entry choosing DEFLATE only when it comes out smaller. Archives pass `unzip -t` and extract byte-for-byte; one dependency-free core behind a drag-and-drop browser UI, 28 Node checks, plus a Playwright smoke test building a 69%-smaller zip in-browser
    pdf-generator/            # turn a .txt/.html file (or pasted text) into a real .pdf — with NO PDF library, PDF 1.7 built from the bytes up: a reader walks a PDF by byte offset, so three parts are hard — the xref table is ten-digit absolute offsets that must be exact (one byte off = "damaged"), so buildPdf records each object's offset as it streams and an independent parsePdf walks startxref→xref→objects asserting every offset lands on its "N 0 obj"; "generate a PDF" means laying out the text yourself (PDF has no line breaks), so the engine word-wraps and positions every line using the REAL Adobe AFM advance widths of the 14 standard fonts (nothing embedded), which is what makes right/center/justify — spaces stretched via Tw — land where glyphs actually paint; and strings escape ( ) \, non-ASCII is WinAnsi single bytes (never UTF-8, or offsets drift), and each stream's /Length must be byte-exact. Graded not by self-check but by poppler's pdfinfo/pdftotext (a separate implementation) recovering page count and text in order; a small htmlToText handles the "html file" case with no DOM. One dependency-free core behind a browser UI with a live preview, 54 Node checks, plus a Playwright smoke test building a valid PDF in-browser
    mp3-tagger/               # analyze a batch of MP3s, flag the missing ID3 fields, write clean tags back — with NO tagging library, ID3v1/ID3v2 read+written from the bytes up: three byte-level traps, all in id3-core.js — synchsafe integers store the v2 tag size 7 bits per byte (top bit 0) so it can't contain the MP3 frame-sync, and a naive 32-bit read lands ~11% long ("0,0,2,1" is 257, not 513), so the codec is pinned to hand-computed spec values; every v2 version lays frames out differently (v2.2 = 3-char IDs/3-byte sizes, v2.3 = 4-char/plain 32-bit, v2.4 = 4-char/synchsafe), so readV2 detects the version and aliases old IDs onto modern ones, tested against a hand-built v2.2 tag the writer never emits plus "3/12"→track 3 and "(17)"→genre Rock; and each text frame carries an encoding byte (ISO-8859-1 / UTF-16+BOM / UTF-16BE / UTF-8) that must be honoured or titles become mojibake. The audio is never touched — applyTags slices it out between the existing tags and wraps new ones around it (re-tag replaces, not stacks), with tests asserting byte-identical audio still starting on 0xFF 0xFB. Graded when available by id3v2/ffprobe (separate implementations). One dependency-free core behind a multi-file browser UI with per-file missing-field reports, 61 Node checks, plus a Playwright end-to-end check
    code-snippet-manager/     # save/tag/search reusable code with syntax highlighting — with NO highlighting library, the highlighter a hand-written lexer: a syntax highlighter is a lexer, not a bag of regexes — a // inside a string and a # inside a Python string both look like comment markers and a \bfor\b rule still trips over "formatter"/"information", because the right answer depends on where you already are, so tokenize is one character-level scan trying token kinds in priority order (comment→string→number→identifier→operator), recognising a string whole before looking for a comment inside it and reading each identifier whole before classifying it (tests: "http://x//y" has no comment, a Python string keeps its #, "var information = formatter" has one keyword, tokens rejoin byte-for-byte); highlighting must escape HTML exactly once AFTER tokenizing, or a snippet containing </span><script> is stored XSS, so highlightHtml tokenizes then escapes each token's text once (proven by stripping spans + un-escaping back to the source, and a Playwright check that a <script> snippet never executes); and search must rank (a snippet NAMED parseDate outranks one that only calls it; lang:/tag:/#tag filters compose) while the store never trusts its data (deserialize drops junk records, coerces unknown languages, de-dupes ids, round-trips nasty code byte-exact). One dependency-free core behind a two-pane browser UI with live preview + autosave, 112 Node checks, plus a Playwright end-to-end check
  phase2-databases/           # Source 2 (karan/Projects) — Databases category
    remote-sql-tool/          # run SQL on a REMOTE server = the wire protocol: PostgreSQL v3 hand-written (no pg/libpq, SCRAM-SHA-256 crypto hand-written too). Framing is off-by-four twice (length counts itself not the type byte; StartupMessage has no type byte) over chunked TCP; auth is a protocol not a compare (MD5 salted double-hash; SCRAM four-message PBKDF2 challenge, password never sent, server signature verified back — pinned to the RFC 7677 vector, server side implemented too for a real browser round trip); a DataRow is bytes typed by the RowDescription's OID and NULL (len -1) ≠ '' (len 0). One core drives a browser UI with a live protocol trace, a Node CLI (--demo or real TCP, password from PGPASSWORD), 92 Node checks + a Playwright e2e
    sql-query-analyzer/       # enter a query, run it against a local DB, get told how to make it faster — with NO SQL library (no sql.js/WASM SQLite/parser generator), the whole pipeline hand-written: tokenize→parse(recursive descent→AST)→plan+execute→analyze. SQL is parsed, not split on keywords — a keyword can sit inside a string literal ('see the WHERE clause'), <= is one operator, and a OR b AND c means a OR (b AND c) since AND binds tighter, so there's a real tokenizer (string recognised whole before it looks for keywords) and a precedence-climbing recursive-descent parser (tests: keywords in a string aren't keywords, 'O''Brien' round-trips, 2+3*4==14); "more efficient" is MEASURED not asserted — the executor counts rows examined per operator, so WHERE city='Berlin' full-scans 5000 rows but becomes an index lookup over ~833 once you add the index, and the analyzer computes that before/after from the live data + ships runnable CREATE INDEX DDL, while refusing to promise an index for non-sargable predicates (UPPER(col)=…, LIKE '%x', range on a hash index) and saying why; a join's cost is a product — n×m nested loop collapses to ~n only if the inner side is index-probed on the join key, so the planner picks index-join vs scan-join and suggests the exact inner column (100×1000 join drops from ~100k rows examined to a tenth). One dependency-free core behind a browser UI with result grid, annotated execution plan and one-click Apply-&-re-run suggestions, 69 Node checks, plus a Playwright end-to-end check that applies an index in-browser and watches rows examined fall 5000→833
    tv-show-tracker/          # track shows, where you are in each, when the next episode airs + "about to start" reminders — three traps in one dependency-free core (tv-core.js): episode math across seasons of DIFFERENT lengths (progress is a flat watched-count so next-unwatched crosses S01E13→S02E01 and an empty middle season still lands right — all 42 episodes round-trip absolute↔SxxEyy); airtimes timezone-correct in integer UTC minutes computed from the civil calendar (Hinnant), never the host Date, so "Thu 21:00 ET" and nextAiringFrom(now) are exact (rolls to next week when tonight's slot passed, still catches tonight's on Thursday morning); and "about to start" reminders that fire ONCE — due only inside [airtime−lead, airtime), a fired-key log (showId@airing) so a minute-by-minute scheduler emails once while next week's airing is a fresh key, each naming the channel + episode. Backs a browser UI (Upcoming panel, amber reminder banner, library table with progress bars + one-click +1 ep, a "Now" override, CSV import/export, localStorage), a Node CLI (list/show/watched/next/upcoming/reminders --send/export/import), 188 Node checks + a Playwright e2e
    travel-planner/           # take trip details (where, when, how much) and GENERATE an itinerary of where to go and what to do — three traps in one dependency-free core (planner-core.js): the calendar must tile EXACTLY (N nights = N+1 days partitioned across cities with no gap/overlap, transfer days flagged, dates as contiguous integer epoch-days via Hinnant never the host Date — 200 random trips proven to sum exactly with contiguous city blocks); a split always leaves a remainder that must not vanish (budget across categories / nights across cities / allowance across days by largest-remainder Hamilton in integer cents, summing to EXACTLY the total — $100/3 = 33.34/33.33/33.33, 400-case property test); and "what to do today" is a knapsack with TWO caps at once (hours AND money) where greedy-by-score is provably wrong (one long headliner blocks two short higher-scoring ones), so the day's shortlist is solved to the exact optimum maximising interest-match, no activity repeated across the trip. Honest cost estimate (nightly/day/leg rates) vs the exact budget allowance so "over budget" means something. Backs a browser UI (trip form + interest chips, estimate-vs-allowance bars, day-by-day itinerary with transfer tags, CSV/MD/JSON export, localStorage), a Node CLI (new/set/show/plan --format/cities), 140 Node checks + a Playwright e2e
  phase3-html-css/            # Source 3 (project-based-learning) — HTML and CSS section (vanilla run)
    loading-screen/           # a loading screen is all logic: weighted forward-only progress, framerate-independent display smoothing (proven not to overshoot/reverse/stall), honest ETA, and a min-visible-time anti-flash gate; one engine behind a browser demo (4 spinners, ARIA progressbar) + a Node CLI, 483 checks + a Playwright e2e
    html-calculator/          # NOT eval(): a real immediate-execution state machine (2+3×4=20 not 14, repeated =, contextual %, ± , error state) over decimal-safe arithmetic (0.1+0.2=0.3) with exponential fallback; one DOM-free engine behind a browser keypad + a Node CLI/REPL, 132 checks + a Playwright e2e
    snake/                    # the four traps a "simple" Snake gets wrong: no 180° reversal (vs last MOVE not last key), an input queue so two keys between ticks can't fold you back, tail-chasing is legal (tail isn't solid unless you grow), and O(free) food placement that makes "board full" the win; one DOM/timer-free grid state machine + seeded PRNG behind a browser canvas (keys/WASD/swipe/D-pad, pause, wrap, best score) + a Node CLI with a self-playing bot, 6,200+ checks + a Playwright e2e
    breakout/                 # a 2026-12-10 one-off (Game Dev subsection): 2D Breakout from scratch, NO Phaser — the physics is the whole job and every bit is logic not rendering: a fast ball can't TUNNEL through a brick (each tick sub-stepped to ≤ half the smallest collidable dimension), a brick overlap reflects on the axis of MINIMUM penetration (Minkowski-expanded brick + circle-vs-corner test, so underside flips vy and side flips vx), only the single deepest overlap clears per sub-step so straddling two bricks can't double-count, and the paddle AIMS (exit angle by hit position) with velocity renormalised to constant speed so a corner clip can't change it; one DOM/timer-free continuous-space state machine + seeded PRNG behind a browser canvas (arrows/WASD, space launch/pause, drag-to-steer, best score) + a Node CLI with a board-clearing bot, 128 checks + a Playwright e2e
  phase3-miscellaneous/       # Source 3 (project-based-learning) — Miscellaneous (build-your-own) subsection, pure JS
    web-framework/            # an Express from scratch: route matching as a compiler (:param, *, optional, mount prefix w/ boundary), safe percent-decoding that never throws, ordered middleware + short-circuit, error handling as a second track (next(err) or throw), mounts that rewrite+restore req.url; one http-free engine behind Node's real server (notes JSON API + HTML client, --smoke over real HTTP), 4,500+ checks + a Playwright e2e
    redux/                    # Redux from scratch — the full public API (createStore/combineReducers/applyMiddleware/compose/bindActionCreators) with the invariants a gist skips: reducer-time guards (getState/subscribe/dispatch throw while reducing; isDispatching resets in finally), copy-on-write listeners (unsubscribe mid-notification can't skip/crash), combineReducers that keeps state identity when unchanged + rejects undefined slices, applyMiddleware as a dispatch-rewriting enhancer (late-bound dispatch, thunk in one line); one DOM-free module (CommonJS + window.Redux) behind a browser counter+todo demo (DOM is a pure fn of getState) + a Node CLI todo app w/ undoable enhancer (--smoke), 9,600+ checks + a Playwright e2e
    vdom/                     # a Virtual DOM from scratch — h() hyperscript (flattens arrays, drops null/false children, lifts key), createElement, a changed()-driven patch that reuses same-type nodes, a positional child diff that removes from the end first (no index-shift bug) + a keyed diff that moves nodes on reorder via insertBefore, central prop/event/boolean/style handling (listeners add+remove, no double-bind), a createApp state→view→patch loop; the core never touches document — it talks to an injected DOM, so it ships an in-memory MiniDOM making the whole reconciler unit-testable headless, plus renderToString for SSR; ~4,000 checks (fuzz: random trees patched byte-identical to a fresh rebuild; keyed shuffle runs assert order + node reuse) behind a browser counter+keyed-todo demo w/ a live DOM-op counter + a Node CLI (SSR/reconcile/app-loop) + a Playwright e2e that checks the DOM, live state and node identity agree
    graphql-realtime/         # the AWS GraphQL entry, reimplemented with NO AWS and NO libraries: a real GraphQL engine (lexer, recursive-descent parser w/ queries/mutations/subscriptions, aliases, typed variables+defaults, fragments; executor w/ variable substitution, nested/async resolvers, selection-set projection; async PubSub bus) + the WebSocket wire protocol from scratch — not even crypto (pure-JS SHA-1+base64 for the Sec-WebSocket-Accept handshake, a streaming frame codec w/ FIN/opcodes/7-16-64-bit lengths/client-mask-reversal/chunk-reassembly) + a realtime server over Node http/net speaking graphql-transport-ws (subscriptions push on each publish) w/ a from-scratch client; a chat domain where postMessage publishes to messageAdded; 189 checks (SHA-1 cross-checked vs crypto, frame round-trips at every length boundary, a real server+client round-trip over TCP) behind a self-contained browser chat demo (live subscription feed + query console + bot) + a Node CLI (node cli.js net drives the real server) + a Playwright e2e where a browser's native WebSocket completes the handshake against the hand-written server
  phase4-build-your-own-x/    # Source 4 (build-your-own-x) — pure-JS, verifiable-in-run categories
    regex-engine/             # a from-scratch regular-expression engine that is a REAL NFA simulator, not a RegExp wrapper and not a backtracker: a recursive-descent parser → AST, Thompson's construction → a flat instruction program (char/any/class/save/split/jmp/assert/match), and Pike's VM simulating every thread in lock-step with its capture slots, so matching is LINEAR in input length and `(a+)+$` can't blow up (the famous ReDoS pattern that hangs backtracking engines runs in <1ms here — asserted); split-ORDER alone encodes greedy/lazy + leftmost-first, no backtracking logic; supports greedy/lazy quantifiers, {m,n}, alternation, capturing/non-capturing/named groups, [classes], \d \w \s, ^ $ \b anchors, escapes, i/g/m/s flags, behind a RegExp-shaped match/test/findAll/replace/split (backreferences deliberately omitted — not regular — which is what buys the linear-time guarantee); one DOM/IO-free core (CommonJS + window.RegexEngine) behind a browser playground (live match highlighting + capture-group table) + a grep-style Node CLI + 183 unit assertions incl. DIFFERENTIAL tests vs the host RegExp + a Playwright e2e (15 checks driving the playground)
    template-engine/          # a logic-ful template engine that is parsed & interpreted, never eval-ed: a tokenizer, a Pratt expression parser (literals, member/index access, arithmetic, comparison, boolean logic, `in`, array literals, a `|` filter pipeline), a statement grammar ({{ }}/{{{ }}}, if/elif/else, for…else w/ a `loop` helper, set, {% include %} partials, comments, {%- -%} whitespace trim), autoescaping on by default + ~20 built-in filters, and an Environment for named templates/includes/shared filters; one DOM/IO-free core (CommonJS + window.Template) behind a browser playground (live editor + sandboxed preview) + a Node CLI (file/stdin/--set/partials) + 164 unit assertions + a Playwright e2e (12 checks driving the playground)
    json-parser/              # a from-scratch JSON parser & serializer that NEVER calls JSON.parse/JSON.stringify/eval: a lexer emitting positioned tokens (strings w/ all escapes + \uXXXX surrogate pairs, the full RFC 8259 number grammar, true/false/null), a recursive-descent parser (parseValue/parseObject/parseArray mirroring the grammar) into JS values, strict rejection of trailing commas/leading zeros/.5/unquoted keys/single quotes/NaN/comments/raw control chars/trailing garbage, and the standard reviver; a serializer reimplementing ECMA-262 SerializeJSONProperty (toJSON hooks, function/allowlist replacer, numeric-or-string indent, undefined→gap-vs-null, non-finite→null, cycle detection, a sortKeys canonical mode); PRECISE parse errors (1-based line/column + caret) and an RFC 6901 JSON Pointer resolver; one DOM/IO-free core (CommonJS + window.JSONEngine) behind a browser playground (live format/minify/sort, error caret, pointer resolver) + a jq-lite Node CLI + 170 unit assertions incl. DIFFERENTIAL tests vs the host JSON and a 300-case fuzz requiring byte-for-byte agreement + a Playwright e2e (18 checks driving the playground)
    mini-lang/                # Mica — a small dynamically-typed programming LANGUAGE from scratch, NO eval/new Function/deps: a hand-written lexer (positioned tokens, # // /* */ comments, string escapes incl \u), a PRATT precedence-climbing parser (statements by recursive descent, expressions by binding power — one line of precedence table, not one rule per level) → a tagged-object AST, and a TREE-WALKING interpreter over a parent-linked Environment chain so functions are real lexical CLOSURES (a makeCounter() keeps private mutable state; two counters are provably independent — asserted); numbers/strings/bools/nil/arrays/first-class fns, let + assignment (= and += -= *= /=), if/else + while + C-style for + break/continue + return, short-circuiting &&/|| that return operands, deep array ==, negative indexing + index assignment, recursion w/ call-site arity checks; return/break/continue are thrown SIGNALS caught in the evaluator (keeps expression eval clean), a step-limit guard stops while(true){}, and every stage emits a caret-annotated MicaError (line+column); builtins print/len/push/pop/str/num/type/floor/ceil/round/abs/sqrt/min/max/upper/lower/split/join/slice/range/clock; one DOM/IO-free core (CommonJS + window.Mica) behind a browser playground (editor + runnable examples + error caret) + a Node CLI (file / -e / --demo / --tokens / --ast / REPL) + 128 unit assertions (incl. whole programs: FizzBuzz, a map/filter/reduce written IN Mica, a memoized fib) + a Playwright e2e (25 checks driving the playground)
    physics-engine/           # Pop — a 2D rigid-body PHYSICS ENGINE from scratch, NO deps/DOM-in-core/game library, just linear algebra: Vec2/Mat2 primitives; two convex shapes (Circle, convex Polygon, Box helper) whose mass/centre-of-mass/MOMENT OF INERTIA are DERIVED from geometry+density (solid disk ½mr²; a polygon integrates area/centroid/second-moment over its edges and recenters on its centroid — a box lands on the textbook m(w²+h²)/12, asserted); collision DETECTION via the SEPARATING AXIS THEOREM giving a contact manifold (normal + penetration + up to 2 points) for circle/circle, circle/polygon and polygon/polygon (reference/incident-face Sutherland–Hodgman clipping) behind a cheap AABB broadphase; collision RESOLUTION by SEQUENTIAL IMPULSES — mixed restitution, COULOMB friction (static+dynamic), full angular terms at the contacts, a resting-contact restitution cut-off (no jitter), Baumgarte positional correction w/ slop; a World stepping with semi-implicit (symplectic) Euler that is DETERMINISTIC (identical inputs → bit-identical state, asserted); no host oracle so tests assert PHYSICAL INVARIANTS (exact geometry, momentum conservation, no-energy-created ceiling for elastic hits, bounce height ordered by restitution, friction decelerates a slide, towers/pyramids stay standing, dropped balls rest ON the surface, deep overlaps relax not NaN); one DOM/IO-free core (CommonJS + window.Physics) behind a canvas playground (box tower / pyramid / bouncing balls / elastic pair / mixed rain, click-to-spawn, live contact points + normals) + a Node CLI (--demo / --scene / --steps / --trace / --json / --verify) + 67 unit assertions + a Playwright e2e (20 checks driving the canvas)
    chip8/                    # Blip — a CHIP-8 EMULATOR / virtual machine from scratch, NO deps/eval/new Function: a fetch-decode-execute core running ALL 35 opcodes (decode on the top nibble) incl. the subtle ones tutorials skip — 8XY4 carry + 8XY5/8XY7 borrow (VF = not-borrow), the VF-AS-DESTINATION edge case (the flag wins over the arithmetic result, as on real hardware), DXYN XOR sprite draw w/ a collision flag + edge clipping, FX33 BCD, FX29 hex-font lookup, FX0A BLOCKING on a key; the 4 KB memory map (font @0x050, program @0x200), 16 registers + I, the call stack, and the 60 Hz delay/sound timers are modelled, and the famous interpreter QUIRKS (shift, load/store, jump, FX1E overflow) are SWITCHABLE to match either the original COSMAC VIP or CHIP-48/SCHIP; ships a hand-written TWO-PASS ASSEMBLER (labels, .org, .db, every standard mnemonic) + a disassembler that round-trips; a CPU emulator has a clean oracle (opcodes are exactly specified) so 105 unit assertions compute expected register/memory/display state BY HAND per instruction, check the assembler's EXACT bytes for all 35 mnemonic forms, round-trip the disassembler, and run known-answer programs (a loop summing 1..10 to 55; a BCD render of 137); one DOM/IO-free core (CommonJS + window.Blip) behind a canvas playground (scaled 64×32 display, clickable + keyboard hex keypad, an assembler editor w/ six example programs, live register/disassembly panels) + a Node CLI (--demo / --run a ROM / --asm / --dis / --trace) + a Playwright e2e (18 checks driving the playground)
    git/                      # Twig — a content-addressable VERSION CONTROL SYSTEM (mini-git) from scratch, NO deps/eval/new Function: a from-scratch SHA-1 (FIPS 180-4 — 512-bit block compression, 80-round schedule, length padding across the block boundary) feeds git's EXACT object framing ("<type> <len>\0<content>"), so Twig's object ids ARE real git ids — it reproduces the entire Pro Git "Git Objects" chapter bit-for-bit (empty blob e69de29b, "version 1\n"/"version 2\n"/"new file\n" blobs, the trees d8329fc1 & 0155eb42) + the universally-known empty-tree 4b825dc6; blobs/trees/commits over a content-addressed store (idempotent, short-id resolution); trees nested from a/b/c.txt paths with git's exact entry SORT RULE (a dir sorts as if it ended in "/" so ids match); commits + a DAG (parent links, log ancestry walk, MERGE-BASE/lowest-common-ancestor, fast-forward detection); refs/branches + a symbolic-or-detached HEAD; a staging INDEX; an LCS line DIFF; and a THREE-WAY MERGE that combines disjoint changes and falls back to a per-file diff3-style content merge writing real <<<<<<< / ======= / >>>>>>> conflict markers; the oracle is PUBLISHED HASHES so 94 unit assertions anchor on git's documented ids, NIST SHA-1 vectors (incl. the one-/two-block padding boundary), and hand-computed diff/merge/ancestry; one DOM/IO-free core (CommonJS + window.Twig) behind a browser playground (live blob ids, add/commit, branch/checkout restoring the tree, merge w/ conflict markers, click-to-cat-file, a commit graph w/ HEAD highlighted, a "matches real git" anchor badge) + a Node CLI (init/hash-object/add/commit/log/status/cat-file/ls-tree/branch/checkout/diff/merge, --demo) + a Playwright e2e (21 checks driving the playground)
    keg/                      # Keg — a log-structured KEY→VALUE STORE / database from scratch (the Bitcask model), NO deps/eval/new Function, one Uint8Array+DataView core that runs unchanged in Node AND the browser: "the log IS the database" — every write is a pure APPEND of a self-describing record (crc32 · flags · tstamp · keyLen · valLen · key · value, big-endian) to one immutable log, and an in-memory hash index (the KEYDIR) maps each live key to the byte offset of its newest value, giving O(1) reads (one index hop + one slice) and O(1) sequential writes; overwrites leave the old record behind as garbage (dead-byte accounting + write-amplification stat) and DELETES append a TOMBSTONE; recover() rebuilds the whole keydir PURELY from the raw log bytes (last-write-wins, honouring tombstones, stopping at a torn tail that fails its per-record CRC-32 — a crash can only ever lose the record in flight), and compact() rewrites the log with only the latest live record per key while preserving every live get; the oracle is TWO published facts — CRC-32/ISO-HDLC check vectors (crc32("123456789")===0xCBF43926) AND "a KV store IS a Map", so the 51-assertion suite is anchored by a MODEL-BASED PROPERTY TEST (4000 random put/delete ops vs. a real Map, agreeing after every op, after recover() from the bytes, and after compact()); one DOM/IO-free core (CommonJS + window.Keg) behind a browser playground (write console, live keydir table, the append-only log drawn record-by-record as live/superseded/tombstone, a raw-byte hex view, crash-&-recover + compact buttons, a live CRC integrity-oracle badge) + a FILE-BACKED Node CLI (init/put/get/del/keys/dump/stats/compact/demo) that recover()s from keg.log on EVERY invocation so each command exercises real crash recovery + a Playwright e2e (25 checks driving the playground)
    husk/                     # Husk — a POSIX-style SHELL from scratch, NO deps/eval/new Function, one DOM/IO-free core that runs unchanged in Node AND the browser: a line flows through all five stages by hand — a LEXER (single quotes literal, double quotes expand-but-don't-split, backslash escapes, the operators | && || ; > >> < by longest-match, # comments, \-newline continuations, words emitted as quoting-tagged FRAGMENTS); a RECURSIVE-DESCENT PARSER with correct precedence (a && b | c parses as a && (b | c)) over list → and-or → pipeline → command, pulling out leading NAME=value ASSIGNMENTS and redirections; EXPANSION tracking two flags per character so $x field-splits where "$x" does not, plus tilde→$HOME, $?, ${VAR}, quote removal and pathname GLOBBING (*/? matched & sorted against the filesystem, literal-on-no-match); an in-memory VFS; and an INTERPRETER that wires a pipeline's stdout→stdin, reads/writes VFS files for < > >>, short-circuits && || ; on $?, and scopes FOO=bar cmd to one command; ~25 BUILTINS (echo printf pwd cd ls cat export unset env mkdir rm touch wc grep head tail rev sort uniq seq tr test/[ true false exit help) run real one-liners like `cat fruits.txt | sort | uniq -c`; the oracle is POSIX ITSELF, so the 80-assertion suite is anchored entirely to HAND-COMPUTED expected token lists, parse trees, expansion results and exact program output (echo '$HOME'→$HOME, unquoted $x splits where "$x" doesn't, false||echo hi runs the RHS, an unknown command exits 127) + a golden end-to-end transcript; one core (CommonJS + window.Husk) behind a browser playground (an interactive TERMINAL with command history, live lexer/AST inspectors that light up as you type, the VFS tree and environment rendered live, a POSIX behaviour-oracle badge) + a headless Node CLI (interactive REPL, -c '<cmd>', run a script file, --tokens/--ast inspectors, --demo walkthrough) + a Playwright e2e (16 checks driving the playground)
    cog/                      # Cog — a stack-based BYTECODE VIRTUAL MACHINE from scratch, NO deps/eval/new Function, one DOM/IO-free core (plain arrays + DataView) running unchanged in Node AND the browser: a three-piece toolchain where an ASSEMBLER turns human-readable assembly into real BYTECODE (one opcode byte + fixed-width LITTLE-ENDIAN int32 operands) in the classic TWO PASS (lay out instructions recording label addresses, then emit bytes resolving label references); a DISASSEMBLER turns those bytes back into assembly with numeric jump targets so assemble(disassemble(code)) is BYTE-FOR-BYTE identical; and a VM executes the bytecode on an OPERAND STACK with a CALL STACK of frames, one instruction at a time so it can be single-stepped; the 28-opcode ISA covers stack shuffles (PUSH POP DUP SWAP OVER), arithmetic (ADD SUB MUL DIV MOD NEG, TRUNCATING TOWARD ZERO like C), comparisons/logic, absolute jumps (JMP JZ JNZ), PER-FRAME local slots (LOAD/STORE) and SUBROUTINES (CALL addr,argc pops args into a fresh frame and jumps; RET restores the caller and pushes the result) — enough for recursive factorial/Fibonacci and counted loops; the 81-assertion suite is anchored to OBJECTIVE oracles throughout (byte encoding asserted byte-for-byte PUSH 6→01 06 00 00 00, the disassembly round-trip, DIV/MOD truncation across all four sign combinations, per-frame local scoping, and whole programs computing HAND-COMPUTED numbers 6×7=42, Σ1..100=5050, 10!=3628800, fib(20)=6765, gcd(48,36)=12) plus the full assembler/runtime error paths; one core (CommonJS + window.Cog) + a shared examples.js behind a browser playground (an assembly editor with live disassembly/hex views and a SINGLE-STEP DEBUGGER showing the operand stack, locals and output move instruction by instruction, over an in-browser result-oracle badge) + a headless Node CLI (--demo, run, dis, hex, a per-step trace, ops, -e) + a Playwright e2e (18 checks driving the playground)
    sift/                     # Sift — five PROBABILISTIC DATA STRUCTURES from scratch, NO deps/eval, one DOM/IO-free core (typed arrays + pure arithmetic) running unchanged in Node AND the browser, over two hand-written 32-bit hashes: MurmurHash3 (verified against PUBLISHED test vectors — murmur3("",1)=0x514E28B7, murmur3("test",0)=0xBA6BD213, the quick-brown-fox vector) and FNV-1a, combined by KIRSCH–MITZENMACHER double hashing so k indices come from two hashes; BLOOMFILTER sizes to the textbook optimum (m = -n ln p/(ln2)², k = (m/n)ln2) and is PROVEN to have ZERO false negatives (insert 5000, query 5000, misses asserted 0) with a measured false-positive rate tracking (X/m)^k; a COUNTING variant adds delete(); COUNTMINSKETCH (d×w counters, count = row minimum) is PROVEN to NEVER underestimate over a 60000-event stream counted exactly with a Map, worst overcount within the proven ε·N bound; HYPERLOGLOG (2^p one-byte registers, harmonic-mean estimator + small-range linear counting + large-range corrections) estimates distinct counts within ≈1.04/√m error in FIXED memory and merges by register-wise max; MINHASH (k-minimum signatures) estimates Jaccard similarity — each checked against the EXACT answer from a plain Set; the 54-assertion suite is anchored to objective oracles (published hash vectors, exact Set/Map truth, proven error bounds) with deterministic inputs; one core (CommonJS + window.Sift) behind a browser playground (live Bloom/Count–Min/HLL/MinHash widgets, a bit-array visualiser, an in-page guarantee-oracle badge) + a headless Node CLI (--demo tour + bloom/cms/hll/minhash/hash commands printing each estimate beside the exact answer and memory saved) + a Playwright e2e (15 checks driving the playground)
PROGRESS.md           # the routine's source of truth
README.md             # this file
```

## Running an app

Most projects are dependency-free static apps. Open any project's `index.html`
in a browser:

```bash
open projects/1-beginner/bin2dec/index.html
```

A few Tier 2 ideas are inherently command-line tools. The **Calculator CLI**,
for example, ships a real dependency-free Node script *and* a browser terminal
that runs the same engine:

```bash
node projects/2-intermediate/calculator-cli/calc.js add 2 3 5   # -> 10
open projects/2-intermediate/calculator-cli/index.html          # same engine, in the browser
```

The **Chrome Theme Extension** ships a browser-based theme customizer (open its
`index.html`) *and* a real, loadable MV3 extension in its `extension/` folder —
load it via `chrome://extensions` → Developer mode → Load unpacked.

The **QRCode Badge Generator** vendors the `qrcode-generator` NPM package (the
one its spec calls for) alongside the app, so it produces genuinely scannable QR
badges with no build step and no network access.

The **Regular Expression Helper** keeps its matching logic in a pure,
DOM-free module (`regex-core.js`) and ships a dependency-free, Jest-compatible
test suite for it — run it standalone with `node`:

```bash
node projects/2-intermediate/regexp-helper/tests.js   # -> All 15 tests passed.
```

The **Sales Receipts App** is a frontend point-of-sale terminal that saves each
finished sale into the browser's own **IndexedDB** — no server, no accounts,
fully offline. Its cart and money logic is kept pure (integer cents, immutable
updates) in `receipt-core.js`, separate from the DOM and from storage, so it
ships its own dependency-free, Jest-compatible test suite:

```bash
node projects/2-intermediate/sales-receipts-app/tests.js   # -> All 16 tests passed.
```

The **Sports Bracket Generator** draws a full single-elimination bracket from a
team count, seeds it with the standard recursive order, hands out first-round
byes for odd/non-power-of-two counts, and lets you click a team to advance them.
All of the seeding and advancement logic is pure and DOM-free in
`bracket-core.js` (immutable `setWinner`, no `Math.random()`), with its own
dependency-free test suite:

```bash
node projects/2-intermediate/sports-bracket-generator/tests.js   # -> All 19 tests passed.
```

The **String Art** app animates a multicolored line that bounces around the
canvas and leaves a fading ripple behind it — pure Canvas 2D, no animation
library (a spec constraint). All the geometry (wall reflection, speed-preserving
angle jitter, the trail fade curve) lives in a pure, DOM-free `stringart-core.js`
whose randomness is injected, so it ships a deterministic, dependency-free test
suite that drives 5000 steps and asserts the line never leaves the bounds:

```bash
node projects/2-intermediate/string-art/tests.js   # -> All 14 tests passed.
```

The **This or That Game** shows two images and records which one you prefer, then
slides in a fresh pair — with a live **Top 10 leaderboard** of the most-voted
images (a spec bonus). With no network allowed, each image is a deterministic SVG
built from a hash of its id, and votes persist to `localStorage` as the offline
stand-in for the spec's "store voting data in a database". All the pairing, vote
tally, and leaderboard logic is pure and DOM-free in `thisorthat-core.js` (rng
injected), with its own dependency-free test suite:

```bash
node projects/2-intermediate/this-or-that-game/tests.js   # -> All 15 tests passed.
```

The **Timezone Slackbot** mocks a Slack `/tz name name …` command: it replies
with an alternating-row table of each teammate's local time, timezone
abbreviation (the spec bonus), and UTC offset. The whole logic layer —
command parsing, case/`@`-tolerant lookup, and the day-crossing local-time math
that emits `(+1d)`/`(-1d)` markers — lives in a DOM-free `tz-core.js` with the
"current moment" injected as an argument, so it stays fully deterministic and
ships its own dependency-free test suite:

```bash
node projects/2-intermediate/timezone-slackbot/tests.js   # -> 39 passed, 0 failed.
```

The **To-Do App** is the classic list: add items, check them off, edit them
inline (double-click or ✎), delete them, and filter between **All / Active /
Done** with live counts — plus a "time ago" stamp on each item. It's fully
offline, persisting to `localStorage` so the list survives closing the tab (the
spec's core requirement). Every rule — add/toggle/edit/delete, the three filter
views, the timestamp label, and validating data read back from storage — lives
in a pure, immutable, DOM-free `todo-core.js` with the clock and ids injected,
so it ships its own dependency-free test suite:

```bash
node projects/2-intermediate/todo-app/tests.js   # -> 42 passed, 0 failed.
```

The **Voting App** — the Tier 2 finale — is a live poll: each option carries a
**Vote** button, and clicking one instantly re-tallies counts, percentage bars, a
running total, and a highlighted leader (or a called tie). You can add options
and reset votes, and the whole poll persists to `localStorage` (the spec's
"persist items and votes" bonus, client-side). All the rules — slug-based
de-duplication, voting, totals, percentages, stable most-voted-first ranking with
insertion-order tie-breaks, leader/tie detection, and recovering a poll from
corrupted storage — live in a pure, immutable, DOM-free `voting-core.js` with its
own dependency-free test suite:

```bash
node projects/2-intermediate/voting-app/tests.js   # -> 44 passed, 0 failed.
```

The **Battleship Bot** opens Tier 3 (Advanced). Its spec calls for a **Discord
bot** you play Battleship against in chat; with no network here, the app is a
faithful **Discord-style chat simulator** speaking the same `bb help` / `bb
start` / `bb shoot r,c` / `bb surrender` grammar. After every shot the bot posts
the board as a coloured **graphical card** (the spec's bonus) and congratulates
you when the 17th and last ship-cell falls. The whole game engine *and* the bot's
command layer are pure and DOM-free in `battleship-core.js` — fleet placement
takes an injected rng, and `handleCommand` is a pure reducer over
`(session, text)` — so it ships a deterministic test suite that plays seeded
games to completion:

```bash
node projects/3-advanced/battleship-bot/tests.js   # -> All 2397 tests passed.
```

The **Boole Bots Game** is a playable lesson in Boolean logic. You configure up
to four bots — each with a value (`0`/`1`) and an operation (`AND`, `OR`, `XOR`,
`NOT`) — and set them loose in a canvas arena. When two bots collide, each
applies its own operation to `(self, opponent)`; resolve to `0` and you vanish,
`1` and you fight on, matching results tie. It has the full spec game window
(config panel with duplicate-name errors, leaderboard with highest-win
highlighting, battle log, per-second clock) and every listed bonus (diagonals,
custom arena sizes, icon palette). All the combat and physics live in a pure,
DOM-free `boole-core.js` (rng injected) — which also detects the deadlock where
two always-`1` bots would tie forever and ends it as a draw — so it ships a
deterministic test suite that runs the full truth tables, all 64 collision
combinations, and 200 seeded battles:

```bash
node projects/3-advanced/boole-bots-game/tests.js   # -> All 128 tests passed.
```

The **Calendar** is a month-view scheduler. Click a day to add an event, click
an event to edit it, **drag an event chip onto another day** to reschedule it
(the spec's drag bonus), and give any event a **reminder** that pops a toast when
it comes due. There's a light/dark theme toggle (remembered) and everything
persists to `localStorage`, so the calendar survives a reload. All the date maths
(leap years, month wrapping, the 7-column grid), immutable event
create/edit/delete/move, and the reminder-due logic live in a pure, DOM-free
`calendar-core.js` — timezone-independent because timestamps are computed over
wall-clock components with `Date.UTC` and "now" is injected — so it ships a
deterministic test suite whose storage tests even recover a corrupted store
event-by-event instead of wiping it:

```bash
node projects/3-advanced/calendar/tests.js   # -> All 94 tests passed.
```

The **Calorie Counter** searches a database of 135 common foods for their
portion size and calories. Type a food, hit **Search**, and browse ranked
matches in a scrollable panel capped at 25 rows with a **Load more** button for
the rest (the spec's paging bonus), a live match count, and **wildcards** —
`app*` matches *apple* but not *pineapple*, `*nut` matches *peanut*, `b?n`
matches *ban*. **Clear** resets everything, and empty or no-match searches raise
a warning. The canonical data is a plain `foods.json`; `foods-data.js` is a
build-time mirror of it so the page also runs from `file://`. All the search,
wildcard-to-regex, ranking, and paging logic is pure and DOM-free in
`calorie-core.js`, which also validates the dataset, so it ships a
dependency-free test suite:

```bash
node projects/3-advanced/calorie-counter/tests.js   # -> 42 passed, 0 failed.
```

The **Chat App** is a multi-user chat interface. Pick a username, send a
message, and it lands in the chat box as **`Username: Message`** — the spec's
MVP. Its headline bonus is *real-time visibility across all connected users*,
which normally means a WebSocket server; with nothing to run one against, the app
makes **every open browser tab a connected user** and delivers each message
instantly over `BroadcastChannel`, so you can open two tabs and watch two people
talk. `localStorage` is the persistent database (a corrupt store recovers to
empty), a heartbeat drives a live **"N tabs connected"** presence readout, and
joining posts a **join notification** to everyone else. It also does the rest of
the bonus list — **channels** (Slack-style rooms), **private messages**
(`/msg user text`, with `"quoted names"`), inline **links and images**, and an
**emoji** picker with `:shortcode:` expansion. All the rules — username and
channel validation, the slash-command parser, and the token parser that splits a
message into safe text / link / image / mention nodes (so user text is never
rendered as HTML) — live in a pure, DOM-free `chat-core.js`, so it ships a
dependency-free test suite:

```bash
node projects/3-advanced/chat-app/tests.js   # -> 74 passed, 0 failed.
```

The **Contribution Tracker** records charitable giving and rolls it up into a
dashboard. A nav-bar **hamburger menu** switches between a **Transactions**
ledger, a **Dashboard**, and an **About** page (with a footer on every one). On
the Transactions page an input panel (date, payee, amount, memo) with **Clear**
and **Add** validates into a single **consolidated error box**; every ledger row
has **Modify** (which loads the row back and relabels Add → Modify) and
**Delete** (which pops a **Cancel / Okay** confirmation). The bonus list is all
there too — a **date picker**, **alternating row colors**, **sortable columns**,
and **CSV / JSON / Print-to-PDF** export. The Dashboard draws hand-rolled **SVG**
charts: contributions by month, total by year colored by direction, and cards
for year-over-year change and averages. The spec has two hard rules and the
build follows both: **money maths are done by hand in integer cents** (so
`0.1 + 0.2` drift is impossible — there's a test pinning it), and because
*"transactions must not be maintained in local storage"* the ledger lives in an
**IndexedDB** database with file export, never `localStorage`. All the money
parsing, validation, immutable ledger ops and analytics live in a pure, DOM-free
`contrib-core.js`, so it ships a dependency-free test suite:

```bash
node projects/3-advanced/contribution-tracker/tests.js   # -> 82 passed, 0 failed.
```

The **Instagram Clone** ("Instagage") is a full-stack MVP collapsed into one
serverless page. You **register or log in** (accounts store a *salted password
digest*, never plaintext; you can log in by username or email), **upload photos**
with captions by picking or dragging a file, get a **profile grid** of your
uploads with post/follower/following counts, **follow other users**, and see a
**Home feed** of the accounts you follow (newest first) plus a bonus global
**Explore** feed, a **People** directory, and **likes**. The spec asks for a
MERN/MEAN server that stores images in a database; with no build step allowed,
the routine keeps that *shape* — `createApp(store)` stands in for the Express API,
an injectable **store** (`localStorage`) stands in for MongoDB, and images are
held as **data URLs**. All of it — validation, salted hashing, the follow graph,
and the derived feeds — lives in a DOM-free `instagram-core.js` with a
dependency-free suite:

```bash
node projects/3-advanced/instagram-clone/tests.js   # -> 56 passed, 0 failed.
```

The **GitHub Timeline** turns any GitHub username into a shareable, year-by-year
**timeline of that user's public repositories**, each annotated with its name,
creation date, and description on a real vertical timeline (spine + nodes) — the
kind of thing you could send a prospective employer. You **type a username** and
hit **Generate**; the page calls the public GitHub REST API with `fetch`, keeps
**only public repos** (per the spec), sorts them by creation date, and groups
them by year. Bad input and API errors surface as a **warning** — validation runs
*before* the network (GitHub's own username rules), a `404` becomes *"No GitHub
user by that name."*, and a `403` becomes a rate-limit notice. The bonus feature
is there too: a **per-year bar chart** tallying how many repos were created each
year, plus optional **Include forks** and **Newest/Oldest** controls. Every value
from GitHub is written with `textContent`, never `innerHTML`. All the rules —
validation, `normalizeRepo`, ordering, the year tally, and the HTTP-status-to-
warning mapping — live in a DOM-free `timeline-core.js` with a dependency-free
suite:

```bash
node projects/3-advanced/github-timeline/tests.js   # -> 61 passed, 0 failed.
```

The **Kudos Slackbot** lets a team recognize each other's effort with a
`/kudo` slash command — and, unlike a nice message in a busy channel, the
recognition doesn't scroll away. It's a **self-contained mock of a Slack
channel**, so you can drive the whole command surface right on the page: `add`
a kudo for a teammate, `list` the latest (or `*` for all), filter to one person
with `user @grace`, `replace`/`delete` your own (those two are **author-scoped**
— only the giver can change a kudo, which you can see by switching who you're
*"posting as"* in the sidebar), and rank everyone with the bonus `top`
leaderboard. All the behaviour — user-id normalization (including Slack's
`<@U…|label>` mention encoding), command parsing, the author-only rules, and the
leaderboard sort — lives in a DOM-free `kudos-core.js` with an **injected clock
and id counter**, so a real Slack app would just be a thin adapter over the same
tested engine. Dependency-free suite:

```bash
node projects/3-advanced/kudos-slackbot/tests.js   # -> 88 passed, 0 failed.
```

The **Movie App** is a poster-wall movie browser: the homepage shows the latest
releases newest-first, you **scroll to load more** (an `IntersectionObserver`
sentinel pages in the next batch and de-dupes by id), and any poster opens a
**detail page** with the rating, vote count, runtime, genres, synopsis, and cast.
The bonus **watchlist** and per-movie **reviews** persist in the browser
(localStorage) — no login needed. It runs with **zero setup** on a bundled
sample catalog and switches to **live [TheMovieDB](https://www.themoviedb.org/)**
the moment you paste an API key (kept in your browser only). As always, the rules
— API URL building, record normalization (including the `id: 0` edge case),
newest-first sorting, page de-duplication, rating/runtime formatting, and the
immutable watchlist logic — live in a DOM-free `movie-core.js`. Dependency-free
suite:

```bash
node projects/3-advanced/movie-app/tests.js   # -> 90 passed, 0 failed.
```

The **MyPodcast Library** keeps a personal collection of Podbean podcasts. The
**"+ Add a new podcast"** panel **validates** that a URL is a real Podbean
podcast page (the `podcast-detail/…` path or a `*.podbean.com` show subdomain)
and surfaces a **404** for a dead link before saving. Each saved show lists its
**recent episodes** in a sortable table where you **heart** favourites (which
float to the top), give a **five-star rating** (click to fill left-to-right,
click the top star to deselect), and attach freeform **hashtags** you can
**search across the whole library**. Everything persists in the browser
(localStorage). The spec builds this by scraping Podbean with Puppeteer; since
this repo is all static serverless apps, the "fetch a podcast by URL" step is
emulated by a bundled sample set shaped exactly like a scrape's output — so
swapping in a real scraper never touches the engine. As always the rules — URL
validation, record normalization, favourite/rating/hashtag logic, ordering, and
cross-library search — live in a DOM-free `podcast-core.js`. Dependency-free
suite:

```bash
node projects/3-advanced/mypodcast-library/tests.js   # -> 109 passed, 0 failed.
```

The **NASA Exoplanet Query** app searches a snapshot of NASA's archive of
confirmed exoplanets. Pick one or many values across four dropdowns — **year of
discovery, discovery method, host name, discovery facility** — and it returns a
**sortable table** of matching planets, with each **host name linking out** to
NASA's Confirmed Planet Overview page (the spec's bonuses). Matching is **OR
within a box, AND across boxes**, and searching with nothing selected raises an
error instead of dumping the archive. The spec loads the live ~4,000-row CSV;
with no network here the data is a bundled snapshot of real exoplanets written as
the same archive CSV text, so the engine's RFC-4180-ish CSV reader runs on
genuine formatting. All the rules — CSV parsing, option lists, the query
semantics, stable sorting, and the overview-URL builder — live in a pure,
DOM-free `exoplanet-core.js`. Dependency-free suite:

```bash
node projects/3-advanced/nasa-exoplanet-query/tests.js   # -> 386 passed, 0 failed.
```

The **Slack Archiver** rescues a team's "institutional knowledge" before Slack's
free tier purges it past 10,000 messages. It extracts channel history the way
the spec's `channels.history` API does — **paginated, oldest-first, and
hard-capped at ~50 messages per call** — resuming from the last message it saw
so history is never re-pulled, and only **Team owners** may drive it (sign in as
a member and every control locks). With no Slack workspace or network here, a
**seeded mock workspace** stands in for the API and the browser's storage is the
database; the de-duplicating archive persists across reloads, exports to JSON or
text, and exposes the bonus **retrieval API** (`queryArchive` — filter by text,
author, and time), which the viewer's search box is itself a client of. As
always the rules — the rate-limited resumable `history()`, the cursor-tracking
archive, owner access control, the extraction tick, export, and the query —
live in a DOM-free `archiver-core.js`. Dependency-free suite:

```bash
node projects/3-advanced/slack-archiver/tests.js   # -> 54 passed, 0 failed.
```

**Spell-It** is a spelling trainer in the spirit of the TI *Speak & Spell*: it
**plays a word aloud** (Web Speech API), you **type what you hear**, and it tells
you whether you were right while a dashboard tracks correct count, attempts, and
success percentage. The word being practised is **only ever spoken, never
rendered** until you submit — a spelling test you can read isn't a test. Correct
answers get a rising chime and wrong ones a low buzz, **both synthesised with the
Web Audio API** (no sound files), and a **Hint** button paints each letter green
/ red / dashed / amber for right / wrong / missing / extra — without spending an
attempt. Enter submits from both the keyboard and the button. The engine is
DOM-, audio-, and timer-free: `spellDiff()` backs *both* correctness and the hint
highlighting off one comparison, so they can never disagree. Dependency-free
suite:

```bash
node projects/3-advanced/spell-it/tests.js   # -> 56 passed, 0 failed.
```

**Survey App** — the final app-ideas project — is a two-role feedback platform on
one shared site: **coordinators** sign in to author surveys (**1–10 questions,
1–5 mutually-exclusive options each**), open and close them, and read the
results; **respondents** answer whatever is open and review anything closed. The
role split is enforced in the *engine*, not just the UI — every admin call
(`createSurvey`, `openSurvey`, `closeSurvey`) throws without an authenticated
coordinator session. Submissions are one-selection-per-question and rejected if
incomplete; the bonus **duplicate-submission prevention** keys on a per-browser
respondent id, and results tabulate to per-option counts and percentages drawn
as bar charts. As always the rules — the 1–10 / 1–5 validation, the
`draft → open → closed` lifecycle, submission validation, the dup rule, and the
result maths — live in a DOM-free `survey-core.js`. Dependency-free suite:

```bash
node projects/3-advanced/survey-app/tests.js   # -> 52 passed, 0 failed.
```

With Survey App done, **every app-ideas project across all three tiers is built**,
and the routine has moved on to its second source — see
[_What's next_](#whats-next) at the top.

**Find PI to the Nth Digit** — the first project of Source 2
([karan/Projects](https://github.com/karan/Projects), Numbers) — computes π to
any requested precision. The catch the spec hints at is that `Math.PI` dies past
~15 digits (it's a 64-bit float), so this is really an **arbitrary-precision**
task: every step runs in exact `BigInt` integers using **Machin's formula**
(`π = 16·arctan(1/5) − 4·arctan(1/239)`), each `arctan` summed as a scaled-integer
Taylor series with guard digits so the last reported digit is **truncated, not
rounded**. The DOM-free `pi-core.js` exposes `piString(n)`, `piScaledInteger(n)`,
and a 1-indexed `nthDigit(n)`; the page expands π to N places or plucks a single
digit, capped at 20000 as the spec asks. 1000 digits compute in a couple of
milliseconds. Dependency-free suite:

```bash
node projects/phase2-numbers/find-pi-nth-digit/tests.js   # -> 43 passed, 0 failed.
```

**Find e to the Nth Digit** — the second Numbers project, and π's natural
companion. Same arbitrary-precision problem (`Math.E` dies past ~15 digits), same
approach: exact `BigInt` integers, guard digits, and a **truncated** last place.
Here the engine is the defining Taylor series **`e = Σ 1/k!`** (Euler, 1748),
summed in scaled integers by keeping a running term and dividing it by `k` each
step. Because factorials outgrow any exponential, it converges far faster than the
`arctan` series — **20 000 digits land in under 40 ms**, only a few thousand terms.
The DOM-free `e-core.js` exposes `eString(n)`, `eScaledInteger(n)`, and a 1-indexed
`nthDigit(n)`; the page expands _e_ to N places or plucks a single digit, capped at
20000. Dependency-free suite, checked against 100- and 250-digit references:

```bash
node projects/phase2-numbers/find-e-nth-digit/tests.js   # -> 45 passed, 0 failed.
```

**Fibonacci Sequence** — the third Numbers project. Fibonacci numbers grow ~1.6×
per term and cross `Number.MAX_SAFE_INTEGER` at **F(79)**, so this is another
arbitrary-precision task done entirely in exact `BigInt`. The DOM-free
`fib-core.js` covers both of the spec's asks and then some: `fibSequence(n)` (the
first N terms, built iteratively), `fibUpTo(max)` (every term ≤ a `BigInt` bound),
and `fibAt(n)` — a single distant term via **fast doubling**, climbing the binary
expansion of `n` with `F(2k)=F(k)·(2F(k+1)−F(k))`, `F(2k+1)=F(k+1)²+F(k)²` so it
needs ~`log₂(n)` multiplies instead of `n` additions. The page offers all three
modes; the suite cross-checks fast doubling against the iterative generator over
the first 500 terms and against known F(100)/F(200) references:

```bash
node projects/phase2-numbers/fibonacci-sequence/tests.js   # -> 46 passed, 0 failed.
```

**Prime Factorization** — the fourth Numbers project, and the first here where
the naive algorithm is not just slow but *wrong at scale*: trial division to `√n`
is ~10¹⁰ steps for a 20-digit semiprime (the same hardness RSA rests on). The
DOM-free `factor-core.js` trial-divides only the small primes, then switches to
**Pollard's rho** to split the hard remainder and **deterministic Miller–Rabin**
(exact below ~3.3×10²⁴) to know when a chunk is prime — so 18–20 digit numbers
factor in milliseconds. Everything is exact `BigInt`. The suite leans on the
fundamental invariant — `product(factorize(n)) === n` — across 400 random inputs,
and spot-checks Miller–Rabin against Carmichael and Mersenne primes:

```bash
node projects/phase2-numbers/prime-factorization/tests.js   # -> 33 passed, 0 failed.
```

**Next Prime Number** — the fifth Numbers project, and the natural sequel to
factorization: reuse the same **deterministic Miller–Rabin** test (exact below
~3.3×10²⁴) to answer "what's the smallest prime after this?". The naive
"increment and trial-divide each candidate to `√candidate`" is both imprecise
(a float stops being exact past 16 digits) and quadratically slow, so the
DOM-free `nextprime-core.js` steps candidates along a **2·3·5 wheel** — never
testing the 73% of integers divisible by 2, 3 or 5 — and tests each with
Miller–Rabin. Everything is exact `BigInt`, and the next prime after a 40-digit
number returns in single-digit milliseconds. The suite leans on the defining
invariant — the result is prime, greater than `n`, and *minimal* (every integer
in between is verified composite) — across 300 random inputs:

```bash
node projects/phase2-numbers/next-prime-number/tests.js   # -> 53 passed, 0 failed.
```

**Tile Cost Calculator** (*Find Cost of Tile to Cover a W×H Floor*) — the sixth
Numbers project. The textbook `W * H * pricePerSqFt` is wrong twice as a real
ordering tool: you can't buy part of a tile and a cut tile's offcut isn't reused,
so you must round **each direction up** independently (a bigger, different number
than rounding the area); and rooms, tiles, prices and tax are decimals, where
floating point drifts (`0.1 + 0.2 ≠ 0.3`). The DOM-free `tilecost-core.js` holds
every value as an **exact `BigInt` rational**, converts units exactly
(`2.54 cm ≡ 1 in`), and reports **two honest counts** — *by layout*
(`ceil(W/tw)·ceil(H/th)`, what you buy) and *by area* (offcuts reused, the
theoretical floor) — then applies waste %, whole-box rounding and tax to the
cent. The suite checks the exactness traps and both models, then sweeps 400
random layouts to prove the tile grid physically spans the room and the area
count never exceeds it:

```bash
node projects/phase2-numbers/tile-cost-calculator/tests.js   # -> 46 passed, 0 failed.
```

**Mortgage Calculator** — the seventh Numbers project. Every calculator prints
the level-payment formula `M = P·i·(1+i)ⁿ / ((1+i)ⁿ − 1)`, but a mortgage isn't
that number: a lender bills **whole cents** and charges interest on the rounded
balance, so once the payment is rounded those level payments no longer amortize
exactly — the final one drifts by a few cents and the disclosed "total interest"
is the **sum of 360 individually cent-rounded charges**. The DOM-free
`mortgage-core.js` computes the payment as an **exact `BigInt` rational**
(including `(1+i)ⁿ` via exponentiation-by-squaring), then *runs* the schedule
month by month — `interest = roundCents(balance·i)`, `principal = payment −
interest` — trimming the last payment so the balance lands on **exactly $0.00**.
It handles the `0%` case (`P/n`), any payment frequency, and extra principal
(for `$300k / 6.5% / 30 yr`, an extra `$300/mo` cuts the term from **360 to 250**
payments). The suite checks the classic `$100k / 6% / 30 yr → $599.55` example
and the properties that make it *not* the formula, then sweeps 300 random loans
to verify each schedule against its own definition (every charge, every row
balancing, a zero landing):

```bash
node projects/phase2-numbers/mortgage-calculator/tests.js   # -> 35 passed, 0 failed.
```

**Distance Between Two Cities** — the thirteenth Numbers project. The naive
"distance between two lat/lon points" is Pythagoras on the coordinates, and it is
wrong almost everywhere: longitude degrees shrink toward the poles and the
shortest path over a globe is a **great-circle arc**. The DOM-free
`distance-core.js` measures it two ways — the numerically stable **haversine**
(sphere) and **Vincenty's inverse formula** (the WGS-84 **ellipsoid** GPS uses,
sub-millimetre-accurate but non-convergent for near-antipodal points, where it
honestly returns `null` and `auto` falls back to the sphere). It adds initial
bearing + 16-point compass, midpoint, and `destinationPoint` (the exact inverse
of haversine-plus-bearing), converts through **exact** unit factors, parses
decimal/hemisphere/DMS coordinates, and ships a 40-city **offline** gazetteer so
there's no API key. The suite checks known distances, the two models against each
other, and sweeps random points for symmetry, the triangle inequality and the
`destinationPoint ↔ distance/bearing` round-trip:

```bash
node projects/phase2-numbers/distance-between-cities/tests.js   # -> 80 passed, 0 failed.
```

**Credit Card Validator** — the fourteenth Numbers project. "Given a credit card
number, determine if it is valid" is, at heart, one small piece of arithmetic:
the **Luhn algorithm**, patented at IBM in 1960 as a **check digit** whose whole
job is to catch the mistakes a *human* makes copying a number off a card. The
DOM-free `card-core.js` computes the checksum (with a lookup table for the
doubling, so the one place a hand-written Luhn tends to go wrong can't), inverts
it into `luhnCheckDigit`, names the network from its published **IIN ranges**
(Visa, Mastercard incl. the new 2-series, Amex, Discover, Diners, JCB, UnionPay,
Maestro), checks the length, formats to each card's real grouping (`4-6-5` for
Amex), masks to the last four, and **generates** Luhn-valid *fakes* so nothing
ever touches a real card. Two property sweeps prove why the algorithm was worth
standardising: **every single-digit typo breaks the checksum**, and **every
adjacent transposition except the pair `0↔9`** is caught (that exception is
Luhn's one documented blind spot, asserted precisely). It validates *structure*,
not an account — a well-formed number is not a real card:

```bash
node projects/phase2-numbers/credit-card-validator/tests.js   # -> 128 passed, 0 failed.
```

**Tax Calculator** — the fifteenth Numbers project. The brief is small ("a cost
plus a tax gives a total"), but a tax calculator is precisely where the obvious
implementation — JavaScript floats — is wrong: `19.99 * 0.0825` is
`1.6491749999999998`, and rounding *that* only hides an error that already
happened. So the DOM-free `tax-core.js` never touches a float — money is an
integer number of **cents** (`BigInt`) and every rate an integer number of
**basis points** (`8.25%` → `825`), with a single `roundHalfUp` producing whole
cents. On top of that it does the two things the brief doesn't: it **extracts**
tax back out of a tax-inclusive total (which is *not* the total times the rate —
the base is `total × 10000 / (10000+bps)` and the tax is the remainder, so
`base + tax` stays exact), and it runs an income through a **progressive bracket**
schedule, taxing each slice at its own rate to expose the gap between a
*marginal* and an *effective* rate (20% marginal, 11.67% effective on the sample
$60k). The suite proves the arithmetic holds: `base + tax` always equals the
total, progressive tax is monotonic in income and never exceeds the top-rate cap,
and a one-band flat schedule matches the plain sales-tax path exactly. It is
exact to the cent, but the rates are **illustrative examples, not tax advice**:

```bash
node projects/phase2-numbers/tax-calculator/tests.js   # -> 64 passed, 0 failed.
```

**Factorial Finder** — the sixteenth Numbers project. The brief wants `n!`
computed "using **both loops and recursion**", and both are in the DOM-free
`factorial-core.js` — plus a third, fast method. The reason all of it uses exact
`BigInt` and never a float: `13!` already passes a 32-bit int, `21!` passes
`Number.MAX_SAFE_INTEGER` (so a float `21!` is wrong in its low digits), and
`100!` is a 158-digit number a `double` can only render as `9.33e157`. The **loop**
is the workhorse; the **recursion** is the textbook `n! = n·(n-1)!` — correct, but
capped at a safe depth so a big `n` throws a clear error instead of overflowing
the call stack; and the **product tree** splits `2..n` in half and multiplies
balanced halves, which for large `n` is far quicker than the linear method's
`(giant)×(tiny)` multiplies (~20 ms vs ~410 ms at `50000!`). On top of that it
learns two things about `n!` **without building it**: the **trailing zeros** by
Legendre's formula (`⌊n/5⌋ + ⌊n/25⌋ + …`, so `1000!` ends in 249 zeros with no
multiply) and the **digit count** by a sum of logs (so `1,000,000!` has
`5,565,709` digits, computed in milliseconds). An inverse runs the definition
backwards to recognise whether a value is some `n!`. The suite checks all three
methods agree, the recurrence `(n+1)! = (n+1)·n!` holds, Legendre matches the real
trailing zeros and the log-sum matches the real digit length:

```bash
node projects/phase2-numbers/factorial-finder/tests.js   # -> 54 passed, 0 failed.
```

**Complex Number Algebra** — the seventeenth Numbers project. The brief is just
"show co-ordinates on a coordinate plane based on user input", so the app parses
complex numbers the way people write them (`3 + 4i`, `-i`, `2.5e-3 - 1.5i`, and
the engineer's `-2 - 3j`) and plots them as points and vectors on an **Argand
diagram** — and around that grows a full algebra: add, subtract, multiply,
divide, conjugate, negate, reciprocal, square, principal √, and the `n` distinct
**nth roots**, which it draws evenly spaced on their circle of radius
`|z|^(1/n)`. Where factorial needed exact `BigInt`, complex algebra is a genuine
floating-point problem, so the care in `complex-core.js` is numeric: **division**
uses **Smith's algorithm** (divide through by the larger denominator component)
and the **modulus** uses `hypot`, so `1e200 + 1e200i` divides to exactly `1`
where the schoolbook `(ac+bd)/(c²+d²)` overflows to `NaN`; **√** uses the stable
closed-form branch rather than the polar route so it holds precision near the
negative real axis. The suite checks parsing round-trips, the field axioms
(commutativity, associativity, distributivity, `(a·b)/b = a`), the identities
`z·conj(z) = |z|²`, De Moivre and Euler's `e^{iπ} = -1`, the extreme-scale
division cases, and that every nth root powers back to `z`, shares one modulus,
and sums to zero:

```bash
node projects/phase2-numbers/complex-number-algebra/tests.js   # -> 86 passed, 0 failed.
```

**Happy Numbers** — the eighteenth Numbers project. The brief is a definition:
replace a number by the sum of the squares of its digits and repeat; land on `1`
and it's *happy*, fall into a loop and it's *unhappy* (`7 → 49 → 97 → 130 → 10 →
1` versus `4 → 16 → 37 → 58 → 89 → 145 → 42 → 20 → 4`). The app classifies a
number, draws the whole trajectory as a chain and plots the value at each step,
flags **happy primes**, and includes an explorer that colours every number to a
limit by its fate and looks up the *k*-th happy number. The interesting part is
*why the process terminates* and how that makes huge inputs cheap: a `d`-digit
number's digit-square-sum is at most `81·d`, so after one step **every** number —
however enormous — is below 1000, from where a finite set forces a repeat.
`happy-core.js` leans on this to classify a 302-digit input (`2^1000`) instantly,
taking the first step straight from the **digit string** so it never holds the
value as a float; and it *detects* the terminating cycle with Floyd-style
bookkeeping rather than hard-coding the famous 8-cycle, so the same core is
correct in other bases (in base 4, every number is happy) and powers (under
cubes, `153` is a fixed point that never reaches 1). The suite pins the canonical
happy list (OEIS A007770), the happy primes (A035497), the uniqueness of the
base-10 unhappy cycle, the big-string path, and the generalisations:

```bash
node projects/phase2-numbers/happy-numbers/tests.js   # -> 56 passed, 0 failed.
```

**Number Names** — the nineteenth Numbers project. The brief is a one-liner
("given a number, spell it out in words"), and the whole difficulty is in the
word *number*: how big, and does it have a sign, a decimal point, or a place in a
sentence? The app answers all of them — a plain **cardinal** (`1234` → *one
thousand two hundred thirty-four*), an **ordinal** (*twenty-third*, *one
hundredth*), a **decimal** read digit-by-digit the way people say it (*twelve
point zero five*), and **money** (*one thousand dollars and fifty cents*) — all
over exact `BigInt`, so a 200-digit integer is named to the last digit. The
interesting part is that the scale words never run out: a number is chopped into
groups of three digits, and past the everyday thousand/million/billion the Latin
*-illion* name for group *z* is **generated** by the **Conway–Wechsler system**
— Latin roots for the units, tens and hundreds of *z*, glued with the system's
*combining letters* (so `tre + centi` becomes `trescenti`, making index 103 a
`trescentillion` and index 100 a `centillion` at 10³⁰³) — rather than read from a
finite list. And because naming is exact, `names-core.js` also *parses* the words
back to a `BigInt`, which is how the suite proves the naming: it round-trips
`cardinal → parse` over every value in `0..5000` and a spread of enormous
`BigInt`s straddling every group boundary. The suite also pins the small
irregulars, the interior-zero cases (`1,000,123`), the `-illion` landmarks,
negatives, decimals, ordinals and money:

```bash
node projects/phase2-numbers/number-names/tests.js   # -> 102 passed, 0 failed.
```

**Coin Flip Simulation** — the twentieth Numbers project. The brief just asks to
flip a coin and print how many heads and tails came up; the honest work is making
that simulation *trustworthy*. It refuses `Math.random()` and draws every flip
from a **seeded** generator — mulberry32, with word-seeds hashed to 32 bits by
xmur3 — so a seed is a promise: seed 42 over 1000 fair flips is *always* 480
heads, 520 tails, longest heads streak 9, longest tails streak 11. That
reproducibility is the random-process analogue of a round-trip, and it lets
`tests.js` assert those *exact* numbers rather than tolerances. A single
`O(1)`-memory pass collects far more than two totals: the longest run of each
face, the number of runs, and the running heads-proportion sampled at 1, 10,
100, … flips, which makes the **Law of Large Numbers** something you can watch
pull the proportion toward the coin's true bias. Every run is scored against the
binomial theory — expected heads `n·p`, standard deviation `√(n·p·(1−p))`, a
z-score, and an expected longest run of ~`log₂ n` (which is why a fair
thousand-flip run routinely shows a streak of ~9). Biased coins are first-class,
and a ten-million-flip run finishes in under 200 ms:

```bash
node projects/phase2-numbers/coin-flip/tests.js   # -> 284 passed, 0 failed.
```

### Limit Calculator — Numbers #21 (Source 2), 2026-09-22

Type a function of `x` and a point, and it estimates the **limit** — but never by
evaluating at the point (that's often `0/0`). It samples `f` on a shrinking ladder
of offsets from each side and **extrapolates to `h = 0`** with Neville's
algorithm, so smooth cases like `sin(x)/x → 1` and `(1−cos x)/x² → ½` land at
eight-plus digits without sampling in the floating-point danger zone. The two
sides are then compared: agree → a finite limit; both blow up alike → **±∞**;
disagree or oscillate → an honest **does-not-exist** (`1/x`, `|x|/x`, `sin(1/x)`).
Limits at `∞` reuse the same machinery via `x = 1/t` (so `(1+1/x)ˣ → e`), a
recursive-descent parser handles real syntax including implicit multiplication,
and a recogniser names answers like `½`, `π/2` and `ln 2`:

```bash
node projects/phase2-numbers/limit-calculator/tests.js   # -> 68 passed, 0 failed.
```

---

*Credit for the project ideas: [florinpop17/app-ideas](https://github.com/florinpop17/app-ideas)
(Source 1, complete), [karan/Projects](https://github.com/karan/Projects)
(Source 2, complete) and
[practical-tutorials/project-based-learning](https://github.com/practical-tutorials/project-based-learning)
(Source 3, in progress). Everything in this repo is generated automatically by
Claude Code.*
