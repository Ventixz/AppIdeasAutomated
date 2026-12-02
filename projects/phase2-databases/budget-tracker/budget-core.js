/*
 * budget-core.js — the engine and "database" for the Budget Tracker.
 *
 * One dependency-free module, shared by the browser UI, the CLI and the tests.
 * It holds the three things that make a budget tracker correct rather than
 * merely plausible:
 *
 *   1. MONEY IS INTEGER MINOR UNITS (cents), never a float. Every amount is a
 *      whole number of cents; parsing "12.34" is done by string surgery, never
 *      parseFloat(...) * 100 (which gives 1233.9999999999998 for "12.34").
 *   2. CSV ROUND-TRIPS LOSSLESSLY (RFC-4180): fields with commas, quotes or
 *      newlines are quoted and quotes are doubled, and the parser is a real
 *      state machine that puts them back exactly — import(export(x)) === x.
 *   3. BUDGET vs ACTUAL IS PERIOD-AWARE and can PRORATE: comparing a full
 *      month's budget against month-to-date spending is a lie, so the engine
 *      can prorate the limit by the fraction of the period elapsed.
 *
 * Runs in Node (module.exports) and the browser (window.BudgetCore).
 */
'use strict';

/* =========================================================================
 * Money — integer cents, parsed and formatted without ever touching a float
 * ========================================================================= */

// Parse a human money string into a SIGNED integer number of cents.
// Accepts: "12.34", "12", "+3.5", "-5", "$1,234.56", "(7.00)" (accounting
// negative), "  4.2 ". Rounds to the nearest cent, half away from zero, using
// string math so "0.1" + "0.2" style error can never creep in.
function parseMoney(input) {
  if (typeof input === 'number') {
    // A number is taken to be a whole-currency value (e.g. 12.5 dollars).
    if (!isFinite(input)) throw new Error('money: not finite');
    return Math.round(input * 100 - (input < 0 ? 1e-9 : -1e-9)); // nudge for .005
  }
  if (typeof input !== 'string') throw new Error('money: expected string or number');
  let s = input.trim();
  if (s === '') throw new Error('money: empty');
  let sign = 1;
  // Accounting-style parentheses mean negative.
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1).trim(); }
  // Leading sign.
  if (s[0] === '+') s = s.slice(1);
  else if (s[0] === '-') { sign = -sign; s = s.slice(1); }
  // Strip a currency symbol and thousands separators.
  s = s.replace(/^[$€£¥]/, '').replace(/,/g, '').trim();
  if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') {
    throw new Error('money: cannot parse "' + input + '"');
  }
  let [intPart, fracPart = ''] = s.split('.');
  intPart = intPart || '0';
  // Round to 2 decimals, half away from zero, purely on digit strings.
  let cents;
  if (fracPart.length <= 2) {
    const frac2 = (fracPart + '00').slice(0, 2);
    cents = BigInt(intPart) * 100n + BigInt(frac2 || '0');
  } else {
    const keep = fracPart.slice(0, 2);
    const nextDigit = fracPart.charCodeAt(2) - 48; // '0' = 48
    cents = BigInt(intPart) * 100n + BigInt(keep);
    if (nextDigit >= 5) cents += 1n;
  }
  const result = Number(cents) * sign;
  if (!Number.isSafeInteger(result)) throw new Error('money: out of safe range');
  return result;
}

// Format signed cents as a plain decimal string, e.g. -1234 -> "-12.34".
function formatMoney(cents) {
  if (!Number.isInteger(cents)) throw new Error('formatMoney: cents must be an integer');
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const body = dollars.toLocaleString('en-US') + '.' + String(rem).padStart(2, '0');
  return (neg ? '-' : '') + body;
}

// Format with a leading symbol for display, e.g. 1234 -> "$12.34".
function formatMoneySymbol(cents, symbol) {
  symbol = symbol == null ? '$' : symbol;
  const neg = cents < 0;
  return (neg ? '-' : '') + symbol + formatMoney(Math.abs(cents));
}

