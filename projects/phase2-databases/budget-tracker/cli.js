#!/usr/bin/env node
/*
 * cli.js — a terminal budget tracker backed by a JSON "database" file.
 *
 * The same engine as the browser UI (budget-core.js). State lives in a JSON
 * file (default ./budget.json, override with --file PATH).
 *
 *   node cli.js seed                       # write a small sample budget
 *   node cli.js add --date 2026-01-06 --amount 12.50 --kind expense \
 *                   --category Food --note "lunch"
 *   node cli.js add --date 2026-01-01 --amount 2000 --kind income --category Salary
 *   node cli.js list [--from 2026-01-01] [--to 2026-01-31] [--category Food] [--kind expense]
 *   node cli.js balance [--from ..] [--to ..]
 *   node cli.js summary                    # income / expense / net per month
 *   node cli.js categories [--from ..] [--to ..]
 *   node cli.js budget set Food 400        # monthly limit for a category
 *   node cli.js budget list
 *   node cli.js budget rm Food
 *   node cli.js report 2026-01 [--asof 2026-01-15]   # budget vs actual (asof prorates)
 *   node cli.js export out.csv             # export all transactions to CSV
 *   node cli.js import in.csv              # import transactions from CSV
 *   node cli.js edit 3 --amount 20
 *   node cli.js delete 3
 */
'use strict';

const fs = require('fs');
const path = require('path');
const B = require('./budget-core.js');

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { flags[key] = true; }
      else { flags[key] = next; i++; }
    } else positional.push(a);
  }
  return { positional, flags };
}

function filePath(flags) {
  return path.resolve(flags.file || process.env.BUDGET_FILE || 'budget.json');
}
function load(flags) {
  const p = filePath(flags);
  if (!fs.existsSync(p)) return new B.BudgetStore();
  return new B.BudgetStore(fs.readFileSync(p, 'utf8'));
}
function save(store, flags) {
  fs.writeFileSync(filePath(flags), store.serialize());
}

const $ = (c) => B.formatMoneySymbol(c);
const pad = (s, n) => String(s).padEnd(n);
const padL = (s, n) => String(s).padStart(n);

function printTxns(rows) {
  if (!rows.length) { console.log('(no transactions)'); return; }
  console.log(pad('ID', 5) + pad('Date', 12) + pad('Kind', 9) + padL('Amount', 12) + '  ' + pad('Category', 16) + 'Note');
  console.log('-'.repeat(72));
  for (const t of rows) {
    console.log(
      pad(t.id != null ? t.id : '-', 5) + pad(t.date, 12) + pad(t.kind, 9) +
      padL($(t.amount), 12) + '  ' + pad(t.category, 16) + (t.note || '')
    );
  }
}

function cmdSeed(store, flags) {
  store.clear();
  store.budgets = {};
  store.setBudget('Food', '400');
  store.setBudget('Transport', '150');
  store.setBudget('Entertainment', '120');
  const data = [
    ['2026-01-01', '3200', 'income', 'Salary', 'January pay'],
    ['2026-01-02', '48.75', 'expense', 'Food', 'groceries, week 1'],
    ['2026-01-05', '12.40', 'expense', 'Transport', 'bus pass top-up'],
    ['2026-01-09', '65.00', 'expense', 'Food', 'dinner, "the usual"'],
    ['2026-01-12', '9.99', 'expense', 'Entertainment', 'streaming'],
    ['2026-01-15', '120.00', 'expense', 'Food', 'groceries, week 3'],
    ['2026-01-18', '40.00', 'expense', 'Transport', 'fuel'],
    ['2026-01-22', '220.00', 'expense', 'Food', 'overspend territory'],
    ['2026-01-25', '30.00', 'expense', 'Entertainment', 'cinema x2'],
    ['2026-01-28', '150.00', 'income', 'Freelance', 'side gig'],
  ];
  for (const [date, amount, kind, category, note] of data) {
    store.add({ date, amount, kind, category, note });
  }
  save(store, flags);
  console.log('Seeded ' + store.txns.length + ' transactions and ' +
    Object.keys(store.budgets).length + ' budgets into ' + filePath(flags));
}

function cmdAdd(store, flags) {
  const t = store.add({
    date: flags.date, amount: flags.amount, kind: flags.kind,
    category: flags.category, note: flags.note === true ? '' : flags.note,
  });
  save(store, flags);
  console.log('Added #' + t.id + ': ' + t.date + ' ' + t.kind + ' ' + $(t.amount) +
    ' [' + t.category + ']' + (t.note ? ' — ' + t.note : ''));
}

function windowOpts(flags) {
  const o = {};
  if (flags.from) o.start = flags.from;
  if (flags.to) o.end = flags.to;
  if (flags.category) o.category = flags.category;
  if (flags.kind) o.kind = flags.kind;
  return o;
}

function cmdList(store, flags) {
  printTxns(store.list(windowOpts(flags)));
}

function cmdBalance(store, flags) {
  const o = windowOpts(flags);
  const tot = store.totals(o);
  console.log('Income:  ' + $(tot.income));
  console.log('Expense: ' + $(tot.expense));
  console.log('Net:     ' + $(tot.net));
}

function cmdSummary(store, flags) {
  const rows = store.monthlySummary(windowOpts(flags));
  if (!rows.length) { console.log('(no activity)'); return; }
  console.log(pad('Month', 10) + padL('Income', 12) + padL('Expense', 12) + padL('Net', 12));
  console.log('-'.repeat(46));
  for (const r of rows) {
    console.log(pad(r.month, 10) + padL($(r.income), 12) + padL($(r.expense), 12) + padL($(r.net), 12));
  }
}

