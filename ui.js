// Drawing, keyboard, touch and game loop. The rules are in engine.js.
(function () {
  'use strict';
  const { Game, ROWS, HIDDEN, toMatrix } = Blocks;
  const COLORS = { I: '#35c4dc', J: '#4a78e8', L: '#f08a35', O: '#f2c230', S: '#52bd5a', T: '#a862dc', Z: '#e5484d', X: '#7b8499' }; // X: rows from the other player
  const CELL = 72; // canvas px; the page scales the canvas
  const GAP = 1; // columns between two boards
  const REPEAT_DELAY = 160; // ms a side key is held before it repeats
  const REPEAT_MS = 40;
  const DRAG_START = 12; // px a finger travels before a tap becomes a swipe
  const TAP_MS = 300;
  const FLICK_MS = 250;
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  // The game's first name. Changing these keys would lose the saved best score.
  const BEST_KEYS = { one: 'tetris.best', team: 'tetris.best2' }; // two boards: the winner counts, not the score
  const MUTED_KEY = 'tetris.muted';

  const $ = (id) => document.getElementById(id);
  const board = $('board');
  const ctx = board.getContext('2d');

  const music = new Music();
  const best = { one: 0, team: 0 };
  // one: one player. team: two players on one board. versus: two boards, the last one playing wins.
  let mode = 'one';
  let games = [new Game()]; // one per board
  let players = games[0].players; // everyone who plays, on whichever board
  let state = 'ready'; // ready, playing, paused, over
  let last = 0;
  let inputs = []; // per player: side keys now down (latest last), repeat timer, finger on the field

  // Storage can be blocked by browser settings; the game works without it.
  try {
    for (const n of Object.keys(best)) best[n] = Number(localStorage.getItem(BEST_KEYS[n])) || 0;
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

  // With two players on one board, the falling pieces and their landing outlines carry the player's number.
  function playerNumber(player, x, y, color) {
    if (mode !== 'team') return;
    ctx.fillStyle = color;
    ctx.fillText(player.index + 1, x + CELL / 2, y + CELL / 2 + 3);
  }

  function drawBoards() {
    ctx.clearRect(0, 0, board.width, board.height);
    games.forEach((game, i) => {
      ctx.save();
      ctx.translate(i * (game.cols + GAP) * CELL, 0);
      drawGame(game);
      ctx.restore();
    });
    if (games.length === 2) {
      const left = games[0].cols * CELL;
      ctx.fillStyle = '#343b4d';
      ctx.fillRect(left, 0, GAP * CELL, board.height);
      ctx.fillStyle = '#12151c';
      ctx.fillRect(left + 4, 0, GAP * CELL - 8, board.height);
    }
  }

  function drawGame(game) {
    ctx.strokeStyle = '#252b39';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 1; x < game.cols; x++) { ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, board.height); }
    for (let y = 1; y < ROWS - HIDDEN; y++) { ctx.moveTo(0, y * CELL); ctx.lineTo(game.cols * CELL, y * CELL); }
    ctx.stroke();

    game.board.forEach((row, y) => row.forEach((type, x) => {
      if (type) block(ctx, x * CELL, (y - HIDDEN) * CELL, CELL, COLORS[type]);
    }));
    if (state === 'ready') return;

    // A red bar as high as the rows about to come in.
    const warning = Math.min(game.incoming, ROWS - HIDDEN) * CELL;
    ctx.fillStyle = '#ff4d4f';
    ctx.fillRect(0, board.height - warning, 14, warning);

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
    drawBoards();
    const [one, two] = players;
    const next = (player, count) => (state === 'ready' ? [] : player.queue.slice(0, count));
    drawPreview($('hold'), one.hold ? [one.hold] : [], !one.canHold);
    if (two) {
      drawPreview($('hold2'), two.hold ? [two.hold] : [], !two.canHold);
      drawPreview($('nextLeft'), next(one, 1));
      drawPreview($('next'), next(two, 1));
    } else {
      drawPreview($('next'), next(one, 3));
    }
    const [game, second] = games;
    $('score').textContent = game.score.toLocaleString();
    $('best').textContent = Math.max(best[mode] || 0, game.score).toLocaleString();
    $('level').textContent = game.level;
    $('lines').textContent = game.lines;
    if (second) {
      $('score2').textContent = second.score.toLocaleString();
      $('lines2').textContent = second.lines;
    }
  }

  function saveBest() {
    if (mode === 'versus' || games[0].score <= best[mode]) return;
    best[mode] = games[0].score;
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
    inputs = players.map(() => ({ held: [], repeatTimer: 0, touch: null }));
    for (const player of players) player.softDrop = false;
  }

  // Random numbers that are the same for every board, so both players get the same pieces.
  function sharedRandom() {
    const numbers = [];
    return () => {
      let i = 0;
      return () => {
        if (i === numbers.length) numbers.push(Math.random());
        return numbers[i++];
      };
    };
  }

  function newGame(newMode) {
    saveBest();
    mode = newMode;
    if (mode === 'versus') {
      const random = sharedRandom();
      games = [new Game({ random: random() }), new Game({ random: random() })];
    } else {
      games = [new Game({ players: mode === 'team' ? 2 : 1 })];
    }
    players = games.flatMap((game) => game.players);
    for (const game of games) game.onLock = (lines) => music.landed(lines);
    if (mode === 'versus') {
      const [a, b] = games;
      const send = (game) => (rows) => {
        game.incoming += rows;
        music.warning();
      };
      a.onAttack = send(b);
      b.onAttack = send(a);
    }
    document.body.classList.toggle('two', players.length === 2);
    document.body.classList.toggle('versus', mode === 'versus');
    const cols = totalCols();
    document.body.style.setProperty('--tall', (ROWS - HIDDEN) / cols);
    board.width = cols * CELL;
    $('next').height = players.length === 2 ? 80 : 240;
    releaseInputs();
  }

  function totalCols() {
    return games.reduce((sum, game) => sum + game.cols, (games.length - 1) * GAP);
  }

  function start(newMode = mode) {
    newGame(newMode);
    music.level = 1;
    music.start();
    resume();
  }

  // Back to the first screen, to change the kind of game.
  function menu() {
    music.stop();
    newGame(mode);
    state = 'ready';
    show('Falling Blocks', TOUCH ? 'Tap to start' : 'Press 1, 2 or 3 to start');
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
      players[i].move(dx);
    },
    up(i) { inputs[i].held = inputs[i].held.filter((d) => d !== dx); },
  });
  const LEFT = side(-1);
  const RIGHT = side(1);
  const SOFT = {
    down(i) { players[i].softDrop = true; },
    up(i) { players[i].softDrop = false; },
  };
  const TURN = { down(i) { players[i].rotate(1); } };
  const TURN_BACK = { down(i) { players[i].rotate(-1); } };
  const DROP = { down(i) { players[i].hardDrop(); } };
  const HOLD = { down(i) { players[i].holdPiece(); } };

  // For each number of players: the keys of every player.
  const PLAYER_KEYS = {
    1: [{
      ArrowLeft: LEFT, ArrowRight: RIGHT, ArrowDown: SOFT, ArrowUp: TURN, KeyX: TURN, KeyZ: TURN_BACK,
      Space: DROP, KeyC: HOLD, ShiftLeft: HOLD, ShiftRight: HOLD,
    }],
    2: [
      { KeyA: LEFT, KeyD: RIGHT, KeyS: SOFT, KeyW: TURN, Space: DROP, KeyQ: HOLD },
      { ArrowLeft: LEFT, ArrowRight: RIGHT, ArrowDown: SOFT, ArrowUp: TURN, Slash: DROP, Period: HOLD },
    ],
  };

  const keys = () => PLAYER_KEYS[players.length];

  const chooseMode = (newMode) => { if (state === 'ready' || state === 'over') start(newMode); };
  const GAME_KEYS = {
    Enter: primary,
    Digit1: () => chooseMode('one'),
    Numpad1: () => chooseMode('one'),
    Digit2: () => chooseMode('team'),
    Numpad2: () => chooseMode('team'),
    Digit3: () => chooseMode('versus'),
    Numpad3: () => chooseMode('versus'),
    KeyM: () => setMuted(!music.muted),
    // With two players R is next to player 1's keys, so it works only after a pause.
    KeyR: () => { if (state === 'paused' || state === 'over' || (state === 'playing' && mode === 'one')) start(); },
    KeyP: togglePause,
    Escape: togglePause,
  };

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return; // leave browser shortcuts alone
    if (e.target.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space')) return;
    const player = keys().findIndex((map) => map[e.code]);
    if (!GAME_KEYS[e.code] && player < 0) return;
    e.preventDefault();
    if (e.repeat) return;
    if (GAME_KEYS[e.code]) GAME_KEYS[e.code]();
    else if (state === 'playing') keys()[player][e.code].down(player);
  });

  document.addEventListener('keyup', (e) => {
    keys().forEach((map, i) => {
      if (inputs[i] && map[e.code] && map[e.code].up) map[e.code].up(i);
    });
  });

  // Swipe sideways to move, tap to rotate, drag down for soft drop, flick down for hard drop.
  // With two players, the half of the screen where a finger lands decides whose finger it is.
  board.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || state !== 'playing') return;
    const box = board.getBoundingClientRect();
    const i = players.length === 2 && e.clientX >= box.left + box.width / 2 ? 1 : 0;
    if (inputs[i].touch) return;
    inputs[i].touch = {
      id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, mode: null, piece: players[i].piece,
    };
  });

  // Calls fn with the player and the touch that this event continues, if there is one.
  function withTouch(e, fn) {
    const i = inputs.findIndex((input) => input.touch && input.touch.id === e.pointerId);
    if (i >= 0) fn(players[i], inputs[i].touch, inputs[i]);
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
      const cell = board.clientWidth / totalCols();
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
    const cell = board.clientWidth / totalCols();
    if (touch.mode === 'down' && ms < FLICK_MS && e.clientY - touch.y > cell) player.hardDrop();
  }));

  board.addEventListener('pointercancel', (e) => withTouch(e, endTouch));

  // No zooming by pinch or double tap. Safari ignores the viewport setting, so its gestures are
  // stopped here. If the page is zoomed anyway, nothing is stopped, so there is always a way back.
  const view = window.visualViewport;
  const zoomed = () => Boolean(view) && view.scale > 1.01;
  const stop = (e) => { if (e.cancelable && !zoomed()) e.preventDefault(); };
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, stop, { passive: false });
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) stop(e); }, { passive: false });
  // Stopping the end of a touch stops the double tap. Buttons need it for their click.
  document.addEventListener('touchend', (e) => { if (!e.target.closest('button')) stop(e); }, { passive: false });

  // A trackpad pinch and Ctrl with the wheel arrive here. Only the way back to normal size is open.
  document.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    const size = (view ? view.scale : 1) * (window.outerWidth / window.innerWidth);
    const back = e.deltaY > 0 ? size > 1.05 : size < 0.95;
    if (!back) e.preventDefault();
  }, { passive: false });

  // When the page got zoomed, setting the limits again makes the browser return to normal size.
  if (view) {
    const meta = document.querySelector('meta[name=viewport]');
    const normal = meta.content;
    let timer = 0;
    view.addEventListener('resize', () => {
      document.documentElement.classList.toggle('zoomed', zoomed());
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!zoomed()) return;
        meta.content = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1';
        setTimeout(() => { meta.content = normal; }, 300);
      }, 400);
    });
  }

  function onClick(id, action) {
    $(id).addEventListener('click', (e) => {
      if (e.detail) $(id).blur(); // after a click or tap, Space belongs to the game again
      action();
    });
  }
  onClick('play', () => chooseMode('one'));
  onClick('play2', () => chooseMode('team'));
  onClick('play3', () => chooseMode('versus'));
  onClick('continue', resume);
  onClick('restart', () => start());
  onClick('menu', menu);
  onClick('pause', togglePause);
  onClick('music', () => setMuted(!music.muted));
  onClick('holdButton', () => { if (state === 'playing') players[0].holdPiece(); });
  onClick('holdButton2', () => { if (state === 'playing') players[1].holdPiece(); });

  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  function repeatSideKeys(ms) {
    inputs.forEach((input, i) => {
      if (!input.held.length) return;
      input.repeatTimer += ms;
      while (input.repeatTimer >= REPEAT_MS) {
        input.repeatTimer -= REPEAT_MS;
        players[i].move(input.held[input.held.length - 1]);
      }
    });
  }

  function endGame() {
    state = 'over';
    music.stop();
    if (mode === 'versus') {
      const [a, b] = games;
      const title = a.over && b.over ? 'Draw' : `Player ${a.over ? 2 : 1} wins`;
      show(title, `Scores: ${a.score.toLocaleString()} and ${b.score.toLocaleString()}`);
      return;
    }
    const { score } = games[0];
    const record = score > best[mode];
    saveBest();
    show('Game over', `${record ? 'New best' : 'Score'}: ${score.toLocaleString()}`);
  }

  function frame(now) {
    const ms = Math.min(now - last, 100); // no jump after the tab was in the background
    last = now;
    if (state === 'playing') {
      repeatSideKeys(ms);
      for (const game of games) game.update(ms);
      // A drag down ends with its piece, so the next one does not race down too.
      inputs.forEach(({ touch }, i) => {
        if (touch && touch.mode === 'down' && players[i].piece !== touch.piece) players[i].softDrop = false;
      });
      music.level = Math.max(...games.map((game) => game.level));
      if (games.some((game) => game.over)) endGame();
    }
    draw();
    requestAnimationFrame(frame);
  }
  if (TOUCH) $('message').textContent = 'Tap to start';
  requestAnimationFrame(frame);
})();
