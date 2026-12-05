/*
 * tests.js — checks for the Travel Planner engine.
 * No dependencies. Run: node tests.js
 */
'use strict';
const P = require('./planner-core.js');

let passed = 0, failed = 0;
const fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); } }
function eq(a, b, msg) {
  const aa = JSON.stringify(a), bb = JSON.stringify(b);
  ok(aa === bb, (msg || 'eq') + '  expected ' + bb + ' got ' + aa);
}
function throws(fn, msg) {
  let threw = false; try { fn(); } catch (e) { threw = true; }
  ok(threw, (msg || 'should throw'));
}
function sum(a) { return a.reduce((x, y) => x + y, 0); }

// ---------------------------------------------------------------------------
// Calendar: civil <-> epoch day (Hinnant), independent of host timezone
// ---------------------------------------------------------------------------
eq(P.toEpochDay(1970, 1, 1), 0, 'epoch day 0 = 1970-01-01');
eq(P.toEpochDay(1969, 12, 31), -1, '1969-12-31 = -1');
eq(P.toEpochDay(2000, 1, 1), 10957, '2000-01-01');
eq(P.toEpochDay(2000, 3, 1), 11017, '2000-03-01 (leap)');
(function () {
  let rt = true, wd = true;
  for (let n = -4000; n <= 40000; n += 31) {
    const c = P.fromEpochDay(n);
    if (P.toEpochDay(c.y, c.m, c.d) !== n) rt = false;
    const w = P.weekdayFromEpochDay(n);
    if (w < 0 || w > 6) wd = false;
  }
  ok(rt, 'fromEpochDay/toEpochDay round-trip over a wide range');
  ok(wd, 'weekday always 0..6, including negatives');
})();
eq(P.weekdayFromEpochDay(0), 4, '1970-01-01 is a Thursday (4)');
eq(P.weekdayFromEpochDay(-1), 3, '1969-12-31 is a Wednesday (3)');
ok(P.isLeap(2000) && !P.isLeap(1900) && P.isLeap(2024) && !P.isLeap(2026), 'leap years');
eq(P.daysInMonth(2024, 2), 29, 'Feb 2024 = 29');
eq(P.daysInMonth(2026, 2), 28, 'Feb 2026 = 28');

// parseDate strictness
eq(P.formatDate(P.parseDate('2026-12-05')), '2026-12-05', 'parse/format round-trip');
throws(() => P.parseDate('2026-02-30'), 'rejects Feb 30');
throws(() => P.parseDate('2026-13-01'), 'rejects month 13');
throws(() => P.parseDate('2026-00-10'), 'rejects month 0');
throws(() => P.parseDate('2026-1-1'), 'rejects non-zero-padded');
throws(() => P.parseDate('not a date'), 'rejects garbage');
eq(P.parseDate('2024-02-29'), P.toEpochDay(2024, 2, 29), 'accepts Feb 29 on a leap year');
throws(() => P.parseDate('2026-02-29'), 'rejects Feb 29 on a non-leap year');
// date arithmetic: N nights later
eq(P.formatDate(P.parseDate('2026-12-30') + 5), '2027-01-04', 'crosses the year boundary');

