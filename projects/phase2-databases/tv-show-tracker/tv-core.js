/*
 * tv-core.js — the engine and "database" for the TV Show Tracker.
 *
 * One dependency-free module, shared by the browser UI, the CLI and the tests.
 * It holds the three things that make a TV tracker correct rather than merely
 * plausible:
 *
 *   1. EPISODE MATH ACROSS IRREGULAR SEASONS. A show's episodes are a flat,
 *      ordered sequence but are addressed as SxxEyy, and seasons have DIFFERENT
 *      lengths. Converting between an absolute episode index and (season,
 *      episode) — and finding the "next unwatched" across a season rollover
 *      (S01E13 -> S02E01) — must never assume every season is the same size.
 *   2. TIMEZONE-CORRECT AIRTIMES WITH INTEGER MINUTES. A show airs at a local
 *      wall-clock time on a channel in some timezone. All instants are integer
 *      "epoch minutes UTC", computed from the civil calendar directly (never the
 *      host's local Date), so "Thursdays 21:00 at UTC-5" resolves to the right
 *      UTC moment and the NEXT airing from a given "now" is exact.
 *   3. IDEMPOTENT "ABOUT TO START" REMINDERS. A reminder is due only inside the
 *      window [airtime - lead, airtime), names the channel (and episode), and
 *      FIRES ONCE — a fired-key log in the database keeps a re-check from
 *      sending the same reminder twice.
 *
 * Runs in Node (module.exports) and the browser (window.TVCore).
 */
'use strict';

/* =========================================================================
 * Calendar + clock — integer math, independent of the host timezone
 *
 * Instants are integer "epoch minutes" (minutes since 1970-01-01 00:00 UTC).
 * Days are "epoch days" (days since 1970-01-01). The civil<->days conversion is
 * Howard Hinnant's algorithm, which is exact for the proleptic Gregorian
 * calendar and never touches a floating-point date or the machine's locale.
 * ========================================================================= */

