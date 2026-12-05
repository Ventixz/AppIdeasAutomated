# Travel Planner System

> Source 2 (karan/Projects) · **Databases** · project 7 of 7
> Built by an automated [Claude Code](https://claude.com/claude-code) routine.

**The task (karan/Projects):** *"Travel Planner System — takes traveling
information from the user like what place, how much money etc and generates a
travelling plan telling him where to go and what to do."*

You give it the shape of a trip — a start date, how many nights, which cities
(and how much to favour each), a budget, your interests, and how many hours a day
you want to be out — and it **generates the itinerary**: your dates tiled across
the cities with travel days flagged, the budget split to the exact cent, and each
day filled with the activities that best match your interests while fitting both
the hours in the day *and* the money for it — never scheduling the same thing
twice. One dependency-free engine (`planner-core.js`) is the "database" (a
catalogue of cities and activities) and the brains; it drives a browser UI, a
terminal CLI and a test suite, so the same date math, apportionment and
selection logic are exercised three ways.

## Try it

**In the browser** — open `index.html`. It loads with a sample trip already
planned. Edit the trip on the left (name, dates, nights, `City:weight` list,
budget, interests, hours), tap the interest chips, and hit **Plan my trip**. The
right side fills with summary cards (nights/days, the city route, estimated total
vs budget, activity count + interest score), a **budget panel** whose bars show
estimated spend against each category's allowance (red when over), and a
**day-by-day itinerary** — every day tagged with its city, arrival/transfer/
departure days flagged, each activity showing its time, cost and score. Export
the plan as **CSV / Markdown / JSON**. Everything persists in `localStorage`.

**In a terminal** — the same engine, backed by a JSON file:

```bash
node cli.js new --name "Euro trip" --start 2026-06-01 --nights 6 \
     --cities "Paris:2, Rome:1" --budget 3000 \
     --interests "art:3, food:2, history:2" --hours 8
node cli.js show                       # the stored trip
node cli.js plan                       # generate + print the itinerary (text)
node cli.js plan --format md           # …as markdown
node cli.js plan --format csv --out itinerary.csv
node cli.js set --budget 2500          # tweak a field
node cli.js cities                     # which cities the catalogue knows
```

**The checks** — `node tests.js` (140 of them, no dependencies).

## The three things that are actually hard

### Trap 1 — the calendar must tile exactly, with no gap and no overlap

A trip of **N nights is N+1 calendar days**, and those days have to be split
across the cities you visit so that **every single date belongs to exactly one
city** — no day left unassigned, no day double-counted — with the day you change
cities correctly flagged as a transfer. The naive planner does `days / cities`
and loses the remainder (a 7-night, 3-city trip becomes 2+2+2 = 6 nights, one
night silently dropped), or it assigns nights but never reconciles them back to
dates. Here the nights are apportioned across cities (each city at least one),
then `buildDays` walks night-by-night and emits `N+1` day records whose dates are
**contiguous integer epoch-days** (Howard Hinnant's civil-calendar algorithm, so
the plan is identical wherever it runs — never the host machine's local `Date`).
The test suite proves, over 200 random trips, that the nights always sum to the
exact total, every city gets at least one, each city is a **contiguous block**
(no city appears, disappears and reappears), and the days are `N+1` contiguous
dates — including the year-boundary case where Dec 30 + 5 nights lands on Jan 4.

### Trap 2 — splitting money (or nights) always leaves a remainder, and it must not vanish

Divide a budget across five categories by weight and you *always* hit rounding:
three equal ways of `$100.00` is `$33.33 × 3 = $99.99`, a cent gone. This engine
splits by the **largest-remainder (Hamilton) method in integer cents** — the
floor of each quota, then the leftover handed out one each to the largest
fractional remainders, with a deterministic tie-break — so the parts sum to
**exactly** the whole, every time. The same routine apportions the activities
allowance across the days (weighted by how much free time each day has, so a full
day gets a bigger slice than an arrival afternoon) and, lifted to allow a minimum,
allocates nights across cities. A property test runs 400 random apportionments
and asserts each one sums to the exact total and keeps every part within one of
its ideal quota; the money tests prove `$100 / 3` is `33.34/33.33/33.33` and that
a thousand `$0.10` expenses total exactly `$100.00`.

### Trap 3 — "what to do today" is a knapsack with *two* caps at once

Each day has an hours budget **and** a money budget, and the activities you pick
must respect both while maximising how well they match your interests. This is a
0/1 knapsack with **two capacities simultaneously** — not a pure time knapsack
and not a pure money knapsack, and a greedy "take the highest-scoring thing
first" is provably wrong: it grabs one 100-minute headliner and then nothing else
fits, when two 60-minute activities would have scored more. The engine finds the
**exact optimum** by enumerating the day's shortlist of candidate activities
(small by nature — a handful of unused activities in that city), picking the
subset with the best total score that fits both caps, with a deterministic
tie-break toward the cheaper plan. A global "no repeats" rule means an activity
chosen on day 2 is off the table for day 5. The tests pin the cases where time
binds, where money binds, where **both** bind (and the two-cheap-items answer
beats the one-expensive-item answer), and where the exact optimum beats a
greedy-by-score grab.

## What's in here

| File | Role |
| --- | --- |
| `planner-core.js` | The engine: the civil-calendar clock (`toEpochDay`/`fromEpochDay`, `parseDate`), largest-remainder `apportion`/`apportionMin`, integer-cents `parseMoney`/`formatMoney`, the activity catalogue "database", `allocateNights` + `buildDays` (the calendar tiling), interest `scoreActivity`, the two-constraint `chooseActivities`, the `plan` builder (allowance split **and** an honest cost estimate), text/CSV/Markdown renderers, and a defensive JSON trip store. Runs in Node and the browser. |
| `cli.js` | Terminal planner over a JSON trip file: `new`, `set`, `show`, `plan` (`--format text/md/csv/json`, `--out`), `cities`. |
| `index.html` / `style.css` / `script.js` | The browser UI: the trip form with interest chips, summary cards, a budget panel (estimate vs allowance bars), the day-by-day itinerary with transfer tags, CSV/MD/JSON export, `localStorage` persistence. |
| `tests.js` | 140 checks — the calendar round-trip and date strictness, apportionment (including 400 random exact-sum cases), money parsing/formatting, night allocation + day tiling (200 random contiguity cases), the two-constraint selection (time binds / money binds / both bind / beats greedy), interest scoring, the full planner (exact budget split, no-repeats, caps respected, over-budget honesty, determinism) and the serialisation round-trip. |

## Honest scope

- **No live flight/hotel/price APIs.** The task says "takes traveling
  information… and generates a travelling plan." This routine has no network
  access, so the destinations and activities are a built-in **catalogue** (five
  cities) rather than a live booking feed, and lodging/food/transport costs are
  estimated from per-unit rates (nightly rate × nights, etc.) you can override.
  The interesting, correct parts — the date tiling, the exact-cent apportionment
  and the two-constraint selection — are real; a price-API adapter is a few lines
  around the same engine, left out deliberately.
- **The global activity assignment is greedy per-day-optimal, not globally
  optimal.** Each day's pick is the *exact* optimum over the activities still
  available that day, but choosing day by day (consuming activities as it goes)
  is a documented heuristic for the whole-trip assignment — the globally optimal
  allocation of a city's activities across its days is a harder problem than a
  planner needs.
- **Fixed per-unit cost estimates, one weekly rate.** Lodging/food/transport use
  flat rates, not seasonal or per-city pricing. The budget *split* is exact; the
  cost *estimate* is a reasonable model, clearly separated so "over budget" means
  the estimate exceeds what you have.
- **Storage is a JSON file (CLI) or `localStorage` (browser).** A real,
  serialisable, defensively-parsed store — but not a networked or multi-user
  backend.
