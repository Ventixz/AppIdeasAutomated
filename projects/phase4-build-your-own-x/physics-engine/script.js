'use strict';
/* Playground — canvas rendering over physics-core.js. No bundler, no deps. */

(function () {
  var P = window.Physics;
  var Vec2 = P.Vec2;
  var $ = function (s) { return document.querySelector(s); };

  var canvas = $('#stage');
  var ctx = canvas.getContext('2d');
  var SCALE = 10;              // pixels per world unit
  var WORLD_W = canvas.width / SCALE;   // 76 units
  var WORLD_H = canvas.height / SCALE;  // 46 units

  var world = null;
  var sceneName = 'stack';
  var playing = true;
  var stepCount = 0;
  var collisionsSeen = 0;
  // A fixed physics timestep, run as SUBSTEPS per animation frame. Small, fixed
  // steps keep the sequential-impulse solver stable; substepping keeps real
  // time ≈ 60fps (2 × 1/120 ≈ 1/60 per frame).
  var dt = 1 / 120;
  var SUBSTEPS = 2;

  // deterministic PRNG so scenes rebuild identically
  function makeRnd(seed) {
    return function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  }

  // ─────────────────────────────────────────────────────────── scenes ──
  var SCENES = {
    stack: function () {
      // A 5-high tower. Tall stacks need plenty of solver iterations so the
      // support impulse can propagate from the floor up to the top box; the
      // boxes are placed flush and at rest (no free-fall slam) for stability.
      var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 40 });
      w.add(new P.Body(P.Box(38, 1), WORLD_W / 2, WORLD_H - 2, { static: true })); // top face y=43
      for (var i = 0; i < 5; i++)
        w.add(new P.Body(P.Box(2, 2), WORLD_W / 2, 41 - i * 4.0,
          { restitution: 0, staticFriction: 0.6, dynamicFriction: 0.4 }));
      return w;
    },
    drop: function () {
      var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 14 });
      w.add(new P.Body(P.Box(38, 1), WORLD_W / 2, WORLD_H - 2, { static: true }));
      w.add(new P.Body(P.Box(1, 10), 4, WORLD_H - 10, { static: true }));
      w.add(new P.Body(P.Box(1, 10), WORLD_W - 4, WORLD_H - 10, { static: true }));
      var r = makeRnd(7);
      for (var i = 0; i < 6; i++)
        w.add(new P.Body(new P.Circle(1.2 + r() * 1), 14 + i * 8, 6 + r() * 6,
          { restitution: 0.75, dynamicFriction: 0.2 }));
      return w;
    },
    pyramid: function () {
      var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 28 });
      w.add(new P.Body(P.Box(38, 1), WORLD_W / 2, WORLD_H - 2, { static: true }));
      var hw = 1.7, rows = 5, gap = 0.1;
      for (var row = 0; row < rows; row++) {
        var n = rows - row;
        var y = WORLD_H - 4.6 - row * (hw * 2 + gap);
        var x0 = WORLD_W / 2 - (n - 1) * (hw + gap);
        for (var c = 0; c < n; c++)
          w.add(new P.Body(P.Box(hw, hw), x0 + c * (hw + gap) * 2, y, { restitution: 0.02 }));
      }
      return w;
    },
    elastic: function () {
      var w = new P.World({ gravity: { x: 0, y: 0 }, iterations: 20 });
      var l = w.add(new P.Body(new P.Circle(2.5), 16, WORLD_H / 2,
        { restitution: 1, staticFriction: 0, dynamicFriction: 0 }));
      var r = w.add(new P.Body(new P.Circle(2.5), WORLD_W - 16, WORLD_H / 2,
        { restitution: 1, staticFriction: 0, dynamicFriction: 0 }));
      l.velocity = new Vec2(22, 0);
      r.velocity = new Vec2(-22, 0);
      return w;
    },
    mixed: function () {
      var w = new P.World({ gravity: { x: 0, y: 40 }, iterations: 18 });
      w.add(new P.Body(P.Box(38, 1), WORLD_W / 2, WORLD_H - 2, { static: true }));
      w.add(new P.Body(P.Box(1, 14), 4, WORLD_H - 8, { static: true }));
      w.add(new P.Body(P.Box(1, 14), WORLD_W - 4, WORLD_H - 8, { static: true }));
      var r = makeRnd(42);
      for (var i = 0; i < 18; i++) {
        var x = 10 + r() * (WORLD_W - 20);
        var y = -i * 3 - 2;
        if (i % 2) w.add(new P.Body(new P.Circle(1 + r() * 0.8), x, y, { restitution: 0.35 }));
        else w.add(new P.Body(P.Box(1 + r() * 0.8, 1 + r() * 0.8), x, y,
          { angle: r() * 3, restitution: 0.3 }));
      }
      return w;
    },
  };

  // ───────────────────────────────────────────────────────── rendering ──
  function toScreen(v) { return [v.x * SCALE, v.y * SCALE]; }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // faint grid
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 1;
    for (var gx = 0; gx <= WORLD_W; gx += 5) {
      ctx.beginPath(); ctx.moveTo(gx * SCALE, 0); ctx.lineTo(gx * SCALE, canvas.height); ctx.stroke();
    }
    for (var gy = 0; gy <= WORLD_H; gy += 5) {
      ctx.beginPath(); ctx.moveTo(0, gy * SCALE); ctx.lineTo(canvas.width, gy * SCALE); ctx.stroke();
    }

    for (var i = 0; i < world.bodies.length; i++) drawBody(world.bodies[i]);

    if ($('#show-contacts').checked) drawContacts();
  }

  function drawBody(b) {
    var isStatic = b.invMass === 0;
    ctx.lineWidth = 2;
    if (b.shape.type === 'circle') {
      var c = toScreen(b.position);
      var rpx = b.shape.radius * SCALE;
      ctx.beginPath();
      ctx.arc(c[0], c[1], rpx, 0, Math.PI * 2);
      ctx.fillStyle = isStatic ? '#1e242e' : 'rgba(108,182,255,0.18)';
      ctx.fill();
      ctx.strokeStyle = isStatic ? '#2a313c' : '#6cb6ff';
      ctx.stroke();
      // orientation spoke so spin is visible
      ctx.beginPath();
      ctx.moveTo(c[0], c[1]);
      var sp = b.u.mulV(new Vec2(b.shape.radius, 0)).add(b.position);
      var sps = toScreen(sp);
      ctx.lineTo(sps[0], sps[1]);
      ctx.strokeStyle = isStatic ? '#2a313c' : 'rgba(165,214,167,0.7)';
      ctx.stroke();
    } else {
      var verts = b.shape.vertices;
      ctx.beginPath();
      for (var k = 0; k < verts.length; k++) {
        var w = b.u.mulV(verts[k]).add(b.position);
        var s = toScreen(w);
        if (k === 0) ctx.moveTo(s[0], s[1]); else ctx.lineTo(s[0], s[1]);
      }
      ctx.closePath();
      ctx.fillStyle = isStatic ? '#1e242e' : 'rgba(165,214,167,0.14)';
      ctx.fill();
      ctx.strokeStyle = isStatic ? '#2a313c' : '#a5d6a7';
      ctx.stroke();
    }
  }

  function drawContacts() {
    for (var i = 0; i < world.manifolds.length; i++) {
      var m = world.manifolds[i];
      for (var j = 0; j < m.contactCount; j++) {
        var p = toScreen(m.contacts[j]);
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3, 0, Math.PI * 2);
        ctx.fillStyle = '#7CFC88';
        ctx.fill();
        // normal arrow
        var tip = m.contacts[j].add(m.normal.scale(2.2));
        var t = toScreen(tip);
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]); ctx.lineTo(t[0], t[1]);
        ctx.strokeStyle = 'rgba(124,252,136,0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  // ───────────────────────────────────────────────────────── readout ──
  function updateReadout() {
    var dyn = 0;
    for (var i = 0; i < world.bodies.length; i++) if (world.bodies[i].invMass !== 0) dyn++;
    $('#r-scene').textContent = sceneName;
    $('#r-bodies').textContent = world.bodies.length + ' (' + dyn + ' dyn)';
    $('#r-contacts').textContent = world.manifolds.length;
    $('#r-energy').textContent = world.kineticEnergy().toFixed(1);
    $('#r-step').textContent = stepCount;
  }

  // ──────────────────────────────────────────────────────────── loop ──
  function stepOnce() {
    world.step(dt);
    stepCount++;
    if (world.manifolds.length) collisionsSeen++;
  }

  function frame() {
    if (playing) for (var i = 0; i < SUBSTEPS; i++) stepOnce();
    draw();
    updateReadout();
    requestAnimationFrame(frame);
  }

  // ───────────────────────────────────────────────────── interactions ──
  function loadScene(name) {
    if (!SCENES[name]) return;
    sceneName = name;
    world = SCENES[name]();
    window.__world = world;
    stepCount = 0;
    collisionsSeen = 0;
    draw();
    updateReadout();
    setStatus('loaded "' + name + '"');
  }

  function spawnAt(shape, wx, wy) {
    var body;
    if (shape === 'box') body = new P.Body(P.Box(1.6, 1.6), wx, wy, { angle: Math.random() * 3, restitution: 0.3 });
    else body = new P.Body(new P.Circle(1.3 + Math.random() * 0.8), wx, wy, { restitution: 0.55 });
    world.add(body);
    return body;
  }

  function setStatus(t) { $('#status').textContent = t; }

  function setPlaying(v) {
    playing = v;
    $('#btn-play').textContent = v ? '⏸ Pause' : '▶ Play';
  }

  // wiring
  $('#btn-play').addEventListener('click', function () { setPlaying(!playing); });
  $('#btn-step').addEventListener('click', function () { setPlaying(false); stepOnce(); draw(); updateReadout(); });
  $('#btn-reset').addEventListener('click', function () { loadScene(sceneName); setPlaying(true); });
  document.querySelectorAll('.scene-buttons button').forEach(function (btn) {
    btn.addEventListener('click', function () { loadScene(btn.dataset.scene); setPlaying(true); });
  });
  canvas.addEventListener('pointerdown', function (e) {
    var rect = canvas.getBoundingClientRect();
    var wx = (e.clientX - rect.left) / rect.width * WORLD_W;
    var wy = (e.clientY - rect.top) / rect.height * WORLD_H;
    spawnAt($('#spawn-shape').value, wx, wy);
    setStatus('spawned ' + $('#spawn-shape').value + ' @ (' + wx.toFixed(1) + ', ' + wy.toFixed(1) + ')');
  });

  // ──────────────────────────────────── e2e / scripting hooks ──
  window.__api = {
    loadScene: loadScene,
    reset: function () { loadScene(sceneName); },
    step: function (n) { n = n || 1; for (var i = 0; i < n; i++) stepOnce(); draw(); updateReadout(); },
    setPlaying: setPlaying,
    spawn: function (shape, wx, wy) { return spawnAt(shape, wx, wy); },
    world: function () { return world; },
    state: function () {
      var dyn = 0, bodies = [];
      for (var i = 0; i < world.bodies.length; i++) {
        var b = world.bodies[i];
        if (b.invMass !== 0) dyn++;
        bodies.push({ x: b.position.x, y: b.position.y, static: b.invMass === 0, type: b.shape.type });
      }
      var fd = world.bodies.filter(function (b) { return b.invMass !== 0; })[0];
      return {
        scene: sceneName, step: stepCount, bodyCount: world.bodies.length,
        dynamicCount: dyn, contacts: world.manifolds.length, collisions: collisionsSeen,
        energy: world.kineticEnergy(), momentum: world.linearMomentum(),
        firstDynamicY: fd ? fd.position.y : null, bodies: bodies,
        constants: { WORLD_W: WORLD_W, WORLD_H: WORLD_H },
      };
    },
  };

  // start
  loadScene('stack');
  setPlaying(true);
  window.__ready = true;
  requestAnimationFrame(frame);
})();
