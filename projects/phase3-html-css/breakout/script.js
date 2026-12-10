// script.js — the browser front-end for Breakout.
//
// It contains NO game rules. It owns a Breakout engine from breakout-core.js,
// drives it with a fixed-timestep loop, draws its snapshots to a canvas, and
// forwards keyboard / pointer input. Change the rules in breakout-core.js, not
// here.

'use strict';

(function () {
  const { Breakout } = globalThis.BreakoutCore;

  // --- DOM ---------------------------------------------------------------
  const canvas = document.getElementById('board');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const livesEl = document.getElementById('lives');
  const bricksEl = document.getElementById('bricks');
  const bestEl = document.getElementById('best');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlaySub = document.getElementById('overlay-sub');
  const startBtn = document.getElementById('start-btn');
  const speedInput = document.getElementById('speed');
  const resetBtn = document.getElementById('reset-btn');

  // --- engine ------------------------------------------------------------
  const FIELD_W = 240;
  const FIELD_H = 320;
  const game = new Breakout({ width: FIELD_W, height: FIELD_H, rows: 6, cols: 10, ballSpeed: 4 });

  // Scale engine units -> canvas pixels.
  const scale = canvas.width / FIELD_W;

  // --- best score (per-viewer convenience; safe without storage) ---------
  const BEST_KEY = 'breakout.best';
  let best = 0;
  try {
    const v = parseInt(localStorage.getItem(BEST_KEY) || '0', 10);
    if (!Number.isNaN(v)) best = v;
  } catch (e) {}
  bestEl.textContent = best;

  function saveBest() {
    if (game.score > best) {
      best = game.score;
      bestEl.textContent = best;
      try { localStorage.setItem(BEST_KEY, String(best)); } catch (e) {}
    }
  }

  // --- input -------------------------------------------------------------
  let heldDir = 0; // -1 / 0 / 1 from keyboard or touch pad

  const keysDown = new Set();
  function recomputeDir() {
    const left = keysDown.has('ArrowLeft') || keysDown.has('a') || keysDown.has('A');
    const right = keysDown.has('ArrowRight') || keysDown.has('d') || keysDown.has('D');
    heldDir = (right ? 1 : 0) - (left ? 1 : 0);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      onPrimaryAction();
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'a', 'A', 'd', 'D'].includes(e.key)) {
      e.preventDefault();
      keysDown.add(e.key);
      recomputeDir();
    }
  });
  window.addEventListener('keyup', (e) => {
    keysDown.delete(e.key);
    recomputeDir();
  });

  // Space / Launch button: launch if waiting, else toggle pause.
  let paused = false;
  function onPrimaryAction() {
    if (game.status === 'won' || game.status === 'lost') {
      resetGame();
      return;
    }
    if (game.ball.stuck) {
      game.launch();
      paused = false;
    } else {
      paused = !paused;
    }
    syncOverlay();
  }

  startBtn.addEventListener('click', onPrimaryAction);
  resetBtn.addEventListener('click', resetGame);

  // Speed slider maps to ticks-per-second (game pace). Engine ball speed is
  // fixed; a faster clock just advances it more often.
  function ticksPerSecond() {
    const v = parseInt(speedInput.value, 10); // 1..12
    return 24 + (v - 1) * 8; // 24..112
  }

  // On-screen pad (touch).
  for (const btn of document.querySelectorAll('.pbtn')) {
    const dir = btn.getAttribute('data-dir');
    const act = btn.getAttribute('data-act');
    if (dir) {
      const press = (e) => { e.preventDefault(); heldDir = parseInt(dir, 10); };
      const release = (e) => { e.preventDefault(); heldDir = 0; };
      btn.addEventListener('pointerdown', press);
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointerleave', release);
      btn.addEventListener('pointercancel', release);
    } else if (act === 'launch') {
      btn.addEventListener('click', (e) => { e.preventDefault(); onPrimaryAction(); });
    }
  }

  // Drag anywhere on the canvas to steer the paddle to the finger / mouse x.
  let dragging = false;
  function paddleToClientX(clientX) {
    const rect = canvas.getBoundingClientRect();
    const xUnits = ((clientX - rect.left) / rect.width) * FIELD_W;
    game.setPaddleCenter(xUnits);
  }
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    paddleToClientX(e.clientX);
    if (game.ball.stuck && game.status !== 'won' && game.status !== 'lost') onPrimaryAction();
  });
  canvas.addEventListener('pointermove', (e) => { if (dragging) paddleToClientX(e.clientX); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });

  // --- game control ------------------------------------------------------
  function resetGame() {
    game.reset(Date.now());
    paused = false;
    heldDir = 0;
    keysDown.clear();
    syncHud();
    syncOverlay();
  }

  function syncHud() {
    scoreEl.textContent = game.score;
    livesEl.textContent = game.lives;
    bricksEl.textContent = game.bricksRemaining;
  }

  function syncOverlay() {
    let show = true;
    let title = 'Breakout';
    let sub = 'Press Space or tap Launch';
    let btn = 'Launch';
    if (game.status === 'won') {
      title = 'You cleared it! ★';
      sub = `Score ${game.score}. Play again?`;
      btn = 'Play again';
    } else if (game.status === 'lost') {
      title = 'Game over';
      sub = `Score ${game.score}. Try again?`;
      btn = 'Try again';
    } else if (paused) {
      title = 'Paused';
      sub = 'Press Space to resume';
      btn = 'Resume';
    } else if (!game.ball.stuck) {
      show = false; // ball in flight: no overlay
    } else {
      title = 'Ready';
      sub = 'Press Space or tap Launch';
      btn = 'Launch';
    }
    startBtn.textContent = btn;
    overlayTitle.textContent = title;
    overlaySub.textContent = sub;
    overlay.classList.toggle('hidden', !show);
  }

  // --- fixed-timestep loop ----------------------------------------------
  let acc = 0;
  let last = performance.now();

  function frame(now) {
    const dt = Math.min(now - last, 100); // clamp after tab-away
    last = now;

    const stepMs = 1000 / ticksPerSecond();
    acc += dt;

    const running = (game.status === 'playing' || game.status === 'ready') && !paused;
    if (running) {
      let steps = 0;
      while (acc >= stepMs && steps < 10) {
        game.setPaddleDir(heldDir);
        game.tick();
        acc -= stepMs;
        steps++;
        if (game.status !== 'playing' && game.status !== 'ready') break;
      }
    } else {
      acc = 0;
    }

    draw();
    syncHud();
    if (game.status === 'won' || game.status === 'lost') {
      saveBest();
      syncOverlay();
    }
    requestAnimationFrame(frame);
  }

  // --- rendering ---------------------------------------------------------
  function draw() {
    const s = game.snapshot();
    // Background
    ctx.fillStyle = '#0c1120';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Bricks
    for (const k of s.bricks) {
      if (!k.alive) continue;
      ctx.fillStyle = k.color;
      roundRect(ctx, k.x * scale + 1, k.y * scale + 1, k.w * scale - 2, k.h * scale - 2, 3);
      ctx.fill();
    }

    // Paddle
    const p = s.paddle;
    ctx.fillStyle = getCss('--paddle', '#e8edf7');
    roundRect(ctx, (p.cx - p.w / 2) * scale, p.y * scale, p.w * scale, p.h * scale, 4);
    ctx.fill();

    // Ball
    ctx.fillStyle = getCss('--ball', '#ffd166');
    ctx.beginPath();
    ctx.arc(s.ball.x * scale, s.ball.y * scale, s.ball.r * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  function roundRect(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  let cssCache = {};
  function getCss(name, fallback) {
    if (cssCache[name]) return cssCache[name];
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    cssCache[name] = v || fallback;
    return cssCache[name];
  }

  // --- go ----------------------------------------------------------------
  syncHud();
  syncOverlay();
  requestAnimationFrame(frame);

  // Expose for the e2e test to introspect without scraping pixels.
  globalThis.__breakout = game;
})();
