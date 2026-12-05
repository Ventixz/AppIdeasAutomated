/*
 * planner-core.js — the engine and "database" for the Travel Planner System.
 *
 * One dependency-free module, shared by the browser UI, the CLI and the tests.
 * The task (karan/Projects, Databases) is: take a traveller's details — where,
 * when, how much money — and GENERATE a plan telling them where to go and what to
 * do. The easy version is a text box you type an itinerary into; the honest
 * version is three things that quietly go wrong, all solved here:
 *
 *   1. CALENDAR TILING. A trip of N nights is N+1 calendar days. Those days must
 *      be partitioned across the cities you visit with NO gap and NO overlap —
 *      every date assigned to exactly one city, travel days flagged — and the
 *      dates themselves computed without ever touching the host machine's local
 *      `Date` (integer epoch-days, Hinnant's algorithm), so the plan is the same
 *      wherever it runs.
 *   2. EXACT APPORTIONMENT. Splitting a budget across categories (or nights
 *      across cities) by weight ALWAYS leaves a rounding remainder — three ways
 *      of $100 is $33.33 × 3 = $99.99, a cent lost. Every split here is done in
 *      integer units by the largest-remainder (Hamilton) method, so the parts
 *      sum to EXACTLY the whole, every time, with a deterministic tie-break.
 *   3. TWO-CONSTRAINT SELECTION. "What to do today" is a knapsack with two caps
 *      at once — the hours in the day AND the money for the day — maximising how
 *      well the chosen activities match the traveller's interests, never
 *      scheduling the same activity twice across the whole trip. The per-day pick
 *      is the exact optimum over the day's candidates, not a hopeful greedy grab.
 *
 * Runs in Node (module.exports) and the browser (window.PlannerCore).
 */
'use strict';

/* =========================================================================
 * 1. Calendar — integer epoch-days, independent of the host timezone.
 *
 * A date is a civil (year, month, day). We convert it to an integer "epoch day"
 * (days since 1970-01-01) with Howard Hinnant's exact algorithm, so date
 * arithmetic (how many nights, what is the date N days later, which weekday) is
 * pure integer math that never depends on where the code runs.
 * ========================================================================= */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_ABBR = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
function daysInMonth(y, m) {
  if (m < 1 || m > 12) throw new Error('month out of range: ' + m);
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}
function fdiv(a, b) { return Math.floor(a / b); }

// (y, m, d) -> days since 1970-01-01. Hinnant's days_from_civil.
function toEpochDay(y, m, d) {
  const yy = y - (m <= 2 ? 1 : 0);
  const era = fdiv(yy >= 0 ? yy : yy - 399, 400);
  const yoe = yy - era * 400;
  const doy = fdiv(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1;
  const doe = yoe * 365 + fdiv(yoe, 4) - fdiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}
// days since 1970-01-01 -> (y, m, d). Hinnant's civil_from_days.
function fromEpochDay(z) {
  z += 719468;
  const era = fdiv(z >= 0 ? z : z - 146096, 146097);
  const doe = z - era * 146097;
  const yoe = fdiv(doe - fdiv(doe, 1460) + fdiv(doe, 36524) - fdiv(doe, 146096), 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + fdiv(yoe, 4) - fdiv(yoe, 100));
  const mp = fdiv(5 * doy + 2, 153);
  const d = doy - fdiv(153 * mp + 2, 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return { y: y + (m <= 2 ? 1 : 0), m, d };
}
function weekdayFromEpochDay(z) {
  // 1970-01-01 was a Thursday (4).
  return ((z % 7) + 4 + 7 * 1000) % 7;
}

// "YYYY-MM-DD" -> epoch day, strict (rejects impossible dates like 2026-02-30).
function parseDate(s) {
  if (typeof s !== 'string') throw new Error('date must be a string');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) throw new Error('date must be YYYY-MM-DD: ' + s);
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12) throw new Error('month out of range: ' + s);
  if (d < 1 || d > daysInMonth(y, mo)) throw new Error('day out of range: ' + s);
  return toEpochDay(y, mo, d);
}
function formatDate(epochDay) {
  const c = fromEpochDay(epochDay);
  const p = (n) => String(n).padStart(2, '0');
  return c.y + '-' + p(c.m) + '-' + p(c.d);
}
function prettyDate(epochDay) {
  const c = fromEpochDay(epochDay);
  return WEEKDAY_ABBR[weekdayFromEpochDay(epochDay)] + ' ' + MONTH_ABBR[c.m] + ' ' + c.d;
}

