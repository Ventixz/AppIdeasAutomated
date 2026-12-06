/*
 * tests.js — checks for the loading-screen engine.
 * No dependencies. Run: node tests.js
 */
'use strict';
var L = require('./loader-core.js');

var passed = 0, failed = 0;
var fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); } }
function eq(a, b, msg) {
  var aa = JSON.stringify(a), bb = JSON.stringify(b);
  ok(aa === bb, (msg || 'eq') + '  expected ' + bb + ' got ' + aa);
}
function near(a, b, eps, msg) {
  eps = eps == null ? 1e-9 : eps;
  ok(Math.abs(a - b) <= eps, (msg || 'near') + '  expected ~' + b + ' got ' + a);
}
function throws(fn, msg) {
  var threw = false; try { fn(); } catch (e) { threw = true; }
  ok(threw, msg || 'should throw');
}

// ---------------------------------------------------------------------------
// clamp01 / pct
// ---------------------------------------------------------------------------
eq(L.clamp01(0.5), 0.5, 'clamp01 passes a mid value');
eq(L.clamp01(-3), 0, 'clamp01 floors negatives at 0');
eq(L.clamp01(4), 1, 'clamp01 caps above 1');
eq(L.clamp01(NaN), 0, 'clamp01(NaN) = 0');
eq(L.pct(0.5), 50, 'pct rounds 0.5 -> 50');
eq(L.pct(0.004), 0, 'pct rounds 0.004 -> 0');
eq(L.pct(0.006), 1, 'pct rounds 0.006 -> 1');
eq(L.pct(2), 100, 'pct clamps over-unity to 100');

// ---------------------------------------------------------------------------
// easing — endpoints and monotonicity
// ---------------------------------------------------------------------------
Object.keys(L.ease).forEach(function (name) {
  var f = L.ease[name];
  near(f(0), 0, 1e-9, name + '(0) = 0');
  near(f(1), 1, 1e-9, name + '(1) = 1');
  var mono = true, prev = -Infinity;
  for (var t = 0; t <= 1.0001; t += 0.05) { var v = f(t); if (v < prev - 1e-9) mono = false; prev = v; }
  ok(mono, name + ' is non-decreasing on [0,1]');
});

// ---------------------------------------------------------------------------
// Emitter
// ---------------------------------------------------------------------------
(function () {
  var em = new L.Emitter();
  var seen = [];
  var h = function (x) { seen.push(x); };
  em.on('go', h);
  em.emit('go', 1);
  em.emit('go', 2);
  em.off('go', h);
  em.emit('go', 3);
  eq(seen, [1, 2], 'emitter fires then stops after off()');
  throws(function () { em.on('x', 123); }, 'emitter rejects a non-function handler');
  eq(em.emit('nothing', 1), false, 'emit returns false when no handlers');
  // a handler removing itself mid-emit doesn't skip the next one
  var em2 = new L.Emitter(), order = [];
  var a = function () { order.push('a'); em2.off('t', a); };
  var b = function () { order.push('b'); };
  em2.on('t', a); em2.on('t', b);
  em2.emit('t');
  eq(order, ['a', 'b'], 'self-removing handler does not disturb iteration');
})();

// ---------------------------------------------------------------------------
// ProgressTracker — weighting, forward-only, events
// ---------------------------------------------------------------------------
(function () {
  var t = new L.ProgressTracker();
  eq(t.progress(), 0, 'empty tracker is 0');
  eq(t.isComplete(), false, 'empty tracker is not complete');
  t.addTask('a', 1).addTask('b', 3);  // b is 3x the weight of a
  eq(t.totalWeight(), 4, 'weights sum');
  t.setTaskProgress('a', 1);          // a done => 1/4 of the whole
  near(t.progress(), 0.25, 1e-9, 'finishing the light task is 25%');
  t.setTaskProgress('b', 0.5);        // half of b => +0.375
  near(t.progress(), 0.625, 1e-9, 'weighted mean, not plain mean');
  eq(t.percent(), 63, 'percent rounds 0.625 -> 63');
})();

(function () {
  var t = new L.ProgressTracker();
  t.addTask('x');
  t.setTaskProgress('x', 0.8);
  t.setTaskProgress('x', 0.3);        // backward update ignored
  near(t.taskProgress('x'), 0.8, 1e-9, 'progress never moves backward');
})();

(function () {
  var t = new L.ProgressTracker();
  throws(function () { t.setTaskProgress('nope', 1); }, 'unknown task throws');
  t.addTask('a');
  throws(function () { t.addTask('a'); }, 'duplicate task id throws');
  throws(function () { t.addTask('z', 0); }, 'zero weight throws');
  throws(function () { t.addTask('z', -2); }, 'negative weight throws');
  throws(function () { t.addTask(''); }, 'empty id throws');
})();

