'use strict';
/*
 * tests.js — unit suite for the 2D physics engine core.
 * Dependency-free; run with `node tests.js`.
 *
 * Covers: Vec2/Mat2 maths, shape mass/centroid/inertia, AABB broadphase,
 * narrowphase collision detection (circle/circle, circle/polygon,
 * polygon/polygon manifolds), and the dynamics — restitution, friction,
 * resting contacts, conservation laws, determinism and the integrator.
 */

var P = require('./physics-core.js');
var Vec2 = P.Vec2;

var passed = 0, failed = 0;
var fails = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; fails.push(msg); } }
function near(a, b, eps, msg) {
  eps = eps == null ? 1e-6 : eps;
  var d = Math.abs(a - b);
  ok(d <= eps, msg + '  (|' + a + ' - ' + b + '| = ' + d + ' > ' + eps + ')');
}
function nearV(v, x, y, eps, msg) {
  eps = eps == null ? 1e-6 : eps;
  ok(Math.abs(v.x - x) <= eps && Math.abs(v.y - y) <= eps,
    msg + '  (got (' + v.x + ',' + v.y + ') want (' + x + ',' + y + '))');
}

// ───────────────────────────────────────────────── 1. Vec2 / maths ──
(function () {
  var a = new Vec2(3, 4), b = new Vec2(1, 2);
  nearV(a.add(b), 4, 6, null, 'vec add');
  nearV(a.sub(b), 2, 2, null, 'vec sub');
  nearV(a.scale(2), 6, 8, null, 'vec scale');
  nearV(a.neg(), -3, -4, null, 'vec neg');
  near(a.dot(b), 11, null, 'vec dot');
  near(a.len(), 5, null, 'vec len');
  near(a.lenSq(), 25, null, 'vec lenSq');
  near(a.normalize().len(), 1, null, 'normalized has unit length');
  nearV(new Vec2(0, 0).normalize(), 0, 0, null, 'zero normalize stays zero');
  near(a.distance(b), Math.sqrt(4 + 4), null, 'vec distance');

  // cross products
  near(P.crossVV(new Vec2(1, 0), new Vec2(0, 1)), 1, null, 'cross(x,y) = 1');
  near(P.crossVV(new Vec2(0, 1), new Vec2(1, 0)), -1, null, 'cross(y,x) = -1');
  nearV(P.crossVS(new Vec2(1, 0), 1), 0, -1, null, 'cross(v,s)');
  nearV(P.crossSV(1, new Vec2(1, 0)), 0, 1, null, 'cross(s,v)');

  // Mat2 rotation by 90° takes (1,0) -> (0,1)
  var R = P.Mat2.rotation(Math.PI / 2);
  nearV(R.mulV(new Vec2(1, 0)), 0, 1, 1e-9, 'rotate 90° maps x-axis to y-axis');
  // transpose(R) is the inverse rotation: round-trips a vector
  nearV(R.transpose().mulV(R.mulV(new Vec2(3, -2))), 3, -2, 1e-9, 'Rᵀ·R = I on a vector');

  near(P.clamp(5, 0, 3), 3, null, 'clamp high');
  near(P.clamp(-1, 0, 3), 0, null, 'clamp low');
  near(P.clamp(2, 0, 3), 2, null, 'clamp mid');
})();