/* =========================================================================
 * 2. Apportionment — largest remainder (Hamilton), exact integer math.
 *
 * Split an integer `total` into `weights.length` integer parts, as proportional
 * to the weights as whole numbers allow, so the parts sum to EXACTLY `total`.
 * Everything is integer: base_i = floor(total*w_i / W), the leftover
 * (total - Σ base) is handed out one each to the largest remainders
 * rem_i = (total*w_i) mod W. Ties break by larger weight, then lower index, so
 * the result is deterministic. No floating point, so no lost cents.
 * ========================================================================= */

function apportion(total, weights) {
  if (!Number.isInteger(total) || total < 0) throw new Error('total must be a non-negative integer');
  const n = weights.length;
  for (let i = 0; i < n; i++) {
    if (!Number.isInteger(weights[i]) || weights[i] < 0) throw new Error('weights must be non-negative integers');
  }
  if (n === 0) {
    if (total !== 0) throw new Error('cannot apportion a non-zero total over zero parts');
    return [];
  }
  const W = weights.reduce((a, b) => a + b, 0);
  if (W === 0) {
    // No weight information: split as evenly as possible, remainder to the front.
    const base = Math.floor(total / n), rem = total - base * n;
    return weights.map((_, i) => base + (i < rem ? 1 : 0));
  }
  const base = weights.map((w) => Math.floor((total * w) / W));
  const rem = weights.map((w) => (total * w) % W);
  const used = base.reduce((a, b) => a + b, 0);
  const leftover = total - used;
  const order = rem
    .map((r, i) => ({ i, r, w: weights[i] }))
    .sort((a, b) => b.r - a.r || b.w - a.w || a.i - b.i);
  const res = base.slice();
  for (let k = 0; k < leftover; k++) res[order[k].i]++;
  return res;
}

// Like apportion, but every part gets at least `min` first.
function apportionMin(total, weights, min) {
  min = min == null ? 1 : min;
  if (!Number.isInteger(min) || min < 0) throw new Error('min must be a non-negative integer');
  const n = weights.length;
  if (n * min > total) throw new Error('total ' + total + ' cannot give each of ' + n + ' parts a minimum of ' + min);
  const rest = apportion(total - n * min, weights);
  return rest.map((x) => x + min);
}

/* =========================================================================
 * 3. Money — integer cents, parsed and formatted without floats.
 * ========================================================================= */

function parseMoney(s) {
  if (typeof s === 'number') {
    if (!Number.isFinite(s)) throw new Error('bad amount');
    return Math.round(s * 100);
  }
  if (typeof s !== 'string') throw new Error('amount must be a string or number');
  let t = s.trim().replace(/[$,\s]/g, '');
  if (t === '') throw new Error('empty amount');
  let sign = 1;
  if (t[0] === '-') { sign = -1; t = t.slice(1); }
  else if (t[0] === '+') { t = t.slice(1); }
  const m = /^(\d*)(?:\.(\d{0,2}))?$/.exec(t);
  if (!m || (m[1] === '' && (m[2] == null || m[2] === ''))) throw new Error('bad amount: ' + s);
  const whole = m[1] === '' ? 0 : parseInt(m[1], 10);
  const frac = m[2] == null ? 0 : parseInt((m[2] + '00').slice(0, 2), 10);
  return sign * (whole * 100 + frac);
}
function formatMoney(cents) {
  if (!Number.isInteger(cents)) throw new Error('cents must be an integer');
  const sign = cents < 0 ? '-' : '';
  let v = Math.abs(cents);
  const dollars = Math.floor(v / 100);
  const c = v % 100;
  const withCommas = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + '$' + withCommas + '.' + String(c).padStart(2, '0');
}

/* =========================================================================
 * 4. The catalogue — the "database" of destinations and activities.
 *
 * Each activity: { id, city, name, category, costCents, minutes, tags[], rating }.
 * `rating` is 1..5 (base desirability); `tags` are matched against the
 * traveller's interests to add to an activity's score.
 * ========================================================================= */

const CATEGORIES = ['sight', 'museum', 'food', 'outdoor', 'nightlife', 'shopping', 'tour'];

function activity(id, city, name, category, cost, minutes, tags, rating) {
  if (!id || !city || !name) throw new Error('activity needs id, city, name');
  if (CATEGORIES.indexOf(category) < 0) throw new Error('unknown category: ' + category);
  if (!Number.isInteger(minutes) || minutes <= 0) throw new Error('minutes must be a positive integer');
  const costCents = typeof cost === 'number' && Number.isInteger(cost) ? cost : parseMoney(cost);
  if (costCents < 0) throw new Error('cost cannot be negative');
  if (!(rating >= 1 && rating <= 5)) throw new Error('rating must be 1..5');
  return {
    id: String(id), city: String(city), name: String(name), category,
    costCents, minutes, tags: (tags || []).map(String), rating,
  };
}

