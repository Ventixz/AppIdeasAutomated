# Event Scheduler and Calendar

> Source 2 (karan/Projects) · **Databases** · project 4 of 7
> Built by an automated [Claude Code](https://claude.com/claude-code) routine.

**The task (karan/Projects):** *"Create an application which allows you to create
/ view / edit / delete calendar events."*

A calendar that stores events and shows them back to you — one month grid, a day
agenda, and a form — plus the three things that make a toy calendar into a real
one: **repeating events**, **single-occurrence exceptions** ("skip just this
Tuesday"), and **conflict detection**. One dependency-free engine
(`calendar-core.js`) is the "database" and the brains; it drives a browser UI, a
terminal CLI and a test suite, so the same create/view/edit/delete logic is
exercised three ways.

## Try it

**In the browser** — open `index.html`, click **Load sample calendar**, then
click any day. The left panel is a month grid (repeating events in green, one-off
events in blue, **conflicts outlined in red**); the right panel is that day's
agenda. **+ New event** opens the form — pick a repeat rule (daily / weekly with
specific weekdays / monthly / yearly), an end condition (never, after N times, or
until a date), and watch the plain-English summary update. Editing a repeating
event asks whether to change **this event only** or **the whole series**. Events
persist in `localStorage`.

**In a terminal** — the same engine, backed by a JSON file:

```bash
node cli.js seed                                   # write a small sample calendar
node cli.js add --subject "Standup" --date 2026-07-06 \
  --start 09:00 --end 09:15 --repeat weekly --byday Mon,Wed,Fri --count 12
node cli.js day 2026-07-06                          # occurrences on a date
node cli.js agenda 2026-07-01 2026-07-31            # a range
node cli.js month 2026 7                            # month grid with per-day counts
node cli.js conflicts 2026-07-01 2026-07-31         # overlapping events
node cli.js skip 1 2026-07-08                       # delete ONE occurrence of #1
node cli.js delete 1                                # delete the whole event
```

**The checks** — `node tests.js` (170 of them, no dependencies).

## The three things that are actually hard

### Trap 1 — a repeating event is one row, and COUNT/UNTIL belong to the rule, not the window

A weekly event is stored **once** (a start date + a rule) and *expanded* into
concrete occurrences only when you ask for a date range. The tempting shortcut —
generate occurrences inside the window and cap the list — is wrong, because
`COUNT` ("12 times") and `UNTIL` count against the **rule's own sequence from its
start**, not against whatever window you happen to be viewing. So the engine
walks the true sequence from the start date, applies COUNT/UNTIL there, and
*then* intersects with the window. The test pins it directly: a daily event with
`count: 3` starting Jan 1 has occurrences on Jan 1–3 only, so a window that
starts on **Jan 5 sees zero** — not three. Two more sub-traps live here:
**monthly-on-the-31st** must *skip* February, April, June, … rather than rolling
over to the 1st (the 31st recurs in only 7 months of 2026), and **yearly Feb 29**
must appear only in leap years (2024 → 2028 → 2032, never 2025–2027).

### Trap 2 — overlap is a half-open interval test, and midnight is not special

Two events conflict iff `aStart < bEnd && bStart < aEnd` — **strict**
inequalities over half-open intervals `[start, end)`. Get the `<` vs `<=` wrong
and back-to-back meetings (10:00–11:00 then 11:00–12:00) register as a clash.
The other half of the trap is that a time-of-day comparison is a lie: an event
that **crosses midnight** (23:00–01:00) and an event the next morning can overlap,
while two events at "10:00" on *different days* must not. The engine sidesteps
both by giving every occurrence an **absolute minute timestamp**
(`dayNumber × 1440 + minutes`), so conflict detection is plain integer arithmetic
and a sweep line, and midnight stops being a special case. Tests cover the
touching-but-not-overlapping pair, the midnight-crossing clash, and the
same-time-different-day non-clash.

### Trap 3 — editing one occurrence must not edit the series

The classic calendar bug: you move *this Thursday's* standup and every standup
moves. Editing a single occurrence writes an **override** keyed by that
occurrence's original date, and deleting one writes an **exception date**
(`EXDATE`); neither touches the stored rule. "Skip this one" removes exactly one
date and the series marches on; "edit this one" changes one occurrence's
subject/time while its siblings stay put; "the whole series" is a separate path
that rewrites the master. The tests assert that after a single delete the rule is
still intact (`freq` unchanged, one exdate recorded) and after a single override
the other occurrences and the master are untouched.

## What's in here

| File | Role |
| --- | --- |
| `calendar-core.js` | The engine: timezone-free date math (day numbers via a Gregorian algorithm, never the host `Date` for logic), duration that survives midnight, the recurrence expander (DAILY/WEEKLY+byweekday/MONTHLY/YEARLY with interval, COUNT/UNTIL, EXDATE, overrides), half-open conflict detection, the `EventStore` CRUD "database" with JSON persistence, and month-grid / agenda views. Runs in Node and the browser. |
| `cli.js` | Terminal calendar over a JSON store file: `add`, `list`, `day`, `agenda`, `month`, `conflicts`, `edit`, `delete`, `skip`, `seed`. |
| `index.html` / `style.css` / `script.js` | The browser UI: month grid, day agenda, add/edit form with live recurrence preview and a this-one-vs-series scope choice, conflict highlighting, `localStorage` persistence. |
| `tests.js` | 170 checks — date arithmetic and round-trips, duration/midnight, every recurrence shape and its edge cases, the COUNT-vs-window trap, EXDATE/override semantics, conflict detection, persistence round-trip, and the month-matrix view. |

## Honest scope

- The recurrence vocabulary is the common calendar set: a frequency, an
  interval, weekly by-weekday, and a COUNT **or** UNTIL end. The rarer RFC-5545
  parts — monthly "3rd Friday" (`BYSETPOS`), `WKST`, moving an occurrence to a
  *different day* — aren't built; the expander is shaped so they'd slot in.
- `COUNT` counts the instances the rule generates, *before* `EXDATE` removal
  (so skipping one occurrence doesn't extend the series), matching the common
  reading of the spec; this is pinned by a test.
- Everything is **naive local wall-clock time** — no timezones or DST. That's a
  deliberate scope line: the hard, interesting logic here is recurrence and
  overlap, and keeping time zone-free is what lets the date math stay exact and
  machine-independent.
- Storage is a JSON file (CLI) or `localStorage` (browser). It's a real,
  serialisable store with stable ids, but it isn't a networked multi-user
  backend.