// ---------------------------------------------------------------------------
// TRAP 2 — apportionment: largest remainder, exact integer sums
// ---------------------------------------------------------------------------
// the classic "three ways of $100 loses a cent" case: here it must NOT
eq(P.apportion(10000, [1, 1, 1]), [3334, 3333, 3333], '$100 / 3 = 33.34/33.33/33.33, sums to 100');
eq(sum(P.apportion(10000, [1, 1, 1])), 10000, '… and sums to exactly 10000 cents');
eq(P.apportion(10, [1, 1, 1]), [4, 3, 3], '10 over 3 equal weights -> 4,3,3 (remainder to first by tie-break)');
eq(sum(P.apportion(10, [1, 1, 1])), 10, '10 over 3 sums to 10');
eq(P.apportion(100, [40, 20, 25, 10, 5]), [40, 20, 25, 10, 5], 'exact proportional split needs no rounding');
eq(sum(P.apportion(100, [40, 20, 25, 10, 5])), 100, 'split sums to 100');
// weighted, with a remainder to hand out
eq(sum(P.apportion(7, [1, 1, 1])), 7, '7 over 3 sums to 7');
eq(P.apportion(7, [1, 1, 1]), [3, 2, 2], '7 over 3 -> 3,2,2');
// larger-weight tie-break: equal fractional remainders, bigger weight wins the +1
(function () {
  const r = P.apportion(5, [2, 2, 1]); // W=5, quotas 2.0,2.0,1.0 -> exact, no remainder
  eq(r, [2, 2, 1], 'exact weighted split');
})();
(function () {
  // total*w mod W ties -> larger weight first. total=4, weights [1,1]: quotas 2,2 exact
  eq(P.apportion(4, [1, 1]), [2, 2], '4 over 2 equal');
  // total=3, weights [1,1]: base 1,1 rem 1,1 -> tie, larger weight (equal) then lower index
  eq(P.apportion(3, [1, 1]), [2, 1], '3 over 2 -> remainder to first on a tie');
})();
// zero total
eq(P.apportion(0, [3, 1, 1]), [0, 0, 0], 'zero total -> all zero');
// zero weights -> even split
eq(P.apportion(10, [0, 0, 0]), [4, 3, 3], 'all-zero weights fall back to even split');
eq(sum(P.apportion(10, [0, 0, 0])), 10, '… still sums to total');
// property: random apportionments always sum exactly and parts are non-negative
(function () {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let allSum = true, allNonNeg = true, allProp = true;
  for (let t = 0; t < 400; t++) {
    const n = 1 + Math.floor(rnd() * 6);
    const total = Math.floor(rnd() * 100000);
    const weights = [];
    for (let i = 0; i < n; i++) weights.push(Math.floor(rnd() * 10));
    const r = P.apportion(total, weights);
    if (sum(r) !== total) allSum = false;
    if (r.some((x) => x < 0)) allNonNeg = false;
    // each part is within 1 of its ideal quota when weights have mass
    const W = sum(weights);
    if (W > 0) {
      for (let i = 0; i < n; i++) {
        const ideal = total * weights[i] / W;
        if (r[i] < Math.floor(ideal) || r[i] > Math.ceil(ideal)) allProp = false;
      }
    }
  }
  ok(allSum, 'apportion always sums to the exact total (400 random cases)');
  ok(allNonNeg, 'apportion never produces a negative part');
  ok(allProp, 'apportion keeps each part within 1 of its ideal quota');
})();
// apportionMin
eq(P.apportionMin(7, [1, 1, 1], 1), [3, 2, 2], 'apportionMin 7/3 min 1 -> 3,2,2');
eq(P.apportionMin(3, [5, 1, 1], 1), [1, 1, 1], 'apportionMin gives each the minimum when total is tight');
eq(sum(P.apportionMin(10, [3, 1, 1], 1)), 10, 'apportionMin sums to total');
throws(() => P.apportionMin(2, [1, 1, 1], 1), 'apportionMin throws when total < n*min');
throws(() => P.apportion(10, [1, -1]), 'rejects negative weight');
throws(() => P.apportion(-1, [1, 1]), 'rejects negative total');
throws(() => P.apportion(1.5, [1, 1]), 'rejects non-integer total');