// ───────────────────────────────────── 2. shape mass & inertia ──
(function () {
  // Circle, density 1, r = 2:  m = π r² = 4π ;  I = ½ m r² = ½·4π·4 = 8π
  var c = new P.Body(new P.Circle(2), 0, 0, { density: 1 });
  near(c.m, 4 * Math.PI, 1e-9, 'circle mass = π r²');
  near(c.I, 8 * Math.PI, 1e-9, 'circle inertia = ½ m r²');
  near(c.invMass, 1 / (4 * Math.PI), 1e-9, 'circle invMass');

  // Box 4×2 (hw=2, hh=1), density 1: area = 16 -> m = 16 ... wait hw=2 => w=4, hh=1 => h=2, area = 8.
  var box = new P.Body(P.Box(2, 1), 0, 0, { density: 1 });
  near(box.m, 8, 1e-9, 'box mass = w·h·density');
  // centred rectangle: I = m (w² + h²)/12 = 8·(16+4)/12 = 8·20/12 = 13.333…
  near(box.I, 8 * (16 + 4) / 12, 1e-9, 'box inertia = m(w²+h²)/12');

  // A square's centroid is its centre regardless of how we list it; build an
  // off-origin triangle and confirm computeMass recenters it (position is COM).
  var tri = new P.Body(new P.Polygon([
    new Vec2(0, 0), new Vec2(3, 0), new Vec2(0, 3),
  ]), 10, 10, { density: 1 });
  near(tri.m, 4.5, 1e-9, 'triangle area = 4.5');
  // after recenter, the local vertices average to ~0 (centroid at origin)
  var sx = 0, sy = 0, vs = tri.shape.vertices;
  for (var i = 0; i < vs.length; i++) { sx += vs[i].x; sy += vs[i].y; }
  near(sx / 3, 0, 1e-9, 'triangle vertices recentered (x)');
  near(sy / 3, 0, 1e-9, 'triangle vertices recentered (y)');

  // Static body has zero inverse mass/inertia.
  var s = new P.Body(new P.Circle(1), 0, 0, { static: true });
  ok(s.invMass === 0 && s.invInertia === 0, 'static body: zero inverse mass & inertia');
})();

// ──────────────────────────────────────────── 3. AABB broadphase ──
(function () {
  var a = new P.Body(new P.Circle(1), 0, 0, {});
  var b = new P.Body(new P.Circle(1), 1.5, 0, {});
  var c = new P.Body(new P.Circle(1), 10, 0, {});
  ok(P.aabbOverlap(P.aabb(a), P.aabb(b)), 'overlapping circles: AABBs overlap');
  ok(!P.aabbOverlap(P.aabb(a), P.aabb(c)), 'far circles: AABBs do not overlap');

  // Box AABB accounts for rotation (a 45°-rotated unit box is wider than 2).
  var box = new P.Body(P.Box(1, 1), 0, 0, { angle: Math.PI / 4 });
  var bb = P.aabb(box);
  near(bb.maxX - bb.minX, 2 * Math.sqrt(2), 1e-9, 'rotated box AABB widens to the diagonal');
})();

// ─────────────────────────────── 4. narrowphase: detection ──
(function () {
  // circle/circle: centres 1.5 apart, radii 1 each -> penetration 0.5, normal +x
  var a = new P.Body(new P.Circle(1), 0, 0, {});
  var b = new P.Body(new P.Circle(1), 1.5, 0, {});
  var m = new P.Manifold(a, b); m.solve();
  ok(m.contactCount === 1, 'circle/circle: one contact');
  near(m.penetration, 0.5, 1e-9, 'circle/circle: penetration = r1+r2-dist');
  nearV(m.normal, 1, 0, 1e-9, 'circle/circle: normal points A→B');

  // non-overlapping circles: no contact
  var far = new P.Body(new P.Circle(1), 3, 0, {});
  var m0 = new P.Manifold(a, far); m0.solve();
  ok(m0.contactCount === 0, 'circle/circle: separated -> no contact');

  // circle resting just into the top face of a wide box
  var floor = new P.Body(P.Box(10, 1), 0, 0, { static: true });   // top face at y=-1
  var ball = new P.Body(new P.Circle(1), 0, -1.5, {});            // centre 1.5 above
  var mp = new P.Manifold(ball, floor); mp.solve();
  ok(mp.contactCount >= 1, 'circle/box: contact exists when overlapping');
  near(Math.abs(mp.normal.y), 1, 1e-6, 'circle/box: normal is vertical');
  near(mp.penetration, 0.5, 1e-6, 'circle/box: penetration = 0.5');

  // box/box overlap: two unit boxes offset by 1.5 in x -> penetration 0.5
  var bA = new P.Body(P.Box(1, 1), 0, 0, {});
  var bB = new P.Body(P.Box(1, 1), 1.5, 0, {});
  var mb = new P.Manifold(bA, bB); mb.solve();
  ok(mb.contactCount >= 1, 'box/box: contact(s) exist');
  near(Math.abs(mb.normal.x), 1, 1e-6, 'box/box: normal is horizontal');
  near(mb.penetration, 0.5, 1e-6, 'box/box: penetration = 0.5');

  // box/box clearly apart: no contact
  var bFar = new P.Body(P.Box(1, 1), 5, 0, {});
  var mbf = new P.Manifold(bA, bFar); mbf.solve();
  ok(mbf.contactCount === 0, 'box/box: separated -> no contact');

  // getSupport returns the farthest vertex in a direction
  var sq = new P.Polygon([new Vec2(-1, -1), new Vec2(1, -1), new Vec2(1, 1), new Vec2(-1, 1)]);
  nearV(P.getSupport(sq, new Vec2(1, 1)), 1, 1, 1e-9, 'support along (1,1) is the +,+ corner');
})();