(function () {
  // 'complete' fires exactly once, even if we keep poking a finished task
  var t = new L.ProgressTracker();
  var completes = 0, progresses = 0;
  t.on('complete', function () { completes++; });
  t.on('progress', function () { progresses++; });
  t.addTask('a').addTask('b');
  t.completeTask('a');                // 1 progress
  t.completeTask('b');                // 1 progress + the single complete
  t.completeTask('b');                // 1 more progress, no second complete
  eq(completes, 1, 'complete fires exactly once');
  eq(progresses, 3, 'progress fires on every set');
  eq(t.isComplete(), true, 'tracker reports complete');
})();

// ---------------------------------------------------------------------------
// DisplaySmoother — glides toward target, forward only, reaches the end
// ---------------------------------------------------------------------------
(function () {
  var s = new L.DisplaySmoother({ rate: 0.2 });
  s.setTarget(1);
  var first = s.tick(16.67);
  ok(first > 0 && first < 1, 'one frame moves partway, not all the way');
  var prev = first;
  for (var i = 0; i < 400; i++) { var v = s.tick(16.67); ok(v >= prev - 1e-12, 'never steps backward'); prev = v; }
  near(s.value, 1, 1e-9, 'converges to the target');
})();

(function () {
  var s = new L.DisplaySmoother({ rate: 0.3, start: 0.5 });
  s.setTarget(0.2);                   // lower target is ignored
  near(s.target, 0.5, 1e-9, 'target only rises');
  eq(s.tick(0), 0.5, 'a zero/negative dt is a no-op');
  // bigger dt closes more of the gap than a small dt (framerate independence)
  var slow = new L.DisplaySmoother({ rate: 0.2 }); slow.setTarget(1);
  var fast = new L.DisplaySmoother({ rate: 0.2 }); fast.setTarget(1);
  slow.tick(16.67);
  fast.tick(100);
  ok(fast.value > slow.value, 'a longer frame advances further');
})();

// ---------------------------------------------------------------------------
// ETA + formatting
// ---------------------------------------------------------------------------
eq(L.estimateRemainingMs(0, 0.5), Infinity, 'no elapsed time => unknown ETA');
eq(L.estimateRemainingMs(1000, 0), Infinity, 'no progress => unknown ETA');
eq(L.estimateRemainingMs(1000, 1), 0, 'done => 0 remaining');
near(L.estimateRemainingMs(1000, 0.5), 1000, 1e-9, 'halfway after 1s => ~1s left');
near(L.estimateRemainingMs(3000, 0.75), 1000, 1e-9, '3s for 75% => 1s left');

eq(L.formatDuration(Infinity), '—', 'unknown duration shows a dash');
eq(L.formatDuration(400), '0.4s', 'sub-second shows one decimal');
eq(L.formatDuration(7000), '7s', 'single-digit seconds');
eq(L.formatDuration(65000), '1:05', 'minute:second formatting');
eq(L.formatDuration(750000), '12:30', 'longer minute:second');
eq(L.formatDuration(-5), '0s', 'negative clamps to 0');

// ---------------------------------------------------------------------------
// minimum-display gate
// ---------------------------------------------------------------------------
eq(L.canHide(50, true, 600), false, 'done but too fast => stay up');
eq(L.canHide(650, true, 600), true, 'done and past the floor => may hide');
eq(L.canHide(5000, false, 600), false, 'not done => stay up no matter how long');
eq(L.canHide(5000, true, 0), true, 'no floor => hide as soon as done');

// ---------------------------------------------------------------------------
// renderBar
// ---------------------------------------------------------------------------
eq(L.renderBar(0, 10), '[----------]   0%', 'empty bar');
eq(L.renderBar(1, 10), '[##########] 100%', 'full bar');
eq(L.renderBar(0.5, 10), '[#####-----]  50%', 'half bar');
eq(L.renderBar(0.5, 10, { showPct: false }), '[#####-----]', 'bar without percent');
eq(L.renderBar(2, 10, { showPct: false }), '[##########]', 'over-unity clamps to full');
eq(L.renderBar(0.5, 4, { fill: '=', empty: '.', showPct: false }), '[==..]', 'custom glyphs');

// ---------------------------------------------------------------------------
// runTasks — async aggregation, concurrency, streamed sub-progress
// ---------------------------------------------------------------------------
function defer(ms, value) {
  return new Promise(function (res) { setTimeout(function () { res(value); }, ms); });
}