// A small but real sample catalogue across five cities.
function sampleCatalogue() {
  const A = activity;
  return [
    // Paris
    A('par-eiffel', 'Paris', 'Eiffel Tower summit', 'sight', 2990, 150, ['icon', 'views', 'architecture'], 5),
    A('par-louvre', 'Paris', 'The Louvre', 'museum', 2200, 240, ['art', 'history', 'museum'], 5),
    A('par-orsay', 'Paris', 'Musée d’Orsay', 'museum', 1600, 150, ['art', 'museum'], 4),
    A('par-seine', 'Paris', 'Seine river cruise', 'tour', 1700, 75, ['views', 'relaxed', 'water'], 4),
    A('par-montm', 'Paris', 'Montmartre walk', 'outdoor', 0, 120, ['walk', 'views', 'free'], 4),
    A('par-bistro', 'Paris', 'Classic bistro dinner', 'food', 4500, 120, ['food', 'local'], 4),
    A('par-market', 'Paris', 'Marché d’Aligre', 'food', 800, 90, ['food', 'market', 'local'], 3),
    A('par-catacombs', 'Paris', 'The Catacombs', 'sight', 2900, 90, ['history', 'offbeat'], 4),
    // Rome
    A('rom-colosseum', 'Rome', 'Colosseum + Forum', 'sight', 1800, 210, ['history', 'icon', 'ancient'], 5),
    A('rom-vatican', 'Rome', 'Vatican Museums', 'museum', 2700, 240, ['art', 'history', 'museum'], 5),
    A('rom-pantheon', 'Rome', 'Pantheon', 'sight', 500, 60, ['history', 'architecture', 'free'], 4),
    A('rom-trastevere', 'Rome', 'Trastevere food crawl', 'food', 5500, 150, ['food', 'local', 'nightlife'], 4),
    A('rom-trevi', 'Rome', 'Trevi Fountain', 'sight', 0, 45, ['icon', 'free', 'walk'], 4),
    A('rom-gelato', 'Rome', 'Gelato tasting walk', 'food', 1500, 75, ['food', 'relaxed'], 3),
    A('rom-borghese', 'Rome', 'Galleria Borghese', 'museum', 2500, 120, ['art', 'museum'], 4),
    // Tokyo
    A('tok-senso', 'Tokyo', 'Senso-ji Temple', 'sight', 0, 90, ['history', 'free', 'walk'], 4),
    A('tok-tsukiji', 'Tokyo', 'Tsukiji outer market', 'food', 3000, 120, ['food', 'market', 'local'], 5),
    A('tok-shibuya', 'Tokyo', 'Shibuya + Harajuku', 'shopping', 0, 150, ['shopping', 'free', 'walk'], 4),
    A('tok-teamlab', 'Tokyo', 'teamLab digital art', 'museum', 3800, 150, ['art', 'museum', 'offbeat'], 5),
    A('tok-skytree', 'Tokyo', 'Tokyo Skytree', 'sight', 2500, 90, ['views', 'icon'], 4),
    A('tok-ramen', 'Tokyo', 'Ramen + izakaya night', 'food', 4000, 120, ['food', 'nightlife', 'local'], 4),
    A('tok-ueno', 'Tokyo', 'Ueno Park + museums', 'outdoor', 1000, 180, ['outdoor', 'museum', 'walk'], 3),
    // New York
    A('nyc-met', 'New York', 'The Met', 'museum', 3000, 210, ['art', 'history', 'museum'], 5),
    A('nyc-highline', 'New York', 'High Line + Chelsea', 'outdoor', 0, 120, ['walk', 'free', 'views'], 4),
    A('nyc-empire', 'New York', 'Empire State at dusk', 'sight', 4400, 90, ['views', 'icon'], 4),
    A('nyc-broadway', 'New York', 'Broadway show', 'nightlife', 12000, 180, ['nightlife', 'show'], 5),
    A('nyc-deli', 'New York', 'Classic deli lunch', 'food', 2500, 60, ['food', 'local'], 3),
    A('nyc-central', 'New York', 'Central Park loop', 'outdoor', 0, 120, ['outdoor', 'walk', 'free'], 4),
    A('nyc-moma', 'New York', 'MoMA', 'museum', 3000, 150, ['art', 'museum'], 4),
    // Barcelona
    A('bcn-sagrada', 'Barcelona', 'Sagrada Família', 'sight', 2600, 120, ['architecture', 'icon', 'history'], 5),
    A('bcn-guell', 'Barcelona', 'Park Güell', 'outdoor', 1000, 120, ['architecture', 'outdoor', 'views'], 4),
    A('bcn-boqueria', 'Barcelona', 'La Boqueria market', 'food', 1200, 75, ['food', 'market', 'local'], 4),
    A('bcn-gothic', 'Barcelona', 'Gothic Quarter walk', 'outdoor', 0, 120, ['walk', 'history', 'free'], 4),
    A('bcn-tapas', 'Barcelona', 'Tapas + vermouth crawl', 'food', 4000, 150, ['food', 'nightlife', 'local'], 4),
    A('bcn-beach', 'Barcelona', 'Barceloneta beach', 'outdoor', 0, 120, ['outdoor', 'relaxed', 'free'], 3),
    A('bcn-picasso', 'Barcelona', 'Picasso Museum', 'museum', 1400, 120, ['art', 'museum'], 4),
  ];
}

