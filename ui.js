// Drawing, keyboard, touch and game loop. The rules are in engine.js.
(function () {
  'use strict';
  const { Game, ROWS, COLS, HIDDEN, toMatrix } = Blocks;
  const COLORS = { I: '#35c4dc', J: '#4a78e8', L: '#f08a35', O: '#f2c230', S: '#52bd5a', T: '#a862dc', Z: '#e5484d', X: '#7b8499' }; // X: rows from the other player
  const CELL = 72; // canvas px; the page scales the canvas
  const GAP = 1; // columns between two boards
  const REPEAT_DELAY = 160; // ms a side key is held before it repeats
  const REPEAT_MS = 40;
  const DRAG_START = 12; // px a finger travels before a tap becomes a swipe
  const TAP_MS = 300;
  const FLICK_MS = 250;
  // Some people get dizzy from moving pictures and switch them off on their device.
  const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TOUCH = matchMedia('(pointer: coarse)').matches;
  // The game's first name. Changing these keys would lose the saved best score.
  const BEST_KEYS = {
    one: 'tetris.best', team: 'tetris.best2', oneSteady: 'falling-blocks.best-steady', teamSteady: 'falling-blocks.best2-steady',
  }; // two boards: the winner counts, not the score
  const MUTED_KEY = 'tetris.muted';
  const LEVEL_KEY = 'falling-blocks.level';
  const STEADY_KEY = 'falling-blocks.steady';
  const TIPS_KEY = 'falling-blocks.tips';
  const NAME_KEY = 'falling-blocks.name';
  const PUBLIC_URL = 'https://blockdrop-games.github.io/falling-blocks/';
  const SEND_MS = 66; // how often the other device may get a new picture of the board
  const COUNTDOWN_MS = 3000;

  const $ = (id) => document.getElementById(id);
  const board = $('board');
  const ctx = board.getContext('2d');

  const music = new Music();
  const scores = new Top.Scores();
  const best = { one: 0, team: 0, oneSteady: 0, teamSteady: 0 };
  let steady = false; // the choice for the next game: the level stays the same
  // one: one player. team: two players on one board. versus: two boards, the last one playing wins.
  // online: like versus, but the other board is on another device.
  // computer: like versus, but the computer plays the other board. Both show it in the small frame.
  // tips: one player, and the computer shows where it would put the piece.
  let mode = 'one';
  let games = [new Game()]; // one per board
  let players = games[0].players; // everyone who plays, on whichever board
  let shows = []; // fireworks, one per board
  let state = 'ready'; // ready, lobby, countdown, playing, paused, over
  let last = 0;
  let inputs = []; // per player: side keys now down (latest last), repeat timer, finger on the field

  // Playing on two devices
  let link = null;
  let rival = null; // the latest picture of the other board
  let countdownEnd = 0;

  // Playing against the computer
  let bot = null;
  let level = 'easy';

  // Playing with tips
  let coach = null;
  let tipsOn = true;

  let lastSent = { time: 0, text: '' };
  let inviteUrl = '';

  // Storage can be blocked by browser settings; the game works without it.
  try {
    for (const n of Object.keys(best)) best[n] = Number(localStorage.getItem(BEST_KEYS[n])) || 0;
    setMuted(localStorage.getItem(MUTED_KEY) === '1');
    setTips(localStorage.getItem(TIPS_KEY) !== '0');
    setSteady(localStorage.getItem(STEADY_KEY) === '1');
    if (localStorage.getItem(LEVEL_KEY) in Computer.LEVELS) level = localStorage.getItem(LEVEL_KEY);
  } catch {}

  function setMuted(muted) {
    music.setMuted(muted);
    $('music').textContent = `Sound: ${muted ? 'off' : 'on'}`;
    try { localStorage.setItem(MUTED_KEY, muted ? '1' : '0'); } catch {}
  }

  function setSteady(on) {
    steady = on;
    $('steady').textContent = on ? 'Level: stays at 1' : 'Level: goes up (hard)';
    try { localStorage.setItem(STEADY_KEY, on ? '1' : '0'); } catch {}
  }

  function changeSteady() {
    if ($('overlay').hidden || $('modes').hidden) return; // only on the start screen
    setSteady(!steady);
    if (state === 'ready') newGame(mode); // shows the best score of this kind of game
  }

  function setTips(on) {
    tipsOn = on;
    $('tips').textContent = `Tips: ${on ? 'on' : 'off'}`;
    try { localStorage.setItem(TIPS_KEY, on ? '1' : '0'); } catch {}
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
      drawGame(game, shows[i]);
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

  function drawGame(game, show) {
    ctx.strokeStyle = '#252b39';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 1; x < game.cols; x++) { ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, board.height); }
    for (let y = 1; y < ROWS - HIDDEN; y++) { ctx.moveTo(0, y * CELL); ctx.lineTo(game.cols * CELL, y * CELL); }
    ctx.stroke();

    game.board.forEach((row, y) => row.forEach((type, x) => {
      if (type) block(ctx, x * CELL, (y - HIDDEN) * CELL, CELL, COLORS[type]);
    }));
    if (state === 'ready' || state === 'lobby') return;
    if (show) show.draw(ctx, CELL); // behind the falling pieces, so those stay easy to see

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
      drawTip(); // over the landing outline, which may be in the same place
    }
    for (const player of game.players) {
      each(player.piece, player.piece.y, (x, y) => {
        block(ctx, x, y, CELL, COLORS[player.piece.type]);
        playerNumber(player, x, y, '#12151c');
      });
    }
  }

  const currentTip = () => (coach && tipsOn && state !== 'ready' ? coach.tip : null);

  // White and dashed, so it cannot be taken for the landing outline in the colour of the piece.
  function drawTip() {
    const tip = currentTip();
    if (!tip) return;
    ctx.save();
    ctx.fillStyle = 'rgb(255 255 255 / .35)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 9]);
    for (const cell of tip.cells) {
      const x = (cell % COLS) * CELL;
      const y = (Math.floor(cell / COLS) - HIDDEN) * CELL;
      ctx.fillRect(x + 3, y + 3, CELL - 6, CELL - 6);
      ctx.strokeRect(x + 5, y + 5, CELL - 10, CELL - 10);
    }
    if (tip.swap) {
      const middle = board.width / 2;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(middle - 250, 5 * CELL, 500, 84);
      ctx.fillStyle = '#12151c';
      ctx.fillText(TOUCH ? 'Better: tap Hold' : 'Better: Hold (C)', middle, 5 * CELL + 45);
    }
    ctx.restore();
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

  function drawRival() {
    const canvas = $('rival');
    const c = canvas.getContext('2d');
    const size = canvas.width / COLS;
    c.clearRect(0, 0, canvas.width, canvas.height);
    if (bot) rival = Net.encodeBoard(bot.game);
    if (bot) $('rivalName').textContent = 'Computer';
    else $('rivalName').textContent = link && link.silent ? 'No signal…' : 'Other player';
    $('rivalScore').textContent = (rival ? rival.score : 0).toLocaleString();
    if (!rival) return;
    [...rival.cells].forEach((cell, i) => {
      const y = Math.floor(i / COLS) - HIDDEN;
      if (cell !== '.' && y >= 0) block(c, (i % COLS) * size, y * size, size, COLORS[cell.toUpperCase()]);
    });
    c.fillStyle = '#ff4d4f';
    c.fillRect(0, canvas.height - rival.incoming * size, 6, rival.incoming * size);
  }

  function draw() {
    drawBoards();
    if (framed()) drawRival();
    const [one, two] = players;
    const next = (player, count) => (state === 'ready' || state === 'lobby' ? [] : player.queue.slice(0, count));
    drawPreview($('hold'), one.hold ? [one.hold] : [], !one.canHold);
    if (two) {
      drawPreview($('hold2'), two.hold ? [two.hold] : [], !two.canHold);
      drawPreview($('nextLeft'), next(one, 1));
      drawPreview($('next'), next(two, 1));
    } else {
      drawPreview($('next'), next(one, 3));
    }
    const tip = currentTip();
    const holdNow = Boolean(tip && tip.swap);
    $('holdTitle').textContent = holdNow ? 'Hold now' : 'Hold';
    $('holdButton').classList.toggle('now', holdNow);
    const [game, second] = games;
    $('score').textContent = game.score.toLocaleString();
    $('best').textContent = Math.max(best[bestName()] || 0, game.score).toLocaleString();
    $('level').textContent = game.level;
    $('lines').textContent = game.lines;
    if (second) {
      $('score2').textContent = second.score.toLocaleString();
      $('lines2').textContent = second.lines;
    }
  }

  // A game that never gets faster is easier, so it has a best score of its own.
  const bestName = () => mode + (games[0].steady ? 'Steady' : '');

  function saveBest() {
    const name = bestName();
    if (!(name in best) || games[0].score <= best[name]) return;
    best[name] = games[0].score;
    try { localStorage.setItem(BEST_KEYS[name], best[name]); } catch {}
  }

  const framed = () => mode === 'online' || mode === 'computer';

  const SECTIONS = ['modes', 'levels', 'pauseButtons', 'invite', 'lobby', 'rematch', 'submit', 'scores'];

  function show(title, message, section) {
    $('title').textContent = title;
    $('message').textContent = message;
    for (const id of SECTIONS) $(id).hidden = id !== section;
    $('overlay').dataset.section = section || '';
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

  function newGame(newMode, seed, calm = steady) {
    saveBest();
    mode = newMode;
    bot = null;
    let other = null; // the computer's board
    if (mode === 'versus') {
      const random = sharedRandom();
      games = [new Game({ random: random(), steady: calm }), new Game({ random: random(), steady: calm })];
    } else if (mode === 'online') {
      games = [new Game({ random: Net.seededRandom(seed), steady: calm })];
    } else if (mode === 'computer') {
      const random = sharedRandom();
      games = [new Game({ random: random(), steady: calm })];
      other = new Game({ random: random(), steady: calm });
      bot = new Computer.Bot(other, level);
    } else {
      games = [new Game({ players: mode === 'team' ? 2 : 1, steady: calm })];
    }
    players = games.flatMap((game) => game.players);
    shows = games.map((game) => new Show.Fireworks(game.cols, ROWS - HIDDEN));
    games.forEach((game, i) => {
      game.onLock = (lines) => {
        music.landed(lines);
        if (coach) coach.landed();
        if (!CALM) shows[i].launch(lines);
      };
    });
    if (mode === 'online') games[0].onAttack = (rows) => link.send({ type: 'attack', rows });
    if (mode === 'versus') {
      const [a, b] = games;
      const send = (game) => (rows) => {
        game.incoming += rows;
        music.warning();
      };
      a.onAttack = send(b);
      b.onAttack = send(a);
    }
    if (bot) {
      const [game] = games;
      game.onAttack = (rows) => { other.incoming += rows; };
      other.onAttack = (rows) => { game.incoming += rows; music.warning(); };
    }
    coach = mode === 'tips' ? new Computer.Coach(players[0]) : null;
    document.body.classList.toggle('tips', mode === 'tips');
    document.body.classList.toggle('two', players.length === 2);
    document.body.classList.toggle('versus', mode === 'versus');
    document.body.classList.toggle('framed', framed());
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
    if (mode === 'one') refreshScores(); // to know at the end whether the score is in the top 10
    music.level = 1;
    music.start();
    resume();
  }

  // Back to the first screen, to change the kind of game.
  function menu(title = 'Falling Blocks', message = TOUCH ? 'Tap to start' : 'Press a number from 1 to 7') {
    if (link) link.leave();
    link = null;
    music.stop();
    newGame(framed() || mode === 'tips' ? 'one' : mode);
    state = 'ready';
    show(title, message, 'modes');
  }

  // ---- Against the computer ----

  const choosing = () => !$('overlay').hidden && !$('levels').hidden;

  function chooseLevel() {
    for (const name of Object.keys(Computer.LEVELS)) $(name).classList.toggle('quiet', name !== level);
    show('Computer', TOUCH ? 'How good should it be?' : 'Press 1, 2, 3 or 4', 'levels');
  }

  function startLevel(name) {
    level = name;
    try { localStorage.setItem(LEVEL_KEY, level); } catch {}
    start('computer');
  }

  // ---- Top scores ----

  function refreshScores() {
    return scores.enabled ? scores.load().catch(() => null) : null;
  }

  async function showScores(mine) {
    $('scoreList').replaceChildren();
    show('Top 10', 'Loading…', 'scores');
    let list = null;
    try { list = await scores.load(); } catch {}
    if ($('scores').hidden) return; // closed meanwhile
    if (!list) { $('message').textContent = 'The top scores cannot be reached'; return; }
    $('message').textContent = list.length ? 'One player, everyone in the world' : 'No scores yet. Be the first!';
    $('scoreList').replaceChildren(...list.map((entry) => {
      const row = document.createElement('li');
      row.classList.toggle('mine', entry.id === mine);
      for (const text of [entry.name, entry.score.toLocaleString()]) {
        const part = document.createElement('span');
        part.textContent = text;
        row.append(part);
      }
      return row;
    }));
  }

  async function submitScore() {
    const name = Top.cleanName($('nameInput').value);
    if (!name) { $('message').textContent = 'Type a nickname first'; return; }
    const [{ score, lines }] = games;
    $('nameInput').blur();
    $('saveScore').disabled = true;
    $('message').textContent = 'Saving…';
    try {
      const id = await scores.save(name, score, lines);
      try { localStorage.setItem(NAME_KEY, name); } catch {}
      if (!$('submit').hidden) showScores(id);
    } catch {
      $('message').textContent = 'The score could not be saved. Try again';
    } finally {
      $('saveScore').disabled = false;
    }
  }

  // ---- Two devices ----

  // The two libraries are only needed here, so they load when someone wants to play this way.
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error(src)); };
      document.body.append(script);
    });
  }

  const PROBLEMS = {
    left: 'The other player left',
    lost: 'The connection was lost',
    'no-game': 'No game found with this code',
    'no-service': 'The connection service cannot be reached',
    'no-connection': 'The devices could not connect. The same Wi-Fi may help',
  };

  // Without a code this device opens a game and waits; with one it joins that game.
  async function openLobby(code) {
    if (link) link.leave();
    link = null;
    music.unlock();
    state = 'lobby';
    $('host').hidden = true;
    show('Two devices', code ? 'Connecting…' : 'Opening a game…', 'lobby');
    try {
      await Promise.all([loadScript('lib/peerjs.min.js'), loadScript('lib/qrcode.js')]);
    } catch {
      if (state === 'lobby' && !link) $('message').textContent = PROBLEMS['no-service'];
      return;
    }
    if (state !== 'lobby' || link) return; // the player went back meanwhile
    const mine = new Net.Link(window.Peer, ROWS * COLS, {
      code: (newCode) => { if (link === mine) showCode(newCode); },
      open: (isHost) => { if (link === mine && isHost) startRound(); },
      message: (message) => { if (link === mine) receive(message); },
      closed: (reason) => {
        if (link !== mine) return;
        link = null;
        if (state === 'lobby') {
          $('host').hidden = true;
          $('message').textContent = PROBLEMS[reason];
        } else {
          menu(PROBLEMS[reason], 'Choose a game');
        }
      },
    });
    link = mine;
    if (code) link.join(code);
    else link.host();
  }

  function showCode(code) {
    const page = location.protocol.startsWith('http') ? location.origin + location.pathname : PUBLIC_URL;
    inviteUrl = `${page}?join=${code}`;
    const qr = qrcode(0, 'M');
    qr.addData(inviteUrl);
    qr.make();
    $('joinQr').src = qr.createDataURL(6, 24);
    $('code').textContent = code;
    $('share').textContent = 'Share link';
    $('host').hidden = false;
    $('message').textContent = 'Scan this with the other device';
  }

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Falling Blocks', url: inviteUrl });
      } else {
        await navigator.clipboard.writeText(inviteUrl);
        $('share').textContent = 'Link copied';
      }
    } catch (error) {
      if (error.name !== 'AbortError') $('message').textContent = inviteUrl;
    }
  }

  // The device that opened the game chooses the pieces and the kind of level, and starts every round.
  function startRound() {
    const seed = Math.floor(Math.random() * 4294967296);
    link.send({ type: 'start', seed, steady });
    beginRound(seed, steady);
  }

  function beginRound(seed, calm) {
    music.stop();
    newGame('online', seed, calm);
    rival = null;
    link.paused = false;
    lastSent = { time: 0, text: '' };
    state = 'countdown';
    countdownEnd = performance.now() + COUNTDOWN_MS;
    show('3', 'Get ready');
  }

  function again() {
    if (state === 'over' && mode === 'computer') { start(); return; }
    if (state !== 'over' || !link) return;
    if (link.isHost) startRound();
    else link.send({ type: 'again' });
  }

  function receive(message) {
    const [game] = games;
    const running = mode === 'online' && (state === 'playing' || state === 'paused');
    switch (message.type) {
      case 'start':
        if (!link.isHost) beginRound(message.seed, message.steady);
        break;
      case 'again':
        if (link.isHost) again();
        break;
      case 'board':
        if (mode === 'online') rival = message;
        break;
      case 'attack':
        if (!running) break;
        game.incoming = Math.min(game.incoming + message.rows, 20);
        music.warning();
        break;
      case 'over':
        if (running) endOnline('You win');
        else if (state === 'over') endOnline('Draw');
        break;
      case 'pause':
        if (state === 'playing') pause('The other player paused the game');
        break;
      case 'resume':
        if (state !== 'paused') break;
        if (document.hidden) link.send({ type: 'pause' });
        else resume();
        break;
      default:
    }
  }

  function sendBoard(now) {
    if (now - lastSent.time < SEND_MS) return;
    const message = Net.encodeBoard(games[0]);
    const text = JSON.stringify(message);
    if (text === lastSent.text) return;
    lastSent = { time: now, text };
    link.send(message);
  }

  function endOnline(title) {
    state = 'over';
    music.stop();
    const theirs = rival ? rival.score : 0;
    $('otherLevel').hidden = true;
    show(title, `You: ${games[0].score.toLocaleString()}, other player: ${theirs.toLocaleString()}`, 'rematch');
  }

  // ---- Starting, pausing ----

  function resume() {
    releaseInputs();
    state = 'playing';
    if (link) link.paused = false;
    music.resume();
    $('overlay').hidden = true;
  }

  function pause(message = TOUCH ? 'Tap Continue to go on' : 'Press P or Enter to continue') {
    if (state !== 'playing') return;
    state = 'paused';
    music.pause();
    releaseInputs();
    if (link) link.paused = true;
    $('restart').hidden = mode === 'online';
    $('menu').textContent = mode === 'online' ? 'Leave the game' : 'Change players';
    show('Paused', message, 'pauseButtons');
  }

  // This player pauses or continues; on two devices the other one follows.
  function pauseBoth() {
    if (state !== 'playing') return;
    if (link) link.send({ type: 'pause' });
    pause();
  }

  function continueBoth() {
    if (link) link.send({ type: 'resume' });
    resume();
  }

  function togglePause() {
    if (state === 'lobby' || choosing()) menu();
    else if (state === 'paused') continueBoth();
    else pauseBoth();
  }

  function primary() {
    if (choosing()) startLevel(level);
    else if (state === 'paused') continueBoth();
    else if (framed()) again();
    else if (state === 'ready' || state === 'over') start();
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

  const chooseMode = (newMode) => {
    if (state !== 'ready' && (state !== 'over' || framed())) return;
    if (newMode === 'watch') location.href = 'watch.html';
    else if (newMode === 'online') openLobby();
    else if (newMode === 'computer') chooseLevel();
    else start(newMode);
  };
  // The numbers choose a game, or a level while the levels are shown.
  const number = (newMode, name) => () => {
    if (!choosing()) chooseMode(newMode);
    else if (name) startLevel(name);
  };
  const GAME_KEYS = {
    Enter: primary,
    Digit1: number('one', 'easy'),
    Numpad1: number('one', 'easy'),
    Digit2: number('team', 'medium'),
    Numpad2: number('team', 'medium'),
    Digit3: number('versus', 'hard'),
    Numpad3: number('versus', 'hard'),
    Digit4: number('online', 'expert'),
    Numpad4: number('online', 'expert'),
    Digit5: number('computer'),
    Numpad5: number('computer'),
    Digit6: number('tips'),
    Numpad6: number('tips'),
    Digit7: number('watch'),
    Numpad7: number('watch'),
    KeyL: changeSteady,
    KeyT: () => { if (mode === 'tips') setTips(!tipsOn); },
    KeyM: () => setMuted(!music.muted),
    // On two devices only a finished round can be restarted, by both. With two players R is next to player 1's keys, so it works only after a pause.
    KeyR: () => { if (mode !== 'online' && (state === 'paused' || state === 'over' || (state === 'playing' && players.length === 1)) && !choosing()) start(); },
    KeyP: togglePause,
    Escape: togglePause,
  };

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return; // leave browser shortcuts alone
    if (e.target.tagName === 'INPUT' && e.code !== 'Escape') return;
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
    // The latest finger counts. An older one may be a resting thumb, or its end got lost.
    if (inputs[i].touch) endTouch(players[i], inputs[i].touch, inputs[i]);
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
  // Stopping the end of a touch stops the double tap. Buttons and the code box need it.
  document.addEventListener('touchend', (e) => { if (!e.target.closest('button, input')) stop(e); }, { passive: false });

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
  onClick('play4', () => chooseMode('online'));
  onClick('play5', () => chooseMode('computer'));
  onClick('steady', changeSteady);
  onClick('play6', () => chooseMode('tips'));
  onClick('tips', () => setTips(!tipsOn));
  for (const name of Object.keys(Computer.LEVELS)) onClick(name, () => startLevel(name));
  onClick('watch', () => chooseMode('watch'));
  onClick('closeLevels', () => menu());
  onClick('otherLevel', chooseLevel);
  onClick('continue', continueBoth);
  onClick('restart', () => start());
  onClick('menu', () => menu());
  onClick('leaveLobby', () => menu());
  onClick('leaveOnline', () => menu());
  onClick('again', again);
  onClick('showScores', () => showScores());
  onClick('closeScores', () => menu());
  onClick('skipScore', () => show('Game over', $('message').textContent, 'modes'));
  $('submit').addEventListener('submit', (e) => {
    e.preventDefault();
    submitScore();
  });
  onClick('share', share);
  $('joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = Net.readCode($('codeInput').value);
    if (!code) { $('message').textContent = 'The code has 5 letters or digits'; return; }
    $('codeInput').blur(); // puts the phone's keyboard away
    openLobby(code);
  });
  onClick('pause', togglePause);
  onClick('music', () => setMuted(!music.muted));
  onClick('holdButton', () => { if (state === 'playing') players[0].holdPiece(); });
  onClick('holdButton2', () => { if (state === 'playing') players[1].holdPiece(); });

  // On two devices only leaving the page pauses, because it stops the other player too.
  window.addEventListener('blur', () => { if (mode === 'online') releaseInputs(); else pauseBoth(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseBoth();
    else if (link) link.wake();
  });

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
    if (mode === 'online') {
      lastSent.time = 0;
      sendBoard(performance.now());
      if (link) link.send({ type: 'over' });
      if (link) endOnline('You lose'); // sending can show that the connection is gone
      return;
    }
    if (mode === 'computer') {
      const [mine, other] = [games[0], bot.game];
      const title = mine.over && other.over ? 'Draw' : `You ${mine.over ? 'lose' : 'win'}`;
      $('otherLevel').hidden = false;
      show(title, `You: ${mine.score.toLocaleString()}, computer (${level}): ${other.score.toLocaleString()}`, 'rematch');
      return;
    }
    if (mode === 'versus') {
      const [a, b] = games;
      const title = a.over && b.over ? 'Draw' : `Player ${a.over ? 2 : 1} wins`;
      show(title, `Scores: ${a.score.toLocaleString()} and ${b.score.toLocaleString()}`, 'modes');
      return;
    }
    const { score } = games[0];
    if (mode === 'tips') { // no best score, because the computer helped
      show('Game over', `Score: ${score.toLocaleString()}. You followed ${coach.followed} of ${coach.given} tips`, 'modes');
      return;
    }
    const record = score > best[bestName()];
    saveBest();
    const text = `${record ? 'New best' : 'Score'}: ${score.toLocaleString()}`;
    if (mode === 'one' && !games[0].steady && scores.qualifies(score)) show('Top 10!', text, 'submit');
    else show('Game over', text, 'modes');
  }

  function frame(now) {
    requestAnimationFrame(frame); // first, so that no error can stop the game for good
    const ms = Math.min(now - last, 100); // no jump after the tab was in the background
    last = now;
    if (state === 'countdown') {
      const left = Math.ceil((countdownEnd - now) / 1000);
      if (left > 0) {
        $('title').textContent = left;
      } else {
        music.level = 1;
        music.start();
        resume();
      }
    }
    if (state === 'playing') {
      repeatSideKeys(ms);
      for (const game of games) game.update(ms);
      if (coach) coach.update();
      if (bot) {
        bot.update(ms);
        bot.game.update(ms);
      }
      // A drag down ends with its piece, so the next one does not race down too.
      inputs.forEach(({ touch }, i) => {
        if (touch && touch.mode === 'down' && players[i].piece !== touch.piece) players[i].softDrop = false;
      });
      music.level = Math.max(...games.map((game) => game.level));
      if (mode === 'online') sendBoard(now);
      if (games.some((game) => game.over) || (bot && bot.game.over)) endGame();
    }
    if (state === 'playing' || state === 'over') for (const show of shows) show.update(ms);
    draw();
  }
  if (TOUCH) $('message').textContent = 'Tap to start';
  $('showScores').hidden = !scores.enabled;
  try { $('nameInput').value = localStorage.getItem(NAME_KEY) || ''; } catch {}

  newGame('one'); // with the remembered kind of level

  // Opened through an invitation. The tap on the button is needed for the sound.
  const invitation = Net.readCode(new URLSearchParams(location.search).get('join'));
  if (invitation) {
    show('Falling Blocks', 'You are invited to a game', 'invite');
    onClick('joinInvite', () => {
      try { history.replaceState(null, '', location.pathname); } catch {} // a reload must not join again
      openLobby(invitation);
    });
    onClick('noInvite', () => menu());
  }
  requestAnimationFrame(frame);
})();