// ─────────────────────────────── 5. dynamics: integrator ──
(function () {
  // free fall: no contacts, gravity 10 down. After t seconds (small dt), the
  // velocity ≈ g·t and the drop ≈ ½ g t² (semi-implicit Euler slightly over).
  var w = new P.World({ gravity: { x: 0, y: 10 } });
  var b = w.add(new P.Body(new P.Circle(1), 0, 0, {}));
  var dt = 1 / 1000;
  for (var i = 0; i < 1000; i++) w.step(dt);   // 1 second
  near(b.velocity.y, 10, 0.02, 'free fall: v ≈ g·t after 1s');
  ok(b.position.y > 4.9 && b.position.y < 5.1, 'free fall: drop ≈ ½ g t² ≈ 5');
  near(b.velocity.x, 0, 1e-9, 'free fall: no horizontal drift');

  // static body never moves under gravity.
  var w2 = new P.World({ gravity: { x: 0, y: 10 } });
  var s = w2.add(new P.Body(new P.Circle(1), 7, 7, { static: true }));
  for (var j = 0; j < 100; j++) w2.step(dt);
  nearV(s.position, 7, 7, 1e-12, 'static body is immovable under gravity');
})();

// ───────────────────── 6. dynamics: elastic collision & momentum ──
(function () {
  // Two equal circles, head-on, restitution 1, NO gravity, NO friction.
  // Perfectly elastic equal-mass 1-D collision swaps velocities.
  var w = new P.World({ gravity: { x: 0, y: 0 }, iterations: 20 });
  var left = w.add(new P.Body(new P.Circle(1), -1.4, 0,
    { restitution: 1, staticFriction: 0, dynamicFriction: 0 }));
  var right = w.add(new P.Body(new P.Circle(1), 1.4, 0,
    { restitution: 1, staticFriction: 0, dynamicFriction: 0 }));
  left.velocity = new Vec2(5, 0);
  right.velocity = new Vec2(-5, 0);
  var p0 = w.linearMomentum();
  var e0 = w.kineticEnergy();
  for (var i = 0; i < 200; i++) w.step(1 / 600);
  var p1 = w.linearMomentum();
  // momentum conserved (it was zero and stays zero)
  near(p1.x, p0.x, 1e-6, 'elastic: horizontal momentum conserved');
  near(p1.y, p0.y, 1e-6, 'elastic: vertical momentum conserved');
  // they bounced apart: left now moves left, right moves right
  ok(left.velocity.x < -1 && right.velocity.x > 1, 'elastic: equal masses rebound apart');
  // energy not gained (restitution 1 is the ceiling; correction never adds energy)
  ok(w.kineticEnergy() <= e0 + 1e-3, 'elastic: kinetic energy not created');
})();