// ---------------------------------------------------------------------------
// Money — integer cents
// ---------------------------------------------------------------------------
eq(P.parseMoney('$1,234.56'), 123456, 'parse $1,234.56');
eq(P.parseMoney('0.1'), 10, 'parse 0.1');
eq(P.parseMoney('100'), 10000, 'parse 100');
eq(P.parseMoney('-$5.00'), -500, 'parse negative');
eq(P.parseMoney('.5'), 50, 'parse .5');
eq(P.formatMoney(123456), '$1,234.56', 'format $1,234.56');
eq(P.formatMoney(5), '$0.05', 'format $0.05');
eq(P.formatMoney(-500), '-$5.00', 'format negative');
throws(() => P.parseMoney('abc'), 'rejects non-numeric money');
throws(() => P.parseMoney('1.234'), 'rejects 3 decimal places');
// 1000 dimes sum to exactly $100 via apportion-free summation
(function () {
  let total = 0;
  for (let i = 0; i < 1000; i++) total += P.parseMoney('0.10');
  eq(total, 10000, '1000 x $0.10 = exactly $100.00 in integer cents');
})();

// ---------------------------------------------------------------------------
// TRAP 1 — calendar tiling: nights per city + days partition exactly
// ---------------------------------------------------------------------------
// allocateNights
eq(P.allocateNights(7, [1, 1, 1]), [3, 2, 2], '7 nights / 3 cities -> 3,2,2 (no night lost)');
eq(sum(P.allocateNights(7, [1, 1, 1])), 7, '… sums to 7 (the naive floor would be 6)');
eq(P.allocateNights(3, [1, 1, 1]), [1, 1, 1], '3 nights / 3 cities -> one each');
eq(P.allocateNights(10, [3, 1, 1]), [6, 2, 2], '10 nights weighted 3:1:1');
eq(sum(P.allocateNights(10, [3, 1, 1])), 10, '… sums to 10');
throws(() => P.allocateNights(2, [1, 1, 1]), 'cannot visit 3 cities in 2 nights');
eq(P.allocateNights(5, [1]), [5], 'single city gets all nights');

// buildDays tiles exactly: N+1 days, each assigned a city, dates contiguous
(function () {
  const start = P.parseDate('2026-06-01');
  const nights = P.allocateNights(5, [1, 1]); // [3,2]
  const days = P.buildDays(start, nights, ['Paris', 'Rome']);
  eq(days.length, 6, '5 nights -> 6 days');
  // dates are contiguous, one per day, no gap/overlap
  let contiguous = true;
  for (let i = 0; i < days.length; i++) if (days[i].epochDay !== start + i) contiguous = false;
  ok(contiguous, 'days are contiguous dates starting at the start date');
  // every day has exactly one city
  ok(days.every((d) => typeof d.city === 'string' && d.city.length > 0), 'every day has a city');
  // first 3 nights Paris -> days 0,1,2 Paris; nights 3,4 Rome -> days 3,4 Rome; day 5 departure Rome
  eq(days.map((d) => d.city), ['Paris', 'Paris', 'Paris', 'Rome', 'Rome', 'Rome'], 'city assignment follows nights');
  eq(days.map((d) => d.kind), ['arrival', 'full', 'full', 'transfer', 'full', 'departure'], 'day kinds');
  eq(days[3].transferFrom, 'Paris', 'the transfer day records where you came from');
  eq(days[0].transferFrom, null, 'arrival day is not a transfer');
})();
// single-city trip
(function () {
  const start = P.parseDate('2026-06-01');
  const days = P.buildDays(start, [3], ['Tokyo']);
  eq(days.length, 4, '3 nights single city -> 4 days');
  eq(days.map((d) => d.kind), ['arrival', 'full', 'full', 'departure'], 'single-city day kinds');
  ok(days.every((d) => d.city === 'Tokyo'), 'all days in the one city');
})();
// property: for random night splits the day count is nights+1 and cities tile with no gap
(function () {
  let seed = 99;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let okAll = true;
  for (let t = 0; t < 200; t++) {
    const k = 1 + Math.floor(rnd() * 4);
    const nights = k + Math.floor(rnd() * 10);
    const weights = []; for (let i = 0; i < k; i++) weights.push(1 + Math.floor(rnd() * 3));
    const per = P.allocateNights(nights, weights);
    if (sum(per) !== nights) okAll = false;
    if (per.some((x) => x < 1)) okAll = false;
    const names = weights.map((_, i) => 'C' + i);
    const days = P.buildDays(1000, per, names);
    if (days.length !== nights + 1) okAll = false;
    // city blocks are contiguous (no city appears, disappears, reappears)
    const order = [];
    for (let i = 0; i < nights; i++) { // night i -> days[i].city
      if (order.length === 0 || order[order.length - 1] !== days[i].city) order.push(days[i].city);
    }
    if (new Set(order).size !== order.length) okAll = false; // each city once => contiguous
  }
  ok(okAll, 'night allocation + day tiling: exact nights, min 1, contiguous city blocks (200 cases)');
})();