function citiesInCatalogue(catalogue) {
  const seen = [];
  for (const a of catalogue) if (seen.indexOf(a.city) < 0) seen.push(a.city);
  return seen;
}

/* =========================================================================
 * 5. The trip model + day plan (calendar tiling).
 * ========================================================================= */

// Allocate `totalNights` across cities by weight, each city at least one night.
// We apportion the whole total proportionally first (so the split stays as true
// to the weights as possible — 10 nights at 3:1:1 is 6/2/2, not a floor-reserved
// 5/3/2), then lift any city that landed on zero up to one night by borrowing a
// night from the largest city. The sum is preserved at every step, so the result
// still totals exactly `totalNights` with every city >= 1.
function allocateNights(totalNights, cityWeights) {
  if (!Number.isInteger(totalNights) || totalNights < 0) throw new Error('nights must be a non-negative integer');
  const n = cityWeights.length;
  if (n === 0) { if (totalNights !== 0) throw new Error('nights with no cities'); return []; }
  if (totalNights < n) throw new Error('a ' + totalNights + '-night trip cannot visit ' + n + ' cities (need at least one night each)');
  const res = apportion(totalNights, cityWeights);
  // Bump each zero up to one, stealing a night from the current largest (>1).
  // Terminates because totalNights >= n guarantees enough nights to go around.
  let guard = 0;
  while (res.indexOf(0) >= 0) {
    if (++guard > n * totalNights + n + 1) throw new Error('allocateNights failed to converge');
    const zeroIdx = res.indexOf(0);
    let maxIdx = -1, maxVal = 1;
    for (let i = 0; i < n; i++) if (res[i] > maxVal) { maxVal = res[i]; maxIdx = i; }
    if (maxIdx < 0) throw new Error('allocateNights: no city has a spare night');
    res[maxIdx]--; res[zeroIdx]++;
  }
  return res;
}

// Tile the N+1 calendar days across the cities. Every day is assigned exactly one
// city; a day whose city differs from the night before is a "transfer".
function buildDays(startEpochDay, nightsPerCity, cityNames) {
  if (nightsPerCity.length !== cityNames.length) throw new Error('nights/cities length mismatch');
  const cityOfNight = [];
  nightsPerCity.forEach((nn, ci) => { for (let k = 0; k < nn; k++) cityOfNight.push(ci); });
  const totalNights = cityOfNight.length;
  const days = [];
  for (let d = 0; d <= totalNights; d++) {
    const cityIdx = d < totalNights ? cityOfNight[d] : cityOfNight[totalNights - 1];
    const prevCity = d > 0 ? cityOfNight[d - 1] : null;
    const isTransfer = d > 0 && d < totalNights && cityOfNight[d] !== prevCity;
    let kind;
    if (totalNights === 0) kind = 'daytrip';
    else if (d === 0) kind = 'arrival';
    else if (d === totalNights) kind = 'departure';
    else if (isTransfer) kind = 'transfer';
    else kind = 'full';
    days.push({
      dayIndex: d,
      epochDay: startEpochDay + d,
      date: formatDate(startEpochDay + d),
      pretty: prettyDate(startEpochDay + d),
      weekday: WEEKDAYS[weekdayFromEpochDay(startEpochDay + d)],
      cityIndex: cityIdx,
      city: cityNames[cityIdx],
      kind,
      transferFrom: isTransfer ? cityNames[prevCity] : null,
    });
  }
  return days;
}

/* =========================================================================
 * 6. Interest scoring + the two-constraint per-day selection.
 * ========================================================================= */

// Score an activity given interest weights {tag: points}. Base is the rating;
// each matched interest tag adds its points. Deterministic, no randomness.
function scoreActivity(act, interests) {
  let s = act.rating;
  const w = interests || {};
  for (const tag of act.tags) if (w[tag]) s += w[tag];
  return s;
}

