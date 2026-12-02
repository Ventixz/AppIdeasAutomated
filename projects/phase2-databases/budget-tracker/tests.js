/*
 * tests.js — checks for the Budget Tracker engine.
 * No dependencies. Run: node tests.js
 */
'use strict';
const B = require('./budget-core.js');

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

// ---------------------------------------------------------------------------
// Money parsing — the integer-cents trap
// ---------------------------------------------------------------------------
eq(B.parseMoney('12.34'), 1234, '12.34 -> 1234');
eq(B.parseMoney('12'), 1200, '12 -> 1200');
eq(B.parseMoney('0.1'), 10, '0.1 -> 10');
eq(B.parseMoney('0.01'), 1, '0.01 -> 1');
eq(B.parseMoney('0.005'), 1, 'half rounds up (away from zero)');
eq(B.parseMoney('0.004'), 0, 'below half rounds down');
eq(B.parseMoney('-5'), -500, 'negative');
eq(B.parseMoney('+3.5'), 350, 'leading plus');
eq(B.parseMoney('(7.00)'), -700, 'accounting parentheses negative');
eq(B.parseMoney('$1,234.56'), 123456, 'currency symbol + thousands');
eq(B.parseMoney('  4.2 '), 420, 'whitespace + single decimal');
eq(B.parseMoney('1234567.89'), 123456789, 'large value');
eq(B.parseMoney('-0.005'), -1, 'negative half rounds away from zero');
eq(B.parseMoney('.5'), 50, 'leading dot');
eq(B.parseMoney('5.'), 500, 'trailing dot');
throws(() => B.parseMoney('abc'), 'garbage throws');
throws(() => B.parseMoney(''), 'empty throws');
throws(() => B.parseMoney('1.2.3'), 'two dots throws');
throws(() => B.parseMoney('.'), 'lone dot throws');
// The classic float pitfall, pinned: naive parseFloat('12.34')*100 !== 1234.
ok(Math.round(parseFloat('12.34') * 100) === 1234, 'round saves the naive case');
eq(B.parseMoney('70.07'), 7007, '70.07 exact (naive gives 7006.9999…)');
// Sum of many small values stays exact (no float drift).
(function () {
  let total = 0;
  for (let i = 0; i < 1000; i++) total += B.parseMoney('0.10');
  eq(total, 10000, '1000 * 0.10 == 100.00 exactly');
})();