// ---------------------------------------------------------------------------
// TRAP 3 — two-constraint selection (time AND money), exact optimum
// ---------------------------------------------------------------------------
function act(id, cost, minutes, score) {
  return { id, name: id, category: 'sight', costCents: cost, minutes, tags: [], rating: 1, _score: score };
}
// money would let you take everything, but time is the binding constraint
(function () {
  const cands = [act('a', 100, 120, 5), act('b', 100, 120, 4), act('c', 100, 90, 3)];
  const r = P.chooseActivities(cands, 180, 100000); // only 180 min
  eq(r.chosen.map((x) => x.id).sort(), ['a'], 'with 180 min only the single best 120-min fits, not two');
  ok(r.optimal, 'small set -> exact optimum');
})();
// time would let you take everything, but money is the binding constraint
(function () {
  const cands = [act('a', 5000, 60, 5), act('b', 4000, 60, 4), act('c', 3000, 60, 6)];
  const r = P.chooseActivities(cands, 100000, 7000); // only $70
  // best score within $70: c(6)+b(4)=10 at $70 vs c(6)+a(5)=11 at $80 (over). So c+b.
  eq(r.chosen.map((x) => x.id).sort(), ['b', 'c'], 'money cap: picks c+b (score 10) not the infeasible c+a');
  eq(r.costCents, 7000, 'spends exactly the cap');
})();
// BOTH constraints bind — the exact optimum differs from either single-knapsack
(function () {
  // caps: 150 min, $60. items:
  // hi-score but expensive+long: A score9, 120min, $55
  // two cheap/short: B score5 60min $20, C score5 60min $20, D score5 60min $20
  const cands = [act('A', 5500, 120, 9), act('B', 2000, 60, 5), act('C', 2000, 60, 5), act('D', 2000, 60, 5)];
  const r = P.chooseActivities(cands, 150, 6000);
  // A alone = 9 (120min,$55). B+C = 10 (120min,$40). B+C+D = 15 but 180min > 150 -> infeasible.
  // So best feasible under both caps: B+C (score 10) beats A (9).
  eq(r.chosen.map((x) => x.id).sort(), ['B', 'C'], 'both caps bind: B+C (10) beats A (9)');
  eq(r.score, 10, 'score is 10');
  ok(r.minutes <= 150 && r.costCents <= 6000, 'respects both caps');
})();
// a greedy-by-score would pick A first and miss the optimum — prove we don't
(function () {
  const cands = [act('A', 1, 100, 10), act('B', 1, 60, 6), act('C', 1, 60, 6)];
  const r = P.chooseActivities(cands, 120, 100000);
  // greedy by score takes A (100min) then nothing fits (only 20 min left). Optimum: B+C = 12.
  eq(r.score, 12, 'exact optimum (B+C=12) beats greedy-by-score (A=10)');
  eq(r.chosen.map((x) => x.id).sort(), ['B', 'C'], 'picks B+C not A');
})();
// nothing fits
(function () {
  const r = P.chooseActivities([act('a', 100, 600, 5)], 60, 100000);
  eq(r.chosen, [], 'activity too long for the day -> nothing chosen');
  eq(r.score, 0, 'score 0');
})();
// deterministic tie-break: two equal-score solutions -> the cheaper one
(function () {
  const cands = [act('a', 3000, 60, 5), act('b', 2000, 60, 5)];
  const r = P.chooseActivities(cands, 60, 100000); // only one 60-min fits
  eq(r.chosen.map((x) => x.id), ['b'], 'equal score -> cheaper activity chosen');
})();

