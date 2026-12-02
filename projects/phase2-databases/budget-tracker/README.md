# Budget Tracker

> Source 2 (karan/Projects) · **Databases** · project 5 of 7
> Built by an automated [Claude Code](https://claude.com/claude-code) routine.

**The task (karan/Projects):** *"Keep track of expenses and income with a budget
tracker. Allow import/export of data to CSV/Excel."*

A personal-finance ledger: log income and expenses, set a monthly spending limit
per category, and see **budget vs. actual** at a glance — plus a lossless CSV
import/export so the data goes in and out exactly as entered. One dependency-free
engine (`budget-core.js`) is the "database" and the brains; it drives a browser
UI, a terminal CLI and a test suite, so the same money math and reporting are
exercised three ways.

## Try it

**In the browser** — open `index.html`, click **Load sample budget**, and the
page fills with a month of transactions, three category budgets, summary cards
(income / expense / net / all-time balance), a **budget-vs-actual** panel with
progress bars that turn amber near the limit and red when you blow past it, a
per-category spending breakdown, and a monthly-net chart. Add a transaction with
the form, **edit** or delete any row, filter by kind or text, set budgets, and
**Export / Import CSV**. Everything persists in `localStorage`.

**In a terminal** — the same engine, backed by a JSON file:

```bash
node cli.js seed                                   # write a small sample budget
node cli.js add --date 2026-01-02 --amount 48.75 --kind expense \
  --category Food --note "groceries"
node cli.js add --date 2026-01-01 --amount 3200 --kind income --category Salary
node cli.js list --from 2026-01-01 --to 2026-01-31  # filter by window/kind/category
node cli.js balance                                # income / expense / net
node cli.js summary                                # net per month
node cli.js categories                             # spend grouped by category
node cli.js budget set Food 400                    # a monthly limit
node cli.js report 2026-01                          # budget vs. actual, with bars
node cli.js report 2026-01 --asof 2026-01-15        # prorated to mid-month
node cli.js export out.csv                          # lossless CSV out
node cli.js import out.csv --file other.json        # …and back in
```

**The checks** — `node tests.js` (162 of them, no dependencies).

## The three things that are actually hard

### Trap 1 — money is integer cents, never a float

`0.1 + 0.2` is `0.30000000000000004`, and `parseFloat("12.34") * 100` is
`1233.9999999999998`. A budget tool that stores dollars as floating-point numbers
will, sooner or later, show a total that's a penny off and can never be made to
reconcile. So **every amount in here is a whole number of cents**, and parsing a
string like `"$1,234.56"` is done by *string surgery* — split on the decimal
point, read the integer and fractional digits separately — never by multiplying a
float. Rounding (for a third decimal place) is half-away-from-zero on the digit
string. The test suite pins the classic failure directly: **a thousand `$0.10`
expenses sum to exactly `$100.00`**, `"70.07"` parses to `7007` (the naive route
gives `7006.999…`), and `"0.005"` rounds to `1` cent while `"-0.005"` rounds to
`-1`. Formatting is the exact inverse, so `parseMoney(formatMoney(c)) === c` for
every cent value tested.

### Trap 2 — CSV must round-trip losslessly (RFC-4180)

"Export to CSV" is easy to get *almost* right and surprisingly easy to get wrong:
a note like `lunch, "the usual"` contains both a comma and a quote, and a naive
`fields.join(",")` corrupts it — the comma splits the column and the quote breaks
the next parser. The engine follows **RFC-4180**: any field containing a comma,
a double-quote or a newline is wrapped in quotes with embedded quotes **doubled**,
and the importer is a real character-by-character **state machine** that reverses
it exactly, handling quoted commas, doubled quotes, embedded newlines, and both
CRLF and LF line endings. The result is that **`import(export(x))` reconstructs
`x`** — categories and notes that contain commas, quotes and even line breaks
survive the round trip, pinned by tests. The importer also accepts a reordered or
aliased header (`type`→`kind`, `description`→`note`), reports per-row errors
without aborting the whole file, and lets a signed amount decide income vs.
expense when there's no kind column.

### Trap 3 — budget vs. actual is period-aware, and a mid-month check must prorate

On the 15th of the month you've spent $233 of a $400 food budget. Are you fine?
Comparing a half-month of spending against a full month's limit says "58% — fine",
but at that pace you'll finish the month at ~$483 — **over**. Comparing like with
like means **prorating the limit to the elapsed fraction of the period** *and*
counting only the spending up to that same date. The engine does both with
integer math: `report 2026-01 --asof 2026-01-15` scales each limit by `15/31` and
clips spending to the 1st–15th, so the pace comparison is honest. The report also
handles the ordinary cases a budget view needs — a category that's over (flagged,
bar turns red), a category with spending but no budget set (shown, marked "no
budget", percentage is `Infinity` rather than a divide-by-zero), and income
inside a budgeted category correctly **ignored** (a budget is about spending).

## What's in here

| File | Role |
| --- | --- |
| `budget-core.js` | The engine: integer-cents money (`parseMoney`/`formatMoney` via string math), timezone-free date/month helpers, the `BudgetStore` CRUD "database" with stable ids and JSON persistence, queries (`balance`, `totals`, `byCategory`, `monthlySummary`, `runningBalance`), the period-aware `budgetReport` with optional proration, and the RFC-4180 `toCSV` / `fromCSV` round-trip. Runs in Node and the browser. |
| `cli.js` | Terminal tracker over a JSON store file: `seed`, `add`, `list`, `balance`, `summary`, `categories`, `budget set/list/rm`, `report` (with `--asof` proration), `export`, `import`, `edit`, `delete`. |
| `index.html` / `style.css` / `script.js` | The browser UI: summary cards, add/edit form, filterable transaction table, budget-vs-actual bars with a prorate toggle, category breakdown, monthly-net chart, CSV import/export, `localStorage` persistence. |
| `tests.js` | 162 checks — money parsing/formatting and round-trips (including the float traps), date math, transaction normalization, store CRUD and id stability, persistence, every query, the budget report and proration, and the full CSV round-trip with its edge cases. |

## Honest scope

- **CSV, not `.xlsx`.** The task says "CSV/Excel". CSV is the lossless,
  dependency-free interchange format Excel reads and writes natively, so that's
  what's built; a true binary `.xlsx` writer would mean pulling in a
  spreadsheet library, which this zero-dependency project deliberately avoids.
- **One currency, no FX.** Amounts are a single implied currency formatted with a
  `$`; there's no multi-currency conversion. The hard, interesting part here is
  exact money arithmetic, not exchange rates.
- **Budgets are monthly, per category, non-rolling.** A budget is a flat monthly
  limit; unspent budget doesn't carry into the next month, and there are no
  weekly/annual budget periods or sub-categories. The proration feature covers
  the common "how am I doing *so far* this month" question.
- **Storage is a JSON file (CLI) or `localStorage` (browser).** It's a real,
  serialisable store with stable ids, but it isn't a networked or multi-user
  backend.