/*
 * Choose the best subset of `candidates` whose total minutes <= minuteCap AND
 * total cost <= centCap, maximising total score. This is a 0/1 knapsack with TWO
 * capacities at once — neither a pure time nor a pure money knapsack — so we find
 * the exact optimum by enumerating subsets when the candidate set is small
 * (<= SUBSET_LIMIT), which is the honest answer for a day's shortlist. For an
 * unusually large shortlist we fall back to a score-density greedy (documented).
 * Ties break toward: higher score, then lower cost, then more activities, then
 * lexicographic ids — fully deterministic.
 */
const SUBSET_LIMIT = 20;

function chooseActivities(candidates, minuteCap, centCap) {
  const feasible = candidates.filter((a) => a.minutes <= minuteCap && a.costCents <= centCap);
  if (feasible.length === 0) return { chosen: [], score: 0, minutes: 0, costCents: 0, optimal: true };
  if (feasible.length <= SUBSET_LIMIT) return chooseBySubsets(feasible, minuteCap, centCap);
  return chooseByGreedy(feasible, minuteCap, centCap);
}

function summarise(set) {
  let score = 0, minutes = 0, costCents = 0;
  for (const a of set) { score += a._score; minutes += a.minutes; costCents += a.costCents; }
  return { score, minutes, costCents };
}

// Compare two candidate solutions; return true if A is strictly better than B.
function better(a, b) {
  if (a.score !== b.score) return a.score > b.score;
  if (a.costCents !== b.costCents) return a.costCents < b.costCents;
  if (a.chosen.length !== b.chosen.length) return a.chosen.length > b.chosen.length;
  const ka = a.chosen.map((x) => x.id).sort().join(',');
  const kb = b.chosen.map((x) => x.id).sort().join(',');
  return ka < kb;
}

function chooseBySubsets(feasible, minuteCap, centCap) {
  const n = feasible.length;
  let best = { chosen: [], score: 0, minutes: 0, costCents: 0 };
  for (let mask = 1; mask < (1 << n); mask++) {
    let minutes = 0, cost = 0, score = 0;
    const chosen = [];
    let ok = true;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        const a = feasible[i];
        minutes += a.minutes; cost += a.costCents; score += a._score;
        if (minutes > minuteCap || cost > centCap) { ok = false; break; }
        chosen.push(a);
      }
    }
    if (!ok) continue;
    const cand = { chosen, score, minutes, costCents: cost };
    if (better(cand, best)) best = cand;
  }
  best.optimal = true;
  return best;
}

function chooseByGreedy(feasible, minuteCap, centCap) {
  // score per (minutes + a notional cost in minutes) — a documented heuristic.
  const ranked = feasible.slice().sort((a, b) => {
    const da = a._score / (a.minutes + a.costCents / 100 + 1);
    const db = b._score / (b.minutes + b.costCents / 100 + 1);
    return db - da || a.costCents - b.costCents || (a.id < b.id ? -1 : 1);
  });
  let minutes = 0, cost = 0, score = 0;
  const chosen = [];
  for (const a of ranked) {
    if (minutes + a.minutes <= minuteCap && cost + a.costCents <= centCap) {
      minutes += a.minutes; cost += a.costCents; score += a._score; chosen.push(a);
    }
  }
  return { chosen, score, minutes, costCents: cost, optimal: false };
}

/* =========================================================================
 * 7. The planner — put it all together into an itinerary.
 *
 * Input trip:
 *   {
 *     startDate: 'YYYY-MM-DD',
 *     nights: integer,
 *     cities: [ { name, weight? }, ... ]   // ordered; weight defaults to 1
 *     budget: dollars-or-cents              // total trip budget
 *     interests: { tag: points, ... }       // e.g. { art: 3, food: 2 }
 *     dailyHours: number                     // sightseeing hours on a FULL day
 *     split: { lodging, food, activities, transport, misc }  // weight points
 *   }
 * ========================================================================= */

const DEFAULT_SPLIT = { lodging: 40, food: 20, activities: 25, transport: 10, misc: 5 };

// Per-unit cost estimates (integer cents). These drive the HONEST cost estimate
// that is compared against the budget, so "over budget" actually means
// something. They are intentionally separate from the budget split (which is
// how much you are WILLING to spend per category): the split is an allowance,
// these rates are what the trip is likely to cost.
const DEFAULT_RATES = {
  lodgingPerNight: 12000, // $120 / night
  foodPerDay: 4500,       // $45 / day
  transferCost: 9000,     // $90 per leg (getting in + each city change)
  miscPerDay: 1500,       // $15 / day
};

