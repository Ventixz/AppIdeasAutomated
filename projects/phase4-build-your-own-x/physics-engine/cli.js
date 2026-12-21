#!/usr/bin/env node
'use strict';
/*
 * cli.js — a headless front-end for the physics engine.
 *
 *   node cli.js --demo                 run the default scene, print a summary
 *   node cli.js --scene stack          choose a scene: stack | drop | elastic | pile
 *   node cli.js --steps 600            how many steps to simulate (default 600)
 *   node cli.js --dt 0.0041            timestep in seconds (default 1/240)
 *   node cli.js --json                 print the final world snapshot as JSON
 *   node cli.js --trace                print the y of the first dynamic body each step
 *   node cli.js --verify               run every scene and check physical invariants
 *
 * There is no rendering here — the point is that the SAME core that draws the
 * browser playground also runs fully headless and reproducibly.
 */

var P = require('./physics-core.js');
var Vec2 = P.Vec2;

function arg(name, def) {
  var i = process.argv.indexOf(name);
  if (i === -1) return def;
  var v = process.argv[i + 1];
  return (v == null || v.startsWith('--')) ? true : v;
}

// ───────────────────────────────────────────────────────────── scenes ──
var SCENES = {
  // a ball dropped onto the floor
  drop: function () {
    var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 15 });
    w.add(new P.Body(P.Box(30, 1), 0, 20, { static: true }));
    w.add(new P.Body(new P.Circle(1.5), 0, -8, { restitution: 0.6 }));
    return w;
  },
  // three boxes stacked on the floor
  stack: function () {
    var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 20 });
    w.add(new P.Body(P.Box(30, 1), 0, 20, { static: true }));
    w.add(new P.Body(P.Box(1.5, 1.5), 0, 17.4, {}));
    w.add(new P.Body(P.Box(1.5, 1.5), 0, 14.3, {}));
    w.add(new P.Body(P.Box(1.5, 1.5), 0, 11.2, {}));
    return w;
  },
  // two equal circles colliding head-on, perfectly elastic, no gravity
  elastic: function () {
    var w = new P.World({ gravity: { x: 0, y: 0 }, iterations: 20 });
    var l = w.add(new P.Body(new P.Circle(1), -6, 0,
      { restitution: 1, staticFriction: 0, dynamicFriction: 0 }));
    var r = w.add(new P.Body(new P.Circle(1), 6, 0,
      { restitution: 1, staticFriction: 0, dynamicFriction: 0 }));
    l.velocity = new Vec2(8, 0);
    r.velocity = new Vec2(-8, 0);
    return w;
  },
  // a heap of mixed bodies raining into a bowl of static walls
  pile: function () {
    var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 20 });
    w.add(new P.Body(P.Box(20, 1), 0, 22, { static: true }));          // floor
    w.add(new P.Body(P.Box(1, 12), -20, 12, { static: true }));        // left wall
    w.add(new P.Body(P.Box(1, 12), 20, 12, { static: true }));         // right wall
    var seed = 20240101;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    for (var k = 0; k < 14; k++) {
      var x = (rnd() - 0.5) * 30;
      var y = -k * 2.2 - 2;
      if (k % 2) w.add(new P.Body(new P.Circle(0.8 + rnd() * 0.4), x, y, { restitution: 0.3 }));
      else w.add(new P.Body(P.Box(0.8 + rnd() * 0.4, 0.8), x, y, { angle: rnd() * 3, restitution: 0.3 }));
    }
    return w;
  },
};

function summarize(w) {
  var dyn = 0, resting = 0, maxSpeed = 0;
  for (var i = 0; i < w.bodies.length; i++) {
    var b = w.bodies[i];
    if (b.invMass === 0) continue;
    dyn++;
    var sp = b.velocity.len();
    if (sp < 0.5) resting++;
    if (sp > maxSpeed) maxSpeed = sp;
  }
  return {
    bodies: w.bodies.length, dynamic: dyn, resting: resting,
    contacts: w.manifolds.length,
    maxSpeed: +maxSpeed.toFixed(4),
    kineticEnergy: +w.kineticEnergy().toFixed(4),
    momentum: { x: +w.linearMomentum().x.toFixed(4), y: +w.linearMomentum().y.toFixed(4) },
  };
}