// ---------------------------------------------------------------------------
// Money formatting
// ---------------------------------------------------------------------------
eq(B.formatMoney(1234), '12.34', 'format 1234');
eq(B.formatMoney(-1234), '-12.34', 'format negative');
eq(B.formatMoney(5), '0.05', 'format cents only');
eq(B.formatMoney(0), '0.00', 'format zero');
eq(B.formatMoney(123456789), '1,234,567.89', 'format grouped');
eq(B.formatMoneySymbol(1234), '$12.34', 'symbol format');
eq(B.formatMoneySymbol(-1234), '-$12.34', 'negative symbol format');
eq(B.formatMoneySymbol(500, '€'), '€5.00', 'custom symbol');
// round-trip
for (const c of [0, 1, 99, 100, 101, -1, -99, -100, 123456, -987654]) {
  eq(B.parseMoney(B.formatMoney(c)), c, 'money round-trip ' + c);
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
ok(B.isLeap(2024), 'leap 2024');
ok(!B.isLeap(2023), 'not leap 2023');
ok(B.isLeap(2000), 'leap 2000');
ok(!B.isLeap(1900), 'not leap 1900');
eq(B.daysInMonth(2024, 2), 29, 'feb 2024');
eq(B.daysInMonth(2023, 2), 28, 'feb 2023');
eq(B.daysInMonth(2026, 4), 30, 'apr');
throws(() => B.daysInMonth(2026, 13), 'bad month');
eq(B.toOrdinal('1970-01-01'), 0, 'epoch ordinal');
eq(B.toOrdinal('1970-01-02'), 1, 'epoch + 1');
eq(B.toOrdinal('2000-01-01'), 10957, 'y2k ordinal');
ok(B.toOrdinal('2026-12-02') > B.toOrdinal('2026-12-01'), 'ordering');
eq(B.toOrdinal('2024-03-01') - B.toOrdinal('2024-02-28'), 2, 'leap span across feb 29');
eq(B.toOrdinal('2023-03-01') - B.toOrdinal('2023-02-28'), 1, 'non-leap span');
ok(B.isValidDate('2026-02-28'), 'valid date');
ok(!B.isValidDate('2026-02-29'), '2026 feb 29 invalid');
ok(!B.isValidDate('2026-13-01'), 'bad month invalid');
ok(!B.isValidDate('2026-1-1'), 'needs zero-padding');
throws(() => B.parseDate('nope'), 'bad date throws');
eq(B.monthKey('2026-07-15'), '2026-07', 'month key');
eq(B.monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28' }, 'feb range non-leap');
eq(B.monthRange('2024-02'), { start: '2024-02-01', end: '2024-02-29' }, 'feb range leap');
eq(B.monthRange('2026-12'), { start: '2026-12-01', end: '2026-12-31' }, 'dec range');

// ---------------------------------------------------------------------------
// normalizeTxn
// ---------------------------------------------------------------------------
eq(B.normalizeTxn({ date: '2026-01-01', amount: '12.34' }),
  { date: '2026-01-01', amount: 1234, kind: 'income', category: 'Uncategorized', note: '' },
  'positive -> income, default category');
eq(B.normalizeTxn({ date: '2026-01-01', amount: '-12.34' }).kind, 'expense', 'negative -> expense');
eq(B.normalizeTxn({ date: '2026-01-01', amount: '12.34', kind: 'expense' }).amount, -1234,
  'kind expense flips sign to negative');
eq(B.normalizeTxn({ date: '2026-01-01', amount: '-12.34', kind: 'income' }).amount, 1234,
  'kind income forces positive even from negative input');
eq(B.normalizeTxn({ date: '2026-01-01', amount: '5', category: '  Food  ' }).category, 'Food',
  'category trimmed');
throws(() => B.normalizeTxn({ date: '2026-01-01', amount: '0' }), 'zero w/o kind throws');
throws(() => B.normalizeTxn({ date: 'bad', amount: '5' }), 'bad date throws');
throws(() => B.normalizeTxn({ date: '2026-01-01' }), 'missing amount throws');
throws(() => B.normalizeTxn({ date: '2026-01-01', amount: '5', kind: 'xyz' }), 'bad kind throws');

// ---------------------------------------------------------------------------
// BudgetStore CRUD + ids
// ---------------------------------------------------------------------------
(function () {
  const s = new B.BudgetStore();
  const a = s.add({ date: '2026-01-05', amount: '1000', kind: 'income', category: 'Salary' });
  const b = s.add({ date: '2026-01-06', amount: '12.50', kind: 'expense', category: 'Food' });
  eq(a.id, 1, 'first id is 1');
  eq(b.id, 2, 'second id is 2');
  eq(s.txns.length, 2, 'two txns');
  eq(s.get(2).amount, -1250, 'stored expense is negative');
  eq(s.get(999), null, 'missing id -> null');

  s.update(2, { amount: '20', kind: 'expense' });
  eq(s.get(2).amount, -2000, 'update changed amount');
  eq(s.get(2).id, 2, 'update kept id');
  throws(() => s.update(42, { amount: '1' }), 'update missing throws');

  ok(s.remove(1), 'remove existing returns true');
  ok(!s.remove(1), 'remove again returns false');
  eq(s.txns.length, 1, 'one left');

  // id keeps climbing after removal (stable, no reuse)
  const c = s.add({ date: '2026-01-07', amount: '5', kind: 'expense' });
  eq(c.id, 3, 'ids do not get reused');
})();

// ---------------------------------------------------------------------------
// Persistence round-trip
// ---------------------------------------------------------------------------
(function () {
  const s = new B.BudgetStore();
  s.add({ date: '2026-01-05', amount: '1000', kind: 'income', category: 'Salary' });
  s.add({ date: '2026-01-06', amount: '12.50', kind: 'expense', category: 'Food', note: 'lunch, fast' });
  s.setBudget('Food', '200');
  const json = s.serialize();
  const s2 = new B.BudgetStore(json);
  eq(s2.serialize(), json, 'serialize round-trip stable');
  eq(s2.budgets.Food, 20000, 'budget restored as cents');
  eq(s2.txns.length, 2, 'txns restored');
  // next id continues past the max restored id
  const added = s2.add({ date: '2026-01-07', amount: '3', kind: 'expense' });
  eq(added.id, 3, 'seq continues after reload');
})();

// ---------------------------------------------------------------------------
// Queries: balance / totals / byCategory / monthlySummary / running
// ---------------------------------------------------------------------------
function seeded() {
  const s = new B.BudgetStore();
  s.add({ date: '2026-01-01', amount: '2000', kind: 'income', category: 'Salary' });
  s.add({ date: '2026-01-10', amount: '300', kind: 'expense', category: 'Food' });
  s.add({ date: '2026-01-20', amount: '150', kind: 'expense', category: 'Transport' });
  s.add({ date: '2026-02-01', amount: '2000', kind: 'income', category: 'Salary' });
  s.add({ date: '2026-02-05', amount: '500', kind: 'expense', category: 'Food' });
  s.add({ date: '2026-02-15', amount: '100', kind: 'expense', category: 'Food' });
  return s;
}
(function () {
  const s = seeded();
  eq(s.balance(), (2000 + 2000 - 300 - 150 - 500 - 100) * 100, 'overall balance');
  eq(s.balance({ start: '2026-01-01', end: '2026-01-31' }), (2000 - 300 - 150) * 100, 'jan balance');
  const jan = s.totals({ start: '2026-01-01', end: '2026-01-31' });
  eq(jan, { income: 200000, expense: 45000, net: 155000 }, 'jan totals');

  const byCat = s.byCategory({ start: '2026-01-01', end: '2026-02-28' });
  // Food is biggest expense -> first
  eq(byCat[0].category, 'Food', 'food ranks first by expense');
  eq(byCat[0].expense, (300 + 500 + 100) * 100, 'food expense total');
  eq(byCat.find(r => r.category === 'Salary').income, 400000, 'salary income total');

  const months = s.monthlySummary();
  eq(months.length, 2, 'two months');
  eq(months[0].month, '2026-01', 'jan first');
  eq(months[1].net, (2000 - 500 - 100) * 100, 'feb net');

  const run = s.runningBalance({ start: '2026-01-01', end: '2026-01-31' });
  eq(run[run.length - 1].balance, (2000 - 300 - 150) * 100, 'running ends at jan balance');
  eq(run[0].balance, 200000, 'running starts with salary');
})();

// filter by date is inclusive on both ends
(function () {
  const s = new B.BudgetStore();
  s.add({ date: '2026-01-01', amount: '10', kind: 'expense' });
  s.add({ date: '2026-01-31', amount: '10', kind: 'expense' });
  s.add({ date: '2026-02-01', amount: '10', kind: 'expense' });
  eq(s.list({ start: '2026-01-01', end: '2026-01-31' }).length, 2, 'inclusive window');
})();

// list sorts by date then id even when inserted out of order
(function () {
  const s = new B.BudgetStore();
  s.add({ date: '2026-03-01', amount: '1', kind: 'expense' });
  s.add({ date: '2026-01-01', amount: '2', kind: 'expense' });
  s.add({ date: '2026-02-01', amount: '3', kind: 'expense' });
  eq(s.list().map(t => t.date), ['2026-01-01', '2026-02-01', '2026-03-01'], 'sorted by date');
})();

// ---------------------------------------------------------------------------
// Budget report + proration (the period-aware trap)
// ---------------------------------------------------------------------------
(function () {
  const s = new B.BudgetStore();
  s.setBudget('Food', '400');
  s.setBudget('Transport', '200');
  s.add({ date: '2026-01-10', amount: '300', kind: 'expense', category: 'Food' });
  s.add({ date: '2026-01-20', amount: '150', kind: 'expense', category: 'Food' }); // Food over
  s.add({ date: '2026-01-05', amount: '50', kind: 'expense', category: 'Transport' });
  s.add({ date: '2026-01-15', amount: '80', kind: 'expense', category: 'Misc' }); // no budget

  const rep = s.budgetReport('2026-01');
  const food = rep.rows.find(r => r.category === 'Food');
  eq(food.limit, 40000, 'food limit');
  eq(food.spent, 45000, 'food spent');
  eq(food.remaining, -5000, 'food overspent by 50');
  ok(food.over, 'food flagged over');
  eq(food.pct, 113, 'food pct rounded');

  const transport = rep.rows.find(r => r.category === 'Transport');
  eq(transport.remaining, 15000, 'transport under by 150');
  ok(!transport.over, 'transport not over');

  const misc = rep.rows.find(r => r.category === 'Misc');
  eq(misc.limit, 0, 'misc has no budget');
  eq(misc.pct, Infinity, 'spending with no budget -> Infinity pct');
  ok(!misc.hasBudget, 'misc hasBudget false');

  eq(rep.totals.limit, 60000, 'total limit = 400 + 200');
  eq(rep.totals.spent, 45000 + 5000 + 8000, 'total spent all cats');

  // Food ranks first (most spent)
  eq(rep.rows[0].category, 'Food', 'rows sorted by spend');

  // proration: through the 15th of a 31-day month -> limit * 15/31
  const pro = s.budgetReport('2026-01', { prorate: true, asOf: '2026-01-15' });
  const foodP = pro.rows.find(r => r.category === 'Food');
  eq(foodP.fullLimit, 40000, 'prorate keeps fullLimit');
  eq(foodP.limit, Math.round(40000 * 15 / 31), 'prorated limit');
  // spend is also clipped to as-of: the Jan-20 Food expense is excluded.
  eq(foodP.spent, 30000, 'prorated spend counts only up to asOf');
  ok(pro.prorated, 'flagged prorated');
  eq(pro.elapsedDays, 15, 'elapsed days');
  eq(pro.totalDays, 31, 'total days');
  throws(() => s.budgetReport('2026-01', { prorate: true, asOf: '2026-02-01' }), 'asOf outside month throws');
})();

// budget report only counts expenses, never income, in a category
(function () {
  const s = new B.BudgetStore();
  s.setBudget('Food', '100');
  s.add({ date: '2026-01-10', amount: '30', kind: 'expense', category: 'Food' });
  s.add({ date: '2026-01-11', amount: '500', kind: 'income', category: 'Food' }); // refund as income
  const rep = s.budgetReport('2026-01');
  eq(rep.rows.find(r => r.category === 'Food').spent, 3000, 'income ignored in budget spend');
})();

// setBudget stores magnitude, removeBudget works
(function () {
  const s = new B.BudgetStore();
  eq(s.setBudget('Food', '-50'), 5000, 'budget stored as magnitude');
  ok(s.removeBudget('Food'), 'remove budget true');
  ok(!s.removeBudget('Food'), 'remove again false');
  throws(() => s.setBudget('', '10'), 'empty category throws');
})();

// ---------------------------------------------------------------------------
// CSV round-trip (RFC-4180)
// ---------------------------------------------------------------------------
(function () {
  const txns = [
    B.normalizeTxn({ date: '2026-01-01', amount: '1000', kind: 'income', category: 'Salary' }),
    B.normalizeTxn({ date: '2026-01-02', amount: '12.50', kind: 'expense', category: 'Food', note: 'lunch, with "quotes"' }),
    B.normalizeTxn({ date: '2026-01-03', amount: '5', kind: 'expense', category: 'Odd\nCat', note: 'line\nbreak' }),
  ];
  const csv = B.toCSV(txns);
  ok(csv.split('\r\n')[0] === 'date,kind,amount,category,note', 'header line');
  ok(csv.includes('"lunch, with ""quotes"""'), 'comma + doubled quotes escaped');

  const { txns: back, errors } = B.fromCSV(csv);
  eq(errors.length, 0, 'no parse errors');
  eq(back.length, 3, 'three rows back');
  eq(back[1].note, 'lunch, with "quotes"', 'note round-trips with comma+quotes');
  eq(back[2].category, 'Odd\nCat', 'category round-trips with newline');
  eq(back[2].note, 'line\nbreak', 'note round-trips with newline');
  // amounts and kinds survive
  eq(back[0].amount, 100000, 'income amount back');
  eq(back[1].amount, -1250, 'expense amount back (sign from kind)');
})();

// full store -> CSV -> new store equivalence of transaction content
(function () {
  const s = seeded();
  const csv = B.toCSV(s.list());
  const { txns } = B.fromCSV(csv);
  const s2 = new B.BudgetStore();
  for (const t of txns) s2.add(t);
  eq(s2.balance(), s.balance(), 'balance survives CSV export/import');
  eq(s2.byCategory()[0].expense, s.byCategory()[0].expense, 'top category survives');
})();

// parse CSV grid edge cases
(function () {
  eq(B.parseCSVGrid('a,b,c'), [['a', 'b', 'c']], 'simple row');
  eq(B.parseCSVGrid('a,b\r\nc,d'), [['a', 'b'], ['c', 'd']], 'crlf rows');
  eq(B.parseCSVGrid('a,b\nc,d'), [['a', 'b'], ['c', 'd']], 'lf rows');
  eq(B.parseCSVGrid('a,b\r\n'), [['a', 'b']], 'trailing newline no empty row');
  eq(B.parseCSVGrid('"a,b",c'), [['a,b', 'c']], 'quoted comma');
  eq(B.parseCSVGrid('"a""b",c'), [['a"b', 'c']], 'doubled quote');
  eq(B.parseCSVGrid('"a\nb",c'), [['a\nb', 'c']], 'embedded newline');
  eq(B.parseCSVGrid(''), [], 'empty string -> no rows');
  eq(B.parseCSVGrid('a,,c'), [['a', '', 'c']], 'empty middle field');
  eq(B.parseCSVGrid(','), [['', '']], 'two empty fields');
})();

// CSV import recognizes a reordered / aliased header
(function () {
  const csv = 'amount,date,type,category\r\n-10.00,2026-05-01,expense,Food\r\n50,2026-05-02,income,Gift';
  const { txns, errors } = B.fromCSV(csv);
  eq(errors.length, 0, 'aliased header no errors');
  eq(txns.length, 2, 'two rows');
  eq(txns[0].kind, 'expense', 'reordered header mapped kind');
  eq(txns[0].amount, -1000, 'reordered header mapped amount');
  eq(txns[1].category, 'Gift', 'reordered header mapped category');
})();

// CSV import with no header, signed amounts, sign decides kind
(function () {
  const csv = '2026-05-01,,-10.00,Food,\r\n2026-05-02,,50,Gift,';
  const { txns } = B.fromCSV(csv);
  eq(txns[0].kind, 'expense', 'sign decides expense when kind blank');
  eq(txns[1].kind, 'income', 'sign decides income when kind blank');
})();

// CSV import collects per-row errors without aborting
(function () {
  const csv = 'date,kind,amount,category,note\r\n2026-05-01,expense,10,Food,\r\nBADDATE,expense,10,Food,\r\n2026-05-03,expense,oops,Food,';
  const { txns, errors } = B.fromCSV(csv);
  eq(txns.length, 1, 'only the good row imported');
  eq(errors.length, 2, 'two rows errored');
  ok(errors[0].line === 3, 'error line number tracked');
})();

// csvEscapeField
eq(B.csvEscapeField('plain'), 'plain', 'plain field unquoted');
eq(B.csvEscapeField('a,b'), '"a,b"', 'comma quoted');
eq(B.csvEscapeField('a"b'), '"a""b"', 'quote doubled');
eq(B.csvEscapeField('a\nb'), '"a\nb"', 'newline quoted');
eq(B.csvEscapeField(null), '', 'null -> empty');

// ---------------------------------------------------------------------------
console.log(passed + ' passed, ' + failed + ' failed.');
if (failed) {
  console.log('\nFailures:');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
