'use strict';
/*
 * physics-core.js — a small 2D rigid-body physics engine, from scratch.
 *
 * NO dependencies, NO DOM, NO canvas. Pure maths. Runs identically under Node
 * (CommonJS) and in the browser (window.Physics). This is the "engine": the
 * browser playground and the CLI are thin front-ends over it.
 *
 * What it does, honestly:
 *   - Vec2 / Mat2 linear-algebra primitives.
 *   - Rigid bodies with two convex shapes: Circle and (convex) Polygon, plus a
 *     Box helper. Mass, centre of mass and the moment of inertia are derived
 *     from the shape's geometry and a density (a solid disk is ½mr²; a polygon
 *     uses the standard area/centroid/second-moment integral over its edges).
 *   - Collision DETECTION via the Separating Axis Theorem, producing a contact
 *     MANIFOLD (normal + penetration + up to two contact points) for every
 *     shape pairing: circle/circle, circle/polygon, polygon/polygon (with
 *     reference/incident-face clipping).
 *   - Collision RESOLUTION: sequential impulses with restitution and Coulomb
 *     friction (static + dynamic), angular effects at the contact points, a
 *     resting-contact restitution cut-off (so a ball at rest stops jittering),
 *     and Baumgarte positional correction with slop.
 *   - A World that integrates with semi-implicit (symplectic) Euler under
 *     gravity and steps deterministically.
 *
 * The algorithms follow the well-known impulse-engine formulation (Catto /
 * Gaul), reimplemented here line by line in plain JS. Determinism is a design
 * goal and is asserted in the test suite: same inputs + same steps => bit-identical state.
 */

// ───────────────────────────────────────────────────────────── maths ──

var EPSILON = 1e-7;

function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
function biasGreaterThan(a, b) {
  // a >= b, with a relative+absolute bias that favours the current reference
  // face when two penetrations are near-equal (avoids flip-flop jitter).
  var k_biasRelative = 0.95, k_biasAbsolute = 0.01;
  return a >= b * k_biasRelative + a * k_biasAbsolute;
}

function Vec2(x, y) { this.x = x || 0; this.y = y || 0; }
Vec2.prototype.set = function (x, y) { this.x = x; this.y = y; return this; };
Vec2.prototype.clone = function () { return new Vec2(this.x, this.y); };
Vec2.prototype.add = function (v) { return new Vec2(this.x + v.x, this.y + v.y); };
Vec2.prototype.sub = function (v) { return new Vec2(this.x - v.x, this.y - v.y); };
Vec2.prototype.scale = function (s) { return new Vec2(this.x * s, this.y * s); };
Vec2.prototype.neg = function () { return new Vec2(-this.x, -this.y); };
Vec2.prototype.dot = function (v) { return this.x * v.x + this.y * v.y; };
Vec2.prototype.lenSq = function () { return this.x * this.x + this.y * this.y; };
Vec2.prototype.len = function () { return Math.sqrt(this.x * this.x + this.y * this.y); };
Vec2.prototype.normalize = function () {
  var l = this.len();
  if (l > EPSILON) { var inv = 1 / l; return new Vec2(this.x * inv, this.y * inv); }
  return new Vec2(0, 0);
};
Vec2.prototype.distance = function (v) { return this.sub(v).len(); };

// Three flavours of the 2D cross product.
function crossVV(a, b) { return a.x * b.y - a.y * b.x; }        // scalar
function crossVS(v, s) { return new Vec2(s * v.y, -s * v.x); }  // vector
function crossSV(s, v) { return new Vec2(-s * v.y, s * v.x); }  // vector

// 2x2 matrix, used as a body's orientation (rotation) matrix.
function Mat2(a, b, c, d) { this.m00 = a; this.m01 = b; this.m10 = c; this.m11 = d; }
Mat2.rotation = function (rad) {
  var c = Math.cos(rad), s = Math.sin(rad);
  return new Mat2(c, -s, s, c);
};
Mat2.prototype.mulV = function (v) {
  return new Vec2(this.m00 * v.x + this.m01 * v.y, this.m10 * v.x + this.m11 * v.y);
};
Mat2.prototype.transpose = function () {
  return new Mat2(this.m00, this.m10, this.m01, this.m11);
};

// ──────────────────────────────────────────────────────────── shapes ──

var CIRCLE = 'circle', POLYGON = 'polygon';

function Circle(radius) {
  this.type = CIRCLE;
  this.radius = radius;
}