// ───────────────────────────────────────────────────────────── verify ──
function verify() {
  var ok = 0, bad = 0;
  function check(cond, msg) { if (cond) { ok++; console.log('  ✓ ' + msg); } else { bad++; console.log('  ✗ ' + msg); } }

  // elastic: zero-momentum pair stays zero-momentum and rebounds
  var e = SCENES.elastic();
  var l = e.bodies[0], r = e.bodies[1];
  for (var i = 0; i < 400; i++) e.step(1 / 600);
  check(Math.abs(e.linearMomentum().x) < 1e-6, 'elastic: momentum conserved');
  check(l.velocity.x < 0 && r.velocity.x > 0, 'elastic: circles rebounded apart');

  // stack: settles and stays aligned
  var s = SCENES.stack();
  for (var j = 0; j < 1500; j++) s.step(1 / 240);
  var settled = s.bodies.slice(1).every(function (b) { return Math.abs(b.velocity.y) < 1; });
  var aligned = s.bodies.slice(1).every(function (b) { return Math.abs(b.position.x) < 1.5; });
  check(settled, 'stack: all boxes come to rest');
  check(aligned, 'stack: stack stays standing (aligned)');

  // determinism: two identical pile runs match bit-for-bit
  var p1 = SCENES.pile(), p2 = SCENES.pile();
  for (var k = 0; k < 500; k++) { p1.step(1 / 120); p2.step(1 / 120); }
  check(JSON.stringify(p1.snapshot()) === JSON.stringify(p2.snapshot()),
    'determinism: identical pile scenes match bit-for-bit');

  // no NaNs anywhere
  var finite = p1.snapshot().every(function (row) { return row.every(isFinite); });
  check(finite, 'stability: no NaN / Infinity in the final state');

  console.log('\nverify: ' + ok + ' passed, ' + bad + ' failed');
  process.exit(bad ? 1 : 0);
}

// ────────────────────────────────────────────────────────────── main ──
if (arg('--verify', false)) { verify(); return; }

var sceneName = arg('--scene', 'drop');
if (arg('--demo', false)) sceneName = 'pile';
var make = SCENES[sceneName];
if (!make) {
  console.error('unknown scene: ' + sceneName + ' (try: ' + Object.keys(SCENES).join(', ') + ')');
  process.exit(2);
}
var steps = parseInt(arg('--steps', '600'), 10);
var dt = parseFloat(arg('--dt', String(1 / 240)));
var trace = arg('--trace', false);

var world = make();
var firstDynamic = world.bodies.filter(function (b) { return b.invMass !== 0; })[0];

console.log('scene "' + sceneName + '": ' + world.bodies.length + ' bodies, ' +
  steps + ' steps @ dt=' + dt.toFixed(5) + ', gravity=(' +
  world.gravity.x + ',' + world.gravity.y + ')');
for (var t = 0; t < steps; t++) {
  world.step(dt);
  if (trace && firstDynamic && t % Math.max(1, Math.floor(steps / 20)) === 0)
    console.log('  t=' + String(t).padStart(4) + '  y=' + firstDynamic.position.y.toFixed(3) +
      '  vy=' + firstDynamic.velocity.y.toFixed(3));
}

if (arg('--json', false)) {
  console.log(JSON.stringify(world.snapshot()));
} else {
  var s = summarize(world);
  console.log('final:');
  console.log('  bodies        ' + s.bodies + ' (' + s.dynamic + ' dynamic, ' + s.resting + ' resting)');
  console.log('  live contacts ' + s.contacts);
  console.log('  max speed     ' + s.maxSpeed);
  console.log('  kinetic E     ' + s.kineticEnergy);
  console.log('  momentum      (' + s.momentum.x + ', ' + s.momentum.y + ')');
}