var asyncChecks = [];

asyncChecks.push((function () {
  var tracker = new L.ProgressTracker();
  var maxSeen = 0;
  return L.runTasks([
    { id: 'img', weight: 2, run: function () { return defer(10, 'image'); } },
    { id: 'cfg', weight: 1, run: function () { return defer(5, { ok: true }); } }
  ], {
    tracker: tracker,
    onProgress: function (e) { maxSeen = Math.max(maxSeen, e.progress); }
  }).then(function (results) {
    eq(results.img, 'image', 'runTasks returns each resolved value');
    eq(results.cfg, { ok: true }, 'runTasks returns object values too');
    eq(tracker.isComplete(), true, 'tracker complete after runTasks');
    near(maxSeen, 1, 1e-9, 'progress reached 100% during the run');
  });
})());

asyncChecks.push((function () {
  // concurrency = 1 means tasks finish strictly in order
  var order = [];
  return L.runTasks([
    { id: 'a', run: function () { return defer(20, 1).then(function (v) { order.push('a'); return v; }); } },
    { id: 'b', run: function () { return defer(1, 1).then(function (v) { order.push('b'); return v; }); } }
  ], { concurrency: 1 }).then(function () {
    eq(order, ['a', 'b'], 'concurrency=1 runs tasks sequentially despite timing');
  });
})());

asyncChecks.push((function () {
  // a task that streams its own sub-progress via report()
  var seen = [];
  return L.runTasks([
    { id: 'download', run: function (report) {
        report(0.25); report(0.5); report(0.75);
        return defer(5, 'done');
    } }
  ], { onProgress: function (e) { seen.push(e.percent); } }).then(function () {
    ok(seen.indexOf(25) >= 0 && seen.indexOf(50) >= 0 && seen.indexOf(100) >= 0,
      'streamed sub-progress is reported (25, 50, 100 seen)');
  });
})());

// ---------------------------------------------------------------------------
// LoadingScreen — the composed controller
// ---------------------------------------------------------------------------
(function () {
  var ls = new L.LoadingScreen({ minDisplayMs: 600, rate: 0.5 });
  ls.tracker.addTask('a').addTask('b');
  var hid = false, loaded = false;
  ls.on('hide', function () { hid = true; });
  ls.on('loaded', function () { loaded = true; });

  ls.tracker.completeTask('a');       // 50% actual
  // drive frames until the smoother catches up to the 50% target
  for (var i = 0; i < 60; i++) ls.tick(16.67);
  eq(ls.actualPercent(), 50, 'actual progress is 50% after one of two tasks');
  ok(ls.percent() >= 49, 'shown progress has caught up to ~50%');
  eq(ls.hidden(), false, 'not hidden while still loading');

  ls.tracker.completeTask('b');       // 100% actual
  ok(loaded, 'loaded event fired at 100%');
  // keep ticking: it must stay up until BOTH the smoother hits 100 and the floor passes
  for (var j = 0; j < 200; j++) ls.tick(16.67);
  eq(ls.percent(), 100, 'shown progress reaches 100%');
  ok(hid, 'hide fired once complete, smoothed to 100, and past the min-display floor');
  eq(ls.hidden(), true, 'reports hidden');
})();

(function () {
  // the min-display floor really holds a fast (already-complete) load on screen
  var ls = new L.LoadingScreen({ minDisplayMs: 600, rate: 1 });
  ls.tracker.addTask('only');
  ls.tracker.completeTask('only');    // instantly complete
  ls.tick(100);                       // smoother hits 100 fast, but only 100ms elapsed
  eq(ls.percent(), 100, 'shown hits 100 immediately on an instant load');
  eq(ls.hidden(), false, 'still held by the 600ms floor');
  ls.tick(600);                       // now past the floor
  eq(ls.hidden(), true, 'hidden once the floor passes');
})();

// ---------------------------------------------------------------------------
eq(L.spinnerStyles.length, new Set(L.spinnerStyles).size, 'spinner style names are unique');
ok(L.spinnerStyles.indexOf('ring') >= 0, 'ring spinner is in the catalogue');

// ---------------------------------------------------------------------------
Promise.all(asyncChecks).then(function () {
  console.log((failed === 0 ? '✓ All ' : '✗ ') + passed + ' passed' + (failed ? ', ' + failed + ' FAILED' : '') + '.');
  if (failed) { for (var k = 0; k < fails.length; k++) console.log('  - ' + fails[k]); process.exit(1); }
}).catch(function (e) {
  console.log('✗ async test crashed: ' + (e && e.stack || e));
  process.exit(1);
});
