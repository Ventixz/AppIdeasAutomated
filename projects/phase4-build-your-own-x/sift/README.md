# Sift — probabilistic data structures from scratch (build-your-own-x)

**Sift** is a small, dependency-free library of the classic **probabilistic
data structures** — the ones that answer "is it in the set?", "how many
distinct?", "how often?" and "how similar?" in a fraction of the memory an exact
answer would cost, by trading a little accuracy for a lot of space. Each one is
built by hand in one JavaScript file, and each is backed by a **guarantee it
never breaks** — which is exactly what the tests check. This is a project of
**Source 4** —
[build-your-own-x](https://github.com/codecrafters-io/build-your-own-x) — in the
automated AppIdeasAutomated routine, built from the **"Probabilistic Data
Structures"** category.

The headline idea of every structure here is the same: you cannot store
everything, so store a *sketch* — and know precisely how wrong it is allowed to
be.

| Structure | Question | The guarantee |
|-----------|----------|---------------|
| **Bloom filter** | is `x` in the set? | **no false negatives** — ever |
| **Counting Bloom filter** | …with deletes | add / delete / query |
| **Count–Min sketch** | how often has `x` appeared? | **never underestimates**; overcount ≤ ε·N |
| **HyperLogLog** | how many *distinct* items? | ≈ 1.04/√m relative error, in fixed memory |
| **MinHash** | how similar are sets A and B? | unbiased Jaccard estimate, ≈ 1/√k error |

## An objective oracle — the guarantees themselves

Most "build a Bloom filter" tutorials stop at *set a few bits*. Sift goes to the
routine's usual bar: every structure is checked against an **objective oracle**,
never against its own output.

- **The hashes are real.** The 32-bit **MurmurHash3** is checked against its
  *published* test vectors (`murmur3("", 1) = 0x514E28B7`,
  `murmur3("test", 0) = 0xBA6BD213`, …). A second hash (**FNV-1a**) drives
  Kirsch–Mitzenmacher double hashing, so `k` indices come from two hashes with
  no loss of quality.
- **Bloom: zero false negatives.** Insert 5 000 items, query all 5 000 — the
  test asserts the miss count is exactly `0`. Then 50 000 strangers are queried
  and the measured false-positive rate is asserted to match the textbook
  `(X/m)^k` at the real fill.
- **Count–Min: never below the truth.** A 60 000-event stream is counted exactly
  with a `Map`; the test asserts *no* sketch estimate is ever smaller than the
  true count, and that the worst overcount stays within the proven `ε·N` bound.
- **HyperLogLog & MinHash: against the exact answer.** The distinct count and the
  Jaccard similarity are computed exactly with a `Set`, and the estimate is
  asserted to land inside its stated error margin.

Because every input is deterministic (`"member-0"`, `"member-1"`, …) those
bounds hold on *every* run.

## How each one works

### Bloom filter
A bit array of `m` bits and `k` hashes. `add(x)` sets `k` bits; `has(x)` is true
only if **all** `k` are set. Anything added always reports present (the bits
stay set), so there are no false negatives — but an unrelated item can happen to
hit `k` already-set bits, a false positive. Given a capacity `n` and a target
rate `p`, the optimal geometry is `m = -n ln p / (ln 2)²` bits and
`k = (m/n) ln 2` hashes; Sift computes both for you.

### Counting Bloom filter
Swap each bit for a small counter. `add` increments the `k` counters and
`delete` decrements them, so membership becomes `all counters > 0`. That buys
back deletion at the cost of a few bits per slot — you add two copies of a key,
delete one, and it is still present.

### Count–Min sketch
A `d × w` grid of counters with `d` independent hash rows. `add(x)` bumps one
cell per row; `count(x)` is the **minimum** of those `d` cells. A collision can
only *add* to a cell, so the minimum can never drop below the true count — the
estimate is always an over-estimate, never an under-estimate, and the
over-estimate is bounded by `ε·N`.

### HyperLogLog
Hash each item; the first `p` bits pick one of `m = 2ᵖ` registers, and each
register remembers the longest run of leading zeros it has seen in the rest.
Long runs are rare in proportion to how many *distinct* values passed through,
so the harmonic mean of the registers recovers the cardinality — with the same
tiny, fixed memory whether you count a thousand items or a billion. Sift applies
the standard small-range (linear counting) and large-range corrections.

### MinHash
For `k` fixed hash seeds, a set's signature is the **minimum** hash over its
members for each seed. For two sets, the probability that a signature slot
matches equals their Jaccard similarity, so the fraction of matching slots is an
unbiased estimate of it — comparable in `O(k)` time no matter how big the sets
are.

## Files

| File | What it is |
|------|------------|
| `sift-core.js` | The whole library: MurmurHash3 + FNV-1a, `BloomFilter`, `CountingBloomFilter`, `CountMinSketch`, `HyperLogLog`, `MinHash`. DOM/IO-free; exports CommonJS **and** `window.Sift`. |
| `tests.js` | 54 assertions against objective oracles (published hash vectors, exact `Set`/`Map` truth, the proven error bounds). |
| `cli.js` | A headless front-end: a `--demo` tour plus `bloom` / `cms` / `hll` / `minhash` / `hash` commands, each printing the estimate beside the exact answer and the memory saved. |
| `index.html` + `script.js` + `style.css` | A browser playground: live Bloom / Count–Min / HLL / MinHash widgets, a bit-array visualiser, and an in-page guarantee oracle badge. |
| `e2e.js` | 15 Playwright checks driving the playground in a real browser (skips cleanly without Playwright). |

## Run it

```bash
# The playground
open index.html            # or: python3 -m http.server

# The CLI
node cli.js --demo                 # a tour of all five structures
node cli.js bloom 10000 0.01       # Bloom filter: 10k items, 1% target rate
node cli.js cms 100000 1000        # Count–Min over a skewed 100k-event stream
node cli.js hll 1000000 14         # HyperLogLog: 1,000,000 distinct in 16 KiB
node cli.js minhash 500            # MinHash of two 1000-item sets, 500 shared
node cli.js hash test 0            # both hashes of a value

# The checks
node tests.js              # 54 unit assertions (oracle-checked)
node e2e.js                # 15 browser checks (skips cleanly without Playwright)
```

## What it is and isn't

Sift implements the **core** of each structure and its guarantee, faithfully and
deterministically, which is exactly what the build-your-own-x category is about.
It deliberately leaves out the production extras that don't change the idea:
serialization to a compact binary form, register packing (HLL uses one byte per
register, not 6 bits), HLL++ bias tables and sparse representation, scalable /
partitioned Bloom variants, and conservative-update Count–Min. The pieces it
does build — the hashing, the bit/counter math, and the error bounds — are the
substance.

---

*Automated build — part of the AppIdeasAutomated routine (Source 4:
build-your-own-x). Built to the routine's bar: no dependencies, no `eval`, an
objective oracle, a headless CLI, a browser playground and a real-browser e2e.*