const MINS_PER_DAY = 1440;
const MINS_PER_WEEK = 10080;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
function daysInMonth(y, m) {
  if (m < 1 || m > 12) throw new Error('month out of range: ' + m);
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

// Floor division / modulo that behave for negative numbers too.
function fdiv(a, b) { return Math.floor(a / b); }
function fmod(a, b) { return a - b * Math.floor(a / b); }

// (y, m, d) -> days since 1970-01-01. Hinnant's days_from_civil.
function toEpochDay(y, m, d) {
  const yy = y - (m <= 2 ? 1 : 0);
  const era = fdiv(yy >= 0 ? yy : yy - 399, 400);
  const yoe = yy - era * 400;                                  // [0, 399]
  const doy = fdiv(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1; // [0, 365]
  const doe = yoe * 365 + fdiv(yoe, 4) - fdiv(yoe, 100) + doy;   // [0, 146096]
  return era * 146097 + doe - 719468;
}

// days since 1970-01-01 -> {y, m, d}. Hinnant's civil_from_days.
function fromEpochDay(z) {
  z += 719468;
  const era = fdiv(z >= 0 ? z : z - 146096, 146097);
  const doe = z - era * 146097;                                  // [0, 146096]
  const yoe = fdiv(doe - fdiv(doe, 1460) + fdiv(doe, 36524) - fdiv(doe, 146096), 365); // [0, 399]
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + fdiv(yoe, 4) - fdiv(yoe, 100));  // [0, 365]
  const mp = fdiv(5 * doy + 2, 153);                             // [0, 11]
  const d = doy - fdiv(153 * mp + 2, 5) + 1;                     // [1, 31]
  const m = mp < 10 ? mp + 3 : mp - 9;                           // [1, 12]
  return { y: y + (m <= 2 ? 1 : 0), m, d };
}

// 0 = Sunday .. 6 = Saturday. 1970-01-01 was a Thursday (4).
function weekdayFromEpochDay(n) { return fmod(n + 4, 7); }

function pad2(n) { n = Math.abs(n); return (n < 10 ? '0' : '') + n; }

function isValidDate(y, m, d) {
  if (![y, m, d].every((n) => Number.isInteger(n))) return false;
  if (m < 1 || m > 12) return false;
  if (d < 1 || d > daysInMonth(y, m)) return false;
  return true;
}

// "YYYY-MM-DD" -> {y, m, d}  (strict).
function parseDate(s) {
  if (typeof s !== 'string') throw new Error('date: expected string');
  const m = /^\s*(-?\d{1,6})-(\d{1,2})-(\d{1,2})\s*$/.exec(s);
  if (!m) throw new Error('date: expected YYYY-MM-DD, got ' + JSON.stringify(s));
  const y = +m[1], mo = +m[2], d = +m[3];
  if (!isValidDate(y, mo, d)) throw new Error('date: invalid calendar date ' + s);
  return { y, m: mo, d };
}
function formatDate(y, m, d) { return `${y}-${pad2(m)}-${pad2(d)}`; }

// "HH:MM" -> minutes of day [0, 1439] (strict, 24h).
function parseTime(s) {
  if (typeof s !== 'string') throw new Error('time: expected string');
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(s);
  if (!m) throw new Error('time: expected HH:MM, got ' + JSON.stringify(s));
  const hh = +m[1], mm = +m[2];
  if (hh > 23 || mm > 59) throw new Error('time: out of range ' + s);
  return hh * 60 + mm;
}
function formatTime(min) {
  if (!Number.isInteger(min) || min < 0 || min >= MINS_PER_DAY) throw new Error('time: out of range ' + min);
  return pad2(fdiv(min, 60)) + ':' + pad2(min % 60);
}

// Timezone offset (minutes EAST of UTC). Accepts "+02:00", "-05:00", "-0500",
// "UTC"/"Z"/"+0" -> 0, or a plain signed integer number of minutes.
function parseOffset(s) {
  if (typeof s === 'number') { if (!Number.isInteger(s) || Math.abs(s) > 16 * 60) throw new Error('offset out of range'); return s; }
  if (typeof s !== 'string') throw new Error('offset: expected string or number');
  const t = s.trim();
  if (/^(utc|z|gmt)$/i.test(t)) return 0;
  let m = /^([+-])(\d{1,2}):?(\d{2})$/.exec(t);
  if (m) {
    const sign = m[1] === '-' ? -1 : 1, hh = +m[2], mm = +m[3];
    if (hh > 16 || mm > 59) throw new Error('offset out of range: ' + s);
    return sign * (hh * 60 + mm);
  }
  m = /^([+-]?\d{1,4})$/.exec(t);
  if (m) { const v = +m[1]; if (Math.abs(v) > 16 * 60) throw new Error('offset out of range'); return v; }
  throw new Error('offset: expected +HH:MM, got ' + JSON.stringify(s));
}
function formatOffset(min) {
  const sign = min < 0 ? '-' : '+';
  const a = Math.abs(min);
  return sign + pad2(fdiv(a, 60)) + ':' + pad2(a % 60);
}

// 0..6 (Sun..Sat) from a name, abbreviation or number.
function parseWeekday(s) {
  if (typeof s === 'number') { if (Number.isInteger(s) && s >= 0 && s <= 6) return s; throw new Error('weekday out of range'); }
  if (typeof s !== 'string') throw new Error('weekday: expected string or number');
  const t = s.trim().toLowerCase();
  if (/^[0-6]$/.test(t)) return +t;
  let i = WEEKDAYS.findIndex((w) => w.toLowerCase() === t);
  if (i >= 0) return i;
  i = WEEKDAY_ABBR.findIndex((w) => w.toLowerCase() === t);
  if (i >= 0) return i;
  throw new Error('weekday: unknown ' + JSON.stringify(s));
}

// Local wall-clock (date + minute-of-day in a given offset) -> epoch minutes UTC.
// UTC = local - offset, where offset is minutes east of UTC.
function localToEpochMin(y, m, d, minOfDay, offsetMin) {
  return toEpochDay(y, m, d) * MINS_PER_DAY + minOfDay - offsetMin;
}

// Epoch minutes UTC -> wall clock in a given offset: {y,m,d,hh,mm,minOfDay,weekday,epochDay}.
function epochMinToLocal(epochMin, offsetMin) {
  const local = epochMin + offsetMin;
  const epochDay = fdiv(local, MINS_PER_DAY);
  const minOfDay = local - epochDay * MINS_PER_DAY;
  const { y, m, d } = fromEpochDay(epochDay);
  return { y, m, d, hh: fdiv(minOfDay, 60), mm: minOfDay % 60, minOfDay, weekday: weekdayFromEpochDay(epochDay), epochDay };
}

// "YYYY-MM-DD HH:MM" (+ optional offset) -> epoch minutes UTC.
function parseDateTime(s, offsetMin) {
  if (typeof s !== 'string') throw new Error('datetime: expected string');
  const m = /^\s*(-?\d{1,6}-\d{1,2}-\d{1,2})[ T](\d{1,2}:\d{2})\s*$/.exec(s);
  if (!m) throw new Error('datetime: expected "YYYY-MM-DD HH:MM", got ' + JSON.stringify(s));
  const { y, m: mo, d } = parseDate(m[1]);
  return localToEpochMin(y, mo, d, parseTime(m[2]), offsetMin || 0);
}

// Human string for an epoch minute in a given offset, e.g. "Thu 2026-01-08 21:00 (-05:00)".
function formatAiring(epochMin, offsetMin) {
  const l = epochMinToLocal(epochMin, offsetMin);
  return `${WEEKDAY_ABBR[l.weekday]} ${l.y}-${pad2(l.m)}-${pad2(l.d)} ${formatTime(l.minOfDay)} (${formatOffset(offsetMin)})`;
}

/* =========================================================================
 * Episode math — absolute index <-> (season, episode), across irregular seasons
 * ========================================================================= */

// Validate + total an array of per-season episode counts ([S1, S2, ...]).
function totalEpisodes(counts) {
  if (!Array.isArray(counts)) throw new Error('episodeCounts must be an array');
  let t = 0;
  for (const c of counts) {
    if (!Number.isInteger(c) || c < 0) throw new Error('episode count must be a non-negative integer, got ' + c);
    t += c;
  }
  return t;
}

// (season, episode) -> 1-based absolute index across the whole run.
function toAbsolute(counts, season, episode) {
  totalEpisodes(counts);
  if (!Number.isInteger(season) || season < 1 || season > counts.length) throw new Error('season out of range: ' + season);
  if (!Number.isInteger(episode) || episode < 1 || episode > counts[season - 1]) {
    throw new Error(`episode out of range: S${season} has ${counts[season - 1]} episode(s), asked E${episode}`);
  }
  let abs = episode;
  for (let i = 0; i < season - 1; i++) abs += counts[i];
  return abs;
}

// 1-based absolute index -> {season, episode}.
function fromAbsolute(counts, abs) {
  const total = totalEpisodes(counts);
  if (!Number.isInteger(abs) || abs < 1 || abs > total) throw new Error('absolute index out of range: ' + abs);
  let rem = abs;
  for (let s = 0; s < counts.length; s++) {
    if (rem <= counts[s]) return { season: s + 1, episode: rem };
    rem -= counts[s];
  }
  /* istanbul ignore next */
  throw new Error('unreachable');
}

// Episode after (season, episode), or null at the series finale.
function nextEpisode(counts, season, episode) {
  const abs = toAbsolute(counts, season, episode);
  if (abs >= totalEpisodes(counts)) return null;
  return fromAbsolute(counts, abs + 1);
}
// Episode before (season, episode), or null at the series premiere.
function prevEpisode(counts, season, episode) {
  const abs = toAbsolute(counts, season, episode);
  if (abs <= 1) return null;
  return fromAbsolute(counts, abs - 1);
}

function formatEp(season, episode) { return 'S' + pad2(season) + 'E' + pad2(episode); }

// Parse "S01E05", "S1E5", "1x05", "1.5" -> {season, episode}.
function parseEp(s) {
  if (typeof s !== 'string') throw new Error('episode: expected string');
  const t = s.trim();
  let m = /^s(\d{1,3})e(\d{1,3})$/i.exec(t);
  if (!m) m = /^(\d{1,3})[x.](\d{1,3})$/.exec(t);
  if (!m) throw new Error('episode: expected SxxEyy or NxMM, got ' + JSON.stringify(s));
  const season = +m[1], episode = +m[2];
  if (season < 1 || episode < 1) throw new Error('episode: season/episode are 1-based');
  return { season, episode };
}

/* =========================================================================
 * Shows — normalization, the watched/next-unwatched model, airings, reminders
 *
 * "watched" is a COUNT of episodes seen from the start (0..total). Storing a
 * count rather than an (S,E) pair is what makes next-unwatched trivially correct
 * across irregular season boundaries: nextUnwatched = fromAbsolute(watched + 1).
 * ========================================================================= */

const STATUSES = ['watching', 'planned', 'paused', 'completed', 'dropped'];

function normalizeShow(input) {
  if (!input || typeof input !== 'object') throw new Error('show must be an object');
  const title = String(input.title == null ? '' : input.title).trim();
  if (!title) throw new Error('show: title is required');

  const counts = (input.episodeCounts || []).map((n) => {
    const v = typeof n === 'string' ? parseInt(n, 10) : n;
    if (!Number.isInteger(v) || v < 0) throw new Error('episodeCounts: non-negative integers only');
    return v;
  });
  const total = totalEpisodes(counts);

  let watched = input.watched == null ? 0 : (typeof input.watched === 'string' ? parseInt(input.watched, 10) : input.watched);
  if (!Number.isInteger(watched) || watched < 0) throw new Error('watched must be a non-negative integer');
  if (watched > total) watched = total; // clamp; never pretend to have seen more than exists

  const offsetMin = parseOffset(input.offset == null ? (input.offsetMin == null ? 0 : input.offsetMin) : input.offset);

  let airWeekday = null, airTime = null;
  const hasSchedule = input.airWeekday != null && input.airTime != null;
  if (hasSchedule) {
    airWeekday = parseWeekday(input.airWeekday);
    airTime = typeof input.airTime === 'string' ? parseTime(input.airTime) : input.airTime;
    if (!Number.isInteger(airTime) || airTime < 0 || airTime >= MINS_PER_DAY) throw new Error('airTime out of range');
  }

  let premiere = null;
  if (input.premiere) {
    // Accept "YYYY-MM-DD" or an already-parsed {y, m, d} (e.g. from toJSON()).
    const p = (typeof input.premiere === 'object')
      ? (isValidDate(input.premiere.y, input.premiere.m, input.premiere.d) ? input.premiere : (() => { throw new Error('premiere: invalid date object'); })())
      : parseDate(input.premiere);
    premiere = { y: p.y, m: p.m, d: p.d };
  }

  let status = (input.status || 'watching').toLowerCase();
  if (!STATUSES.includes(status)) throw new Error('status: one of ' + STATUSES.join(', '));
  // A show you've finished is 'completed'; keep it honest if watched===total.
  if (status === 'watching' && total > 0 && watched === total) status = 'completed';

  let lead = input.leadMinutes == null ? 30 : (typeof input.leadMinutes === 'string' ? parseInt(input.leadMinutes, 10) : input.leadMinutes);
  if (!Number.isInteger(lead) || lead < 0) throw new Error('leadMinutes must be a non-negative integer');

  return {
    title,
    channel: String(input.channel == null ? '' : input.channel).trim(),
    offsetMin,
    airWeekday, airTime,
    episodeCounts: counts,
    watched,
    premiere,
    status,
    leadMinutes: lead,
    note: String(input.note == null ? '' : input.note).trim(),
  };
}

function hasSchedule(show) { return show.airWeekday != null && show.airTime != null; }

// {season, episode} of the next episode you haven't seen, or null if caught up.
function nextUnwatched(show) {
  const total = totalEpisodes(show.episodeCounts);
  if (show.watched >= total) return null;
  return fromAbsolute(show.episodeCounts, show.watched + 1);
}
// {season, episode} of the most recent episode you HAVE seen, or null.
function lastWatched(show) {
  if (show.watched < 1) return null;
  return fromAbsolute(show.episodeCounts, show.watched);
}
function progress(show) {
  const total = totalEpisodes(show.episodeCounts);
  const pct = total === 0 ? 0 : Math.round((show.watched / total) * 1000) / 10; // one decimal
  return { watched: show.watched, total, remaining: total - show.watched, pct, caughtUp: show.watched >= total };
}

// Epoch-minute of the premiere airing (S01E01), or null if no premiere/schedule.
function premiereEpochMin(show) {
  if (!show.premiere || !hasSchedule(show)) return null;
  return localToEpochMin(show.premiere.y, show.premiere.m, show.premiere.d, show.airTime, show.offsetMin);
}

// Smallest epoch-minute >= `nowEpochMin` whose local wall time matches the
// weekly schedule. Returns null for a show with no schedule.
function nextAiringFrom(show, nowEpochMin) {
  if (!hasSchedule(show)) return null;
  const l = epochMinToLocal(nowEpochMin, show.offsetMin);
  let dayDelta = fmod(show.airWeekday - l.weekday, 7);
  let airing = (l.epochDay + dayDelta) * MINS_PER_DAY + show.airTime - show.offsetMin;
  if (airing < nowEpochMin) airing += MINS_PER_WEEK; // same weekday but the time already passed
  return airing;
}

// All airings in [fromEpochMin, toEpochMin] inclusive.
function airingsBetween(show, fromEpochMin, toEpochMin) {
  const out = [];
  if (!hasSchedule(show) || toEpochMin < fromEpochMin) return out;
  let a = nextAiringFrom(show, fromEpochMin);
  while (a != null && a <= toEpochMin) { out.push(a); a += MINS_PER_WEEK; }
  return out;
}

// Which episode (absolute index) airs at `airingEpochMin`, assuming an
// uninterrupted weekly run from the premiere. null if unknown/out of range.
function episodeAiringAt(show, airingEpochMin) {
  const prem = premiereEpochMin(show);
  if (prem == null) return null;
  const diff = airingEpochMin - prem;
  if (diff < 0 || diff % MINS_PER_WEEK !== 0) return null;
  const abs = diff / MINS_PER_WEEK + 1;
  const total = totalEpisodes(show.episodeCounts);
  if (abs < 1 || abs > total) return null;
  return abs;
}

/* =========================================================================
 * The store — the "database": CRUD over shows, stable ids, a fired-reminder log
 * ========================================================================= */

function nextId(shows) {
  let max = 0;
  for (const s of shows) if (typeof s.id === 'number' && s.id > max) max = s.id;
  return max + 1;
}

class TVStore {
  constructor() {
    this.shows = [];
    this.fired = {};      // key "id@airingEpochMin" -> firedAtEpochMin (reminder dedup)
    this._seq = 0;
  }

  static fromJSON(obj) {
    const st = new TVStore();
    if (!obj || typeof obj !== 'object') return st;
    const shows = Array.isArray(obj.shows) ? obj.shows : [];
    for (const raw of shows) {
      const s = normalizeShow(raw);
      s.id = typeof raw.id === 'number' ? raw.id : nextId(st.shows);
      s.createdAt = raw.createdAt || null;
      st.shows.push(s);
    }
    st.fired = (obj.fired && typeof obj.fired === 'object') ? { ...obj.fired } : {};
    return st;
  }
  toJSON() { return { shows: this.shows, fired: this.fired }; }

  get(id) { return this.shows.find((s) => s.id === id) || null; }

  add(input, nowEpochMin) {
    const s = normalizeShow(input);
    s.id = nextId(this.shows);
    s.createdAt = nowEpochMin == null ? null : nowEpochMin;
    this.shows.push(s);
    return s;
  }

  update(id, patch) {
    const cur = this.get(id);
    if (!cur) throw new Error('no show #' + id);
    // Merge raw-ish fields then re-normalize so every invariant is re-checked.
    const merged = {
      title: patch.title != null ? patch.title : cur.title,
      channel: patch.channel != null ? patch.channel : cur.channel,
      offset: patch.offset != null ? patch.offset : cur.offsetMin,
      airWeekday: patch.airWeekday != null ? patch.airWeekday : cur.airWeekday,
      airTime: patch.airTime != null ? patch.airTime : (cur.airTime == null ? null : formatTime(cur.airTime)),
      episodeCounts: patch.episodeCounts != null ? patch.episodeCounts : cur.episodeCounts,
      watched: patch.watched != null ? patch.watched : cur.watched,
      premiere: patch.premiere != null ? patch.premiere : (cur.premiere ? formatDate(cur.premiere.y, cur.premiere.m, cur.premiere.d) : null),
      status: patch.status != null ? patch.status : cur.status,
      leadMinutes: patch.leadMinutes != null ? patch.leadMinutes : cur.leadMinutes,
      note: patch.note != null ? patch.note : cur.note,
    };
    const next = normalizeShow(merged);
    next.id = cur.id;
    next.createdAt = cur.createdAt;
    this.shows[this.shows.indexOf(cur)] = next;
    return next;
  }

  remove(id) {
    const i = this.shows.findIndex((s) => s.id === id);
    if (i < 0) throw new Error('no show #' + id);
    return this.shows.splice(i, 1)[0];
  }

  // Mark a show watched up to and including (season, episode).
  markWatchedUpTo(id, season, episode) {
    const s = this.get(id);
    if (!s) throw new Error('no show #' + id);
    s.watched = toAbsolute(s.episodeCounts, season, episode);
    if (s.watched === totalEpisodes(s.episodeCounts) && s.status === 'watching') s.status = 'completed';
    return s;
  }
  // Advance by one episode; no-op at the finale. Returns the new next-unwatched.
  watchNext(id) {
    const s = this.get(id);
    if (!s) throw new Error('no show #' + id);
    const total = totalEpisodes(s.episodeCounts);
    if (s.watched < total) s.watched++;
    if (s.watched === total && s.status === 'watching') s.status = 'completed';
    return s;
  }
  setWatchedCount(id, n) {
    const s = this.get(id);
    if (!s) throw new Error('no show #' + id);
    const total = totalEpisodes(s.episodeCounts);
    if (!Number.isInteger(n) || n < 0) throw new Error('count must be a non-negative integer');
    s.watched = Math.min(n, total);
    if (s.watched === total && s.status === 'watching') s.status = 'completed';
    return s;
  }

  // Upcoming airings across all scheduled shows within the next `windowMin`
  // minutes of `nowEpochMin`, soonest first.
  upcoming(nowEpochMin, windowMin) {
    const out = [];
    for (const s of this.shows) {
      if (s.status === 'completed' || s.status === 'dropped') continue;
      for (const a of airingsBetween(s, nowEpochMin, nowEpochMin + windowMin)) {
        const abs = episodeAiringAt(s, a);
        const se = abs == null ? null : fromAbsolute(s.episodeCounts, abs);
        out.push({ showId: s.id, title: s.title, channel: s.channel, airingEpochMin: a,
          startsInMin: a - nowEpochMin, episodeAbs: abs,
          episode: se == null ? null : formatEp(se.season, se.episode), offsetMin: s.offsetMin });
      }
    }
    out.sort((x, y) => x.airingEpochMin - y.airingEpochMin || x.showId - y.showId);
    return out;
  }

  // Reminders that are DUE right now: airing within [now, now + lead) and not
  // already fired. Pure (does not mutate); call fire() to record one as sent.
  dueReminders(nowEpochMin) {
    const out = [];
    for (const s of this.shows) {
      if (!hasSchedule(s) || s.status === 'completed' || s.status === 'dropped') continue;
      const a = nextAiringFrom(s, nowEpochMin);
      if (a == null) continue;
      // "About to start": now is at or past (airing - lead) and strictly before airing.
      if (nowEpochMin >= a - s.leadMinutes && nowEpochMin < a) {
        const key = reminderKey(s.id, a);
        if (this.fired[key]) continue;
        const abs = episodeAiringAt(s, a);
        const se = abs == null ? null : fromAbsolute(s.episodeCounts, abs);
        out.push({
          showId: s.id, title: s.title, channel: s.channel,
          airingEpochMin: a, startsInMin: a - nowEpochMin, key,
          episodeAbs: abs, offsetMin: s.offsetMin,
          episode: se == null ? null : formatEp(se.season, se.episode),
        });
      }
    }
    out.sort((x, y) => x.airingEpochMin - y.airingEpochMin || x.showId - y.showId);
    return out;
  }
  // Record a reminder key as fired so it never sends twice.
  fire(key, nowEpochMin) { this.fired[key] = nowEpochMin == null ? 1 : nowEpochMin; return key; }
  // Fire every currently-due reminder and return them (what a scheduler would send).
  fireDue(nowEpochMin) {
    const due = this.dueReminders(nowEpochMin);
    for (const r of due) this.fire(r.key, nowEpochMin);
    return due;
  }
  // Human one-line reminder message (what an email body would say).
  static reminderText(r) {
    const when = formatAiring(r.airingEpochMin, r.offsetMin);
    const ep = r.episode ? ' ' + r.episode : '';
    const ch = r.channel ? ' on ' + r.channel : '';
    const mins = r.startsInMin;
    const lead = mins <= 0 ? 'now' : 'in ' + mins + ' min';
    return `"${r.title}"${ep} starts ${lead}${ch} — ${when}`;
  }
}

function reminderKey(id, airingEpochMin) { return id + '@' + airingEpochMin; }

/* =========================================================================
 * CSV import/export of shows (RFC-4180), so the "database" round-trips to disk
 * ========================================================================= */

const CSV_COLUMNS = ['title', 'channel', 'offset', 'airWeekday', 'airTime', 'episodeCounts', 'watched', 'premiere', 'status', 'leadMinutes', 'note'];

function csvEscapeField(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function showToCSVRow(s) {
  return [
    s.title,
    s.channel,
    formatOffset(s.offsetMin),
    s.airWeekday == null ? '' : WEEKDAY_ABBR[s.airWeekday],
    s.airTime == null ? '' : formatTime(s.airTime),
    s.episodeCounts.join(' '),              // space-separated so it survives one CSV cell
    s.watched,
    s.premiere ? formatDate(s.premiere.y, s.premiere.m, s.premiere.d) : '',
    s.status,
    s.leadMinutes,
    s.note,
  ].map(csvEscapeField).join(',');
}

function toCSV(shows) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const s of shows) lines.push(showToCSVRow(s));
  return lines.join('\r\n') + '\r\n';
}