function normaliseTrip(trip) {
  if (!trip || typeof trip !== 'object') throw new Error('trip must be an object');
  const startEpoch = parseDate(trip.startDate);
  const nights = trip.nights;
  if (!Number.isInteger(nights) || nights < 0) throw new Error('nights must be a non-negative integer');
  const cities = (trip.cities || []).map((c, i) => {
    if (typeof c === 'string') c = { name: c };
    if (!c || !c.name) throw new Error('city ' + i + ' needs a name');
    const weight = c.weight == null ? 1 : c.weight;
    if (!Number.isInteger(weight) || weight < 0) throw new Error('city weight must be a non-negative integer');
    return { name: String(c.name), weight };
  });
  if (cities.length === 0) throw new Error('a trip needs at least one city');
  const budgetCents = typeof trip.budget === 'number' && Number.isInteger(trip.budget) && trip.budgetIsCents
    ? trip.budget
    : parseMoney(trip.budget);
  if (budgetCents < 0) throw new Error('budget cannot be negative');
  const interests = {};
  if (trip.interests) {
    for (const k of Object.keys(trip.interests)) {
      const v = trip.interests[k];
      if (!Number.isFinite(v) || v < 0) throw new Error('interest weight must be a non-negative number: ' + k);
      interests[k] = v;
    }
  }
  const dailyHours = trip.dailyHours == null ? 8 : trip.dailyHours;
  if (!(dailyHours > 0)) throw new Error('dailyHours must be positive');
  const split = Object.assign({}, DEFAULT_SPLIT, trip.split || {});
  for (const k of Object.keys(split)) {
    if (!Number.isInteger(split[k]) || split[k] < 0) throw new Error('split weight must be a non-negative integer: ' + k);
  }
  const rates = Object.assign({}, DEFAULT_RATES, trip.rates || {});
  for (const k of Object.keys(rates)) {
    if (!Number.isInteger(rates[k]) || rates[k] < 0) throw new Error('rate must be a non-negative integer (cents): ' + k);
  }
  return { startEpoch, nights, cities, budgetCents, interests, dailyHours, split, rates, name: trip.name || 'My trip' };
}

// Minutes available for activities on a given day kind.
function minutesForDay(kind, dailyMinutes) {
  if (kind === 'full') return dailyMinutes;
  if (kind === 'daytrip') return dailyMinutes;
  // arrival / departure / transfer are travel days — roughly half a day of time.
  return Math.floor(dailyMinutes / 2);
}

function plan(trip, catalogue) {
  const t = normaliseTrip(trip);
  catalogue = catalogue || sampleCatalogue();

  // --- calendar: nights per city, then tile the days ---
  const nightsPerCity = allocateNights(t.nights, t.cities.map((c) => c.weight));
  const cityNames = t.cities.map((c) => c.name);
  const days = buildDays(t.startEpoch, nightsPerCity, cityNames);

  // --- budget: split the total across categories, exact to the cent ---
  const splitKeys = Object.keys(t.split);
  const splitParts = apportion(t.budgetCents, splitKeys.map((k) => t.split[k]));
  const categoryBudget = {};
  splitKeys.forEach((k, i) => { categoryBudget[k] = splitParts[i]; });

  // The activities pool is spread across the days, weighted by available time,
  // so a full day gets a bigger slice than an arrival afternoon.
  const dailyMinutes = Math.round(t.dailyHours * 60);
  const dayMinutes = days.map((d) => minutesForDay(d.kind, dailyMinutes));
  const dayActivityBudget = apportion(categoryBudget.activities, dayMinutes.map((m) => Math.max(m, 1)));

  // --- activities: per-day two-constraint pick, no repeats across the trip ---
  const byCity = {};
  for (const a of catalogue) { (byCity[a.city] || (byCity[a.city] = [])).push(a); }
  const used = {};
  let unscoredWarning = false;

  const planDays = days.map((day, di) => {
    const pool = (byCity[day.city] || [])
      .filter((a) => !used[a.id])
      .map((a) => Object.assign({}, a, { _score: scoreActivity(a, t.interests) }));
    if ((byCity[day.city] || []).length === 0) unscoredWarning = true;
    const minuteCap = dayMinutes[di];
    const centCap = dayActivityBudget[di];
    const pick = chooseActivities(pool, minuteCap, centCap);
    for (const a of pick.chosen) used[a.id] = true;
    // present chosen sorted by score desc for a sensible reading order
    const chosen = pick.chosen.slice().sort((a, b) => b._score - a._score || a.costCents - b.costCents || (a.id < b.id ? -1 : 1));
    return {
      dayIndex: day.dayIndex,
      date: day.date,
      pretty: day.pretty,
      weekday: day.weekday,
      city: day.city,
      kind: day.kind,
      transferFrom: day.transferFrom,
      minutesAvailable: minuteCap,
      minutesUsed: pick.minutes,
      budgetCents: centCap,
      spentCents: pick.costCents,
      score: pick.score,
      optimal: pick.optimal,
      activities: chosen.map((a) => ({
        id: a.id, name: a.name, category: a.category,
        costCents: a.costCents, minutes: a.minutes, score: a._score, tags: a.tags,
      })),
    };
  });

  // --- totals ---
  const activitiesSpent = planDays.reduce((s, d) => s + d.spentCents, 0);
  const totalScore = planDays.reduce((s, d) => s + d.score, 0);
  const chosenCount = planDays.reduce((s, d) => s + d.activities.length, 0);
  const numDays = planDays.length;
  const legs = t.cities.length; // one leg in + one per city change

  // HONEST cost estimate, independent of the budget, so "over budget" means
  // the trip is likely to cost more than you have. Activities use the real
  // chosen spend; the rest use per-unit rates.
  const categoryEstimate = {
    lodging: t.rates.lodgingPerNight * t.nights,
    food: t.rates.foodPerDay * numDays,
    activities: activitiesSpent,
    transport: t.rates.transferCost * legs,
    misc: t.rates.miscPerDay * numDays,
  };
  const estimatedTotal = categoryEstimate.lodging + categoryEstimate.food +
    categoryEstimate.activities + categoryEstimate.transport + categoryEstimate.misc;

  return {
    name: t.name,
    startDate: formatDate(t.startEpoch),
    endDate: formatDate(t.startEpoch + t.nights),
    nights: t.nights,
    days: numDays,
    cities: t.cities.map((c, i) => ({ name: c.name, nights: nightsPerCity[i] })),
    budgetCents: t.budgetCents,
    categoryBudget,          // the ALLOWANCE split (exact apportionment of the budget)
    categoryEstimate,        // the HONEST estimated spend per category
    activitiesSpentCents: activitiesSpent,
    activitiesBudgetCents: categoryBudget.activities,
    activitiesRemainingCents: categoryBudget.activities - activitiesSpent,
    estimatedTotalCents: estimatedTotal,
    overBudget: estimatedTotal > t.budgetCents,
    totalScore,
    activityCount: chosenCount,
    plan: planDays,
    warnings: unscoredWarning ? ['Some cities have no activities in the catalogue; add them to get suggestions.'] : [],
  };
}

