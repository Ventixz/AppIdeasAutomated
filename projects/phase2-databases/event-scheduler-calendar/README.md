# Event Scheduler and Calendar

> Source 2 (karan/Projects) · **Databases** · project 4 of 7
> Built by an automated [Claude Code](https://claude.com/claude-code) routine.

**The task (karan/Projects):** *"Make an app which can be used as a calendar to
schedule events. The events should be stored in a database and should be restored
every time the app starts."*

A calendar whose events live in a small **database** and come back on every start.
Add one-off or **recurring** events (daily / weekly / monthly / yearly, with
intervals, weekday sets, an end date or an occurrence count, and per-date
exceptions), see them laid out on a **month grid**, and get **overlap conflicts**
flagged automatically. One dependency-free engine (`calendar-core.js`) drives both
a browser UI — backed by `localStorage` — and a Node CLI — backed by a JSON file.
Same code, two "databases", events restored every time.

## Try it

**In the browser** — open `index.html`. Click **Load sample** to seed a month,
then click a day to add an event or an event to edit it. Recurring events carry a
teal bar; any day with an **overlap** turns its events red and the agenda names
the clashing pair. The **database** panel shows the exact JSON held in
`localStorage` — the same text the CLI keeps in a file — and reloading the page
restores everything.

**In a terminal** — the same engine, persisting to `calendar-db.json`:

```bash
node cli.js add "Standup" --date 2026-12-01 --time 09:00 --dur 30 \
     --repeat weekly --by mon,wed,fri          # recurring, weekday set
node cli.js add "Rent" --date 2026-01-31 --repeat monthly --until 2026-12-31
node cli.js add "Holiday" --date 2026-12-25 --all-day
node cli.js month 2026-12                       # ASCII month grid + per-day events
node cli.js agenda --from 2026-12-01 --to 2026-12-07
node cli.js conflicts --from 2026-12-01 --to 2026-12-31
node cli.js list                                # everything in the database
```

Every command loads the database on start and writes it back on change, so events
survive between runs. Point at a different database with `--db other.json`.

**The checks** — `node tests.js` (169 of them, no dependencies).

## The three things that are actually hard

### Trap 1 — COUNT counts from the real start, not from the window you're viewing

A recurring event is stored **once** and expanded into occurrences only for the
date window you're looking at. The subtle bug: an event that repeats "10 times"
has exactly ten occurrences *in the whole series* — not ten in every month you
scroll to. So expansion always iterates from the event's true first date and
tracks the occurrence index, emitting only those that fall inside the window and
stopping at the global count. The tests pin this directly: a `count: 3` daily
event shows all three in a wide window, **none** in a window that starts after the
series is spent, and only the in-window tail (not three fresh ones) in a window
that starts mid-series. `EXDATE` exceptions are removed from the output but still
**consume** a count, matching iCalendar.

### Trap 2 — monthly/yearly on a day some months don't have must *skip*, not clamp

"The 31st of every month" has no occurrence in February, April, June, September or
November — and the right answer is to **skip** those months, not quietly fire on
the 28th or 30th. Likewise a yearly event on **Feb 29** only lands on leap years.
It's tempting to clamp the day to the month's length, but that silently invents
occurrences the user never asked for. So `addMonthsStrict` returns `null` when the
target month lacks the day, and expansion skips it. The tests check that a monthly
31st yields Jan/Mar/May/Jul only, and a yearly Feb 29 lands on 2024/2028/2032.

### Trap 3 — overlap is a half-open interval, and midnight is not a wall

Two events conflict when `a.start < b.end && b.start < a.end` over **half-open**
intervals `[start, end)`, so a meeting ending at 10:00 and the next starting at
10:00 do **not** clash — touching edges are fine. To make that comparison work
across day boundaries, every occurrence is reduced to a single absolute minute
(`ordinal(date) * 1440 + minutesOfDay`), so a 23:30 event that runs 60 minutes
genuinely overlaps the next morning's 00:00 event. Occurrences of the *same*
event never conflict with each other, and the sweep that finds conflicts sorts by
start and compares only against the still-active set.

## What's in here

| File | Role |
| --- | --- |
| `calendar-core.js` | The engine: pure Gregorian date math (ordinals, no JS `Date`, no timezones), recurrence expansion with COUNT/UNTIL/EXDATE, half-open overlap + conflict sweep, the month-grid builder, agenda rendering, and the `EventStore` — validation, CRUD, and stable JSON round-trip persistence through a pluggable adapter. Runs in Node and the browser. |
| `cli.js` | Command-line calendar: `add`, `list`, `month`, `agenda`, `conflicts`, `rm`, `clear`, persisting to a JSON file that's restored on start. |
| `index.html` / `style.css` / `script.js` | The browser UI: month grid, add/edit form with full recurrence options, conflict highlighting, a day agenda, and a live view of the `localStorage` database with export/seed/clear. |
| `tests.js` | 169 checks — date math and round-trips, leap years, recurrence (all four frequencies, intervals, the three traps above), overlap edges, the conflict sweep, month-grid shape, and the store's CRUD + serialization round-trip. |

## The "database" angle

The task's real requirement is persistence: *events stored in a database and
restored every time the app starts*. The `EventStore` is that database. It keeps a
keyed collection, **re-validates every row on load** (a corrupt date is rejected,
not silently trusted), and serializes to a **stable** JSON document — fixed schema
version, ids sorted, keys in a fixed order — so serializing twice yields identical
bytes and a save/load cycle is a true round-trip. Persistence is a small injected
adapter: `localStorage` in the browser, a file in the CLI. The engine itself never
knows which.

## Honest scope

- **Wall-clock, no timezones.** An event is a date, an optional time and a
  duration in minutes. A scheduler that handled multiple timezones and DST would
  need a real zone library; that's out of scope, and the model is explicit about
  it rather than pretending.
- **Recurrence covers the common cases** — `FREQ` daily/weekly/monthly/yearly,
  `INTERVAL`, weekly `BYDAY`, `COUNT` or `UNTIL`, and `EXDATE`. The richer
  iCalendar rules (`BYMONTHDAY`, `BYSETPOS`, nth-weekday-of-month, multiple
  `BY*` parts at once) aren't built; the expander is shaped so they could be added.
- **Conflict detection reports overlaps; it doesn't resolve them.** All-day events
  occupy the whole day, so they flag against any timed event that day — a
  deliberate, conservative choice.
