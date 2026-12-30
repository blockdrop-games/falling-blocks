// The page where the computer plays alone: every level at the same time, with its results.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined';
  const { Game, ROWS, COLS, HIDDEN } = node ? require('./engine.js') : root.Blocks;
  const { Bot, LEVELS } = node ? require('./bot.js') : root.Computer;
  const { seededRandom } = node ? require('./net.js') : root.Net;

  const RAMP = 2000; // block n brings n / RAMP grey rows, so that every game ends some time
  const REST_MS = 2000; // between two games
  const STEP_MS = 16;
  const clock = () => performance.now();

  // One level at its board. Game number n has the same blocks for every level.
  class Seat {
    constructor(level, { seed, junk }) {
      this.level = level;
      this.seed = seed;
      this.junk = junk;
      this.finished = []; // blocks placed in each finished game
      this.start();
    }

    start() {
      this.game = new Game({ random: seededRandom(this.seed + this.finished.length) });
      this.bot = new Bot(this.game, this.level);
      this.blocks = 0;
      this.ms = 0;
      this.sent = 0;
      this.fours = 0;
      this.thinking = 0;
      this.debt = 0;
      this.rest = REST_MS;
      this.game.onAttack = (rows) => { this.sent += rows; };
      this.game.onLock = (lines) => {
        this.blocks++;
        if (lines === 4) this.fours++;
        if (!this.junk) return;
        this.debt += this.blocks / RAMP;
        const rows = Math.floor(this.debt);
        this.debt -= rows;
        this.game.incoming += rows;
      };
    }

    step(ms) {
      if (this.game.over) {
        this.rest -= ms;
        if (this.rest <= 0) this.start();
        return;
      }
      const before = clock();
      this.bot.update(ms);
      this.thinking += clock() - before;
      this.game.update(ms);
      this.ms += ms;
      if (this.game.over) this.finished.push(this.blocks);
    }

    // Empty cells with a filled one somewhere above.
    get holes() {
      let holes = 0;
      for (let x = 0; x < COLS; x++) {
        let covered = false;
        for (let y = 0; y < ROWS; y++) {
          if (this.game.board[y][x]) covered = true;
          else if (covered) holes++;
        }
      }
      return holes;
    }

    results() {
      const { finished, blocks, ms } = this;
      const per = (n, d, digits) => (d ? (n / d).toFixed(digits) : '–');
      return {
        blocks: String(blocks),
        lines: String(this.game.lines),
        fours: String(this.fours),
        holes: String(this.holes),
        speed: per(blocks, ms / 1000, 1),
        sent: per(this.sent, ms / 60000, 1),
        thinking: per(this.thinking, blocks, 1),
        games: String(finished.length),
        average: per(finished.reduce((a, b) => a + b, 0), finished.length, 0),
      };
    }
  }

  if (node) { module.exports = { Seat, STEP_MS }; return; }

  const COLORS = { I: '#35c4dc', J: '#4a78e8', L: '#f08a35', O: '#f2c230', S: '#52bd5a', T: '#a862dc', Z: '#e5484d', X: '#7b8499' };
  const CELL = 24; // canvas px
  const BUDGET_MS = 12; // work per picture; a slow device plays slower instead of freezing
  const $ = (id) => document.getElementById(id);
  const names = Object.keys(LEVELS);
  const canvases = names.map((name) => document.querySelector(`canvas[data-level="${name}"]`));
  const cells = [...document.querySelectorAll('tr[data-result]')].map((row) => ({
    result: row.dataset.result,
    row: names.map(() => row.insertCell()),
  }));
  let seats = [];
  let paused = false;
  let last = 0;
  let owed = 0; // game time not played yet
  let nextNumbers = 0;

  function restart() {
    const seed = Math.floor(Math.random() * 4294967296);
    seats = names.map((name) => new Seat(name, { seed, junk: $('junk').checked }));
    owed = 0;
    nextNumbers = 0;
  }

  function draw(canvas, { game }) {
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, canvas.width, canvas.height);
    const block = (x, y, type) => {
      c.fillStyle = COLORS[type];
      c.fillRect(x * CELL + 1, (y - HIDDEN) * CELL + 1, CELL - 2, CELL - 2);
    };
    game.board.forEach((row, y) => row.forEach((type, x) => { if (type) block(x, y, type); }));
    const { m, x: px, y: py, type } = game.players[0].piece;
    m.forEach((row, y) => row.forEach((on, x) => { if (on) block(px + x, py + y, type); }));
    c.fillStyle = '#ff4d4f';
    c.fillRect(0, canvas.height - game.incoming * CELL, 5, game.incoming * CELL);
    if (!game.over) return;
    c.fillStyle = 'rgb(18 21 28 / .8)';
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#e8ebf2';
    c.font = '700 34px "Segoe UI", system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('Game over', canvas.width / 2, canvas.height / 2);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const ms = Math.min(now - last, 100);
    last = now;
    if (!paused) owed += ms * Number($('speed').value);
    const end = clock() + BUDGET_MS;
    while (owed >= STEP_MS) {
      if (clock() > end) { owed = 0; break; }
      for (const seat of seats) seat.step(STEP_MS); // all together, so nobody gets more time
      owed -= STEP_MS;
    }
    seats.forEach((seat, i) => draw(canvases[i], seat));
    if (now < nextNumbers) return;
    nextNumbers = now + 250; // numbers that change faster cannot be read
    const results = seats.map((seat) => seat.results());
    for (const { result, row } of cells) row.forEach((cell, i) => { cell.textContent = results[i][result]; });
  }

  $('pause').addEventListener('click', () => {
    paused = !paused;
    $('pause').textContent = paused ? 'Continue' : 'Pause';
  });
  $('restart').addEventListener('click', restart);
  $('junk').addEventListener('change', restart); // results with and without grey rows do not mix
  restart();
  requestAnimationFrame(frame);
})(this);
