/*
 * loader-core.js — the engine behind a loading screen.
 *
 * A loading screen is mostly animation, but the interesting part is the logic
 * underneath it: how do you turn "4 of 7 assets loaded" into one honest
 * percentage, how do you ease the bar so it glides instead of jumping, how
 * long do you keep the screen up so it doesn't flicker on a fast connection,
 * and how do you guess the time remaining? That logic lives here, with no DOM
 * and no timers of its own, so it can be unit-tested and reused from a browser,
 * a CLI, or anywhere else.
 *
 * No dependencies. Works in Node (module.exports) and the browser (window.Loader).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Loader = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Small numeric helpers
  // ---------------------------------------------------------------------------

  // Clamp any number into the closed interval [0, 1]. NaN becomes 0.
  function clamp01(x) {
    x = Number(x);
    if (!isFinite(x) || x < 0) return 0;
    if (x > 1) return 1;
    return x;
  }

  // A fraction in [0,1] expressed as an integer percentage 0..100.
  function pct(fraction) {
    return Math.round(clamp01(fraction) * 100);
  }

  // ---------------------------------------------------------------------------
  // Easing curves — pure functions [0,1] -> [0,1], f(0)=0, f(1)=1
  // ---------------------------------------------------------------------------
  var ease = {
    linear: function (t) { return clamp01(t); },
    easeOutCubic: function (t) { t = clamp01(t); var u = 1 - t; return 1 - u * u * u; },
    easeInOutQuad: function (t) {
      t = clamp01(t);
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    },
    easeOutExpo: function (t) {
      t = clamp01(t);
      return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
    }
  };

  // ---------------------------------------------------------------------------
  // Tiny event emitter
  // ---------------------------------------------------------------------------
  function Emitter() { this._handlers = {}; }
  Emitter.prototype.on = function (name, fn) {
    if (typeof fn !== 'function') throw new TypeError('handler must be a function');
    (this._handlers[name] || (this._handlers[name] = [])).push(fn);
    return this;
  };
  Emitter.prototype.off = function (name, fn) {
    var list = this._handlers[name];
    if (!list) return this;
    this._handlers[name] = list.filter(function (h) { return h !== fn; });
    return this;
  };
  Emitter.prototype.emit = function (name, payload) {
    var list = this._handlers[name];
    if (!list) return false;
    // copy so a handler that removes itself doesn't disturb iteration
    list.slice().forEach(function (h) { h(payload); });
    return true;
  };

  // ---------------------------------------------------------------------------
  // ProgressTracker — many weighted tasks collapse into one honest percentage
  // ---------------------------------------------------------------------------
  // Each task carries a weight (how much of the whole it represents) and its
  // own sub-progress in [0,1]. Overall progress is the weight-weighted mean.
  // Emits 'progress' on every change and 'complete' exactly once when the
  // whole thing reaches 1.
  function ProgressTracker() {
    Emitter.call(this);
    this._tasks = {};         // id -> { weight, progress }
    this._order = [];         // insertion order, for stable iteration
    this._completed = false;
  }
  ProgressTracker.prototype = Object.create(Emitter.prototype);
  ProgressTracker.prototype.constructor = ProgressTracker;

  ProgressTracker.prototype.addTask = function (id, weight) {
    if (id == null || id === '') throw new Error('task id is required');
    if (this._tasks[id]) throw new Error('duplicate task id: ' + id);
    weight = (weight == null) ? 1 : Number(weight);
    if (!(weight > 0) || !isFinite(weight)) throw new Error('weight must be a positive finite number');
    this._tasks[id] = { weight: weight, progress: 0 };
    this._order.push(id);
    this._completed = false; // a newly added task can un-complete the whole
    return this;
  };

  ProgressTracker.prototype.has = function (id) { return !!this._tasks[id]; };
  ProgressTracker.prototype.taskCount = function () { return this._order.length; };
  ProgressTracker.prototype.totalWeight = function () {
    var t = this._tasks, w = 0;
    for (var i = 0; i < this._order.length; i++) w += t[this._order[i]].weight;
    return w;
  };

  ProgressTracker.prototype.setTaskProgress = function (id, p) {
    var task = this._tasks[id];
    if (!task) throw new Error('unknown task: ' + id);
    p = clamp01(p);
    // Progress only moves forward — a loading screen that counts backward is a bug.
    if (p < task.progress) p = task.progress;
    task.progress = p;
    this._fire();
    return this;
  };

  ProgressTracker.prototype.completeTask = function (id) { return this.setTaskProgress(id, 1); };

  ProgressTracker.prototype.taskProgress = function (id) {
    var task = this._tasks[id];
    if (!task) throw new Error('unknown task: ' + id);
    return task.progress;
  };

  // Weighted mean of sub-progress. No tasks => 0.
  ProgressTracker.prototype.progress = function () {
    var total = this.totalWeight();
    if (total === 0) return 0;
    var t = this._tasks, acc = 0;
    for (var i = 0; i < this._order.length; i++) {
      var task = t[this._order[i]];
      acc += task.weight * task.progress;
    }
    return clamp01(acc / total);
  };

  ProgressTracker.prototype.percent = function () { return pct(this.progress()); };
  ProgressTracker.prototype.isComplete = function () {
    return this._order.length > 0 && this.progress() >= 1;
  };

  ProgressTracker.prototype._fire = function () {
    var frac = this.progress();
    this.emit('progress', { progress: frac, percent: pct(frac) });
    if (!this._completed && this.isComplete()) {
      this._completed = true;
      this.emit('complete', { progress: 1, percent: 100 });
    }
  };

  // ---------------------------------------------------------------------------
  // DisplaySmoother — glides a shown value toward a moving target
  // ---------------------------------------------------------------------------
  // Raw progress arrives in jumps (a 4 MB asset finishes and the bar leaps 30%).
  // The smoother eases the *displayed* value toward the real one a little each
  // frame, using exponential smoothing so it's framerate-independent and never
  // overshoots. `rate` is the fraction of the remaining gap closed per 16.67 ms
  // (one 60 fps frame). The shown value never moves backward.
  function DisplaySmoother(opts) {
    opts = opts || {};
    this.value = clamp01(opts.start || 0);
    this.target = this.value;
    this.rate = (opts.rate == null) ? 0.2 : clamp01(opts.rate);
  }
  DisplaySmoother.prototype.setTarget = function (t) {
    t = clamp01(t);
    if (t > this.target) this.target = t; // targets, like progress, only rise
    return this;
  };
  // Advance by dt milliseconds. Returns the new shown value.
  DisplaySmoother.prototype.tick = function (dt) {
    dt = Number(dt);
    if (!(dt > 0)) return this.value;
    var gap = this.target - this.value;
    if (gap <= 0) { this.value = this.target; return this.value; }
    // fraction closed this tick: 1 - (1-rate)^(dt/frame)
    var frames = dt / (1000 / 60);
    var closed = 1 - Math.pow(1 - this.rate, frames);
    this.value = clamp01(this.value + gap * closed);
    // snap when within half a percent so we actually reach 100%
    if (this.target - this.value < 0.005) this.value = this.target;
    return this.value;
  };
  DisplaySmoother.prototype.percent = function () { return pct(this.value); };

  // ---------------------------------------------------------------------------
  // ETA estimation
  // ---------------------------------------------------------------------------
  // Given how long we've been loading and how far along we are, assume a
  // constant rate and project the time left. Returns Infinity before any
  // measurable progress (we genuinely can't know yet).
  function estimateRemainingMs(elapsedMs, progress) {
    elapsedMs = Number(elapsedMs);
    progress = clamp01(progress);
    if (!(elapsedMs > 0) || progress <= 0) return Infinity;
    if (progress >= 1) return 0;
    return elapsedMs * (1 - progress) / progress;
  }

  // Human-readable duration: "0.4s", "7s", "1:05", "12:30".
  function formatDuration(ms) {
    if (!isFinite(ms)) return '—';
    if (ms < 0) ms = 0;
    var totalSec = ms / 1000;
    if (totalSec < 10) return (Math.round(totalSec * 10) / 10) + 's';
    var sec = Math.round(totalSec);
    if (sec < 60) return sec + 's';
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' + s : '' + s);
  }

  // ---------------------------------------------------------------------------
  // Minimum-display gate — stop the flicker on fast connections
  // ---------------------------------------------------------------------------
  // The loader may hide only once loading is actually done AND it has been on
  // screen for at least `minMs`. Otherwise a cached page flashes the spinner
  // for 40 ms, which reads as a glitch.
  function canHide(elapsedMs, isComplete, minMs) {
    minMs = (minMs == null) ? 0 : Number(minMs);
    return !!isComplete && Number(elapsedMs) >= minMs;
  }

  // ---------------------------------------------------------------------------
  // Text progress bar (for CLIs and tests)
  // ---------------------------------------------------------------------------
  function renderBar(fraction, width, opts) {
    opts = opts || {};
    width = width || 20;
    var fill = opts.fill || '#';
    var empty = opts.empty || '-';
    var f = clamp01(fraction);
    var filled = Math.round(f * width);
    if (filled > width) filled = width;
    var bar = '[' + repeat(fill, filled) + repeat(empty, width - filled) + ']';
    if (opts.showPct === false) return bar;
    var p = '' + pct(f);
    while (p.length < 3) p = ' ' + p; // right-align to 3 cols
    return bar + ' ' + p + '%';
  }
  function repeat(s, n) {
    var out = '';
    for (var i = 0; i < n; i++) out += s;
    return out;
  }

  // ---------------------------------------------------------------------------
  // Async task runner
  // ---------------------------------------------------------------------------
  // Runs a list of tasks, feeding a ProgressTracker as each finishes. A task is
  //   { id, weight?, run(report) -> Promise }
  // where `run` may call report(fraction) to stream its own sub-progress, and
  // resolves when done. `concurrency` limits how many run at once. Resolves
  // with an object of each task's resolved value once all have finished.
  function runTasks(tasks, opts) {
    opts = opts || {};
    var tracker = opts.tracker || new ProgressTracker();
    var concurrency = opts.concurrency || tasks.length || 1;
    if (concurrency < 1) concurrency = 1;

    tasks.forEach(function (t) {
      if (!tracker.has(t.id)) tracker.addTask(t.id, t.weight);
    });
    if (opts.onProgress) tracker.on('progress', opts.onProgress);
    if (opts.onComplete) tracker.on('complete', opts.onComplete);

    var results = {};
    var i = 0;

    function startOne() {
      if (i >= tasks.length) return Promise.resolve();
      var task = tasks[i++];
      var report = function (frac) { tracker.setTaskProgress(task.id, frac); };
      return Promise.resolve()
        .then(function () { return task.run ? task.run(report) : undefined; })
        .then(function (value) {
          results[task.id] = value;
          tracker.completeTask(task.id);
          return startOne(); // this worker picks up the next queued task
        });
    }

    var workers = [];
    for (var w = 0; w < Math.min(concurrency, tasks.length); w++) workers.push(startOne());
    return Promise.all(workers).then(function () { return results; });
  }

  // ---------------------------------------------------------------------------
  // LoadingScreen — composes the pieces into one tickable controller
  // ---------------------------------------------------------------------------
  // The browser demo drives this: push real progress in, call tick(dt) each
  // animation frame to advance the smoother and the clock, read percent()/eta()
  // for display, and hidden() tells you when it's safe to reveal the page.
  function LoadingScreen(opts) {
    opts = opts || {};
    Emitter.call(this);
    this.tracker = opts.tracker || new ProgressTracker();
    this.smoother = new DisplaySmoother({ rate: opts.rate == null ? 0.2 : opts.rate });
    this.minDisplayMs = opts.minDisplayMs == null ? 600 : opts.minDisplayMs;
    this.elapsedMs = 0;
    this._hidden = false;
    var self = this;
    this.tracker.on('progress', function (e) { self.smoother.setTarget(e.progress); });
    this.tracker.on('complete', function () { self.emit('loaded', { elapsedMs: self.elapsedMs }); });
  }
  LoadingScreen.prototype = Object.create(Emitter.prototype);
  LoadingScreen.prototype.constructor = LoadingScreen;

  LoadingScreen.prototype.tick = function (dt) {
    dt = Number(dt);
    if (dt > 0) { this.elapsedMs += dt; this.smoother.tick(dt); }
    if (!this._hidden && canHide(this.elapsedMs, this.tracker.isComplete(), this.minDisplayMs)
        && this.smoother.value >= 1) {
      this._hidden = true;
      this.emit('hide', { elapsedMs: this.elapsedMs });
    }
    return this.value();
  };
  LoadingScreen.prototype.value = function () { return this.smoother.value; };
  LoadingScreen.prototype.percent = function () { return this.smoother.percent(); };
  LoadingScreen.prototype.actualPercent = function () { return this.tracker.percent(); };
  LoadingScreen.prototype.etaMs = function () {
    return estimateRemainingMs(this.elapsedMs, this.tracker.progress());
  };
  LoadingScreen.prototype.etaText = function () { return formatDuration(this.etaMs()); };
  LoadingScreen.prototype.hidden = function () { return this._hidden; };

  // ---------------------------------------------------------------------------
  // Spinner catalogue — names the demo's loader styles live here so the web
  // page and the docs agree on one list.
  // ---------------------------------------------------------------------------
  var spinnerStyles = ['ring', 'dots', 'bars', 'pulse'];

  // ---------------------------------------------------------------------------
  return {
    clamp01: clamp01,
    pct: pct,
    ease: ease,
    Emitter: Emitter,
    ProgressTracker: ProgressTracker,
    DisplaySmoother: DisplaySmoother,
    estimateRemainingMs: estimateRemainingMs,
    formatDuration: formatDuration,
    canHide: canHide,
    renderBar: renderBar,
    runTasks: runTasks,
    LoadingScreen: LoadingScreen,
    spinnerStyles: spinnerStyles
  };
});
