/*
 * script.js — the browser UI for the Budget Tracker.
 * All money/date/report logic lives in budget-core.js; this file is only wiring,
 * rendering and localStorage persistence.
 */
'use strict';
(function () {
  const C = window.BudgetCore;
  const $ = (id) => document.getElementById(id);
  const fmt = (c) => C.formatMoneySymbol(c);
  const STORAGE_KEY = 'budget-tracker-v1';

  // ---- state / persistence ----
  let store = new C.BudgetStore();
  let editingId = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) store = new C.BudgetStore(raw);
    } catch (e) { /* ignore corrupt / unavailable storage */ }
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, store.serialize()); } catch (e) { /* ignore */ }
  }

  // ---- current month ----
  function todayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }
  function currentMonth() { return $('monthInput').value || C.monthKey(todayStr()); }

  // ---- rendering ----
  function render() {
    renderCards();
    renderTable();
    renderBudget();
    renderCategories();
    renderMonthly();
    renderDatalist();
    save();
  }

  function renderCards() {
    const mk = currentMonth();
    const range = C.monthRange(mk);
    const t = store.totals({ start: range.start, end: range.end });
    const all = store.balance();
    const cards = [
      { k: 'Income (month)', v: fmt(t.income), cls: 'pos' },
      { k: 'Expense (month)', v: fmt(t.expense), cls: 'neg' },
      { k: 'Net (month)', v: fmt(t.net), cls: t.net >= 0 ? 'pos' : 'neg' },
      { k: 'Balance (all time)', v: fmt(all), cls: all >= 0 ? 'pos' : 'neg' },
    ];
    $('cards').innerHTML = cards.map(c =>
      `<div class="card"><div class="k">${esc(c.k)}</div><div class="v ${c.cls}">${esc(c.v)}</div></div>`
    ).join('');
  }

  function activeRows() {
    const opts = {};
    if ($('monthOnly').checked) {
      const r = C.monthRange(currentMonth());
      opts.start = r.start; opts.end = r.end;
    }
    const kf = $('kindFilter').value;
    if (kf) opts.kind = kf;
    let rows = store.list(opts);
    const q = $('search').value.trim().toLowerCase();
    if (q) rows = rows.filter(t => (t.category + ' ' + t.note).toLowerCase().includes(q));
    return rows.sort((a, b) => C.toOrdinal(b.date) - C.toOrdinal(a.date) || b.id - a.id);
  }

  function renderTable() {
    const rows = activeRows();
    const body = $('txnBody');
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="5" class="empty">No transactions. Add one, or load the sample budget.</td></tr>';
      return;
    }
    body.innerHTML = rows.map(t => {
      const amtCls = t.kind === 'income' ? 'income' : 'expense';
      const sign = t.kind === 'income' ? '+' : '−';
      return `<tr>
        <td>${esc(t.date)}</td>
        <td><span class="catpill">${esc(t.category)}</span></td>
        <td>${esc(t.note || '')}</td>
        <td class="num amt ${amtCls}">${sign}${esc(fmt(Math.abs(t.amount)))}</td>
        <td class="num">
          <button class="rowbtn" data-edit="${t.id}">edit</button>
          <button class="rowbtn del" data-del="${t.id}">✕</button>
        </td>
      </tr>`;
    }).join('');
  }

  function renderBudget() {
    const mk = currentMonth();
    $('budgetMonthLabel').textContent = mk;
    const opts = {};
    if ($('prorateChk').checked) {
      const t = todayStr();
      if (C.monthKey(t) === mk) { opts.prorate = true; opts.asOf = t; }
    }
    const rep = store.budgetReport(mk, opts);
    const withBudget = rep.rows.filter(r => r.hasBudget || r.spent > 0);
    const el = $('budgetReport');
    if (!withBudget.length) {
      el.innerHTML = '<div class="empty">No budgets set for this month. Add one below.</div>';
      return;
    }
    el.innerHTML = withBudget.map(r => {
      const pct = isFinite(r.pct) ? r.pct : 100;
      const w = Math.max(0, Math.min(100, pct));
      const fillCls = r.over ? 'over' : (pct >= 80 ? 'warn' : '');
      const nums = r.hasBudget
        ? `${esc(fmt(r.spent))} / ${esc(fmt(r.limit))} ` +
          (r.over ? `<span class="over">(${esc(fmt(-r.remaining))} over)</span>`
                  : `(${esc(fmt(r.remaining))} left)`)
        : `${esc(fmt(r.spent))} <span class="over">(no budget)</span>`;
      return `<div class="budgetrow">
        <div class="top"><span class="cat">${esc(r.category)}</span><span class="nums">${nums}</span></div>
        <div class="track"><div class="fill ${fillCls}" style="width:${w}%"></div></div>
      </div>`;
    }).join('') + (rep.prorated
      ? `<div class="submon">prorated through day ${rep.elapsedDays} of ${rep.totalDays}</div>` : '');
  }

  function renderCategories() {
    const mk = currentMonth();
    $('catMonthLabel').textContent = mk;
    const r = C.monthRange(mk);
    const rows = store.byCategory({ start: r.start, end: r.end }).filter(c => c.expense > 0);
    const el = $('catBreakdown');
    if (!rows.length) { el.innerHTML = '<div class="empty">No spending this month.</div>'; return; }
    const max = Math.max(...rows.map(c => c.expense));
    el.innerHTML = rows.map(c => {
      const w = max > 0 ? Math.round(c.expense / max * 100) : 0;
      return `<div class="catbar">
        <div class="top"><span>${esc(c.category)}</span><span class="amt">${esc(fmt(c.expense))}</span></div>
        <div class="track"><div class="fill" style="width:${w}%"></div></div>
      </div>`;
    }).join('');
  }

  function renderMonthly() {
    const rows = store.monthlySummary();
    const el = $('monthlyChart');
    if (!rows.length) { el.innerHTML = '<div class="empty">No activity yet.</div>'; return; }
    const recent = rows.slice(-8);
    const maxAbs = Math.max(1, ...recent.map(m => Math.abs(m.net)));
    el.innerHTML = recent.map(m => {
      const w = Math.round(Math.abs(m.net) / maxAbs * 50); // half-width = full scale
      const seg = m.net >= 0
        ? `<div class="seg pos" style="width:${w}%"></div>`
        : `<div class="seg neg" style="width:${w}%"></div>`;
      return `<div class="mrow">
        <span class="mkey">${esc(m.month)}</span>
        <span class="mbar">${seg}<span class="mid"></span></span>
        <span class="mval ${m.net >= 0 ? 'pos' : 'neg'}">${esc(fmt(m.net))}</span>
      </div>`;
    }).join('');
  }

  function renderDatalist() {
    const cats = new Set(store.txns.map(t => t.category));
    Object.keys(store.budgets).forEach(c => cats.add(c));
    $('catlist').innerHTML = [...cats].sort().map(c => `<option value="${esc(c)}">`).join('');
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---- form handlers ----
  function msg(text, cls) {
    const m = $('formMsg'); m.textContent = text || ''; m.className = 'formmsg ' + (cls || '');
  }

  $('txnForm').addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      const data = {
        date: $('f-date').value, amount: $('f-amount').value, kind: $('f-kind').value,
        category: $('f-category').value, note: $('f-note').value,
      };
      if (editingId != null) {
        store.update(editingId, data); msg('Updated.', 'ok'); exitEdit();
      } else {
        const t = store.add(data); msg('Added #' + t.id + '.', 'ok');
      }
      $('f-amount').value = ''; $('f-note').value = '';
      render();
    } catch (err) { msg(err.message, 'err'); }
  });

  function enterEdit(id) {
    const t = store.get(id);
    if (!t) return;
    editingId = id;
    $('f-date').value = t.date;
    $('f-kind').value = t.kind;
    $('f-amount').value = C.formatMoney(Math.abs(t.amount));
    $('f-category').value = t.category;
    $('f-note').value = t.note;
    $('submitBtn').textContent = 'Save changes';
    $('cancelEdit').hidden = false;
    msg('Editing #' + id, '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function exitEdit() {
    editingId = null;
    $('submitBtn').textContent = 'Add transaction';
    $('cancelEdit').hidden = true;
  }
  $('cancelEdit').addEventListener('click', () => { exitEdit(); msg('', ''); });

  $('txnBody').addEventListener('click', (e) => {
    const ed = e.target.getAttribute('data-edit');
    const del = e.target.getAttribute('data-del');
    if (ed) enterEdit(parseInt(ed, 10));
    if (del) {
      const id = parseInt(del, 10);
      if (confirm('Delete transaction #' + id + '?')) { store.remove(id); render(); }
    }
  });

  $('budgetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const cat = $('b-cat').value.trim();
    const lim = $('b-limit').value.trim();
    if (!cat) return;
    try {
      if (lim === '' || C.parseMoney(lim) === 0) store.removeBudget(cat);
      else store.setBudget(cat, lim);
      $('b-cat').value = ''; $('b-limit').value = '';
      render();
    } catch (err) { alert(err.message); }
  });

  // ---- toolbar ----
  $('seed').addEventListener('click', () => {
    if (store.txns.length && !confirm('Replace current data with the sample budget?')) return;
    store = new C.BudgetStore();
    store.setBudget('Food', '400');
    store.setBudget('Transport', '150');
    store.setBudget('Entertainment', '120');
    const base = currentMonth();
    const samples = [
      ['01', '3200', 'income', 'Salary', 'monthly pay'],
      ['02', '48.75', 'expense', 'Food', 'groceries, week 1'],
      ['05', '12.40', 'expense', 'Transport', 'bus pass'],
      ['09', '65.00', 'expense', 'Food', 'dinner, "the usual"'],
      ['12', '9.99', 'expense', 'Entertainment', 'streaming'],
      ['15', '120.00', 'expense', 'Food', 'groceries, week 3'],
      ['18', '40.00', 'expense', 'Transport', 'fuel'],
      ['22', '220.00', 'expense', 'Food', 'party supplies'],
      ['25', '30.00', 'expense', 'Entertainment', 'cinema'],
      ['28', '150.00', 'income', 'Freelance', 'side gig'],
    ];
    for (const [d, amount, kind, category, note] of samples) {
      store.add({ date: base + '-' + d, amount, kind, category, note });
    }
    render();
  });

  $('clearAll').addEventListener('click', () => {
    if (confirm('Delete ALL transactions and budgets? This cannot be undone.')) {
      store = new C.BudgetStore(); render();
    }
  });

  $('exportBtn').addEventListener('click', () => {
    const csv = C.toCSV(store.list());
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'budget-' + todayStr() + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  });

  $('importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { txns, errors } = C.fromCSV(String(reader.result));
      for (const t of txns) store.add(t);
      render();
      let note = 'Imported ' + txns.length + ' transaction(s).';
      if (errors.length) note += ' ' + errors.length + ' row(s) skipped.';
      alert(note);
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  // re-render on filter / month changes
  ['search', 'kindFilter', 'monthOnly', 'monthInput', 'prorateChk'].forEach(id =>
    $(id).addEventListener('input', render));

  // ---- init ----
  load();
  $('monthInput').value = C.monthKey(todayStr());
  $('f-date').value = todayStr();
  render();
})();
