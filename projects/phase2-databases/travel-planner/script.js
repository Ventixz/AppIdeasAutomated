/* script.js — browser UI for the Travel Planner. Uses window.PlannerCore. */
'use strict';
(function () {
  var P = window.PlannerCore;
  var STORE = 'travel-planner-trip-v1';

  var INTEREST_TAGS = ['art', 'history', 'food', 'museum', 'outdoor', 'nightlife',
    'shopping', 'views', 'architecture', 'local', 'relaxed', 'icon'];

  var $ = function (id) { return document.getElementById(id); };
  var chosenInterests = {};

  // ---- interest chips -----------------------------------------------------
  function renderChips() {
    var box = $('chips');
    box.innerHTML = '';
    INTEREST_TAGS.forEach(function (tag) {
      var el = document.createElement('span');
      el.className = 'chip' + (chosenInterests[tag] ? ' on' : '');
      el.textContent = tag;
      el.onclick = function () {
        if (chosenInterests[tag]) delete chosenInterests[tag];
        else chosenInterests[tag] = 3;
        renderChips();
      };
      box.appendChild(el);
    });
  }

  // ---- read the form into a trip object -----------------------------------
  function parseCities(s) {
    return String(s).split(',').map(function (part) {
      var bits = part.split(':');
      var name = (bits[0] || '').trim();
      var w = bits[1] != null ? parseInt(bits[1], 10) : 1;
      var c = { name: name };
      if (!isNaN(w)) c.weight = w;
      return c;
    }).filter(function (c) { return c.name; });
  }

  function readTrip() {
    return {
      name: $('name').value || 'My trip',
      startDate: $('start').value,
      nights: parseInt($('nights').value, 10),
      cities: parseCities($('cities').value),
      budget: $('budget').value,
      interests: Object.assign({}, chosenInterests),
      dailyHours: Number($('hours').value)
    };
  }

  function writeTrip(trip) {
    $('name').value = trip.name || '';
    $('start').value = trip.startDate || '';
    $('nights').value = trip.nights;
    $('cities').value = (trip.cities || []).map(function (c) {
      return c.weight != null && c.weight !== 1 ? c.name + ':' + c.weight : c.name;
    }).join(', ');
    $('budget').value = P.formatMoney(trip.budget).replace('$', '');
    $('hours').value = trip.dailyHours;
    chosenInterests = Object.assign({}, trip.interests || {});
    renderChips();
  }

  // ---- render the result --------------------------------------------------
  var lastResult = null;

  function money(c) { return P.formatMoney(c); }

  function render(result) {
    lastResult = result;
    var out = $('out');
    out.innerHTML = '';

    // export toolbar
    var bar = el('div', 'btnrow');
    bar.style.marginBottom = '.8rem';
    ['csv', 'md', 'json'].forEach(function (fmt) {
      var b = el('button', 'btn ghost small');
      b.textContent = 'Export ' + fmt.toUpperCase();
      b.onclick = function () { download(result, fmt); };
      bar.appendChild(b);
    });
    out.appendChild(bar);

    // warnings
    (result.warnings || []).forEach(function (w) {
      var wb = el('div', 'warnbox'); wb.textContent = '⚠ ' + w; out.appendChild(wb);
    });

    // summary cards
    var cards = el('div', 'cards');
    cards.appendChild(card(result.nights + ' nights', result.days + ' days'));
    cards.appendChild(card(result.cities.length + ' cities',
      result.cities.map(function (c) { return c.name + ' ×' + c.nights; }).join(' → ')));
    var estCard = card('Est. total', money(result.estimatedTotalCents));
    estCard.querySelector('.v').classList.add(result.overBudget ? 'bad' : 'good');
    cards.appendChild(estCard);
    cards.appendChild(card('Activities', result.activityCount + '  ·  score ' + result.totalScore));
    out.appendChild(cards);

    // budget breakdown — estimated spend vs the allowance for each category
    var bpanel = el('div', 'panel');
    bpanel.appendChild(h2('Budget — ' + money(result.budgetCents) + ' total  ·  estimated ' +
      money(result.estimatedTotalCents) + (result.overBudget ? ' (over!)' : ' (within)')));
    var bars = el('div', 'budgetbars');
    var cb = result.categoryBudget, ce = result.categoryEstimate;
    ['lodging', 'food', 'activities', 'transport', 'misc'].forEach(function (k) {
      var label = k.charAt(0).toUpperCase() + k.slice(1);
      bars.appendChild(budgetRow(label, ce[k], cb[k]));
    });
    bpanel.appendChild(bars);
    var note = txt('div', 'cat', 'Bars show estimated spend against each category’s allowance; a red bar is over its allowance.');
    note.style.marginTop = '.5rem';
    bpanel.appendChild(note);
    out.appendChild(bpanel);

    // days
    result.plan.forEach(function (d) {
      out.appendChild(dayCard(d));
    });
  }

  function budgetRow(label, value, cap) {
    var row = el('div', 'bgrow');
    row.appendChild(txt('span', 'lab', label));
    var barWrap = el('div', 'bar');
    var fill = el('i');
    var pct = cap > 0 ? Math.min(100, Math.round(value / cap * 100)) : 0;
    fill.style.width = pct + '%';
    if (value > cap) fill.classList.add('over');
    barWrap.appendChild(fill);
    row.appendChild(barWrap);
    var amt = txt('span', 'amt', money(value) + ' / ' + money(cap));
    row.appendChild(amt);
    return row;
  }

  function dayCard(d) {
    var wrap = el('div', 'day');
    var head = el('div', 'head');
    head.appendChild(txt('span', 'num', 'Day ' + (d.dayIndex + 1)));
    head.appendChild(txt('span', 'date', d.pretty));
    head.appendChild(txt('span', 'city', d.city));
    if (d.kind !== 'full' && d.kind !== 'daytrip') {
      var k = txt('span', 'kindtag ' + d.kind, d.kind + (d.transferFrom ? ' from ' + d.transferFrom : ''));
      head.appendChild(k);
    }
    wrap.appendChild(head);

    if (d.activities.length === 0) {
      wrap.appendChild(txt('div', 'free', 'Free time — explore at your own pace.'));
    } else {
      var ul = document.createElement('ul');
      d.activities.forEach(function (a) {
        var li = document.createElement('li');
        var left = el('div');
        left.appendChild(txt('div', 'nm', a.name));
        left.appendChild(txt('div', 'cat', a.category + (a.tags.length ? ' · ' + a.tags.join(', ') : '')));
        li.appendChild(left);
        li.appendChild(txt('div', 'meta', P.fmtHm(a.minutes) + '  ·  ' + money(a.costCents) + '  ·  ★' + a.score));
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
    }
    wrap.appendChild(txt('div', 'foot',
      'Day spend ' + money(d.spentCents) + ' / ' + money(d.budgetCents) +
      '   ·   time ' + P.fmtHm(d.minutesUsed) + ' / ' + P.fmtHm(d.minutesAvailable) +
      (d.optimal ? '' : '  (greedy)')));
    return wrap;
  }

  // ---- small DOM helpers --------------------------------------------------
  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function txt(tag, cls, t) { var e = el(tag, cls); e.textContent = t; return e; }
  function h2(t) { return txt('h2', null, t); }
  function card(k, v) {
    var c = el('div', 'card');
    c.appendChild(txt('div', 'k', k));
    c.appendChild(txt('div', 'v', v));
    return c;
  }

  function download(result, fmt) {
    var data, mime, ext;
    if (fmt === 'csv') { data = P.renderCsv(result); mime = 'text/csv'; ext = 'csv'; }
    else if (fmt === 'md') { data = P.renderMarkdown(result); mime = 'text/markdown'; ext = 'md'; }
    else { data = JSON.stringify(result, null, 2); mime = 'application/json'; ext = 'json'; }
    var blob = new Blob([data], { type: mime });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (result.name || 'itinerary').replace(/[^\w.-]+/g, '_') + '.' + ext;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ---- events -------------------------------------------------------------
  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('err').textContent = '';
    try {
      var trip = readTrip();
      var result = P.plan(trip);
      render(result);
      try { localStorage.setItem(STORE, P.serializeTrip(trip)); } catch (x) {}
    } catch (err) {
      $('err').textContent = err.message;
    }
  });

  $('sample').addEventListener('click', function () {
    writeTrip({
      name: 'Grand tour', startDate: '2026-09-10', nights: 9,
      cities: [{ name: 'Tokyo', weight: 3 }, { name: 'Barcelona', weight: 2 }, { name: 'New York', weight: 2 }],
      budget: 480000, dailyHours: 9,
      interests: { food: 4, art: 3, views: 2 }
    });
    $('budget').value = '4800';
    $('form').dispatchEvent(new Event('submit'));
  });

  // ---- boot ---------------------------------------------------------------
  function boot() {
    $('catcities').textContent = P.citiesInCatalogue(P.sampleCatalogue()).join(', ');
    renderChips();
    var saved = null;
    try { saved = localStorage.getItem(STORE); } catch (x) {}
    if (saved) {
      try { writeTrip(P.deserializeTrip(saved)); } catch (x) {}
    } else {
      chosenInterests = { art: 3, food: 3, history: 3 };
      renderChips();
    }
    // plan immediately so the page isn't empty
    try { render(P.plan(readTrip())); } catch (x) {}
  }
  boot();
})();