function cmdCategories(store, flags) {
  const rows = store.byCategory(windowOpts(flags));
  if (!rows.length) { console.log('(no activity)'); return; }
  console.log(pad('Category', 18) + padL('Expense', 12) + padL('Income', 12) + padL('Count', 8));
  console.log('-'.repeat(50));
  for (const r of rows) {
    console.log(pad(r.category, 18) + padL($(r.expense), 12) + padL($(r.income), 12) + padL(r.count, 8));
  }
}

function cmdBudget(store, flags, rest) {
  const sub = rest[0];
  if (sub === 'set') {
    const [, category, amount] = rest;
    const cents = store.setBudget(category, amount);
    save(store, flags);
    console.log('Budget for ' + category + ' set to ' + $(cents) + ' / month');
  } else if (sub === 'rm' || sub === 'remove') {
    const removed = store.removeBudget(rest[1]);
    save(store, flags);
    console.log(removed ? 'Removed budget for ' + rest[1] : 'No budget for ' + rest[1]);
  } else { // list
    const keys = Object.keys(store.budgets).sort();
    if (!keys.length) { console.log('(no budgets)'); return; }
    for (const k of keys) console.log(pad(k, 18) + padL($(store.budgets[k]), 12) + ' / month');
  }
}

function bar(pct, width) {
  if (!isFinite(pct)) return '[' + '!'.repeat(width) + ']';
  const filled = Math.max(0, Math.min(width, Math.round(pct / 100 * width)));
  return '[' + '#'.repeat(filled) + '.'.repeat(width - filled) + ']';
}

function cmdReport(store, flags, rest) {
  const month = rest[0] || B.monthKey(new Date().toISOString().slice(0, 10));
  const opts = {};
  if (flags.asof) { opts.prorate = true; opts.asOf = flags.asof; }
  const rep = store.budgetReport(month, opts);
  console.log('Budget report for ' + rep.month +
    (rep.prorated ? '  (prorated through day ' + rep.elapsedDays + ' of ' + rep.totalDays + ')' : ''));
  console.log('-'.repeat(68));
  console.log(pad('Category', 16) + padL('Limit', 11) + padL('Spent', 11) + padL('Left', 11) + '  ' + pad('%', 5) + 'Bar');
  for (const r of rep.rows) {
    const pctStr = isFinite(r.pct) ? r.pct + '%' : 'n/a';
    const flag = r.over ? ' OVER' : '';
    console.log(
      pad(r.category, 16) + padL(r.limit ? $(r.limit) : '—', 11) + padL($(r.spent), 11) +
      padL($(r.remaining), 11) + '  ' + pad(pctStr, 5) + bar(r.pct, 12) + flag
    );
  }
  console.log('-'.repeat(68));
  const t = rep.totals;
  console.log(pad('TOTAL', 16) + padL($(t.limit), 11) + padL($(t.spent), 11) + padL($(t.remaining), 11) +
    (t.over ? '   OVER BUDGET' : ''));
}

function cmdExport(store, flags, rest) {
  const out = rest[0];
  const csv = B.toCSV(store.list());
  if (!out) { process.stdout.write(csv + '\n'); return; }
  fs.writeFileSync(path.resolve(out), csv);
  console.log('Exported ' + store.txns.length + ' transactions to ' + out);
}

function cmdImport(store, flags, rest) {
  const inPath = rest[0];
  if (!inPath) throw new Error('import: give a CSV file path');
  const text = fs.readFileSync(path.resolve(inPath), 'utf8');
  const { txns, errors } = B.fromCSV(text);
  for (const t of txns) store.add(t);
  save(store, flags);
  console.log('Imported ' + txns.length + ' transactions from ' + inPath + '.');
  if (errors.length) {
    console.log(errors.length + ' row(s) skipped:');
    for (const e of errors) console.log('  line ' + e.line + ': ' + e.message);
  }
}

function cmdEdit(store, flags, rest) {
  const id = parseInt(rest[0], 10);
  const patch = {};
  for (const k of ['date', 'amount', 'kind', 'category', 'note']) {
    if (flags[k] !== undefined) patch[k] = flags[k] === true ? '' : flags[k];
  }
  const t = store.update(id, patch);
  save(store, flags);
  console.log('Updated #' + t.id + ': ' + t.date + ' ' + t.kind + ' ' + $(t.amount) + ' [' + t.category + ']');
}

function cmdDelete(store, flags, rest) {
  const id = parseInt(rest[0], 10);
  const removed = store.remove(id);
  save(store, flags);
  console.log(removed ? 'Deleted #' + id : 'No transaction #' + id);
}

function main() {
  const argv = process.argv.slice(2);
  const { positional, flags } = parseArgs(argv);
  const cmd = positional[0];
  const rest = positional.slice(1);
  if (!cmd || cmd === 'help' || flags.help) {
    console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 36).join('\n').replace(/^ \* ?/gm, ''));
    return;
  }
  const store = load(flags);
  try {
    switch (cmd) {
      case 'seed': return cmdSeed(store, flags);
      case 'add': return cmdAdd(store, flags);
      case 'list': return cmdList(store, flags);
      case 'balance': return cmdBalance(store, flags);
      case 'summary': return cmdSummary(store, flags);
      case 'categories': case 'cats': return cmdCategories(store, flags);
      case 'budget': return cmdBudget(store, flags, rest);
      case 'report': return cmdReport(store, flags, rest);
      case 'export': return cmdExport(store, flags, rest);
      case 'import': return cmdImport(store, flags, rest);
      case 'edit': return cmdEdit(store, flags, rest);
      case 'delete': case 'rm': return cmdDelete(store, flags, rest);
      default:
        console.error('Unknown command: ' + cmd + ' (try: node cli.js help)');
        process.exit(1);
    }
  } catch (e) {
    console.error('Error: ' + e.message);
    process.exit(1);
  }
}

main();
