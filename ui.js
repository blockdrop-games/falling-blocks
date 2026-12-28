// Drawing, keyboard, touch and game loop. The rules are in engine.js.
(function () {
  'use strict';
  const { Game, ROWS, HIDDEN, toMatrix } = Blocks;
  const COLORS = { I: '#35c4dc', J: '#4a78e8', L: '#f08a35', O: '#f2c230', S: '#52bd5a', T: '#a862dc', Z: '#e5484d' };
  const CELL = 72; // canvas px; the page scales the canvas
  const REPEAT_DELAY = 160; // ms a side key is held before it repeats
  const REPEAT_MS = 40;
  const DRAG_START = 12; // px a finger travels before a tap becomes a swipe
  const TAP_MS = 300;
  const FLICK_MS = 250;
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  // The game's first name. Changing these keys would lose the saved best score.
  const BEST_KEYS = { 1: 'tetris.best', 2: 'tetris.best2' };
  const MUTED_KEY = 'tetris.muted';

  const $ = (id) => document.getElementById(id);
  const board = $('board');
  const ctx = board.getContext('2d');

  const music = new Music();
  const best = { 1: 0, 2: 0 };
  let mode = 1; // number of players
  let game = new Game();
  let state = 'ready'; // ready, playing, paused, over
  let last = 0;
  let inputs = []; // per player: side keys now down (latest last), repeat timer, finger on the field

  // Storage can be blocked by browser settings; the game works without it.
  try {
    for (const n of [1, 2]) best[n] = Number(localStorage.getItem(BEST_KEYS[n])) || 0;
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

  // With two players, the falling pieces and their landing outlines carry the player's number.
  function playerNumber(player, x, y, color) {
    if (mode === 1) return;
    ctx.fillStyle = color;
    ctx.fillText(player.index + 1, x + CELL / 2, y + CELL / 2 + 3);
  }

  function drawBoard() {
    ctx.clearRect(0, 0, board.width, board.height);
    ctx.strokeStyle = '#252b39';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 1; x < game.cols; x++) { ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, board.height); }
    for (let y = 1; y < ROWS - HIDDEN; y++) { ctx.moveTo(0, y * CELL); ctx.lineTo(board.width, y * CELL); }
    ctx.stroke();

    game.board.forEach((row, y) => row.forEach((type, x) => {
      if (type) block(ctx, x * CELL, (y - HIDDEN) * CELL, CELL, COLORS[type]);
    }));
    if (state === 'ready') return;

    ctx.font = '700 44px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const each = (p, py, fn) => p.m.forEach((row, y) => row.forEach((on, x) => {
      if (on) fn((p.x + x) * CELL, (py + y - HIDDEN) * CELL);
    }));
    if (!game.over) {
      ctx.lineWidth = 4;
      for (const player of game.players) {
        const color = COLORS[player.piece.type];
        ctx.strokeStyle = color;
        each(player.piece, player.ghostY(), (x, y) => {
          ctx.strokeRect(x + 5, y + 5, CELL - 10, CELL - 10);
          playerNumber(player, x, y, color);
        });
      }
    }
    for (const player of game.players) {
      each(player.piece, player.piece.y, (x, y) => {
        block(ctx, x, y, CELL, COLORS[player.piece.type]);
        playerNumber(player, x, y, '#12151c');
      });
    }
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
    const [one, two] = game.players;
    const next = (player, count) => (state === 'ready' ? [] : player.queue.slice(0, count));
    drawPreview($('hold'), one.hold ? [one.hold] : [], !one.canHold);
    if (two) {
      drawPreview($('hold2'), two.hold ? [two.hold] : [], !two.canHold);
      drawPreview($('nextLeft'), next(one, 1));
      drawPreview($('next'), next(two, 1));
    } else {
      drawPreview($('next'), next(one, 3));
    }
    $('score').textContent = game.score.toLocaleString();
    $('best').textContent = Math.max(best[mode], game.score).toLocaleString();
    $('level').textContent = game.level;
    $('lines').textContent = game.lines;
  }

  function saveBest() {
    if (game.score <= best[mode]) return;
    best[mode] = game.score;
    try { localStorage.setItem(BEST_KEYS[mode], best[mode]); } catch {}
  }

  function show(title, message) {
    const paused = state === 'paused';
    $('title').textContent = title;
    $('message').textContent = message;
    $('modes').hidden = paused;
    $('pauseButtons').hidden = !paused;
    $('overlay').hidden = false;
  }

  function releaseInputs() {
    inputs = game.players.map(() => ({ held: [], repeatTimer: 0, touch: null }));
    for (const player of game.players) player.softDrop = false;
  }

  function newGame(players) {
    saveBest();
    mode = players;
    game = new Game({ players });
    game.onLock = (lines) => music.landed(lines);
    document.body.classList.toggle('two', players === 2);
    document.body.style.setProperty('--tall', (ROWS - HIDDEN) / game.cols);
    board.width = game.cols * CELL;
    $('next').height = players === 2 ? 80 : 240;
    releaseInputs();
  }

  function start(players = mode) {
    newGame(players);
    music.level = 1;
    music.start();
    resume();
  }

  // Back to the first screen, to change the number of players.
  function menu() {
    music.stop();
    newGame(mode);
    state = 'ready';
    show('Falling Blocks', TOUCH ? 'Tap to start' : 'Press 1 or 2 to start');
  }

  function resume() {
    releaseInputs();
    state = 'playing';
    music.resume();
    $('overlay').hidden = true;
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    music.pause();
    releaseInputs();
    show('Paused', TOUCH ? 'Tap Continue to go on' : 'Press P or Enter to continue');
  }

  function togglePause() {
    if (state === 'paused') resume();
    else pause();
  }

  function primary() {
    if (state === 'paused') resume();
    else if (state !== 'playing') start();
  }

  const side = (dx) => ({
    down(i) {
      const input = inputs[i];
      if (!input.held.includes(dx)) input.held.push(dx);
      input.repeatTimer = -REPEAT_DELAY;
      game.players[i].move(dx);
    },
    up(i) { inputs[i].held = inputs[i].held.filter((d) => d !== dx); },
  });
  const LEFT = side(-1);
  const RIGHT = side(1);
  const SOFT = {
    down(i) { game.players[i].softDrop = true; },
    up(i) { game.players[i].softDrop = false; },
  };
  const TURN = { down(i) { game.players[i].rotate(1); } };
  const TURN_BACK = { down(i) { game.players[i].rotate(-1); } };
  const DROP = { down(i) { game.players[i].hardDrop(); } };
  const HOLD = { down(i) { game.players[i].holdPiece(); } };

  // For each number of players: the keys of every player.
  const KEYS = {
    1: [{
      ArrowLeft: LEFT, ArrowRight: RIGHT, ArrowDown: SOFT, ArrowUp: TURN, KeyX: TURN, KeyZ: TURN_BACK,
      Space: DROP, KeyC: HOLD, ShiftLeft: HOLD, ShiftRight: HOLD,
    }],
    2: [
      { KeyA: LEFT, KeyD: RIGHT, KeyS: SOFT, KeyW: TURN, Space: DROP, KeyQ: HOLD },
      { ArrowLeft: LEFT, ArrowRight: RIGHT, ArrowDown: SOFT, ArrowUp: TURN, Slash: DROP, Period: HOLD },
    ],
  };

  const chooseMode = (players) => { if (state === 'ready' || state === 'over') start(players); };
  const GAME_KEYS = {
    Enter: primary,
    Digit1: () => chooseMode(1),
    Numpad1: () => chooseMode(1),
    Digit2: () => chooseMode(2),
    Numpad2: () => chooseMode(2),
    KeyM: () => setMuted(!music.muted),
    // With two players R is next to player 1's keys, so it works only after a pause.
    KeyR: () => { if (state === 'paused' || state === 'over' || (state === 'playing' && mode === 1)) start(); },
    KeyP: togglePause,
    Escape: togglePause,
  };

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return; // leave browser shortcuts alone
    if (e.target.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space')) return;
    const player = KEYS[mode].findIndex((keys) => keys[e.code]);
    if (!GAME_KEYS[e.code] && player < 0) return;
    e.preventDefault();
    if (e.repeat) return;
    if (GAME_KEYS[e.code]) GAME_KEYS[e.code]();
    else if (state === 'playing') KEYS[mode][player][e.code].down(player);
  });

  document.addEventListener('keyup', (e) => {
    KEYS[mode].forEach((keys, i) => {
      if (inputs[i] && keys[e.code] && keys[e.code].up) keys[e.code].up(i);
    });
  });

  // Swipe sideways to move, tap to rotate, drag down for soft drop, flick down for hard drop.
  // With two players, the half of the field where a finger lands decides whose finger it is.
  board.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || state !== 'playing') return;
    const box = board.getBoundingClientRect();
    const i = mode === 2 && e.clientX >= box.left + box.width / 2 ? 1 : 0;
    if (inputs[i].touch) return;
    inputs[i].touch = {
      id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, mode: null, piece: game.players[i].piece,
    };
  });

  // Calls fn with the player and the touch that this event continues, if there is one.
  function withTouch(e, fn) {
    const i = inputs.findIndex((input) => input.touch && input.touch.id === e.pointerId);
    if (i >= 0) fn(game.players[i], inputs[i].touch, inputs[i]);
  }

  board.addEventListener('pointermove', (e) => withTouch(e, (player, touch) => {
    const dx = e.clientX - touch.x;
    const dy = e.clientY - touch.y;
    if (!touch.mode) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < DRAG_START) return;
      if (Math.abs(dx) >= Math.abs(dy)) touch.mode = 'side';
      else touch.mode = dy > 0 ? 'down' : 'none';
      if (touch.mode === 'down' && player.piece === touch.piece) player.softDrop = true;
    }
    if (touch.mode === 'side') {
      const cell = board.clientWidth / game.cols;
      const steps = Math.trunc(dx / cell);
      for (let i = 0; i < Math.abs(steps); i++) player.move(Math.sign(steps));
      touch.x += steps * cell;
    }
  }));

  function endTouch(player, touch, input) {
    if (touch.mode === 'down') player.softDrop = false;
    input.touch = null;
  }

  board.addEventListener('pointerup', (e) => withTouch(e, (player, touch, input) => {
    const ms = e.timeStamp - touch.time;
    endTouch(player, touch, input);
    if (player.piece !== touch.piece) return; // meant for a piece that has already locked
    if (!touch.mode && ms < TAP_MS) player.rotate(1);
    const cell = board.clientWidth / game.cols;
    if (touch.mode === 'down' && ms < FLICK_MS && e.clientY - touch.y > cell) player.hardDrop();
  }));

  board.addEventListener('pointercancel', (e) => withTouch(e, endTouch));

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
  onClick('play', () => chooseMode(1));
  onClick('play2', () => chooseMode(2));
  onClick('continue', resume);
  onClick('restart', () => start());
  onClick('menu', menu);
  onClick('pause', togglePause);
  onClick('music', () => setMuted(!music.muted));
  onClick('holdButton', () => { if (state === 'playing') game.players[0].holdPiece(); });
  onClick('holdButton2', () => { if (state === 'playing') game.players[1].holdPiece(); });

  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  function repeatSideKeys(ms) {
    inputs.forEach((input, i) => {
      if (!input.held.length) return;
      input.repeatTimer += ms;
      while (input.repeatTimer >= REPEAT_MS) {
        input.repeatTimer -= REPEAT_MS;
        game.players[i].move(input.held[input.held.length - 1]);
      }
    });
  }

  function frame(now) {
    const ms = Math.min(now - last, 100); // no jump after the tab was in the background
    last = now;
    if (state === 'playing') {
      repeatSideKeys(ms);
      game.update(ms);
      // A drag down ends with its piece, so the next one does not race down too.
      inputs.forEach(({ touch }, i) => {
        if (touch && touch.mode === 'down' && game.players[i].piece !== touch.piece) game.players[i].softDrop = false;
      });
      music.level = game.level;
      if (game.over) {
        state = 'over';
        music.stop();
        const record = game.score > best[mode];
        saveBest();
        show('Game over', `${record ? 'New best' : 'Score'}: ${game.score.toLocaleString()}`);
      }
    }
    draw();
    requestAnimationFrame(frame);
  }
  if (TOUCH) $('message').textContent = 'Tap to start';
  requestAnimationFrame(frame);
})();
