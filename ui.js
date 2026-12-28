// Drawing, keyboard and game loop. The rules are in engine.js.
(function () {
  'use strict';
  const { Game, COLS, ROWS, HIDDEN, toMatrix } = Tetris;
  const COLORS = { I: '#35c4dc', J: '#4a78e8', L: '#f08a35', O: '#f2c230', S: '#52bd5a', T: '#a862dc', Z: '#e5484d' };
  const REPEAT_DELAY = 160; // ms a side key is held before it repeats
  const REPEAT_MS = 40;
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

  // Storage can be blocked by browser settings; the game works without it.
  try {
    best = Number(localStorage.getItem(BEST_KEY)) || 0;
    setMuted(localStorage.getItem(MUTED_KEY) === '1');
  } catch {}

  function setMuted(muted) {
    music.setMuted(muted);
    $('music').textContent = `Music: ${muted ? 'off' : 'on'}`;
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
    $('overlay').hidden = false;
  }

  function releaseKeys() {
    held = [];
    game.softDrop = false;
  }

  function start() {
    saveBest();
    game = new Game();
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
    show('Paused', 'Press P or Enter to continue', 'Continue');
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
    const action = {
      Enter: primary,
      KeyM: () => setMuted(!music.muted),
      KeyR: () => { if (state !== 'ready') start(); },
      KeyP: () => (state === 'paused' ? resume() : pause()),
      Escape: () => (state === 'paused' ? resume() : pause()),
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

  window.addEventListener('blur', pause);
  $('play').addEventListener('click', primary);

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
  requestAnimationFrame(frame);
})();