// scoreActivity
(function () {
  const a = P.activity('x', 'City', 'X', 'museum', 1000, 120, ['art', 'history'], 4);
  eq(P.scoreActivity(a, { art: 3 }), 7, 'rating 4 + art 3 = 7');
  eq(P.scoreActivity(a, { art: 3, history: 2, food: 5 }), 9, 'adds only matched tags');
  eq(P.scoreActivity(a, {}), 4, 'no interests -> just the rating');
})();

// ---------------------------------------------------------------------------
// activity() validation
// ---------------------------------------------------------------------------
throws(() => P.activity('i', 'C', 'N', 'bogus', 100, 60, [], 3), 'rejects unknown category');
throws(() => P.activity('i', 'C', 'N', 'sight', 100, 0, [], 3), 'rejects zero minutes');
throws(() => P.activity('i', 'C', 'N', 'sight', 100, 60, [], 6), 'rejects rating > 5');
throws(() => P.activity('', 'C', 'N', 'sight', 100, 60, [], 3), 'rejects empty id');
(function () {
  const a = P.activity('i', 'C', 'N', 'food', '$12.50', 90, ['food'], 3);
  eq(a.costCents, 1250, 'activity parses a money string cost');
})();

// ---------------------------------------------------------------------------
// The full planner
// ---------------------------------------------------------------------------
const TRIP = {
  name: 'Euro trip',
  startDate: '2026-06-01',
  nights: 6,
  cities: [{ name: 'Paris', weight: 2 }, { name: 'Rome', weight: 1 }],
  budget: '3000',
  interests: { art: 3, food: 2, history: 2 },
  dailyHours: 8,
};
(function () {
  const r = P.plan(TRIP);
  eq(r.nights, 6, 'trip nights');
  eq(r.days, 7, '6 nights -> 7 days');
  eq(r.startDate, '2026-06-01', 'start date');
  eq(r.endDate, '2026-06-07', 'end date = start + nights');
  eq(r.cities.map((c) => c.nights), [4, 2], '6 nights weighted 2:1 -> 4,2');
  eq(sum(r.cities.map((c) => c.nights)), 6, 'nights sum to 6');
  // budget split is exact
  const cb = r.categoryBudget;
  eq(cb.lodging + cb.food + cb.activities + cb.transport + cb.misc, 300000, 'category budget sums to the exact total cents');
  // per-day activity budget sums to the activities pool
  const dayBudgets = r.plan.reduce((s, d) => s + d.budgetCents, 0);
  eq(dayBudgets, cb.activities, 'per-day activity budgets sum to the activities pool');
  // no activity is scheduled twice across the whole trip
  const ids = [];
  for (const d of r.plan) for (const a of d.activities) ids.push(a.id);
  eq(ids.length, new Set(ids).size, 'no activity repeats across the trip');
  // every scheduled activity belongs to that day's city and respects the caps
  let cityOk = true, capOk = true;
  for (const d of r.plan) {
    if (d.spentCents > d.budgetCents) capOk = false;
    if (d.minutesUsed > d.minutesAvailable) capOk = false;
  }
  ok(capOk, 'every day respects both the money and time caps');
  // each activity actually comes from the right city
  const cat = P.sampleCatalogue();
  const cityOfId = {}; for (const a of cat) cityOfId[a.id] = a.city;
  for (const d of r.plan) for (const a of d.activities) if (cityOfId[a.id] !== d.city) cityOk = false;
  ok(cityOk, 'scheduled activities belong to the day they are placed in');
  // an interest-heavy trip should actually schedule something
  ok(r.activityCount > 0, 'the planner schedules at least some activities');
  ok(r.totalScore > 0, 'the plan has a positive interest score');
})();