/* =========================================================================
 * Dates — timezone-free. We only ever compare YYYY-MM-DD strings and derive
 * month keys / day counts; we never route logic through a host Date object.
 * ========================================================================= */

function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
function daysInMonth(y, m) {
  if (m < 1 || m > 12) throw new Error('daysInMonth: month out of range');
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function parseDate(s) {
  const m = DATE_RE.exec(String(s));
  if (!m) throw new Error('date: expected YYYY-MM-DD, got "' + s + '"');
  const y = +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12) throw new Error('date: bad month in "' + s + '"');
  if (d < 1 || d > daysInMonth(y, mo)) throw new Error('date: bad day in "' + s + '"');
  return { y, m: mo, d };
}
function isValidDate(s) { try { parseDate(s); return true; } catch (_) { return false; } }

// A monotone day number (days since 1970-01-01) for exact span arithmetic.
function toOrdinal(dateStr) {
  const { y, m, d } = typeof dateStr === 'string' ? parseDate(dateStr) : dateStr;
  // Count days from a fixed epoch via a civil-from-days inverse.
  let days = 0;
  // Years
  if (y >= 1970) {
    for (let yy = 1970; yy < y; yy++) days += isLeap(yy) ? 366 : 365;
  } else {
    for (let yy = y; yy < 1970; yy++) days -= isLeap(yy) ? 366 : 365;
  }
  for (let mm = 1; mm < m; mm++) days += daysInMonth(y, mm);
  days += d - 1;
  return days;
}