// RFC-4180 parser: a character-by-character state machine that handles quoted
// fields, doubled quotes, embedded commas/newlines, and CRLF or LF endings.
function parseCSVGrid(text) {
  const rows = [];
  let row = [], field = '', inQuotes = false, i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { if (text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function fromCSV(text) {
  const grid = parseCSVGrid(text);
  if (!grid.length) return { shows: [], errors: [] };
  const header = grid[0].map((h) => h.trim().toLowerCase());
  const alias = { showname: 'title', name: 'title', network: 'channel', tz: 'offset', timezone: 'offset',
    weekday: 'airweekday', day: 'airweekday', time: 'airtime', seasons: 'episodecounts', episodes: 'episodecounts',
    seen: 'watched', lead: 'leadminutes', notes: 'note' };
  const idx = {};
  header.forEach((h, i) => { const key = alias[h] || h; idx[key] = i; });
  const col = (r, name) => { const i = idx[name.toLowerCase()]; return i == null ? '' : (r[i] == null ? '' : r[i]); };

  const shows = [], errors = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r];
    if (cells.length === 1 && cells[0].trim() === '') continue; // blank line
    try {
      const countsRaw = col(cells, 'episodecounts').trim();
      const counts = countsRaw === '' ? [] : countsRaw.split(/[\s|]+/).filter(Boolean).map((x) => {
        const v = parseInt(x, 10); if (!Number.isInteger(v)) throw new Error('bad episode count ' + JSON.stringify(x)); return v;
      });
      const show = normalizeShow({
        title: col(cells, 'title'),
        channel: col(cells, 'channel'),
        offset: col(cells, 'offset').trim() || 0,
        airWeekday: col(cells, 'airweekday').trim() || null,
        airTime: col(cells, 'airtime').trim() || null,
        episodeCounts: counts,
        watched: col(cells, 'watched').trim() || 0,
        premiere: col(cells, 'premiere').trim() || null,
        status: col(cells, 'status').trim() || 'watching',
        leadMinutes: col(cells, 'leadminutes').trim() || 30,
        note: col(cells, 'note'),
      });
      shows.push(show);
    } catch (e) {
      errors.push({ row: r + 1, message: e.message });
    }
  }
  return { shows, errors };
}

/* ========================================================================= */

const api = {
  // constants
  MINS_PER_DAY, MINS_PER_WEEK, WEEKDAYS, WEEKDAY_ABBR, STATUSES,
  // calendar + clock
  isLeap, daysInMonth, fdiv, fmod, toEpochDay, fromEpochDay, weekdayFromEpochDay,
  isValidDate, parseDate, formatDate, parseTime, formatTime, parseOffset, formatOffset,
  parseWeekday, localToEpochMin, epochMinToLocal, parseDateTime, formatAiring,
  // episodes
  totalEpisodes, toAbsolute, fromAbsolute, nextEpisode, prevEpisode, formatEp, parseEp,
  // shows
  normalizeShow, hasSchedule, nextUnwatched, lastWatched, progress,
  premiereEpochMin, nextAiringFrom, airingsBetween, episodeAiringAt,
  // store
  TVStore, reminderKey,
  // csv
  CSV_COLUMNS, csvEscapeField, toCSV, parseCSVGrid, fromCSV,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.TVCore = api;