// arrival/departure days get less time than full days
(function () {
  const r = P.plan(TRIP);
  const full = r.plan.find((d) => d.kind === 'full');
  const arr = r.plan.find((d) => d.kind === 'arrival');
  ok(arr.minutesAvailable < full.minutesAvailable, 'arrival day has less time than a full day');
})();

// interests actually steer the plan: an art lover vs a foodie get different picks
(function () {
  const base = Object.assign({}, TRIP);
  const artist = P.plan(Object.assign({}, base, { interests: { art: 5 } }));
  const foodie = P.plan(Object.assign({}, base, { interests: { food: 5 } }));
  const artIds = []; artist.plan.forEach((d) => d.activities.forEach((a) => artIds.push(a.id)));
  const foodIds = []; foodie.plan.forEach((d) => d.activities.forEach((a) => foodIds.push(a.id)));
  ok(JSON.stringify(artIds) !== JSON.stringify(foodIds), 'different interests yield different itineraries');
})();

// over-budget detection — the estimate is HONEST (independent of the budget),
// so a tiny budget really is flagged over, and a generous one is within.
(function () {
  const broke = P.plan(Object.assign({}, TRIP, { budget: '200' }));
  ok(broke.overBudget === true, 'a $200 trip estimate exceeds the budget -> over budget');
  const fine = P.plan(Object.assign({}, TRIP, { budget: '9000' }));
  ok(fine.overBudget === false, 'a $9000 budget comfortably covers the estimate');
  eq(broke.overBudget, broke.estimatedTotalCents > broke.budgetCents, 'overBudget == (estimate > budget)');
})();
// the estimate breaks down into its categories and they sum to the total
(function () {
  const r = P.plan(TRIP);
  const ce = r.categoryEstimate;
  eq(ce.lodging + ce.food + ce.activities + ce.transport + ce.misc, r.estimatedTotalCents,
    'category estimates sum to the estimated total');
  // lodging estimate = nightly rate x nights; food/misc = per-day rate x days
  eq(ce.lodging, 12000 * r.nights, 'lodging estimate = $120 x nights');
  eq(ce.food, 4500 * r.days, 'food estimate = $45 x days');
  eq(ce.misc, 1500 * r.days, 'misc estimate = $15 x days');
  eq(ce.transport, 9000 * r.cities.length, 'transport estimate = $90 per city/leg');
})();
// the estimate's fixed parts do NOT depend on the budget (only activities do)
(function () {
  const a = P.plan(Object.assign({}, TRIP, { budget: '1000' }));
  const b = P.plan(Object.assign({}, TRIP, { budget: '50000' }));
  eq(a.categoryEstimate.lodging, b.categoryEstimate.lodging, 'lodging estimate is budget-independent');
  eq(a.categoryEstimate.transport, b.categoryEstimate.transport, 'transport estimate is budget-independent');
})();
// custom rates flow through
(function () {
  const r = P.plan(Object.assign({}, TRIP, { rates: { lodgingPerNight: 20000 } }));
  eq(r.categoryEstimate.lodging, 20000 * r.nights, 'a custom lodging rate changes the estimate');
})();

// determinism: same input -> byte-identical plan
(function () {
  const a = JSON.stringify(P.plan(TRIP));
  const b = JSON.stringify(P.plan(TRIP));
  eq(a, b, 'planning is deterministic');
})();

// planner validation
throws(() => P.plan({ startDate: '2026-06-01', nights: 1, cities: [{ name: 'A' }, { name: 'B' }], budget: '100' }),
  'planner rejects more cities than nights');
throws(() => P.plan({ startDate: 'bad', nights: 3, cities: [{ name: 'A' }], budget: '100' }),
  'planner rejects a bad date');
throws(() => P.normaliseTrip({ startDate: '2026-06-01', nights: 3, cities: [], budget: '100' }),
  'a trip needs at least one city');