/* =========================================================================
 * 8. Rendering — one itinerary, several faces (text / CSV / markdown).
 * ========================================================================= */

function renderText(result) {
  const L = [];
  L.push(result.name + '  (' + result.startDate + ' → ' + result.endDate + ', ' +
    result.nights + ' nights, ' + result.days + ' days)');
  L.push(result.cities.map((c) => c.name + ' ×' + c.nights + 'n').join('  →  '));
  L.push('');
  L.push('Budget ' + formatMoney(result.budgetCents) + '   est. total ' +
    formatMoney(result.estimatedTotalCents) + (result.overBudget ? '  *** OVER BUDGET ***' : '  (within budget)'));
  const ce = result.categoryEstimate, cb = result.categoryBudget;
  const pair = (k) => formatMoney(ce[k]) + '/' + formatMoney(cb[k]);
  L.push('  (estimate/allowance)  lodging ' + pair('lodging') + ' | food ' + pair('food') +
    ' | activities ' + pair('activities') + ' | transport ' + pair('transport') + ' | misc ' + pair('misc'));
  L.push('');
  for (const d of result.plan) {
    const tag = d.kind === 'full' ? '' : ' [' + d.kind + (d.transferFrom ? ' from ' + d.transferFrom : '') + ']';
    L.push('Day ' + (d.dayIndex + 1) + '  ' + d.pretty + '  —  ' + d.city + tag);
    if (d.activities.length === 0) {
      L.push('    (free time)');
    } else {
      for (const a of d.activities) {
        L.push('    • ' + a.name + '  (' + fmtHm(a.minutes) + ', ' + formatMoney(a.costCents) + ', score ' + a.score + ')');
      }
    }
    L.push('    day spend ' + formatMoney(d.spentCents) + ' / ' + formatMoney(d.budgetCents) +
      ', time ' + fmtHm(d.minutesUsed) + ' / ' + fmtHm(d.minutesAvailable));
  }
  L.push('');
  L.push('Total: ' + result.activityCount + ' activities, interest score ' + result.totalScore + '.');
  for (const w of result.warnings) L.push('! ' + w);
  return L.join('\n');
}

function fmtHm(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (h === 0) return m + 'm';
  if (m === 0) return h + 'h';
  return h + 'h' + String(m).padStart(2, '0');
}

