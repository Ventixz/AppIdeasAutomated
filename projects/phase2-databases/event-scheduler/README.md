# Event Scheduler and Calendar

> Source 2 (karan/Projects) · **Databases** · project 4 of 7
> Built by an automated [Claude Code](https://claude.com/claude-code) routine.

**The task (karan/Projects):** *"Make an application that functions as an event
scheduler and calendar. Users can create, edit, and delete events, and view them
in a calendar layout."*

A month-view calendar with a real scheduling engine behind it. You create events
(one-off or **recurring**), the grid lays them out, **overlaps are flagged**, and
the whole calendar is a **JSON database** that the browser and the command line
read and write interchangeably — no dependencies, no `Date` object, no timezone
guesswork.

## Try it

**In the browser** — open `index.html`. It seeds a sample month. Click any day to
add an event; click an event to edit or delete it. The **Repeat** controls build
recurrence rules (daily / weekly-on-selected-days / monthly / yearly, every *N*,
ending never / after *N* / on a date). Overlapping bookings get a red outline and
are listed in **Conflicts this month**. Toggle the week start between Sunday and
Monday, filter by calendar, and **Export / Import** the database as JSON.

**In a terminal** — the same engine, against a JSON database file
(`./calendar.db.json`, or `--demo` for a built-in sample):

```bash
node cli.js add "Team standup" --date 2026-02-02 --time 09:00 --dur 30 \
             --repeat weekly --byday mon,wed,fri --until 2026-03-31 --cal work
node cli.js month 2026 2          # ASCII month grid with per-day event counts
node cli.js list --demo           # upcoming occurrences, grouped by day
node cli.js agenda 2026-02-12 --demo
node cli.js conflicts --demo --from 2026-02-01 --to 2026-02-28
node cli.js cancel 1 2026-02-04   # cancel one occurrence of a recurring series
```

**The checks** — `node tests.js` (136 of them, no dependencies).

## The four things that are actually hard

### Trap 1 — recurrence is a *rule*, not a pile of rows

A weekday standup is **one** stored row carrying a recurrence rule; its
occurrences are *computed* over whatever window you ask for (`seriesDates` /
`expandEvent`). Storing every instance would be wrong the moment the rule changes.
The subtleties the tests pin:

- **Monthly on the 31st skips short months.** The naïve "add one month" rolls
  Jan 31 → Mar 3 (because Feb has no 31st). The engine *skips* any month without
  that day, so a monthly-on-31 series lands on Jan/Mar/May/Jul/Aug/Oct/Dec only —
  never on a phantom March 3rd. Yearly on **Feb 29** likewise only fires in leap
  years.
- **`COUNT` is relative to the start, `UNTIL` is inclusive**, and for a weekly
  rule with several weekdays the count spans *across weekdays* (Mon+Wed, count 4
  → Mon, Wed, Mon, Wed), not across weeks.
- **A single occurrence can be excluded or overridden.** An `EXDATE` drops one
  day; an **override** moves or retitles just that slot (keyed by its original
  date) while every sibling stays put — that's how "move this Tuesday's standup
  to 2 pm" works without detaching the series.

### Trap 2 — overlap is a half-open interval, and back-to-back is fine

Two bookings collide when their `[start, end)` intervals intersect. The trap is
the boundary: a 9–10 meeting and a 10–11 meeting are **not** a conflict (one ends
exactly as the other begins), but 9–10 and 9:30–10:30 are. Detection
(`findConflicts`) sorts by start and sweeps, and crucially runs over **expanded
occurrences**, so a one-off that lands on one day of a daily series is caught
while the other days are left alone.

### Trap 3 — the calendar grid is week-start- and month-aware

A month view is always a **6×7 = 42-cell** grid that begins on the configured
first-day-of-week, pads with the tail of the previous month and the head of the
next, and tags each cell in- or out-of-month. A **multi-day** event has to appear
on *every* day it covers, so occurrences are indexed by each date in their span
before the cells are filled. Change the week start from Sunday to Monday and the
lead padding recomputes.

### Trap 4 — the store is a little database that round-trips exactly

`EventStore` is a table with a schema, an **auto-increment primary key**,
validation on every write (a bad date or a `count`+`until` clash is refused), a
**range query** that expands recurrences, and a `serialize` / `deserialize` pair.
A whole calendar — rules, exceptions and per-occurrence overrides included —
round-trips **byte-for-byte**, and the *same JSON* is what the browser keeps in
`localStorage` and what the CLI writes to disk. Deserialize is deliberately
**tolerant**: a corrupt row is dropped, a duplicate id is repaired, and the id
counter is advanced past the maximum so no future insert collides.

## What's in here

| File | Role |
| --- | --- |
| `scheduler-core.js` | The engine: civil-date math (Hinnant's days-from-civil, no `Date`/UTC), event validation, recurrence expansion (`seriesDates`, `expandEvent`), conflict sweep (`findConflicts`), month-grid builder (`monthGrid`), and the `EventStore` database with serialize/deserialize. Runs in Node and the browser. |
| `cli.js` | Command-line scheduler over a JSON database file: `add`, `list`, `agenda`, `month`, `conflicts`, `next`, `show`, `rm`, `cancel`. |
| `index.html` / `style.css` / `script.js` | The browser calendar: month grid, click-to-add / click-to-edit modal with full recurrence controls, conflict highlighting, calendar filters, week-start toggle, and JSON import/export. Persists via `localStorage`. |
| `tests.js` | 136 checks — date math round-trips, leap years, every recurrence trap, EXDATE/override, half-open conflict boundaries, the 42-cell grid, multi-day spanning, and the store's query / round-trip / tolerant-load behavior. |

## Honest scope

- **Wall-clock, single timezone.** Times are civil (local) wall-clock minutes;
  there is deliberately no timezone or DST conversion, which is what keeps the
  math exact and the tests deterministic. Cross-timezone scheduling is out of
  scope.
- The recurrence vocabulary is the common set — `DAILY`/`WEEKLY`/`MONTHLY`/
  `YEARLY` with interval, weekly `BYDAY`, and `COUNT`/`UNTIL`, plus exclusions and
  single-occurrence overrides. Richer iCalendar rules (`BYSETPOS`, "last Friday",
  monthly `BYDAY`) aren't built; the generator is shaped to make them easy to add.
- The browser "database" lives in `localStorage` (per-browser). Export/import
  moves it between machines, and it is the exact file the CLI uses.
