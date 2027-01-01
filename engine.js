// Game rules only: no drawing, no keyboard, no clock. Tested by engine.test.js.
(function (root) {
  'use strict';

  const COLS = 10;
  const TEAM_COLS = 16; // two players share one wider field
  const HIDDEN = 2; // rows above the visible field, where pieces appear
  const ROWS = 20 + HIDDEN;
  const LOCK_DELAY = 500; // ms a piece may rest before it locks
  const MAX_LOCK_RESETS = 15; // moves that may restart that delay, per row reached
  const SOFT_DROP_MS = 40;
  const LINE_SCORES = [0, 100, 300, 500, 800];
  const ATTACK = [0, 0, 1, 2, 4]; // rows sent to the other board, by lines cleared at once

  const SHAPES = {
    I: ['....', 'XXXX', '....', '....'],
    J: ['X..', 'XXX', '...'],
    L: ['..X', 'XXX', '...'],
    O: ['XX', 'XX'],
    S: ['.XX', 'XX.', '...'],
    T: ['.X.', 'XXX', '...'],
    Z: ['XX.', '.XX', '...'],
  };

  // Standard (SRS) wall kicks, written with y pointing up. Key: from + to rotation.
  const A = [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]];
  const B = [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]];
  const C = [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]];
  const D = [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]];
  const KICKS = { '01': A, '21': A, '10': B, '12': B, '23': C, '03': C, '32': D, '30': D };
  const E = [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]];
  const F = [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]];
  const G = [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]];
  const H = [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]];
  const KICKS_I = { '01': E, '32': E, '10': F, '23': F, '12': G, '03': G, '21': H, '30': H };

  const toMatrix = (type) => SHAPES[type].map((r) => [...r].map((c) => c === 'X'));

  function rotated(m, dir) {
    const n = m.length;
    return m.map((row, y) => row.map((_, x) => (dir > 0 ? m[n - 1 - x][y] : m[x][n - 1 - y])));
  }

  // One player: the falling piece, the queue, the hold box and the timers.
  class Player {
    constructor(game, index) {
      this.game = game;
      this.index = index;
      this.bag = [];
      this.queue = [];
      this.hold = null;
      this.canHold = true;
      this.softDrop = false;
      this.piece = null;
    }

    // Each bag holds all seven pieces once, so no piece stays away for long.
    draw() {
      if (!this.bag.length) {
        this.bag = Object.keys(SHAPES);
        for (let i = this.bag.length - 1; i > 0; i--) {
          const j = Math.floor(this.game.random() * (i + 1));
          [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
        }
      }
      return this.bag.pop();
    }

    spawn(type) {
      const { game } = this;
      while (this.queue.length < 6) this.queue.push(this.draw());
      type = type || this.queue.shift();
      const m = toMatrix(type);
      const center = (game.cols * (2 * this.index + 1)) / (2 * game.playerCount);
      const home = Math.floor(center - m.length / 2);
      this.piece = { type, m, rot: 0, x: home, y: HIDDEN - 2 };
      this.fallTimer = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.lowest = this.piece.y;
      if (!this.fitsBoard(m, home, this.piece.y)) { game.over = true; return; }
      // If the other falling piece is in the way, start beside it.
      const free = [];
      for (let x = -2; x < game.cols; x++) if (this.fits(m, x, this.piece.y)) free.push(x);
      if (!free.length) { game.over = true; return; }
      this.piece.x = free.reduce((a, b) => (Math.abs(b - home) < Math.abs(a - home) ? b : a));
      // Come into view at once, as far as the stack allows.
      for (let i = 0; i < HIDDEN && this.canFall(); i++) this.stepDown();
    }

    // Room in the stack, ignoring the other falling piece.
    fitsBoard(m, px, py) {
      const { board, cols } = this.game;
      return m.every((row, y) => row.every((on, x) => {
        if (!on) return true;
        const bx = px + x, by = py + y;
        return bx >= 0 && bx < cols && by >= 0 && by < ROWS && !board[by][bx];
      }));
    }

    covers(bx, by) {
      const { m, x, y } = this.piece;
      return Boolean(m[by - y] && m[by - y][bx - x]);
    }

    fits(m, px, py) {
      if (!this.fitsBoard(m, px, py)) return false;
      return this.game.players.every((other) => other === this || !other.piece
        || !m.some((row, y) => row.some((on, x) => on && other.covers(px + x, py + y))));
    }

    canFall() {
      return this.fits(this.piece.m, this.piece.x, this.piece.y + 1);
    }

    // Resting on the stack or the floor. A piece on top of the other falling piece only waits.
    grounded() {
      return !this.fitsBoard(this.piece.m, this.piece.x, this.piece.y + 1);
    }

    resetLock() {
      if (this.lockTimer > 0 && this.lockResets < MAX_LOCK_RESETS) {
        this.lockTimer = 0;
        this.lockResets++;
      }
    }

    move(dx) {
      const p = this.piece;
      if (this.game.over || !this.fits(p.m, p.x + dx, p.y)) return false;
      p.x += dx;
      this.resetLock();
      return true;
    }

    rotate(dir) {
      const p = this.piece;
      if (this.game.over || p.type === 'O') return false;
      const m = rotated(p.m, dir);
      const to = (p.rot + dir + 4) % 4;
      const kicks = (p.type === 'I' ? KICKS_I : KICKS)[`${p.rot}${to}`];
      for (const [kx, ky] of kicks) {
        if (this.fits(m, p.x + kx, p.y - ky)) {
          p.m = m; p.rot = to; p.x += kx; p.y -= ky;
          this.resetLock();
          return true;
        }
      }
      return false;
    }

    stepDown() {
      this.piece.y++;
      if (this.piece.y > this.lowest) {
        this.lowest = this.piece.y;
        this.lockTimer = 0;
        this.lockResets = 0;
      }
    }

    ghostY() {
      let y = this.piece.y;
      while (this.fitsBoard(this.piece.m, this.piece.x, y + 1)) y++;
      return y;
    }

    // Stops on the other falling piece, if that is in the way, and does not lock there.
    hardDrop() {
      if (this.game.over) return;
      while (this.canFall()) {
        this.stepDown();
        this.game.score += 2;
      }
      if (this.grounded()) this.lock();
    }

    holdPiece() {
      if (this.game.over || !this.canHold) return false;
      const previous = this.hold;
      this.hold = this.piece.type;
      this.spawn(previous);
      this.canHold = false;
      return true;
    }

    lock() {
      if (!this.game.settle(this)) return;
      this.canHold = true;
      this.spawn();
    }

    // A line clear moved the stack down. A piece now inside it moves down with its surroundings.
    followStack(clearedRows) {
      const p = this.piece;
      if (this.fitsBoard(p.m, p.x, p.y)) return;
      const bottom = p.y + p.m.reduce((last, row, y) => (row.some(Boolean) ? y : last), 0);
      p.y += clearedRows.filter((row) => row > bottom).length;
      this.lowest = Math.max(this.lowest, p.y);
    }

    update(ms) {
      if (this.grounded()) {
        this.fallTimer = 0;
        this.lockTimer += ms;
        if (this.lockTimer >= LOCK_DELAY) this.lock();
        return;
      }
      const { gravity } = this.game;
      const step = this.softDrop ? Math.min(SOFT_DROP_MS, gravity) : gravity;
      this.fallTimer += ms;
      while (this.fallTimer >= step && this.canFall()) {
        this.fallTimer -= step;
        this.stepDown();
        if (this.softDrop) this.game.score += 1;
      }
      this.fallTimer = Math.min(this.fallTimer, step); // no rush after waiting on the other piece
    }
  }

  // The field and the score, shared by one or two players.
  class Game {
    // steady: the level stays at 1, so the pieces never fall faster.
    constructor({ players = 1, random = Math.random, steady = false } = {}) {
      this.random = random;
      this.steady = steady;
      this.playerCount = players;
      this.cols = players > 1 ? TEAM_COLS : COLS;
      this.board = Array.from({ length: ROWS }, () => Array(this.cols).fill(null));
      this.score = 0;
      this.lines = 0;
      this.over = false;
      this.incoming = 0; // rows sent by the other board, not yet in this one
      this.onAttack = null; // called with the number of rows to send to the other board
      this.onLock = null; // called with the number of lines cleared when a piece locks
      this.players = Array.from({ length: players }, (_, i) => new Player(this, i));
      this.players.forEach((p) => p.spawn());
    }

    get level() {
      return this.steady ? 1 : Math.floor(this.lines / 10) + 1;
    }

    // ms per row: 1000 at level 1, faster with every level
    get gravity() {
      const n = Math.min(this.level, 20) - 1;
      return Math.pow(0.8 - n * 0.007, n) * 1000;
    }

    // Adds a player's piece to the stack and clears full lines. False if that ended the game.
    settle(player) {
      const { m, x: px, y: py, type } = player.piece;
      let visible = false;
      m.forEach((row, y) => row.forEach((on, x) => {
        if (!on) return;
        this.board[py + y][px + x] = type;
        if (py + y >= HIDDEN) visible = true;
      }));
      if (!visible) {
        this.over = true;
        if (this.onLock) this.onLock(0);
        return false;
      }

      const full = [];
      this.board.forEach((row, y) => { if (row.every(Boolean)) full.push(y); });
      const kept = this.board.filter((_, y) => !full.includes(y));
      while (kept.length < ROWS) kept.unshift(Array(this.cols).fill(null));
      this.board = kept;
      this.score += LINE_SCORES[full.length] * this.level;
      this.lines += full.length;
      if (full.length) this.players.forEach((p) => { if (p !== player) p.followStack(full); });
      if (this.onLock) this.onLock(full.length);
      if (full.length) this.attack(ATTACK[full.length]);
      else this.raise();
      return !this.over;
    }

    // Cleared lines first cancel rows on their way here; the rest goes to the other board.
    attack(rows) {
      const cancelled = Math.min(rows, this.incoming);
      this.incoming -= cancelled;
      if (rows > cancelled && this.onAttack) this.onAttack(rows - cancelled);
    }

    // Pushes the stack up by the incoming rows, which share one gap. The gap does not use
    // this.random: that would change the order of the pieces.
    raise() {
      const gap = Math.floor(Math.random() * this.cols);
      for (; this.incoming > 0 && !this.over; this.incoming--) {
        if (this.board.shift().some(Boolean)) this.over = true;
        this.board.push(Array(this.cols).fill('X').fill(null, gap, gap + 1));
      }
    }

    update(ms) {
      for (const player of this.players) if (!this.over) player.update(ms);
    }
  }

  const api = { Game, COLS, TEAM_COLS, ROWS, HIDDEN, toMatrix };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Blocks = api;
})(this);