// `vertices` is an array of Vec2 given in COUNTER-CLOCKWISE order describing a
// convex polygon. The constructor recenters them on the centroid during
// ComputeMass and precomputes outward edge normals.
function Polygon(vertices) {
  this.type = POLYGON;
  this.vertices = vertices.map(function (v) { return v.clone(); });
  this.normals = [];
  this._computeNormals();
}
Polygon.prototype._computeNormals = function () {
  this.normals = [];
  var n = this.vertices.length;
  for (var i = 0; i < n; i++) {
    var face = this.vertices[(i + 1) % n].sub(this.vertices[i]);
    // outward normal for CCW winding is (y, -x), normalized
    this.normals.push(new Vec2(face.y, -face.x).normalize());
  }
};

// A convenience: an axis-aligned box of half-width hw, half-height hh, centred
// on the body origin (so its centroid is exactly at the origin — the inertia
// integral is then exact, no recenter needed).
function Box(hw, hh) {
  return new Polygon([
    new Vec2(-hw, -hh),
    new Vec2(hw, -hh),
    new Vec2(hw, hh),
    new Vec2(-hw, hh),
  ]);
}

// ────────────────────────────────────────────────────────────── body ──

function Body(shape, x, y, opts) {
  opts = opts || {};
  this.shape = shape;
  this.position = new Vec2(x || 0, y || 0);
  this.velocity = new Vec2(0, 0);
  this.angularVelocity = 0;
  this.torque = 0;
  this.force = new Vec2(0, 0);
  this.orient = opts.angle || 0;
  this.u = Mat2.rotation(this.orient);

  this.restitution = opts.restitution == null ? 0.2 : opts.restitution;
  this.staticFriction = opts.staticFriction == null ? 0.5 : opts.staticFriction;
  this.dynamicFriction = opts.dynamicFriction == null ? 0.3 : opts.dynamicFriction;

  var density = opts.density == null ? 1 : opts.density;
  computeMass(this, density);

  if (opts.static) this.setStatic();
}
Body.prototype.setStatic = function () {
  this.m = 0; this.invMass = 0; this.I = 0; this.invInertia = 0;
  return this;
};
Body.prototype.setOrient = function (rad) {
  this.orient = rad;
  this.u = Mat2.rotation(rad);
  return this;
};
Body.prototype.applyForce = function (f) { this.force = this.force.add(f); };
Body.prototype.applyImpulse = function (impulse, contactVec) {
  this.velocity = this.velocity.add(impulse.scale(this.invMass));
  this.angularVelocity += this.invInertia * crossVV(contactVec, impulse);
};

// Derive mass + moment of inertia from the shape and a uniform density.
function computeMass(body, density) {
  var shape = body.shape;
  if (shape.type === CIRCLE) {
    var r = shape.radius;
    body.m = Math.PI * r * r * density;
    // solid disk about its centre: I = ½ m r²
    body.I = 0.5 * body.m * r * r;
  } else {
    // polygon: integrate area, centroid and second moment over the edges.
    var c = new Vec2(0, 0);
    var area = 0, I = 0;
    var k_inv3 = 1 / 3;
    var verts = shape.vertices;
    var n = verts.length;
    for (var i = 0; i < n; i++) {
      var p1 = verts[i];
      var p2 = verts[(i + 1) % n];
      var D = crossVV(p1, p2);
      var triArea = 0.5 * D;
      area += triArea;
      c = c.add(p1.add(p2).scale(triArea * k_inv3));
      var intx2 = p1.x * p1.x + p2.x * p1.x + p2.x * p2.x;
      var inty2 = p1.y * p1.y + p2.y * p1.y + p2.y * p2.y;
      I += (0.25 * k_inv3 * D) * (intx2 + inty2);
    }
    c = c.scale(1 / area);
    // Recenter vertices on the centroid so body.position is the centre of mass.
    for (var j = 0; j < n; j++) verts[j] = verts[j].sub(c);
    shape._computeNormals();
    body.m = density * area;
    // The integral I is about the ORIGINAL local origin; shift it to the
    // centroid with the parallel-axis theorem.
    body.I = density * I - body.m * c.lenSq();
  }
  body.invMass = body.m ? 1 / body.m : 0;
  body.invInertia = body.I ? 1 / body.I : 0;
}

// ────────────────────────────────────────────────── collision: AABB ──