// RFC-4180 CSV of the flat itinerary (one row per activity, plus free-time rows).
function csvField(s) {
  s = String(s);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function renderCsv(result) {
  const rows = [['day', 'date', 'weekday', 'city', 'kind', 'activity', 'category', 'minutes', 'cost', 'score']];
  for (const d of result.plan) {
    if (d.activities.length === 0) {
      rows.push([d.dayIndex + 1, d.date, d.weekday, d.city, d.kind, '(free time)', '', 0, '0.00', 0]);
    } else {
      for (const a of d.activities) {
        rows.push([d.dayIndex + 1, d.date, d.weekday, d.city, d.kind, a.name, a.category, a.minutes,
          (a.costCents / 100).toFixed(2), a.score]);
      }
    }
  }
  return rows.map((r) => r.map(csvField).join(',')).join('\r\n');
}

function renderMarkdown(result) {
  const L = [];
  L.push('# ' + result.name);
  L.push('');
  L.push('**' + result.startDate + ' → ' + result.endDate + '** · ' + result.nights +
    ' nights · ' + result.cities.map((c) => c.name + ' (' + c.nights + 'n)').join(' → '));
  L.push('');
  L.push('Budget **' + formatMoney(result.budgetCents) + '**, estimated total **' +
    formatMoney(result.estimatedTotalCents) + '**' + (result.overBudget ? ' ⚠️ over budget' : ' ✅ within budget') + '.');
  L.push('');
  for (const d of result.plan) {
    const tag = d.kind === 'full' ? '' : ' _(' + d.kind + (d.transferFrom ? ' from ' + d.transferFrom : '') + ')_';
    L.push('### Day ' + (d.dayIndex + 1) + ' — ' + d.pretty + ' — ' + d.city + tag);
    if (d.activities.length === 0) {
      L.push('- _free time_');
    } else {
      for (const a of d.activities) {
        L.push('- **' + a.name + '** — ' + fmtHm(a.minutes) + ', ' + formatMoney(a.costCents) + ' (score ' + a.score + ')');
      }
    }
    L.push('');
  }
  return L.join('\n');
}

/* =========================================================================
 * 9. Serialisation — a lossless JSON store with defensive parsing.
 * ========================================================================= */

function serializeTrip(trip) {
  // Store the normalised, canonical form so it round-trips exactly.
  const t = normaliseTrip(trip);
  return JSON.stringify({
    v: 1,
    name: t.name,
    startDate: formatDate(t.startEpoch),
    nights: t.nights,
    cities: t.cities,
    budgetCents: t.budgetCents,
    interests: t.interests,
    dailyHours: t.dailyHours,
    split: t.split,
    rates: t.rates,
  });
}

function deserializeTrip(json) {
  let obj;
  try { obj = typeof json === 'string' ? JSON.parse(json) : json; }
  catch (e) { throw new Error('corrupt trip JSON'); }
  if (!obj || typeof obj !== 'object') throw new Error('corrupt trip JSON');
  const trip = {
    name: typeof obj.name === 'string' ? obj.name : 'My trip',
    startDate: obj.startDate,
    nights: obj.nights,
    cities: Array.isArray(obj.cities) ? obj.cities : [],
    budget: Number.isInteger(obj.budgetCents) ? obj.budgetCents : 0,
    budgetIsCents: true,
    interests: obj.interests && typeof obj.interests === 'object' ? obj.interests : {},
    dailyHours: Number.isFinite(obj.dailyHours) ? obj.dailyHours : 8,
    split: obj.split && typeof obj.split === 'object' ? obj.split : undefined,
    rates: obj.rates && typeof obj.rates === 'object' ? obj.rates : undefined,
  };
  // Validate by normalising; throws on anything impossible.
  normaliseTrip(trip);
  return trip;
}

/* ========================================================================= */

const PlannerCore = {
  // calendar
  isLeap, daysInMonth, toEpochDay, fromEpochDay, weekdayFromEpochDay,
  parseDate, formatDate, prettyDate, WEEKDAYS, MONTH_ABBR,
  // apportionment + money
  apportion, apportionMin, parseMoney, formatMoney,
  // catalogue
  CATEGORIES, activity, sampleCatalogue, citiesInCatalogue,
  // trip + calendar tiling
  allocateNights, buildDays, normaliseTrip, minutesForDay,
  // scoring + selection
  scoreActivity, chooseActivities, SUBSET_LIMIT,
  // planner + render + store
  plan, DEFAULT_SPLIT, renderText, renderCsv, renderMarkdown, fmtHm,
  serializeTrip, deserializeTrip,
};

if (typeof module !== 'undefined' && module.exports) module.exports = PlannerCore;
if (typeof window !== 'undefined') window.PlannerCore = PlannerCore;
