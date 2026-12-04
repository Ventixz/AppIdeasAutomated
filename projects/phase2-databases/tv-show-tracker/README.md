# TV Show Tracker

> Source 2 (karan/Projects) · **Databases** · project 6 of 7
> Built by an automated [Claude Code](https://claude.com/claude-code) routine.

**The task (karan/Projects):** *"Got a favorite show you don't want to miss?
Don't have a PVR or want to be able to find the show to then PVR it later? Make
an application which can search various online TV Guide sites, locate the
shows/times/channels and add them to a database application. The database/website
then can send you email reminders that a show is about to start and which channel
it will be on."*

A personal TV library: track the shows you're watching, exactly where you are in
each (`SxxEyy`, across seasons of different lengths), when the next episode airs
and on which channel — and get an **"about to start" reminder** that names the
channel and episode and fires **once**. One dependency-free engine
(`tv-core.js`) is the "database" and the brains; it drives a browser UI, a
terminal CLI and a test suite, so the same episode math, timezone handling and
reminder logic are exercised three ways.

## Try it

**In the browser** — open `index.html`, click **Load sample library**, and the
page fills with five shows, summary cards (shows / watching / episodes watched /
caught up), an **Upcoming** panel (the next airings across all shows, soonest
first, each tagged with the episode and channel), and a **library table** with a
progress bar per show, the next unwatched episode, and the next airing in the
show's own timezone. Hit **+1 ep** to advance, **Edit** a show, filter by status,
and **Export / Import CSV**. Set the **"Now"** picker to a time just before a
show's airtime and an amber **About to start** banner appears. Everything persists
in `localStorage`.

**In a terminal** — the same engine, backed by a JSON file. `--now` pins the
current time (UTC) so reminders are reproducible:

```bash
node cli.js seed                                   # a small sample library
node cli.js add --title "Severance" --channel "Apple TV+" --tz -05:00 \
     --day Fri --time 00:00 --seasons "9 10" --premiere 2022-02-18
node cli.js list                                   # progress + next airing per show
node cli.js show 2                                 # one show in detail
node cli.js watched 2 S02E05                        # mark watched up to an episode
node cli.js next 2                                  # advance one episode
node cli.js upcoming --days 7 --now "2026-01-10 12:00"
node cli.js reminders --now "2026-01-12 01:50"      # what's about to start
node cli.js reminders --now "2026-01-12 01:50" --send   # …and mark them sent (once)
node cli.js export shows.csv                         # lossless CSV out
node cli.js import shows.csv                         # …and back in
```

**The checks** — `node tests.js` (188 of them, no dependencies).

## The three things that are actually hard

### Trap 1 — episode math across seasons of different lengths

A show's episodes are a single ordered run, but you address them as `SxxEyy`, and
**seasons are not the same length**. The naive tracker stores your position as an
`(season, episode)` pair and computes "next episode" as `episode + 1` — which
walks straight off the end of a 10-episode season into a non-existent `S01E11`
instead of crossing to `S02E01`. The fix is to treat the run as a flat sequence:
your progress is a single **count of episodes watched from the start**, and
`nextUnwatched` is just `fromAbsolute(watched + 1)`. Converting an absolute index
to `(season, episode)` and back walks the per-season counts, so with seasons of
`[10, 13, 12, 7]` the engine knows `S01E10` is absolute 10, the **next** episode
is `S02E01` (absolute 11), the series finale is absolute 42, and it refuses an
impossible `S01E11`. The test suite round-trips **every one of the 42 episodes**
through absolute↔`SxxEyy`, and pins the season-rollover cases and an **empty
(unaired) middle season** — where `S03E01` must still land on the right absolute
index.

### Trap 2 — airtimes are timezone-correct, computed in integer minutes

A show airs at a local wall-clock time on a channel — "Thursdays 21:00 Eastern".
Working out when that *actually* is, and when the **next** airing falls relative
to "now", is where TV trackers quietly go wrong: they lean on the host machine's
local `Date`, so the answer changes depending on where the server runs. This
engine never touches the host timezone. Every instant is an **integer number of
minutes since the Unix epoch, in UTC**, and the civil-calendar⇄day-number
conversion is done directly (Howard Hinnant's algorithm), so `localToEpochMin`
turns "2026-01-08 21:00 at UTC-5" into the correct UTC moment (02:00 the next
day), and `nextAiringFrom(show, now)` finds the next matching weekday-and-time at
or after any given instant — correctly rolling to next week when today's slot has
already passed, and still catching *tonight's* airing when it's only Thursday
morning. The tests pin the cross-midnight offset conversions (UTC-5 and
UTC+05:30), the "exactly at airtime / one minute late / same morning" boundaries,
and weekly expansion over a window.

### Trap 3 — "about to start" reminders fire once, and name the channel

The task is explicit: *remind me a show is **about to start**, and which channel.*
"About to start" is a **window**, not an instant — a reminder is due when now is
inside `[airtime − lead, airtime)`: not 31 minutes early (if the lead is 30), not
once the episode has already begun. And a reminder must **fire exactly once** —
re-checking every minute, as a real scheduler would, must not email you the same
"starts in 12 minutes" five times. The database keeps a **fired-key log**
(`showId@airingEpochMin`); `dueReminders` is pure and skips anything already
logged, and `fireDue` sends the due set and records it, so the second check that
minute returns nothing — while **next week's** airing is a fresh key that fires
again. Each reminder carries the channel and the mapped episode, and
`reminderText` renders the one-liner an email body would use. The tests pin the
window edges, the dedup across re-checks, and that completed, dropped and
unscheduled shows never remind.

## What's in here

| File | Role |
| --- | --- |
| `tv-core.js` | The engine: timezone-free integer-minute calendar/clock (`toEpochDay`/`fromEpochDay`, `localToEpochMin`, `nextAiringFrom`), episode math (`toAbsolute`/`fromAbsolute`/`nextEpisode` across irregular seasons), the show model (`watched` count → `nextUnwatched`/`progress`), the `TVStore` CRUD "database" with stable ids and a fired-reminder log (`dueReminders`/`fireDue`/`upcoming`), and the RFC-4180 `toCSV`/`fromCSV` round-trip. Runs in Node and the browser. |
| `cli.js` | Terminal tracker over a JSON store file: `seed`, `add`, `list`, `show`, `watched`, `next`, `upcoming`, `reminders` (`--send` fires), `edit`, `rm`, `export`, `import`; `--now` pins the clock. |
| `index.html` / `style.css` / `script.js` | The browser UI: summary cards, add/edit form, Upcoming panel, an "about to start" banner, a filterable library table with progress bars and a one-click **+1 ep**, CSV import/export, a **"Now"** override, `localStorage` persistence. |
| `tests.js` | 188 checks — the calendar round-trip and weekdays, offset/time/weekday parsing, episode math (all 42 episodes + rollovers + empty seasons), the watched/next-unwatched model, airing computation and weekly expansion, store CRUD and id stability, the reminder window and dedup, and the full CSV round-trip with its RFC-4180 edge cases. |

## Honest scope

- **No live TV-guide scraping.** The task opens with "search various online TV
  Guide sites". This routine has no network access, so instead of scraping a
  guide the app models it as data you **enter or import** (title, channel,
  timezone, weekly slot, season lengths, premiere) — which is the "add them to a
  database application" half of the task, done losslessly. The hard, interesting
  parts are the episode/airtime/reminder logic, not an HTML scraper that would
  rot the week a guide site changes its markup.
- **Reminders are computed and rendered, not emailed.** There's no SMTP server
  here; `reminders --send` produces exactly the text an email body would carry and
  records it as sent (so it fires once). Wiring `reminderText` to a mailer is a
  few lines, left out deliberately.
- **Weekly schedules, fixed UTC offset (no DST database).** A schedule is one
  weekly slot (weekday + time) at a **fixed** offset. The engine is fully
  timezone-*correct* for a given offset, but it doesn't carry a tz database, so it
  won't automatically shift an airing across a daylight-saving change — set the
  offset that's in effect. Mid-season breaks aren't modelled either: the
  episode↔airing mapping assumes an uninterrupted weekly run from the premiere.
- **Storage is a JSON file (CLI) or `localStorage` (browser).** A real,
  serialisable store with stable ids and a fired-reminder log — but not a
  networked or multi-user backend.
