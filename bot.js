// The computer opponent. It presses the same buttons as a person, one move at a time. Only the
// expert level looks at the next pieces, which a person sees too, and uses Hold. Its way to judge a board won the search in the tetris-ai project.
(function (root) {
  'use strict';
  const { ROWS, HIDDEN } = typeof module !== 'undefined' ? require('./engine.js') : root.Blocks;

  // think: ms before the first move of a piece. step: ms between moves. fall: ms per row when
  // lowering a piece. slips: how far its judgement can be off; 0 is its best play.
  // ahead: how many places it also tries the following piece on; 0 looks at the current piece only.
  const LEVELS = {
    easy: { think: 900, step: 300, fall: 90, slips: 32 },
    medium: { think: 550, step: 170, fall: 60, slips: 14 },
    hard: { think: 180, step: 70, fall: 40, slips: 0 },
    expert: { think: 120, step: 60, fall: 40, slips: 0, ahead: 4 },
  };

  const BITS = Array.from({ length: 1024 }, (_, v) => v.toString(2).split('1').length - 1);
  const ATTACK = [0, 0, 1, 2, 4];

  // How good a board is after a piece has landed. rows: bits per row, top first, full rows removed.
  // The weights were tuned in many thousands of games, so they only make sense together.
  const judge = (after) => judgeMove(after) + judgeRows(after.rows);

  // The part that belongs to the move itself, not to the board it leaves.
  const judgeMove = ({ cleared, ownCells, landingHeight }) => -2.463 * landingHeight - 0.336 * cleared * ownCells
    + 4.009 * ATTACK[cleared] - (cleared && cleared < 4 ? 2.34 : 0);

  function judgeRows(rows) {
    const height = Array(10).fill(0);
    const run = Array(10).fill(0);
    let top = ROWS, holeRow = -1, cover = 0; // the topmost row with holes, and those holes
    let rowChanges = 0, colChanges = 0, holes = 0, wells = 0, holeDepth = 0, rowsWithHoles = 0;
    let oneMissing = 0, side = 0, sideRows = 0;
    let above = 0, prev = 0;
    for (let r = 0; r < ROWS; r++) {
      const v = rows[r];
      if (!v && !above) continue;
      if (top === ROWS) top = r;
      const hole = above & ~v;
      if (hole) {
        holes += BITS[hole];
        rowsWithHoles++;
        if (holeRow < 0) { holeRow = r; cover = hole; }
        // Holes a piece can still slide into from an open cell beside them.
        const open = ~(above | v) & 1023;
        let reach = hole & ((open << 1) | (open >> 1));
        reach |= hole & ((reach << 1) | (reach >> 1));
        if (reach) { side += BITS[reach]; sideRows++; }
      } else if (BITS[v] === 9) oneMissing++;
      colChanges += BITS[v ^ prev];
      const walled = (v << 1) | 1 | 2048;
      for (let x = 0; x < 10; x++) {
        const on = v >> x & 1;
        if (on !== (walled >> x & 1)) rowChanges++;
        if (!on && walled >> x & 1 && walled >> (x + 2) & 1) wells += ++run[x];
        else run[x] = 0;
        if (!on) continue;
        if (!height[x]) height[x] = ROWS - r;
        if (r + 1 < ROWS && !(rows[r + 1] >> x & 1)) {
          for (let k = r; k >= 0 && rows[k] >> x & 1; k--) holeDepth++;
        }
      }
      if (!(v >> 9 & 1)) rowChanges++;
      above |= v;
      prev = v;
    }
    colChanges += BITS[prev ^ 1023];

    let bumps = 0, smallBumps = 0;
    for (let x = 1; x < 10; x++) {
      const d = Math.abs(height[x] - height[x - 1]);
      bumps += d;
      smallBumps += Math.min(4, d);
    }
    let onHole = 0, besideHole = 0; // cells above the topmost holes, and next to those
    for (let r = top; r < holeRow; r++) {
      onHole += BITS[rows[r] & cover];
      besideHole += BITS[rows[r] & ~cover];
    }
    const depth = holeRow < 0 ? 0 : holeRow - top;
    return -1.198 * rowChanges - 5.482 * colChanges
      - 2.153 * holes - 1.616 * wells - 0.329 * holeDepth - 5.962 * rowsWithHoles
      + 2.74 * (ROWS - top) - 0.474 * bumps
      - 3.685 * onHole - 0.306 * depth / 2 - (holeRow < 0 ? 0.57 : 0) - 0.056 * smallBumps / 3
      + 2.05 * besideHole / 5 - 0.26 * oneMissing - 0.34 * side + 0.982 * sideRows;
  }

  const MOVES = {
    left: (p) => p.move(-1),
    right: (p) => p.move(1),
    turn: (p) => p.rotate(1),
    back: (p) => p.rotate(-1),
    down: (p) => p.canFall() && (p.stepDown(), true),
  };
  const spot = (piece) => (piece.y * 4 + piece.rot) * 32 + piece.x + 8;

  // The board cells under a piece, as numbers counted row by row.
  const cellsOf = ({ m, x, y }, cols) => m.flatMap((row, dy) => row.flatMap((on, dx) => (on ? [(y + dy) * cols + x + dx] : [])));

  // Every place where the player's piece can come to rest, with the moves that lead there.
  // Tries the real moves on a copy, so the rules live only in engine.js.
  function places(player) {
    const { board, cols } = player.game;
    const copy = Object.create(Object.getPrototypeOf(player));
    copy.game = { board, cols, over: false, players: [] };
    copy.lockTimer = 0;
    const seen = new Set([spot(player.piece)]);
    const todo = [{ piece: { ...player.piece }, before: null, move: null }];
    const found = new Map();
    for (const at of todo) { // grows while it runs
      copy.piece = at.piece;
      if (copy.grounded()) {
        const cells = cellsOf(at.piece, cols);
        const key = cells.join();
        if (!found.has(key)) found.set(key, { key, cells, at });
      }
      for (const move of Object.keys(MOVES)) { // down comes last, so pieces are moved first and then dropped
        copy.piece = { ...at.piece };
        if (!MOVES[move](copy) || seen.has(spot(copy.piece))) continue;
        seen.add(spot(copy.piece));
        todo.push({ piece: copy.piece, before: at, move });
      }
    }
    return [...found.values()];
  }

  // The moves to a place, each with the spot where it starts.
  function route(place) {
    const steps = [];
    for (let at = place.at; at.before; at = at.before) steps.unshift({ from: spot(at.before.piece), move: at.move });
    return steps;
  }

  // The board after landing there. Null if that would end the game.
  function landed(game, cells) {
    const ys = cells.map((c) => Math.floor(c / game.cols));
    const low = Math.max(...ys);
    if (low < HIDDEN) return null;
    const rows = game.board.map((row) => row.reduce((v, c, x) => (c ? v | 1 << x : v), 0));
    cells.forEach((c, i) => { rows[ys[i]] |= 1 << (c % game.cols); });
    const kept = rows.filter((v) => v !== 1023);
    const cleared = ROWS - kept.length;
    return {
      rows: [...Array(cleared).fill(0), ...kept],
      cleared,
      ownCells: ys.filter((y) => rows[y] === 1023).length,
      landingHeight: ROWS - 1 - low + (low - Math.min(...ys)) / 2,
    };
  }

  // The same player with another piece on another board, or null if the piece has no room there.
  function imagine(player, board, type) {
    const other = Object.create(Object.getPrototypeOf(player));
    other.game = { board, cols: player.game.cols, playerCount: 1, over: false, players: [] };
    other.index = 0;
    other.queue = Array(7).fill(type); // full, so that it draws nothing
    other.spawn(type);
    return other.game.over ? null : other;
  }

  const LOST = -1e9;

  // No filled cell anywhere above the place, so a block can come straight down to it.
  const clearAbove = (board, cols) => ({ cells }) => cells.every((c) => {
    for (let y = Math.floor(c / cols) - 1; y >= 0; y--) if (board[y][c % cols]) return false;
    return true;
  });

  // With simple, leaves out places under an overhang, unless there are no others.
  function choices(player, simple) {
    const all = places(player);
    const clear = simple ? all.filter(clearAbove(player.game.board, player.game.cols)) : all;
    return clear.length ? clear : all;
  }

  // Thinks ahead: this piece or the one from Hold, and then the best use of the piece after it.
  // Pauses (yields) after every look at a board, so that slow devices can spread the work.
  function* lookAhead(player, count, { mayHold = player.canHold, simple = false } = {}) {
    const { game, piece, hold, queue } = player;
    const starts = [{ from: player, swap: false, then: [queue[0], hold || queue[1]] }];
    if (mayHold) {
      const type = hold || queue[0];
      const from = type === piece.type ? null : imagine(player, game.board, type);
      if (from) starts.push({ from, swap: true, then: [hold ? queue[0] : queue[1], piece.type] });
    }
    const options = [];
    for (const { from, swap, then } of starts) {
      for (const place of choices(from, simple)) {
        const after = landed(game, place.cells);
        options.push({ key: place.key, swap, then, after, value: after ? judge(after) : LOST });
      }
      yield;
    }
    options.sort((a, b) => b.value - a.value);
    let best = options[0], bestValue = -Infinity;
    for (const option of options.slice(0, count)) {
      if (!option.after) break;
      const board = option.after.rows.map((v) => Array.from({ length: game.cols }, (_, x) => Boolean(v >> x & 1)));
      let value = LOST;
      for (const type of new Set(option.then)) {
        const next = imagine(player, board, type);
        if (next) {
          for (const place of choices(next, simple)) {
            const after = landed(next.game, place.cells);
            if (after) value = Math.max(value, judge(after));
          }
        }
        yield;
      }
      value += judgeMove(option.after);
      if (value > bestValue) { best = option; bestValue = value; }
    }
    return best;
  }

  class Bot {
    constructor(game, level, random = Math.random) {
      this.game = game;
      this.player = game.players[0];
      this.level = LEVELS[level];
      this.random = random;
      this.piece = null; // the one it is steering
      this.thought = null; // looking ahead, not finished yet
      this.decision = null; // the result, until the pause for thinking is over
      this.wait = 0;
    }

    choose(options) {
      let best = null, bestValue = -Infinity;
      for (const place of options) {
        const after = landed(this.game, place.cells);
        const value = after ? judge(after) + this.level.slips * (this.random() + this.random() - 1) : -1e9;
        if (value > bestValue) { best = place; bestValue = value; }
      }
      return best;
    }

    // Keeps the chosen place if the piece can still get there. It falls meanwhile, so it may not.
    plan() {
      const options = places(this.player);
      const place = options.find((p) => p.key === this.target) || this.choose(options);
      this.target = place.key;
      this.steps = route(place);
    }

    decide({ key, swap }) {
      this.decision = null;
      if (swap) {
        this.player.holdPiece();
        this.piece = this.player.piece;
        this.wait += this.level.step;
        if (this.game.over) return;
      }
      this.target = key;
      this.plan();
    }

    act() {
      const { player } = this;
      if (this.steps.length && this.steps[0].from !== spot(player.piece)) this.plan();
      if (this.steps.every((s) => s.move === 'down')) { player.hardDrop(); return; }
      const { move } = this.steps.shift();
      MOVES[move](player);
      const next = this.steps[0];
      this.wait += next && next.move === 'down' ? this.level.fall : this.level.step;
    }

    update(ms) {
      if (this.game.over) return;
      this.wait -= ms;
      if (this.piece !== this.player.piece) {
        this.piece = this.player.piece;
        this.wait = this.level.think;
        this.target = null;
        if (this.level.ahead) this.thought = lookAhead(this.player, this.level.ahead);
        else this.plan();
        return;
      }
      for (let i = 0; i < 2 && this.thought; i++) {
        const { done, value } = this.thought.next();
        if (done) { this.thought = null; this.decision = value; }
      }
      if (this.thought) { this.wait = Math.max(this.wait, 0); return; }
      if (this.decision && this.wait <= 0) this.decide(this.decision);
      if (this.decision) return;
      while (this.wait <= 0 && !this.game.over && this.piece === this.player.piece) this.act();
    }
  }

  // Gives a person tips: where the expert would put the piece, or that it would use Hold. Only simple
  // places: sliding or turning a block in under others is possible, but looks like a mistake.
  class Coach {
    constructor(player) {
      this.player = player;
      this.piece = null;
      this.y = 0; // where the block was at the last update
      this.thought = null;
      this.tip = null; // { cells, swap }: the best place for this piece, and whether Hold is better still
      this.given = 0;
      this.followed = 0;
    }

    // There is always a place to show, also for players who do not want to use Hold.
    * think() {
      const { ahead } = LEVELS.expert;
      const best = yield* lookAhead(this.player, ahead, { simple: true });
      const place = best.swap ? yield* lookAhead(this.player, ahead, { simple: true, mayHold: false }) : best;
      return { cells: place.key.split(',').map(Number), swap: best.swap };
    }

    // Call this for every picture; the work is spread over several.
    update() {
      const { player } = this;
      if (player.game.over) return;
      if (this.piece !== player.piece) {
        this.piece = player.piece;
        this.tip = null;
        this.thought = this.think();
      } else if (this.tip && this.y !== player.piece.y) {
        // The block fell on. If it can no longer get to the place, find another one.
        const key = this.tip.cells.join();
        if (!places(player).some((p) => p.key === key)) {
          this.tip = null;
          this.thought = this.think();
        }
      }
      this.y = player.piece.y;
      for (let i = 0; i < 2 && this.thought; i++) {
        const { done, value } = this.thought.next();
        if (!done) continue;
        this.thought = null;
        this.tip = value;
      }
    }

    // Call this when the piece has landed.
    landed() {
      const { player, piece, tip } = this;
      if (!tip || piece !== player.piece) return; // faster than the tip
      this.given++;
      if (cellsOf(piece, player.game.cols).join() === tip.cells.join()) this.followed++;
    }
  }

  const api = { Bot, LEVELS, judge, places, landed, lookAhead, Coach };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Computer = api;
})(this);
