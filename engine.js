// Game rules only: no drawing, no keyboard, no clock. Tested by engine.test.js.
(function (root) {
  'use strict';

  const COLS = 10;
  const HIDDEN = 2; // rows above the visible field, where pieces appear
  const ROWS = 20 + HIDDEN;
  const LOCK_DELAY = 500; // ms a piece may rest before it locks
  const MAX_LOCK_RESETS = 15; // moves that may restart that delay, per row reached
  const SOFT_DROP_MS = 40;
  const LINE_SCORES = [0, 100, 300, 500, 800];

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

  class Game {
    constructor(random = Math.random) {
      this.random = random;
      this.board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
      this.bag = [];
      this.queue = [];
      this.hold = null;
      this.canHold = true;
      this.score = 0;
      this.lines = 0;
      this.over = false;
      this.softDrop = false;
      this.onLock = null; // called with the number of lines cleared when a piece locks
      this.spawn();
    }

    get level() {
      return Math.floor(this.lines / 10) + 1;
    }

    // ms per row: 1000 at level 1, faster with every level
    get gravity() {
      const n = Math.min(this.level, 20) - 1;
      return Math.pow(0.8 - n * 0.007, n) * 1000;
    }

    // Each bag holds all seven pieces once, so no piece stays away for long.
    draw() {
      if (!this.bag.length) {
        this.bag = Object.keys(SHAPES);
        for (let i = this.bag.length - 1; i > 0; i--) {
          const j = Math.floor(this.random() * (i + 1));
          [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
        }
      }
      return this.bag.pop();
    }

    spawn(type) {
      while (this.queue.length < 6) this.queue.push(this.draw());
      type = type || this.queue.shift();
      const m = toMatrix(type);
      this.piece = {
        type, m, rot: 0,
        x: Math.floor((COLS - m.length) / 2),
        y: HIDDEN - 2,
      };
      this.fallTimer = 0;
      this.lockTimer = 0;
      this.lockResets = 0;
      this.lowest = this.piece.y;
      if (!this.fits(m, this.piece.x, this.piece.y)) { this.over = true; return; }
      // Come into view at once, as far as the stack allows.
      for (let i = 0; i < HIDDEN && !this.grounded(); i++) this.stepDown();
    }

    fits(m, px, py) {
      return m.every((row, y) => row.every((on, x) => {
        if (!on) return true;
        const bx = px + x, by = py + y;
        return bx >= 0 && bx < COLS && by >= 0 && by < ROWS && !this.board[by][bx];
      }));
    }

    grounded() {
      return !this.fits(this.piece.m, this.piece.x, this.piece.y + 1);
    }

    resetLock() {
      if (this.lockTimer > 0 && this.lockResets < MAX_LOCK_RESETS) {
        this.lockTimer = 0;
        this.lockResets++;
      }
    }

    move(dx) {
      const p = this.piece;
      if (this.over || !this.fits(p.m, p.x + dx, p.y)) return false;
      p.x += dx;
      this.resetLock();
      return true;
    }

    rotate(dir) {
      const p = this.piece;
      if (this.over || p.type === 'O') return false;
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
      while (this.fits(this.piece.m, this.piece.x, y + 1)) y++;
      return y;
    }

    hardDrop() {
      if (this.over) return;
      const y = this.ghostY();
      this.score += 2 * (y - this.piece.y);
      this.piece.y = y;
      this.lock();
    }

    holdPiece() {
      if (this.over || !this.canHold) return false;
      const previous = this.hold;
      this.hold = this.piece.type;
      this.spawn(previous);
      this.canHold = false;
      return true;
    }

    lock() {
      const { m, x: px, y: py, type } = this.piece;
      let visible = false;
      m.forEach((row, y) => row.forEach((on, x) => {
        if (!on) return;
        this.board[py + y][px + x] = type;
        if (py + y >= HIDDEN) visible = true;
      }));
      if (!visible) {
        this.over = true;
        if (this.onLock) this.onLock(0);
        return;
      }

      const kept = this.board.filter((row) => row.some((c) => !c));
      const cleared = ROWS - kept.length;
      while (kept.length < ROWS) kept.unshift(Array(COLS).fill(null));
      this.board = kept;
      this.score += LINE_SCORES[cleared] * this.level;
      this.lines += cleared;
      this.canHold = true;
      if (this.onLock) this.onLock(cleared);
      this.spawn();
    }

    update(ms) {
      if (this.over) return;
      if (this.grounded()) {
        this.fallTimer = 0;
        this.lockTimer += ms;
        if (this.lockTimer >= LOCK_DELAY) this.lock();
        return;
      }
      const step = this.softDrop ? Math.min(SOFT_DROP_MS, this.gravity) : this.gravity;
      this.fallTimer += ms;
      while (this.fallTimer >= step && !this.grounded()) {
        this.fallTimer -= step;
        this.stepDown();
        if (this.softDrop) this.score += 1;
      }
    }
  }

  const api = { Game, COLS, ROWS, HIDDEN, toMatrix };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Blocks = api;
})(this);