// ───────────────────── 7. dynamics: restitution (bounce height) ──
(function () {
  // Drop a ball onto a floor and report (a) the highest point it reaches AFTER
  // first touching the floor — apexAfter, smaller y = higher since +y is down —
  // and (b) where it finally rests.
  function drop(restitution) {
    var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 20 });
    w.add(new P.Body(P.Box(20, 1), 0, 10, { static: true, restitution: restitution }));
    var ball = w.add(new P.Body(new P.Circle(1), 0, -10, { restitution: restitution }));
    var contacted = false, apexAfter = Infinity;
    for (var i = 0; i < 2000; i++) {
      w.step(1 / 240);
      if (w.manifolds.length) contacted = true;
      if (contacted) apexAfter = Math.min(apexAfter, ball.position.y);
    }
    return { apexAfter: apexAfter, restY: ball.position.y };
  }
  var bouncy = drop(0.9);
  var dead = drop(0);
  // A bouncy ball springs well back up (small/negative y); a dead one never
  // rises above where it settles (~8).
  ok(bouncy.apexAfter < dead.apexAfter - 2,
    'restitution: a bouncy ball rebounds much higher than a dead one');
  // a dead ball ends resting ON the floor (top face y=9, radius 1 -> centre ≈ 8)
  ok(dead.restY > 7.5 && dead.restY < 8.6, 'restitution 0: dead ball settles on the floor surface');
})();

// ───────────────────── 8. dynamics: resting contact settles ──
(function () {
  // A ball dropped onto a floor should come to rest: small velocity, and it
  // should sit on the surface (not sink through, not float above).
  var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 15 });
  w.add(new P.Body(P.Box(20, 1), 0, 10, { static: true }));          // top face y=9
  var ball = w.add(new P.Body(new P.Circle(1), 0, -5, { restitution: 0.1 }));
  for (var i = 0; i < 1500; i++) w.step(1 / 240);
  ok(Math.abs(ball.velocity.y) < 0.5, 'resting: vertical velocity is ~0 after settling');
  // centre should be ≈ 8 (floor top 9 minus radius 1), within slop tolerance
  ok(ball.position.y > 7.7 && ball.position.y < 8.3, 'resting: ball sits on the surface');
})();

// ───────────────────── 9. dynamics: friction stops sliding ──
(function () {
  // A box sliding on a high-friction floor under gravity should decelerate.
  var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 20 });
  w.add(new P.Body(P.Box(40, 1), 0, 10, { static: true, staticFriction: 0.9, dynamicFriction: 0.8 }));
  var box = w.add(new P.Body(P.Box(1, 1), 0, 8, { staticFriction: 0.9, dynamicFriction: 0.8 }));
  box.velocity = new Vec2(20, 0);
  var vx0 = box.velocity.x;
  for (var i = 0; i < 600; i++) w.step(1 / 240);
  ok(box.velocity.x < vx0 - 2, 'friction: a sliding box decelerates horizontally');
  ok(box.velocity.x >= -0.5, 'friction: it does not reverse direction');

  // Control: on a frictionless floor the same box keeps (almost) all its speed.
  var w2 = new P.World({ gravity: { x: 0, y: 40 }, iterations: 20 });
  w2.add(new P.Body(P.Box(40, 1), 0, 10, { static: true, staticFriction: 0, dynamicFriction: 0 }));
  var slick = w2.add(new P.Body(P.Box(1, 1), 0, 8, { staticFriction: 0, dynamicFriction: 0 }));
  slick.velocity = new Vec2(20, 0);
  for (var j = 0; j < 600; j++) w2.step(1 / 240);
  ok(slick.velocity.x > 19, 'friction control: a frictionless box keeps its speed');
})();