function monthKey(dateStr) {
  const { y, m } = parseDate(dateStr);
  return y + '-' + String(m).padStart(2, '0');
}
function parseMonthKey(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(key));
  if (!m) throw new Error('month key: expected YYYY-MM, got "' + key + '"');
  const y = +m[1], mo = +m[2];
  if (mo < 1 || mo > 12) throw new Error('month key: bad month "' + key + '"');
  return { y, m: mo };
}
// First and last day (inclusive) of a month, as YYYY-MM-DD.
function monthRange(key) {
  const { y, m } = parseMonthKey(key);
  const last = daysInMonth(y, m);
  const mm = String(m).padStart(2, '0');
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

/* =========================================================================
 * Transactions + Budgets — the records the store keeps.
 * A transaction amount is SIGNED cents: income > 0, expense < 0.
 * ========================================================================= */

const KINDS = ['income', 'expense'];

// Normalize a loose transaction object into the canonical stored shape.
// `amount` may be given signed, or as a positive magnitude plus `kind`.
function normalizeTxn(t) {
  if (!t || typeof t !== 'object') throw new Error('txn: expected object');
  const date = t.date;
  if (!isValidDate(date)) throw new Error('txn: invalid date "' + date + '"');

  let cents;
  if (t.amount !== undefined && t.amount !== null && t.amount !== '') {
    cents = typeof t.amount === 'number' && Number.isInteger(t.amount) && t.cents === true
      ? t.amount // already cents
      : parseMoney(t.amount);
  } else {
    throw new Error('txn: amount required');
  }

  let kind = t.kind;
  if (kind) {
    if (!KINDS.includes(kind)) throw new Error('txn: kind must be income|expense');
    const mag = Math.abs(cents);
    cents = kind === 'expense' ? -mag : mag;
  } else {
    if (cents === 0) throw new Error('txn: amount of 0 needs an explicit kind');
    kind = cents < 0 ? 'expense' : 'income';
  }

  const category = (t.category == null ? '' : String(t.category)).trim() || 'Uncategorized';
  const note = (t.note == null ? '' : String(t.note)).trim();
  const out = { date, amount: cents, kind, category, note };
  if (t.id != null) out.id = t.id;
  return out;
}

function kindOf(cents) { return cents < 0 ? 'expense' : 'income'; }

/* =========================================================================
 * BudgetStore — the "database": CRUD, stable ids, JSON persistence, queries.
 * ========================================================================= */

class BudgetStore {
  constructor(state) {
    this.txns = [];              // array of {id, date, amount, kind, category, note}
    this.budgets = {};           // category -> monthly limit in cents (expense budget)
    this._seq = 0;               // id counter
    if (state) this._load(state);
  }

  _load(state) {
    const s = typeof state === 'string' ? JSON.parse(state) : state;
    this._seq = s._seq || 0;
    this.budgets = {};
    if (s.budgets) for (const k of Object.keys(s.budgets)) {
      this.budgets[k] = s.budgets[k] | 0;
    }
    this.txns = [];
    for (const raw of (s.txns || [])) {
      const t = normalizeTxn({ ...raw, amount: raw.amount, cents: true });
      t.id = raw.id;
      this.txns.push(t);
      if (typeof raw.id === 'number' && raw.id > this._seq) this._seq = raw.id;
    }
  }

  toJSON() {
    return { _seq: this._seq, budgets: { ...this.budgets }, txns: this.txns.map(t => ({ ...t })) };
  }
  serialize() { return JSON.stringify(this.toJSON()); }

  _nextId() { return ++this._seq; }

  // ---- transaction CRUD ----
  add(txn) {
    const t = normalizeTxn(txn);
    t.id = this._nextId();
    this.txns.push(t);
    return t;
  }
  get(id) { return this.txns.find(t => t.id === id) || null; }
  update(id, patch) {
    const t = this.get(id);
    if (!t) throw new Error('update: no transaction #' + id);
    const merged = normalizeTxn({ ...t, ...patch, id });
    merged.id = id;
    const i = this.txns.indexOf(t);
    this.txns[i] = merged;
    return merged;
  }
  remove(id) {
    const i = this.txns.findIndex(t => t.id === id);
    if (i < 0) return false;
    this.txns.splice(i, 1);
    return true;
  }
  clear() { this.txns = []; }

  // ---- budget CRUD ----
  setBudget(category, limit) {
    category = String(category).trim();
    if (!category) throw new Error('budget: category required');
    const cents = typeof limit === 'number' && Number.isInteger(limit) ? Math.abs(limit)
      : Math.abs(parseMoney(limit));
    this.budgets[category] = cents;
    return cents;
  }
  removeBudget(category) {
    if (this.budgets[category] == null) return false;
    delete this.budgets[category];
    return true;
  }

  // ---- queries ----
  // Return transactions, optionally filtered by [start,end] inclusive, kind and
  // category, sorted by date then id.
  list(opts) {
    opts = opts || {};
    let rows = this.txns.slice();
    if (opts.start) { const o = toOrdinal(opts.start); rows = rows.filter(t => toOrdinal(t.date) >= o); }
    if (opts.end) { const o = toOrdinal(opts.end); rows = rows.filter(t => toOrdinal(t.date) <= o); }
    if (opts.kind) rows = rows.filter(t => t.kind === opts.kind);
    if (opts.category) rows = rows.filter(t => t.category === opts.category);
    rows.sort((a, b) => {
      const d = toOrdinal(a.date) - toOrdinal(b.date);
      return d !== 0 ? d : (a.id - b.id);
    });
    return rows;
  }

  // Net balance (income minus expenses) over an optional window, in cents.
  balance(opts) { return this.list(opts).reduce((s, t) => s + t.amount, 0); }

  // Total income and total expense (expense returned as a positive magnitude).
  totals(opts) {
    let income = 0, expense = 0;
    for (const t of this.list(opts)) {
      if (t.amount >= 0) income += t.amount; else expense += -t.amount;
    }
    return { income, expense, net: income - expense };
  }

  // Spending (and income) grouped by category. Expense magnitudes are positive.
  byCategory(opts) {
    const map = new Map();
    for (const t of this.list(opts)) {
      const e = map.get(t.category) || { category: t.category, income: 0, expense: 0, count: 0 };
      if (t.amount >= 0) e.income += t.amount; else e.expense += -t.amount;
      e.count++;
      map.set(t.category, e);
    }
    const rows = [...map.values()];
    rows.sort((a, b) => (b.expense - a.expense) || a.category.localeCompare(b.category));
    return rows;
  }

  // Income / expense / net for each month that has any activity, ascending.
  monthlySummary(opts) {
    const map = new Map();
    for (const t of this.list(opts)) {
      const key = monthKey(t.date);
      const e = map.get(key) || { month: key, income: 0, expense: 0 };
      if (t.amount >= 0) e.income += t.amount; else e.expense += -t.amount;
      map.set(key, e);
    }
    const rows = [...map.values()].map(e => ({ ...e, net: e.income - e.expense }));
    rows.sort((a, b) => a.month.localeCompare(b.month));
    return rows;
  }

  // Running balance after each transaction (chronological).
  runningBalance(opts) {
    let bal = 0;
    return this.list(opts).map(t => { bal += t.amount; return { ...t, balance: bal }; });
  }

  /*
   * Budget vs actual for a single month (YYYY-MM).
   * For every category that has a budget OR had spending that month:
   *   limit   — the month's budget (0 if none set)
   *   spent   — expense magnitude in that category that month
   *   remaining, over, pct
   * If opts.asOf is a date inside the month and opts.prorate is true, the limit
   * is scaled to the fraction of the month elapsed through asOf (inclusive), so
   * a mid-month check compares like with like.
   */
  budgetReport(monthKeyStr, opts) {
    opts = opts || {};
    const { start, end } = monthRange(monthKeyStr);
    const { y, m } = parseMonthKey(monthKeyStr);
    const totalDays = daysInMonth(y, m);

    let prorateFactorNum = totalDays, prorateFactorDen = totalDays;
    let spendEnd = end;
    if (opts.prorate && opts.asOf) {
      const asOf = parseDate(opts.asOf);
      if (asOf.y !== y || asOf.m !== m) throw new Error('budgetReport: asOf not in month');
      prorateFactorNum = asOf.d; // days elapsed inclusive
      // Compare like with like: count only spending up to the as-of date, so
      // spend-to-date is measured against the limit-to-date.
      spendEnd = opts.asOf;
    }

    const spentByCat = new Map();
    for (const t of this.list({ start, end: spendEnd, kind: 'expense' })) {
      spentByCat.set(t.category, (spentByCat.get(t.category) || 0) + (-t.amount));
    }

    const cats = new Set([...Object.keys(this.budgets), ...spentByCat.keys()]);
    const rows = [];
    let totLimit = 0, totSpent = 0;
    for (const cat of cats) {
      const fullLimit = this.budgets[cat] || 0;
      // Prorate with integer math: round(limit * elapsed / total).
      const limit = opts.prorate && opts.asOf
        ? Math.round(fullLimit * prorateFactorNum / prorateFactorDen)
        : fullLimit;
      const spent = spentByCat.get(cat) || 0;
      const remaining = limit - spent;
      const pct = limit > 0 ? Math.round(spent / limit * 100) : (spent > 0 ? Infinity : 0);
      rows.push({
        category: cat, fullLimit, limit, spent, remaining,
        over: remaining < 0, pct, hasBudget: fullLimit > 0,
      });
      totLimit += limit; totSpent += spent;
    }
    rows.sort((a, b) => (b.spent - a.spent) || a.category.localeCompare(b.category));
    return {
      month: monthKeyStr,
      prorated: !!(opts.prorate && opts.asOf),
      elapsedDays: prorateFactorNum, totalDays,
      rows,
      totals: { limit: totLimit, spent: totSpent, remaining: totLimit - totSpent, over: totLimit - totSpent < 0 },
    };
  }
}

/* =========================================================================
 * CSV — RFC-4180 round-trip. Fields containing comma, quote or newline get
 * wrapped in quotes with embedded quotes doubled; the parser is a state
 * machine that reverses it exactly.
 * ========================================================================= */

const CSV_COLUMNS = ['date', 'kind', 'amount', 'category', 'note'];

function csvEscapeField(value) {
  const s = value == null ? '' : String(value);
  if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

// Serialize transactions to a CSV string (amount as a plain decimal, signed).
function toCSV(txns, opts) {
  opts = opts || {};
  const rows = [];
  if (opts.header !== false) rows.push(CSV_COLUMNS.join(','));
  for (const t of txns) {
    const nt = t.amount !== undefined && Number.isInteger(t.amount) && t.kind
      ? t : normalizeTxn(t);
    const line = [
      csvEscapeField(nt.date),
      csvEscapeField(nt.kind),
      csvEscapeField(formatMoney(Math.abs(nt.amount))),
      csvEscapeField(nt.category),
      csvEscapeField(nt.note),
    ].join(',');
    rows.push(line);
  }
  return rows.join('\r\n');
}

// Parse a CSV string into an array of rows (arrays of string fields).
// Handles quoted fields, doubled quotes, embedded commas/newlines, and both
// CRLF and LF line endings. A trailing newline does not create an empty row.
function parseCSVGrid(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = text.length;
  let sawAny = false;
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; sawAny = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; sawAny = true; i++; continue; }
    if (c === '\r') { // treat CRLF or lone CR as a line break
      row.push(field); rows.push(row); row = []; field = ''; sawAny = false;
      i += (text[i + 1] === '\n') ? 2 : 1; continue;
    }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; sawAny = false; i++; continue; }
    field += c; sawAny = true; i++;
  }
  // flush the final field/row unless the input ended exactly on a newline
  if (field !== '' || row.length > 0 || sawAny) { row.push(field); rows.push(row); }
  return rows;
}