// Axis-aligned bounding box in world space (for a cheap broadphase reject).
function aabb(body) {
  var p = body.position;
  if (body.shape.type === CIRCLE) {
    var r = body.shape.radius;
    return { minX: p.x - r, minY: p.y - r, maxX: p.x + r, maxY: p.y + r };
  }
  var verts = body.shape.vertices;
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (var i = 0; i < verts.length; i++) {
    var w = body.u.mulV(verts[i]).add(p);
    if (w.x < minX) minX = w.x; if (w.x > maxX) maxX = w.x;
    if (w.y < minY) minY = w.y; if (w.y > maxY) maxY = w.y;
  }
  return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
}
function aabbOverlap(a, b) {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

// ──────────────────────────────────────────────────────── manifold ──

function Manifold(a, b) {
  this.a = a;
  this.b = b;
  this.penetration = 0;
  this.normal = new Vec2(0, 0);
  this.contacts = [];     // world-space contact points
  this.contactCount = 0;
  this.e = 0;             // mixed restitution
  this.df = 0;            // mixed dynamic friction
  this.sf = 0;            // mixed static friction
}

Manifold.prototype.solve = function () {
  var fn = DISPATCH[this.a.shape.type][this.b.shape.type];
  fn(this, this.a, this.b);
};

Manifold.prototype.initialize = function (gravity, dt) {
  this.e = Math.min(this.a.restitution, this.b.restitution);
  this.sf = Math.sqrt(this.a.staticFriction * this.b.staticFriction);
  this.df = Math.sqrt(this.a.dynamicFriction * this.b.dynamicFriction);
  for (var i = 0; i < this.contactCount; i++) {
    var ra = this.contacts[i].sub(this.a.position);
    var rb = this.contacts[i].sub(this.b.position);
    var rv = this.b.velocity.add(crossSV(this.b.angularVelocity, rb))
      .sub(this.a.velocity).sub(crossSV(this.a.angularVelocity, ra));
    // Resting contact: if the only relative motion is what one step of gravity
    // would add, treat it as resting and kill restitution (no jitter).
    if (rv.lenSq() < gravity.scale(dt).lenSq() + EPSILON) this.e = 0;
  }
};

Manifold.prototype.applyImpulse = function () {
  var A = this.a, B = this.b;
  // Infinite-mass pair: nothing to do (shouldn't happen — filtered earlier).
  if (A.invMass + B.invMass < EPSILON) {
    A.velocity.set(0, 0); B.velocity.set(0, 0);
    return;
  }
  for (var i = 0; i < this.contactCount; i++) {
    var ra = this.contacts[i].sub(A.position);
    var rb = this.contacts[i].sub(B.position);

    var rv = B.velocity.add(crossSV(B.angularVelocity, rb))
      .sub(A.velocity).sub(crossSV(A.angularVelocity, ra));

    var contactVel = rv.dot(this.normal);
    if (contactVel > 0) continue; // separating already

    var raCrossN = crossVV(ra, this.normal);
    var rbCrossN = crossVV(rb, this.normal);
    var invMassSum = A.invMass + B.invMass
      + raCrossN * raCrossN * A.invInertia
      + rbCrossN * rbCrossN * B.invInertia;

    // normal impulse
    var j = -(1 + this.e) * contactVel / invMassSum;
    j /= this.contactCount;
    var impulse = this.normal.scale(j);
    A.applyImpulse(impulse.neg(), ra);
    B.applyImpulse(impulse, rb);

    // friction impulse
    rv = B.velocity.add(crossSV(B.angularVelocity, rb))
      .sub(A.velocity).sub(crossSV(A.angularVelocity, ra));
    var t = rv.sub(this.normal.scale(rv.dot(this.normal))).normalize();
    var jt = -rv.dot(t) / invMassSum;
    jt /= this.contactCount;
    if (Math.abs(jt) < EPSILON) continue;

    // Coulomb's law: clamp friction to the normal impulse.
    var frictionImpulse;
    if (Math.abs(jt) < j * this.sf) frictionImpulse = t.scale(jt);
    else frictionImpulse = t.scale(-j * this.df);

    A.applyImpulse(frictionImpulse.neg(), ra);
    B.applyImpulse(frictionImpulse, rb);
  }
};

Manifold.prototype.positionalCorrection = function () {
  var A = this.a, B = this.b;
  var k_slop = 0.05, percent = 0.4;
  var corr = Math.max(this.penetration - k_slop, 0) / (A.invMass + B.invMass) * percent;
  var correction = this.normal.scale(corr);
  A.position = A.position.sub(correction.scale(A.invMass));
  B.position = B.position.add(correction.scale(B.invMass));
};

// ──────────────────────────────────── collision: narrowphase funcs ──

function circleToCircle(m, a, b) {
  var A = a.shape, B = b.shape;
  var normal = b.position.sub(a.position);
  var distSq = normal.lenSq();
  var radius = A.radius + B.radius;
  if (distSq >= radius * radius) { m.contactCount = 0; return; }
  var dist = Math.sqrt(distSq);
  m.contactCount = 1;
  if (dist === 0) {
    m.penetration = A.radius;
    m.normal = new Vec2(1, 0);
    m.contacts = [a.position.clone()];
  } else {
    m.penetration = radius - dist;
    m.normal = normal.scale(1 / dist);
    m.contacts = [m.normal.scale(A.radius).add(a.position)];
  }
}

function circleToPolygon(m, a, b) {
  var A = a.shape, B = b.shape;
  m.contactCount = 0;
  // Transform circle centre into the polygon's model space.
  var center = b.u.transpose().mulV(a.position.sub(b.position));

  // Find the edge with the deepest penetration of the circle centre.
  var separation = -Infinity, faceNormal = 0;
  for (var i = 0; i < B.vertices.length; i++) {
    var s = B.normals[i].dot(center.sub(B.vertices[i]));
    if (s > A.radius) return;
    if (s > separation) { separation = s; faceNormal = i; }
  }

  var n = B.vertices.length;
  var v1 = B.vertices[faceNormal];
  var v2 = B.vertices[(faceNormal + 1) % n];

  // Centre is inside the polygon.
  if (separation < EPSILON) {
    m.contactCount = 1;
    m.normal = b.u.mulV(B.normals[faceNormal]).neg();
    m.contacts = [m.normal.scale(A.radius).add(a.position)];
    m.penetration = A.radius;
    return;
  }

  var dot1 = center.sub(v1).dot(v2.sub(v1));
  var dot2 = center.sub(v2).dot(v1.sub(v2));
  m.penetration = A.radius - separation;

  if (dot1 <= 0) {               // closest to v1
    if (center.distance(v1) > A.radius) return;
    m.contactCount = 1;
    var nrm = b.u.mulV(v1.sub(center)).normalize();
    m.normal = nrm;
    m.contacts = [b.u.mulV(v1).add(b.position)];
  } else if (dot2 <= 0) {        // closest to v2
    if (center.distance(v2) > A.radius) return;
    m.contactCount = 1;
    var nrm2 = b.u.mulV(v2.sub(center)).normalize();
    m.normal = nrm2;
    m.contacts = [b.u.mulV(v2).add(b.position)];
  } else {                       // closest to the face
    var nrm3 = B.normals[faceNormal];
    if (center.sub(v1).dot(nrm3) > A.radius) return;
    m.normal = b.u.mulV(nrm3).neg();
    m.contactCount = 1;
    m.contacts = [m.normal.scale(A.radius).add(a.position)];
  }
}

function polygonToCircle(m, a, b) {
  circleToPolygon(m, b, a);
  if (m.contactCount) m.normal = m.normal.neg();
}

// Greatest penetration of poly B into poly A; returns {separation, faceIndex}.
function findAxisLeastPenetration(A, a, B, b) {
  var bestDist = -Infinity, bestIndex = 0;
  for (var i = 0; i < A.vertices.length; i++) {
    // world-space normal of face i on A
    var nw = a.u.mulV(A.normals[i]);
    // into B's model space
    var buT = b.u.transpose();
    var n = buT.mulV(nw);
    // support point of B along -n
    var s = getSupport(B, n.neg());
    // vertex i of A into B's model space
    var v = a.u.mulV(A.vertices[i]).add(a.position);
    v = buT.mulV(v.sub(b.position));
    var d = n.dot(s.sub(v));
    if (d > bestDist) { bestDist = d; bestIndex = i; }
  }
  return { separation: bestDist, faceIndex: bestIndex };
}

// Farthest vertex of a polygon along direction dir (model space).
function getSupport(poly, dir) {
  var best = -Infinity, bestV = null;
  for (var i = 0; i < poly.vertices.length; i++) {
    var v = poly.vertices[i];
    var proj = v.dot(dir);
    if (proj > best) { best = proj; bestV = v; }
  }
  return bestV;
}

function findIncidentFace(refPoly, ref, incPoly, inc, refIndex) {
  var referenceNormal = refPoly.normals[refIndex];
  // to world, then into incident model space
  referenceNormal = ref.u.mulV(referenceNormal);
  referenceNormal = inc.u.transpose().mulV(referenceNormal);

  var incidentFace = 0, minDot = Infinity;
  for (var i = 0; i < incPoly.vertices.length; i++) {
    var dot = referenceNormal.dot(incPoly.normals[i]);
    if (dot < minDot) { minDot = dot; incidentFace = i; }
  }
  var n = incPoly.vertices.length;
  return [
    inc.u.mulV(incPoly.vertices[incidentFace]).add(inc.position),
    inc.u.mulV(incPoly.vertices[(incidentFace + 1) % n]).add(inc.position),
  ];
}

// Clip the segment [face0,face1] to the half-space n·x <= c; returns kept pts.
function clip(n, c, face) {
  var out = [face[0].clone(), face[1].clone()];
  var sp = 0;
  var d1 = n.dot(face[0]) - c;
  var d2 = n.dot(face[1]) - c;
  if (d1 <= 0) out[sp++] = face[0].clone();
  if (d2 <= 0) out[sp++] = face[1].clone();
  if (d1 * d2 < 0) {
    var alpha = d1 / (d1 - d2);
    out[sp++] = face[0].add(face[1].sub(face[0]).scale(alpha));
  }
  return { count: sp, points: [out[0], out[1]] };
}

function polygonToPolygon(m, a, b) {
  var A = a.shape, B = b.shape;
  m.contactCount = 0;

  var penA = findAxisLeastPenetration(A, a, B, b);
  if (penA.separation >= 0) return;
  var penB = findAxisLeastPenetration(B, b, A, a);
  if (penB.separation >= 0) return;

  var refIndex, flip, RefBody, RefPoly, IncBody, IncPoly;
  if (biasGreaterThan(penA.separation, penB.separation)) {
    RefBody = a; RefPoly = A; IncBody = b; IncPoly = B;
    refIndex = penA.faceIndex; flip = false;
  } else {
    RefBody = b; RefPoly = B; IncBody = a; IncPoly = A;
    refIndex = penB.faceIndex; flip = true;
  }

  var incidentFace = findIncidentFace(RefPoly, RefBody, IncPoly, IncBody, refIndex);

  var n = RefPoly.vertices.length;
  var v1 = RefBody.u.mulV(RefPoly.vertices[refIndex]).add(RefBody.position);
  var v2 = RefBody.u.mulV(RefPoly.vertices[(refIndex + 1) % n]).add(RefBody.position);

  var sidePlaneNormal = v2.sub(v1).normalize();
  var refFaceNormal = new Vec2(sidePlaneNormal.y, -sidePlaneNormal.x);

  var refC = refFaceNormal.dot(v1);
  var negSide = -sidePlaneNormal.dot(v1);
  var posSide = sidePlaneNormal.dot(v2);

  var c1 = clip(sidePlaneNormal.neg(), negSide, incidentFace);
  if (c1.count < 2) return;
  incidentFace = c1.points;

  var c2 = clip(sidePlaneNormal, posSide, incidentFace);
  if (c2.count < 2) return;
  incidentFace = c2.points;

  m.normal = flip ? refFaceNormal.neg() : refFaceNormal;

  var cp = 0;
  var contacts = [];
  var totalPen = 0;
  var sep0 = refFaceNormal.dot(incidentFace[0]) - refC;
  if (sep0 <= 0) { contacts[cp++] = incidentFace[0]; totalPen += -sep0; }
  var sep1 = refFaceNormal.dot(incidentFace[1]) - refC;
  if (sep1 <= 0) { contacts[cp++] = incidentFace[1]; totalPen += -sep1; }

  m.contactCount = cp;
  m.contacts = contacts;
  m.penetration = cp ? totalPen / cp : 0;
}

var DISPATCH = {};
DISPATCH[CIRCLE] = {}; DISPATCH[POLYGON] = {};
DISPATCH[CIRCLE][CIRCLE] = circleToCircle;
DISPATCH[CIRCLE][POLYGON] = circleToPolygon;
DISPATCH[POLYGON][CIRCLE] = polygonToCircle;
DISPATCH[POLYGON][POLYGON] = polygonToPolygon;

// ───────────────────────────────────────────────────────────── world ──

function World(opts) {
  opts = opts || {};
  this.gravity = opts.gravity ? new Vec2(opts.gravity.x, opts.gravity.y) : new Vec2(0, 50);
  this.iterations = opts.iterations == null ? 10 : opts.iterations;
  this.bodies = [];
  this.manifolds = [];   // contacts generated on the last step (for rendering)
}
World.prototype.add = function (body) { this.bodies.push(body); return body; };
World.prototype.clear = function () { this.bodies.length = 0; this.manifolds.length = 0; };

World.prototype._integrateForces = function (b, dt) {
  if (b.invMass === 0) return;
  var dtHalf = dt * 0.5;
  b.velocity = b.velocity.add(
    b.force.scale(b.invMass).add(this.gravity).scale(dtHalf));
  b.angularVelocity += b.torque * b.invInertia * dtHalf;
};
World.prototype._integrateVelocities = function (b, dt) {
  if (b.invMass === 0) return;
  b.position = b.position.add(b.velocity.scale(dt));
  b.setOrient(b.orient + b.angularVelocity * dt);
  this._integrateForces(b, dt);
};

World.prototype.step = function (dt) {
  var n = this.bodies.length, i, j;

  // Broad + narrow phase: build contact manifolds.
  this.manifolds = [];
  var boxes = new Array(n);
  for (i = 0; i < n; i++) boxes[i] = aabb(this.bodies[i]);
  for (i = 0; i < n; i++) {
    for (j = i + 1; j < n; j++) {
      var A = this.bodies[i], B = this.bodies[j];
      if (A.invMass === 0 && B.invMass === 0) continue;
      if (!aabbOverlap(boxes[i], boxes[j])) continue;
      var m = new Manifold(A, B);
      m.solve();
      if (m.contactCount) this.manifolds.push(m);
    }
  }

  // Integrate forces (half-step).
  for (i = 0; i < n; i++) this._integrateForces(this.bodies[i], dt);
  // Initialize manifolds.
  for (i = 0; i < this.manifolds.length; i++) this.manifolds[i].initialize(this.gravity, dt);
  // Solve velocity constraints.
  for (var it = 0; it < this.iterations; it++)
    for (i = 0; i < this.manifolds.length; i++) this.manifolds[i].applyImpulse();
  // Integrate velocities (position update + second half-step of forces).
  for (i = 0; i < n; i++) this._integrateVelocities(this.bodies[i], dt);
  // Positional correction (sink out of penetration).
  for (i = 0; i < this.manifolds.length; i++) this.manifolds[i].positionalCorrection();
  // Clear forces.
  for (i = 0; i < n; i++) { this.bodies[i].force.set(0, 0); this.bodies[i].torque = 0; }

  return this;
};

// Total linear momentum of the world (dynamic bodies) — handy for tests.
World.prototype.linearMomentum = function () {
  var p = new Vec2(0, 0);
  for (var i = 0; i < this.bodies.length; i++) {
    var b = this.bodies[i];
    if (b.invMass === 0) continue;
    p = p.add(b.velocity.scale(b.m));
  }
  return p;
};
// Total kinetic energy (linear + rotational) of the dynamic bodies.
World.prototype.kineticEnergy = function () {
  var e = 0;
  for (var i = 0; i < this.bodies.length; i++) {
    var b = this.bodies[i];
    if (b.invMass === 0) continue;
    e += 0.5 * b.m * b.velocity.lenSq() + 0.5 * b.I * b.angularVelocity * b.angularVelocity;
  }
  return e;
};
// A compact numeric snapshot of the whole world — used to assert determinism.
World.prototype.snapshot = function () {
  var out = [];
  for (var i = 0; i < this.bodies.length; i++) {
    var b = this.bodies[i];
    out.push([b.position.x, b.position.y, b.velocity.x, b.velocity.y,
      b.orient, b.angularVelocity]);
  }
  return out;
};

// ───────────────────────────────────────────────────────── public API ──

var Physics = {
  EPSILON: EPSILON,
  Vec2: Vec2, Mat2: Mat2,
  crossVV: crossVV, crossVS: crossVS, crossSV: crossSV, clamp: clamp,
  Circle: Circle, Polygon: Polygon, Box: Box,
  Body: Body, computeMass: computeMass,
  aabb: aabb, aabbOverlap: aabbOverlap,
  Manifold: Manifold, World: World,
  // narrowphase, exposed for unit tests
  circleToCircle: circleToCircle, circleToPolygon: circleToPolygon,
  polygonToCircle: polygonToCircle, polygonToPolygon: polygonToPolygon,
  getSupport: getSupport,
};

if (typeof module !== 'undefined' && module.exports) module.exports = Physics;
if (typeof window !== 'undefined') window.Physics = Physics;
