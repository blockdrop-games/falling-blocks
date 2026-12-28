// Drawing, keyboard, touch and game loop. The rules are in engine.js.
(function () {
  'use strict';
  const { Game, COLS, ROWS, HIDDEN, toMatrix } = Blocks;
  const COLORS = { I: '#35c4dc', J: '#4a78e8', L: '#f08a35', O: '#f2c230', S: '#52bd5a', T: '#a862dc', Z: '#e5484d' };
  const REPEAT_DELAY = 160; // ms a side key is held before it repeats
  const REPEAT_MS = 40;
  const DRAG_START = 12; // px a finger travels before a tap becomes a swipe
  const TAP_MS = 300;
  const FLICK_MS = 250;
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  // The game's first name. Changing these keys would lose the saved best score.
  const BEST_KEY = 'tetris.best';
  const MUTED_KEY = 'tetris.muted';

  const $ = (id) => document.getElementById(id);
  const board = $('board');
  const ctx = board.getContext('2d');
  const CELL = board.width / COLS;

  const music = new Music();
  let game = new Game();
  let state = 'ready'; // ready, playing, paused, over
  let best = 0;
  let last = 0;
  let held = []; // side keys now down, the latest last
  let repeatTimer = 0;
  let touch = null; // the finger on the playing field

  // Storage can be blocked by browser settings; the game works without it.
  try {
    best = Number(localStorage.getItem(BEST_KEY)) || 0;
    setMuted(localStorage.getItem(MUTED_KEY) === '1');
  } catch {}

  function setMuted(muted) {
    music.setMuted(muted);
    $('music').textContent = `Sound: ${muted ? 'off' : 'on'}`;
    try { localStorage.setItem(MUTED_KEY, muted ? '1' : '0'); } catch {}
  }

  function block(c, x, y, size, color) {
    const edge = size * 0.1;
    c.fillStyle = color;
    c.fillRect(x + 1, y + 1, size - 2, size - 2);
    c.fillStyle = 'rgb(255 255 255 / .28)';
    c.fillRect(x + 1, y + 1, size - 2, edge);
    c.fillStyle = 'rgb(0 0 0 / .25)';
    c.fillRect(x + 1, y + size - 1 - edge, size - 2, edge);
  }

  function drawBoard() {
    ctx.clearRect(0, 0, board.width, board.height);
    ctx.strokeStyle = '#252b39';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 1; x < COLS; x++) { ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, board.height); }
    for (let y = 1; y < ROWS - HIDDEN; y++) { ctx.moveTo(0, y * CELL); ctx.lineTo(board.width, y * CELL); }
    ctx.stroke();

    game.board.forEach((row, y) => row.forEach((type, x) => {
      if (type) block(ctx, x * CELL, (y - HIDDEN) * CELL, CELL, COLORS[type]);
    }));
    if (state === 'ready') return;

    const p = game.piece;
    const each = (py, fn) => p.m.forEach((row, y) => row.forEach((on, x) => {
      if (on) fn((p.x + x) * CELL, (py + y - HIDDEN) * CELL);
    }));
    if (!game.over) {
      ctx.strokeStyle = COLORS[p.type];
      ctx.lineWidth = 4;
      each(game.ghostY(), (x, y) => ctx.strokeRect(x + 5, y + 5, CELL - 10, CELL - 10));
    }
    each(p.y, (x, y) => block(ctx, x, y, CELL, COLORS[p.type]));
  }

  function drawPreview(canvas, types, dim) {
    const c = canvas.getContext('2d');
    const size = 26;
    const slot = 80;
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.globalAlpha = dim ? 0.35 : 1;
    types.forEach((type, i) => {
      const rows = toMatrix(type).filter((r) => r.some(Boolean));
      const left = (canvas.width - rows[0].length * size) / 2;
      const top = i * slot + (slot - rows.length * size) / 2;
      rows.forEach((row, y) => row.forEach((on, x) => {
        if (on) block(c, left + x * size, top + y * size, size, COLORS[type]);
      }));
    });
    c.globalAlpha = 1;
  }

  function draw() {
    drawBoard();
    drawPreview($('hold'), game.hold ? [game.hold] : [], !game.canHold);
    drawPreview($('next'), state === 'ready' ? [] : game.queue.slice(0, 3));
    $('score').textContent = game.score.toLocaleString();
    $('best').textContent = Math.max(best, game.score).toLocaleString();
    $('level').textContent = game.level;
    $('lines').textContent = game.lines;
  }

  function saveBest() {
    if (game.score <= best) return;
    best = game.score;
    try { localStorage.setItem(BEST_KEY, best); } catch {}
  }

  function show(title, message, button) {
    $('title').textContent = title;
    $('message').textContent = message;
    $('play').textContent = button;
    $('restart').hidden = state !== 'paused';
    $('overlay').hidden = false;
  }

  function releaseKeys() {
    held = [];
    touch = null;
    game.softDrop = false;
  }

  function start() {
    saveBest();
    game = new Game();
    game.onLock = (lines) => music.landed(lines);
    music.level = 1;
    music.start();
    resume();
  }

  function resume() {
    releaseKeys();
    state = 'playing';
    music.resume();
    $('overlay').hidden = true;
    $('play').blur(); // otherwise Space would press the button again
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    music.pause();
    releaseKeys();
    show('Paused', TOUCH ? 'Tap Continue to go on' : 'Press P or Enter to continue', 'Continue');
  }

  function togglePause() {
    if (state === 'paused') resume();
    else pause();
  }

  function primary() {
    if (state === 'paused') resume();
    else if (state !== 'playing') start();
  }

  function pressSide(dx) {
    if (!held.includes(dx)) held.push(dx);
    repeatTimer = -REPEAT_DELAY;
    game.move(dx);
  }

  const PLAY_KEYS = {
    ArrowLeft: () => pressSide(-1),
    ArrowRight: () => pressSide(1),
    ArrowDown: () => { game.softDrop = true; },
    ArrowUp: () => game.rotate(1),
    KeyX: () => game.rotate(1),
    KeyZ: () => game.rotate(-1),
    Space: () => game.hardDrop(),
    KeyC: () => game.holdPiece(),
    ShiftLeft: () => game.holdPiece(),
    ShiftRight: () => game.holdPiece(),
  };

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return; // leave browser shortcuts alone
    if (e.target.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space')) return;
    const action = {
      Enter: primary,
      KeyM: () => setMuted(!music.muted),
      KeyR: () => { if (state !== 'ready') start(); },
      KeyP: togglePause,
      Escape: togglePause,
    }[e.code];
    if (!action && !PLAY_KEYS[e.code]) return;
    e.preventDefault();
    if (e.repeat) return;
    if (action) action();
    else if (state === 'playing') PLAY_KEYS[e.code]();
  });

  document.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowDown') game.softDrop = false;
    const dx = { ArrowLeft: -1, ArrowRight: 1 }[e.code];
    if (dx) held = held.filter((d) => d !== dx);
  });

  // Swipe sideways to move, tap to rotate, drag down for soft drop, flick down for hard drop.
  board.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || state !== 'playing' || touch) return;
    touch = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, mode: null, piece: game.piece };
  });

  board.addEventListener('pointermove', (e) => {
    if (!touch || e.pointerId !== touch.id) return;
    const dx = e.clientX - touch.x;
    const dy = e.clientY - touch.y;
    if (!touch.mode) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_START) return;
      if (Math.abs(dx) >= Math.abs(dy)) touch.mode = 'side';
      else touch.mode = dy > 0 ? 'down' : 'none';
      if (touch.mode === 'down' && game.piece === touch.piece) game.softDrop = true;
    }
    if (touch.mode === 'side') {
      const cell = board.clientWidth / COLS;
      const steps = Math.trunc(dx / cell);
      for (let i = 0; i < Math.abs(steps); i++) game.move(Math.sign(steps));
      touch.x += steps * cell;
    }
  });

  board.addEventListener('pointerup', (e) => {
    if (!touch || e.pointerId !== touch.id) return;
    const { mode, time, y, piece } = touch;
    const ms = e.timeStamp - time;
    endTouch();
    if (game.piece !== piece) return; // meant for a piece that has already locked
    if (!mode && ms < TAP_MS) game.rotate(1);
    if (mode === 'down' && ms < FLICK_MS && e.clientY - y > board.clientWidth / COLS) game.hardDrop();
  });

  board.addEventListener('pointercancel', (e) => {
    if (touch && e.pointerId === touch.id) endTouch();
  });

  function endTouch() {
    if (touch.mode === 'down') game.softDrop = false;
    touch = null;
  }

  // No zooming by pinch: Safari ignores the viewport setting, so its gestures are stopped here.
  // A trackpad pinch arrives as a wheel event with ctrlKey. Ctrl and + or - still work.
  const stop = (e) => e.preventDefault();
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, stop, { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) stop(e); }, { passive: false });
  document.addEventListener('wheel', (e) => { if (e.ctrlKey) stop(e); }, { passive: false });

  function onClick(id, action) {
    $(id).addEventListener('click', (e) => {
      if (e.detail) $(id).blur(); // after a click or tap, Space belongs to the game again
      action();
    });
  }
  onClick('play', primary);
  onClick('restart', start);
  onClick('pause', togglePause);
  onClick('music', () => setMuted(!music.muted));
  onClick('holdButton', () => { if (state === 'playing') game.holdPiece(); });

  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  function frame(now) {
    const ms = Math.min(now - last, 100); // no jump after the tab was in the background
    last = now;
    if (state === 'playing') {
      if (held.length) {
        repeatTimer += ms;
        while (repeatTimer >= REPEAT_MS) {
          repeatTimer -= REPEAT_MS;
          game.move(held[held.length - 1]);
        }
      }
      game.update(ms);
      // A drag down ends with its piece, so the next one does not race down too.
      if (touch && touch.mode === 'down' && game.piece !== touch.piece) game.softDrop = false;
      music.level = game.level;
      if (game.over) {
        state = 'over';
        music.stop();
        const record = game.score > best;
        saveBest();
        show('Game over', `${record ? 'New best' : 'Score'}: ${game.score.toLocaleString()}`, 'Play again');
      }
    }
    draw();
    requestAnimationFrame(frame);
  }
  if (TOUCH) $('message').textContent = 'Tap Play to start';
  requestAnimationFrame(frame);
})();
