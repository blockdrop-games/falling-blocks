const test = require('node:test');
const assert = require('node:assert');
const { Game, COLS, ROWS, HIDDEN, toMatrix } = require('./engine.js');

const cells = (m) => m.flat().filter(Boolean).length;
function put(g, type, x, y) {
  g.spawn(type);
  if (x !== undefined) g.piece.x = x;
  if (y !== undefined) g.piece.y = y;
}

test('every seven pieces contain each shape once', () => {
  const g = new Game();
  g.bag = [];
  for (let i = 0; i < 5; i++) {
    assert.equal(new Set(Array.from({ length: 7 }, () => g.draw())).size, 7);
  }
});

test('four rotations return a piece to its start, both ways', () => {
  for (const type of 'IJLOSTZ') for (const dir of [1, -1]) {
    const g = new Game();
    put(g, type, 3, 8);
    for (let i = 0; i < 4; i++) g.rotate(dir);
    assert.deepEqual(g.piece.m, toMatrix(type));
    assert.deepEqual([g.piece.x, g.piece.y], [3, 8]);
  }
});

test('clockwise T points right', () => {
  const g = new Game();
  put(g, 'T', 3, 8);
  g.rotate(1);
  assert.deepEqual(g.piece.m.map((r) => r.map(Number).join('')), ['010', '011', '010']);
});

test('a vertical I against the wall kicks into the field', () => {
  const g = new Game();
  put(g, 'I', 3, 8);
  g.rotate(1);
  while (g.move(-1));
  assert.equal(g.rotate(1), true);
  assert.ok(g.fits(g.piece.m, g.piece.x, g.piece.y));
});

test('four lines at once: cleared, scored, rows above move down', () => {
  const g = new Game();
  for (let y = ROWS - 4; y < ROWS; y++) g.board[y] = Array(COLS).fill('J').fill(null, 9);
  g.board[ROWS - 5][0] = 'T';
  put(g, 'I', 6, 5);
  g.rotate(1);
  while (g.move(1));
  g.piece.y = g.ghostY();
  g.hardDrop();
  assert.equal(g.lines, 4);
  assert.equal(g.score, 800);
  assert.equal(g.board[ROWS - 1][0], 'T');
  assert.equal(cells(g.board), 1);
});

test('hold works once per piece and swaps back', () => {
  const g = new Game();
  const first = g.piece.type;
  assert.equal(g.holdPiece(), true);
  assert.equal(g.hold, first);
  assert.equal(g.holdPiece(), false);
  g.hardDrop();
  assert.equal(g.holdPiece(), true);
  assert.equal(g.piece.type, first);
});

test('a resting piece locks after the delay, a move restarts it', () => {
  const g = new Game();
  put(g, 'O');
  g.piece.y = g.ghostY();
  g.update(400);
  g.move(1);
  g.update(400);
  assert.equal(cells(g.board), 0);
  g.update(100);
  assert.equal(cells(g.board), 4);
});

test('moving back and forth cannot delay the lock forever', () => {
  const g = new Game();
  put(g, 'O');
  g.piece.y = g.ghostY();
  for (let i = 0; i < 40; i++) { g.update(100); g.move(i % 2 ? 1 : -1); }
  assert.ok(cells(g.board) >= 4);
});

test('gravity gets faster with each level', () => {
  const g = new Game();
  let last = Infinity;
  for (let level = 1; level <= 20; level++) {
    g.lines = (level - 1) * 10;
    assert.equal(g.level, level);
    assert.ok(g.gravity > 0 && g.gravity < last);
    last = g.gravity;
  }
});

test('stacking without clearing ends the game', () => {
  const g = new Game();
  for (let i = 0; i < 30 && !g.over; i++) g.hardDrop();
  assert.equal(g.over, true);
});

test('random play keeps the board valid', () => {
  for (let n = 0; n < 200; n++) {
    const g = new Game();
    for (let i = 0; i < 2000 && !g.over; i++) {
      const r = Math.floor(Math.random() * 8);
      if (r < 2) g.move(-1); else if (r < 4) g.move(1);
      else if (r === 4) g.rotate(1); else if (r === 5) g.rotate(-1);
      else if (r === 6) g.holdPiece(); else g.hardDrop();
      g.softDrop = r === 0;
      g.update(100);
      assert.equal(g.board.length, ROWS);
      assert.ok(g.board.every((row) => row.length === COLS && row.some((c) => !c)));
      if (!g.over) assert.ok(g.fits(g.piece.m, g.piece.x, g.piece.y));
    }
  }
  assert.equal(HIDDEN, 2);
});

test('a new piece is fully visible at once', () => {
  for (const type of 'IJLOSTZ') {
    const g = new Game();
    put(g, type);
    g.piece.m.forEach((row, y) => { if (row.some(Boolean)) assert.ok(g.piece.y + y >= HIDDEN); });
  }
});

test('every lock is reported with its cleared lines', () => {
  const g = new Game();
  const seen = [];
  g.onLock = (lines) => seen.push(lines);
  g.hardDrop();
  g.board = g.board.map(() => Array(COLS).fill(null));
  for (let y = ROWS - 2; y < ROWS; y++) g.board[y] = Array(COLS).fill('J').fill(null, 8);
  put(g, 'O', 8);
  g.hardDrop();
  assert.deepEqual(seen, [0, 2]);
});