// Parse CSV text into transaction objects. Recognizes a header row by matching
// the known column names (case-insensitive) in any order; otherwise assumes the
// default column order. Returns {txns, errors:[{line,message,raw}]}.
function fromCSV(text, opts) {
  opts = opts || {};
  const grid = parseCSVGrid(text);
  if (grid.length === 0) return { txns: [], errors: [] };

  let startRow = 0;
  let cols = CSV_COLUMNS.slice();
  const first = grid[0].map(s => s.trim().toLowerCase());
  const known = new Set(['date', 'kind', 'amount', 'category', 'note', 'type', 'description']);
  if (first.every(h => known.has(h)) && first.includes('date') && first.includes('amount')) {
    cols = first.map(h => (h === 'type' ? 'kind' : h === 'description' ? 'note' : h));
    startRow = 1;
  }

  const txns = [];
  const errors = [];
  for (let r = startRow; r < grid.length; r++) {
    const cells = grid[r];
    if (cells.length === 1 && cells[0].trim() === '') continue; // blank line
    const obj = {};
    for (let c = 0; c < cols.length; c++) obj[cols[c]] = cells[c] != null ? cells[c].trim() : '';
    try {
      // If a signed amount is present with no kind column, let the sign decide.
      if (!obj.kind) delete obj.kind;
      // Tag the result as canonical cents so it re-adds to a store without being
      // re-parsed as whole currency (store.add -> normalizeTxn respects `cents`).
      txns.push({ ...normalizeTxn(obj), cents: true });
    } catch (e) {
      errors.push({ line: r + 1, message: e.message, raw: cells.join(',') });
    }
  }
  return { txns, errors };
}

/* ========================================================================= */

const api = {
  // money
  parseMoney, formatMoney, formatMoneySymbol,
  // dates
  isLeap, daysInMonth, parseDate, isValidDate, toOrdinal, monthKey, parseMonthKey, monthRange,
  // records
  normalizeTxn, kindOf, KINDS,
  // store
  BudgetStore,
  // csv
  CSV_COLUMNS, csvEscapeField, toCSV, parseCSVGrid, fromCSV,
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.BudgetCore = api;
