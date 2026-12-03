# TV Show Tracker

> Source 2 (karan/Projects) · **Databases** · project 6 of 7
> Built by an automated [Claude Code](https://claude.com/claude-code) routine.

**The task (karan/Projects):** *search online TV-guide sites for a show's air
dates and times, save them to a database, and send an email reminder before a
show airs — for people who want to catch a show later without a PVR.*

A watchlist and air-date tracker: add shows and their episodes, mark what you've
watched, see the week's schedule at a glance, and get a reminder queue for
episodes about to air that you haven't seen yet. One dependency-free engine
(`tracker-core.js`) is the "database" and the brains; it drives a browser UI, a
terminal CLI and a test suite, so the same ordering, schedule and reminder logic
is exercised three ways.

## Try it

**In the browser** — open `index.html`. It loads a sample library (Severance,
The Bear, Ted Lasso, Pluribus). Pick a show to see its episodes in order, tick
them off, watch the **progress bar** and **"next up"** update, read the
**This week** schedule grouped by air date, and work the **Reminders** panel:
episodes airing within the lead window that you haven't watched, with a **Send**
button that records them so they won't nag again. Add shows and episodes, remove
them, filter the library, and **Export / Import CSV**. Everything persists in
`localStorage`. The **"as of"** date at the top pins "now" so you can see how the
schedule and reminders behave on any day.

**In a terminal** — the same engine, backed by a JSON file:

```bash
node cli.js seed --today 2026-12-03              # a small sample library
node cli.js add-show "The Wire" --network HBO --status ended
node cli.js add-ep "The Wire" 1 1 --date 2002-06-02 --title "The Target" --runtime 60
node cli.js shows                                 # library with progress bars
node cli.js episodes "The Wire"                   # episodes in order + next up
node cli.js watch "The Wire" 1 1                  # mark S01E01 watched
node cli.js catchup "The Wire" 1 5                # mark everything up to S01E05
node cli.js next "The Wire"                        # next unwatched episode
node cli.js upcoming --today 2026-12-03 --days 7   # the week's schedule
node cli.js reminders --today 2026-12-03 --lead 1  # issue due reminders (records them)
node cli.js reminders --dry --lead 2               # preview without recording
node cli.js export shows.csv                        # lossless CSV out
node cli.js import shows.csv --file other.json      # …and back in
node cli.js stats                                   # library roll-up + backlog
```

**The checks** — `node tests.js` (103 of them, no dependencies).

## The three things that are actually hard

### Trap 1 — "what do I watch next" follows (season, number), not air date

The obvious way to order episodes is by air date. It's wrong often enough to
matter: a between-seasons **special** can air *after* a later regular episode, a
pilot gets **re-run** with a newer date, and a streaming drop can list episodes
out of broadcast order. Order by air date and "next up" sends you to the wrong
place. So the canonical order here is **`(season, number)`**, and `nextUnwatched`
walks that order to find the earliest unseen episode. The test suite pins the
trap directly: a show whose S00 special has the *latest* air date of all still
reports **S00E01 → S01E01 → S01E02 → S02E01** in production order. `markWatchedUpTo`
("I'm caught up to here") uses the same ordering, and an optional `airedBy` date
keeps `nextUnwatched` from recommending an episode that hasn't actually aired yet.

### Trap 2 — schedule math is timezone-free integer date arithmetic

"Airs in the next 7 days" is the kind of thing that works all year and then
breaks the weekend the clocks change, because subtracting two `Date` objects
across a DST boundary gives 6 days 23 hours, not 7. Dates here are **date-only
`YYYY-MM-DD` strings**, and every span goes through a **day ordinal** (days since
1970-01-01) computed with Howard Hinnant's civil-date algorithm. `addDays` and
`daysBetween` are exact integer inverses — the tests advance one ordinal at a
time across **2,000+ consecutive days** (leap days included) and confirm every
one round-trips. The `upcoming` window is an **inclusive** `[asOf, asOf+days]`
range, so an episode airing exactly on the boundary day is included and one the
day after is not — pinned by tests, along with "airs today → 0 days".

### Trap 3 — reminders must fire exactly once

The task is "send me a reminder before it airs". The subtle requirement hiding in
that sentence is **don't send it twice**. So the reminder log is part of the
store: `dueReminders(asOf, lead)` is a **pure read** (episodes airing within the
lead window, unwatched, not already reminded), and `sendReminders(...)` returns
that same batch *and records each episode as reminded* — so a second call for the
same window returns **nothing**. The tests pin the whole lifecycle: send fires
once, a repeat send is empty, **widening** the window the next day fires only the
newly-eligible episode, marking an episode **watched** removes it from the queue,
**unwatching** brings it back, and `pruneReminders` drops records for episodes
that have already aired so a long-lived store doesn't grow forever.

## What's in here

| File | Role |
| --- | --- |
| `tracker-core.js` | The engine: timezone-free date math (`toOrdinal`/`fromOrdinal`/`addDays`/`daysBetween`, exact inverses), show + episode records with validation, the `TrackerStore` CRUD "database" with stable ids, cascading delete and JSON persistence, `(season,number)` ordering (`nextUnwatched`, `markWatchedUpTo`, `progress`), the `upcoming`/`schedule` window, the fire-once reminder queue (`dueReminders`/`sendReminders`/`pruneReminders`), and the RFC-4180 `toCSV`/`fromCSV` round-trip. Runs in Node and the browser. |
| `cli.js` | Terminal tracker over a JSON store file: `seed`, `add-show`, `add-ep`, `shows`, `search`, `episodes`, `watch`/`unwatch`, `catchup`, `next`, `upcoming`, `reminders` (with `--dry`), `export`, `import`, `stats`. `--today` pins "now" for reproducible output. |
| `index.html` / `style.css` / `script.js` | The browser UI: stat cards, searchable library with progress bars, a show-detail episode table with watch toggles and "next up", a by-date schedule, the reminder queue with a Send button, CSV import/export, and `localStorage` persistence. |
| `tests.js` | 103 checks — date ordinal inverses and span math, record normalization, store CRUD and id stability, the `(season,number)` ordering trap, progress/catch-up, the inclusive schedule window, the fire-once reminder lifecycle, JSON persistence, stats, and the full CSV round-trip with comma/quote/newline titles and aliased headers. |

## Honest scope

- **A local database, not a web scraper.** The original task opens with "search
  online TV-guide sites". Live scraping means a network dependency and a target
  site's markup to track; this zero-dependency project instead models the part
  that's actually interesting and durable — the **schedule/watchlist database**
  and the correct ordering/reminder logic on top of it. Air dates are entered (or
  imported via CSV) rather than fetched; a real build would wire `addEpisode` to a
  TV-data API, and nothing else in the engine would change.
- **A reminder *queue*, not an SMTP client.** "Send an email reminder" is modeled
  as computing and recording the batch of reminders that are due — the exact
  payload a mailer would send — with the fire-once guarantee that's the hard part.
  Actually delivering email would mean a mail dependency and credentials, which
  this offline tool deliberately avoids; `sendReminders` is the seam you'd hook a
  real mailer onto.
- **CSV, not a binary database file.** The store persists as JSON (CLI) or
  `localStorage` (browser) and interchanges via lossless RFC-4180 CSV — the format
  spreadsheets and other tools read natively — rather than a proprietary DB file.
- **One air date per episode, date-only.** Episodes carry a single `YYYY-MM-DD`
  air date (no per-timezone broadcast times or multiple regional airings); the
  date-only model is exactly what makes the schedule math reliable.