// ───────────────────── 10. dynamics: a box stack stays standing ──
(function () {
  var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 20 });
  w.add(new P.Body(P.Box(20, 1), 0, 20, { static: true }));   // floor, top face y=19
  var a = w.add(new P.Body(P.Box(1, 1), 0, 17.9, {}));
  var b = w.add(new P.Body(P.Box(1, 1), 0, 15.8, {}));
  var c = w.add(new P.Body(P.Box(1, 1), 0, 13.7, {}));
  for (var i = 0; i < 1500; i++) w.step(1 / 240);
  // all three settle with small velocity and stay roughly stacked (x near 0)
  ok(Math.abs(a.velocity.y) < 1 && Math.abs(b.velocity.y) < 1 && Math.abs(c.velocity.y) < 1,
    'stack: all boxes settle (low vertical velocity)');
  ok(Math.abs(a.position.x) < 1 && Math.abs(b.position.x) < 1 && Math.abs(c.position.x) < 1,
    'stack: boxes stay vertically aligned (did not topple)');
  // order preserved: a lowest, then b, then c (y increases downward here)
  ok(a.position.y > b.position.y && b.position.y > c.position.y, 'stack: vertical order preserved');
  // bottom box rests on the floor surface (top 19, half-height 1 -> centre ≈ 18)
  ok(a.position.y > 17.5 && a.position.y < 18.5, 'stack: bottom box rests on the floor');
})();

// ───────────────────── 11. determinism (bit-identical replay) ──
(function () {
  function build() {
    var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 12 });
    w.add(new P.Body(P.Box(20, 1), 0, 20, { static: true }));
    // deterministic pseudo-random scatter (no Math.random)
    var seed = 12345;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    for (var k = 0; k < 8; k++) {
      var x = (rnd() - 0.5) * 6;
      var y = -k * 3 - 2;
      if (k % 2) w.add(new P.Body(new P.Circle(0.8), x, y, { restitution: 0.4 }));
      else w.add(new P.Body(P.Box(0.8, 0.8), x, y, { angle: rnd(), restitution: 0.4 }));
    }
    return w;
  }
  var w1 = build(), w2 = build();
  for (var i = 0; i < 400; i++) { w1.step(1 / 120); w2.step(1 / 120); }
  ok(JSON.stringify(w1.snapshot()) === JSON.stringify(w2.snapshot()),
    'determinism: identical setups produce bit-identical state after 400 steps');
  // and a non-trivial amount actually happened (bodies moved)
  var moved = JSON.stringify(w1.snapshot()) !== JSON.stringify(build().snapshot());
  ok(moved, 'determinism: the simulation actually advanced (state changed from t=0)');
})();

// ───────────────────── 12. world helpers & no-penetration-explosion ──
(function () {
  // Heavy overlap at t=0 must relax, not blow up to NaN / Infinity.
  var w = new P.World({ gravity: { x: 0, y: 0 }, iterations: 20 });
  var a = w.add(new P.Body(new P.Circle(1), 0, 0, { restitution: 0.2 }));
  var b = w.add(new P.Body(new P.Circle(1), 0.1, 0, { restitution: 0.2 }));
  for (var i = 0; i < 300; i++) w.step(1 / 120);
  ok(isFinite(a.position.x) && isFinite(b.position.x), 'overlap relax: positions stay finite');
  ok(a.position.distance(b.position) > 1.4, 'overlap relax: deep overlap pushes bodies apart');

  // clear() empties the world.
  w.clear();
  ok(w.bodies.length === 0 && w.manifolds.length === 0, 'world.clear empties bodies & manifolds');
})();

// ───────────────────────────────────────────────────────── report ──
console.log('physics-engine unit tests: ' + passed + ' passed, ' + failed + ' failed');
if (failed) {
  console.log('\nFAILURES:');
  for (var i = 0; i < fails.length; i++) console.log('  ✗ ' + fails[i]);
  process.exit(1);
}