// a city not in the catalogue -> free time + a warning, not a crash
(function () {
  const r = P.plan({ startDate: '2026-06-01', nights: 2, cities: [{ name: 'Atlantis' }], budget: '1000' });
  ok(r.warnings.length > 0, 'unknown city produces a warning');
  ok(r.plan.every((d) => d.activities.length === 0), 'unknown city -> all free time');
})();

// ---------------------------------------------------------------------------
// Renderers
// ---------------------------------------------------------------------------
(function () {
  const r = P.plan(TRIP);
  const txt = P.renderText(r);
  ok(/Euro trip/.test(txt) && /Day 1/.test(txt) && /Day 7/.test(txt), 'text render covers all 7 days');
  ok(/Paris/.test(txt) && /Rome/.test(txt), 'text render names both cities');
  const md = P.renderMarkdown(r);
  ok(/^# Euro trip/m.test(md) && /### Day 1/.test(md), 'markdown render has a title and day headings');
  const csv = P.renderCsv(r);
  const lines = csv.split('\r\n');
  eq(lines[0], 'day,date,weekday,city,kind,activity,category,minutes,cost,score', 'csv header');
  ok(lines.length > 7, 'csv has a row per activity/free-day');
})();
// CSV quoting for a comma/quote in an activity name
(function () {
  const cat = [P.activity('x', 'Testville', 'Dinner, "the usual"', 'food', 1000, 60, ['food'], 5)];
  const r = P.plan({ startDate: '2026-06-01', nights: 1, cities: [{ name: 'Testville' }], budget: '1000', interests: { food: 5 } }, cat);
  const csv = P.renderCsv(r);
  ok(csv.indexOf('"Dinner, ""the usual"""') >= 0, 'csv quotes a field with a comma and doubles interior quotes');
})();

// ---------------------------------------------------------------------------
// Serialisation round-trip + defensive parsing
// ---------------------------------------------------------------------------
(function () {
  const json = P.serializeTrip(TRIP);
  const back = P.deserializeTrip(json);
  // re-serialising the parsed trip is byte-identical (canonical form is stable)
  eq(P.serializeTrip(back), json, 'serialize(deserialize(x)) is byte-identical');
  // and it still plans the same
  eq(JSON.stringify(P.plan(back)), JSON.stringify(P.plan(TRIP)), 'a round-tripped trip plans identically');
})();
throws(() => P.deserializeTrip('{not json'), 'deserialize rejects corrupt JSON');
throws(() => P.deserializeTrip('{"startDate":"2026-13-01","nights":2,"cities":[{"name":"A"}],"budgetCents":100}'),
  'deserialize rejects an impossible date');
(function () {
  // missing fields coerced to safe defaults, then validated
  throws(() => P.deserializeTrip('{"nights":2,"cities":[{"name":"A"}]}'), 'deserialize rejects a missing start date');
})();

// ---------------------------------------------------------------------------
// Catalogue sanity
// ---------------------------------------------------------------------------
(function () {
  const cat = P.sampleCatalogue();
  const ids = cat.map((a) => a.id);
  eq(ids.length, new Set(ids).size, 'catalogue activity ids are unique');
  ok(cat.every((a) => a.costCents >= 0 && a.minutes > 0 && a.rating >= 1 && a.rating <= 5), 'catalogue entries are well-formed');
  const cities = P.citiesInCatalogue(cat);
  ok(cities.length >= 5, 'at least five cities in the catalogue');
  ok(cities.indexOf('Paris') >= 0 && cities.indexOf('Tokyo') >= 0, 'Paris and Tokyo present');
})();

// ---------------------------------------------------------------------------
console.log((failed === 0 ? '✓ All ' : '✗ ') + passed + ' passed' + (failed ? ', ' + failed + ' FAILED' : '') + '.');
if (failed) { for (const f of fails) console.log('  - ' + f); process.exit(1); }
