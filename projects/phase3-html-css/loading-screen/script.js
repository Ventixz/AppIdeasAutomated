/*
 * script.js — wires the loading-screen engine (loader-core.js) to the DOM.
 *
 * It owns the three things a browser adds on top of the pure engine: a real
 * animation clock (requestAnimationFrame), real-ish async "asset" loads, and
 * reading/writing DOM nodes. Everything numeric is delegated to Loader.*.
 */
(function () {
  'use strict';
  var L = window.Loader;

  var els = {
    loader: document.getElementById('loader'),
    fill: document.getElementById('fill'),
    pct: document.getElementById('pctLabel'),
    status: document.getElementById('statusLabel'),
    eta: document.getElementById('etaLabel'),
    spinner: document.querySelector('.spinner'),
    app: document.getElementById('app'),
    replay: document.getElementById('replayBtn'),
    spinPick: document.getElementById('spinPick')
  };

  // Simulated assets with honest weights (the hero image is the heavy one).
  var ASSETS = [
    { id: 'fonts.woff2', label: 'fonts', weight: 1, ms: 450 },
    { id: 'app.js', label: 'application code', weight: 2, ms: 900 },
    { id: 'hero.jpg', label: 'hero image', weight: 4, ms: 1500 },
    { id: 'styles.css', label: 'styles', weight: 1, ms: 400 },
    { id: 'config.json', label: 'config', weight: 1, ms: 250 }
  ];

  var screen, rafId, lastTs, status;

  // A fresh set of task descriptors. runTasks() registers each id on the
  // tracker itself, so we must NOT pre-add them.
  function makeTasks() {
    return ASSETS.map(function (a) {
      return {
        id: a.id,
        weight: a.weight,
        run: function (report) {
          status = 'loading ' + a.label + '…';
          return new Promise(function (resolve) {
            var steps = 6, done = 0;
            var iv = setInterval(function () {
              done++;
              report(done / steps);   // stream sub-progress so big assets still animate
              if (done >= steps) { clearInterval(iv); resolve(a.id); }
            }, a.ms / steps);
          });
        }
      };
    });
  }

  function render() {
    els.fill.style.width = (screen.value() * 100) + '%';
    els.pct.textContent = screen.percent() + '%';
    els.status.textContent = status;
    var eta = screen.etaMs();
    els.eta.textContent = 'ETA ' + (isFinite(eta) ? L.formatDuration(eta) : '—');
    els.loader.setAttribute('aria-valuenow', String(screen.percent()));
  }

  function loop(ts) {
    if (lastTs == null) lastTs = ts;
    screen.tick(ts - lastTs);
    lastTs = ts;
    render();
    if (!screen.hidden()) rafId = requestAnimationFrame(loop);
  }

  function start() {
    cancelAnimationFrame(rafId);
    lastTs = null;
    status = 'starting…';

    els.app.hidden = true;
    els.loader.classList.remove('is-hidden');
    els.loader.style.visibility = '';

    screen = new L.LoadingScreen({ minDisplayMs: 700, rate: 0.12 });
    screen.on('loaded', function () { status = 'finalizing…'; });
    screen.on('hide', function () {
      els.loader.classList.add('is-hidden');
      els.app.hidden = false;
    });

    L.runTasks(makeTasks(), { tracker: screen.tracker });
    rafId = requestAnimationFrame(loop);
  }

  els.spinPick.addEventListener('change', function () {
    els.spinner.setAttribute('data-style', els.spinPick.value);
  });
  els.replay.addEventListener('click', start);

  start();
})();
