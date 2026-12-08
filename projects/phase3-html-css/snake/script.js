'use strict';

/*
 * script.js — the browser front end. It owns the canvas, the clock, and the
 * keyboard/touch input, and NOTHING ELSE: every rule of the game lives in
 * snake-core.js. This file never decides whether a move is legal, whether the
 * snake died, or where an apple goes — it asks the engine and draws the answer.
 */

(function () {
  const { SnakeGame, STATUS } = window.SnakeCore;

  const GRID_W = 20;
  const GRID_H = 20;

  // --- DOM ------------------------------------------------------------------
  const canvas = document.getElementById('board');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const lengthEl = document.getElementById('length');
  const bestEl = document.getElementById('best');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlaySub = document.getElementById('overlay-sub');
  const startBtn = document.getElementById('start-btn');
  const resetBtn = document.getElementById('reset-btn');
  const speedInput = document.getElementById('speed');
  const wrapInput = document.getElementById('wrap');

  // --- Persisted best score (per-viewer convenience only) -------------------
  let best = 0;
  try {
    best = parseInt(localStorage.getItem('snake.best') || '0', 10) || 0;
  } catch (_) {
    best = 0;
  }
  bestEl.textContent = best;

  // --- Engine ---------------------------------------------------------------
  let game = makeGame();
  let paused = false;
  let lastTime = 0;
  let acc = 0;

  function makeGame() {
    return new SnakeGame({
      width: GRID_W,
      height: GRID_H,
      startLength: 3,
      wrap: wrapInput.checked,
      seed: (Math.random() * 0xffffffff) >>> 0,
    });
  }

  function stepMs() {
    // Speed slider 1..20 -> interval 220ms (slow) .. 50ms (fast).
    const v = parseInt(speedInput.value, 10);
    return Math.round(230 - v * 9);
  }

  // --- Rendering ------------------------------------------------------------
  const cell = canvas.width / GRID_W;

  function draw() {
    const s = game.getState();

    // Background grid.
    ctx.fillStyle = '#131b2b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#1c2740';
    ctx.lineWidth = 1;
    for (let i = 1; i < GRID_W; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, canvas.height);
      ctx.stroke();
    }
    for (let j = 1; j < GRID_H; j++) {
      ctx.beginPath();
      ctx.moveTo(0, j * cell);
      ctx.lineTo(canvas.width, j * cell);
      ctx.stroke();
    }

    // Food (a soft circle).
    if (s.food) {
      ctx.fillStyle = '#ff5d73';
      ctx.beginPath();
      ctx.arc((s.food.x + 0.5) * cell, (s.food.y + 0.5) * cell, cell * 0.33, 0, Math.PI * 2);
      ctx.fill();
    }

    // Snake, head brightest, body fading toward the tail.
    const n = s.snake.length;
    for (let i = 0; i < n; i++) {
      const seg = s.snake[i];
      const t = n <= 1 ? 1 : 1 - (i / n) * 0.55;
      if (i === 0) ctx.fillStyle = '#6ee7ff';
      else ctx.fillStyle = `rgba(57, 217, 138, ${t.toFixed(3)})`;
      roundRect(seg.x * cell + 1, seg.y * cell + 1, cell - 2, cell - 2, 4);
      ctx.fill();
    }

    scoreEl.textContent = s.score;
    lengthEl.textContent = s.length;
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // --- Overlay --------------------------------------------------------------
  function showOverlay(title, sub, buttonLabel) {
    overlayTitle.textContent = title;
    overlaySub.textContent = sub;
    startBtn.textContent = buttonLabel;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  function syncOverlayToStatus() {
    const st = game.status;
    if (st === STATUS.READY) {
      showOverlay('Snake', 'Press an arrow key, WASD, or tap Start', 'Start');
    } else if (st === STATUS.GAME_OVER) {
      showOverlay('Game Over', `You scored ${game.score}. Try again?`, 'Play again');
    } else if (st === STATUS.WON) {
      showOverlay('You Win! 🏆', `You filled the board — score ${game.score}.`, 'Play again');
    } else {
      hideOverlay();
    }
  }

  // --- The loop -------------------------------------------------------------
  function frame(now) {
    if (!lastTime) lastTime = now;
    const dt = now - lastTime;
    lastTime = now;

    if (game.status === STATUS.RUNNING && !paused) {
      acc += dt;
      const interval = stepMs();
      while (acc >= interval) {
        acc -= interval;
        const r = game.tick();
        if (r.died || r.won) {
          handleEnd();
          break;
        }
      }
    }

    draw();
    requestAnimationFrame(frame);
  }

  function handleEnd() {
    if (game.score > best) {
      best = game.score;
      bestEl.textContent = best;
      try {
        localStorage.setItem('snake.best', String(best));
      } catch (_) {
        /* private mode — ignore */
      }
    }
    syncOverlayToStatus();
  }

  // --- Input ----------------------------------------------------------------
  const KEYMAP = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    w: 'up',
    a: 'left',
    s: 'down',
    d: 'right',
    W: 'up',
    A: 'left',
    S: 'down',
    D: 'right',
  };

  function sendDir(dir) {
    if (game.status === STATUS.GAME_OVER || game.status === STATUS.WON) return;
    const started = game.status === STATUS.READY;
    game.turn(dir);
    if (started) {
      paused = false;
      hideOverlay();
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      togglePause();
      return;
    }
    const dir = KEYMAP[e.key];
    if (dir) {
      e.preventDefault();
      sendDir(dir);
    }
  });

  function togglePause() {
    if (game.status !== STATUS.RUNNING) return;
    paused = !paused;
    if (paused) showOverlay('Paused', 'Press Space to resume', 'Resume');
    else hideOverlay();
  }

  // D-pad buttons.
  document.querySelectorAll('.dbtn').forEach((b) => {
    b.addEventListener('click', () => sendDir(b.dataset.dir));
  });

  // Touch swipe on the board.
  let touchStart = null;
  canvas.addEventListener(
    'touchstart',
    (e) => {
      const t = e.changedTouches[0];
      touchStart = { x: t.clientX, y: t.clientY };
    },
    { passive: true }
  );
  canvas.addEventListener(
    'touchend',
    (e) => {
      if (!touchStart) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touchStart.x;
      const dy = t.clientY - touchStart.y;
      if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;
      if (Math.abs(dx) > Math.abs(dy)) sendDir(dx > 0 ? 'right' : 'left');
      else sendDir(dy > 0 ? 'down' : 'up');
      touchStart = null;
    },
    { passive: true }
  );

  // --- Buttons --------------------------------------------------------------
  startBtn.addEventListener('click', () => {
    if (game.status === STATUS.GAME_OVER || game.status === STATUS.WON) {
      game = makeGame();
    }
    paused = false;
    // Kick off movement in the current heading.
    game.turn(game.direction);
    hideOverlay();
  });

  resetBtn.addEventListener('click', () => {
    game = makeGame();
    paused = false;
    acc = 0;
    syncOverlayToStatus();
  });

  wrapInput.addEventListener('change', () => {
    // A new wall mode starts a fresh game.
    game = makeGame();
    paused = false;
    acc = 0;
    syncOverlayToStatus();
  });

  // --- Go -------------------------------------------------------------------
  syncOverlayToStatus();
  requestAnimationFrame(frame);
})();
