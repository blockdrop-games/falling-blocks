const test = require('node:test');
const assert = require('node:assert');
const { Game, COLS, TEAM_COLS, ROWS, HIDDEN, toMatrix } = require('./engine.js');

const cells = (m) => m.flat().filter(Boolean).length;
function put(g, type, x, y, player = 0) {
  const p = g.players[player];
  p.spawn(type);
  if (x !== undefined) p.piece.x = x;
  if (y !== undefined) p.piece.y = y;
}

test('every seven pieces contain each shape once', () => {
  const g = new Game();
  g.players[0].bag = [];
  for (let i = 0; i < 5; i++) {
    assert.equal(new Set(Array.from({ length: 7 }, () => g.players[0].draw())).size, 7);
  }
});

test('four rotations return a piece to its start, both ways', () => {
  for (const type of 'IJLOSTZ') for (const dir of [1, -1]) {
    const g = new Game();
    put(g, type, 3, 8);
    for (let i = 0; i < 4; i++) g.players[0].rotate(dir);
    assert.deepEqual(g.players[0].piece.m, toMatrix(type));
    assert.deepEqual([g.players[0].piece.x, g.players[0].piece.y], [3, 8]);
  }
});

test('clockwise T points right', () => {
  const g = new Game();
  put(g, 'T', 3, 8);
  g.players[0].rotate(1);
  assert.deepEqual(g.players[0].piece.m.map((r) => r.map(Number).join('')), ['010', '011', '010']);
});

test('a vertical I against the wall kicks into the field', () => {
  const g = new Game();
  put(g, 'I', 3, 8);
  g.players[0].rotate(1);
  while (g.players[0].move(-1));
  assert.equal(g.players[0].rotate(1), true);
  assert.ok(g.players[0].fits(g.players[0].piece.m, g.players[0].piece.x, g.players[0].piece.y));
});

test('four lines at once: cleared, scored, rows above move down', () => {
  const g = new Game();
  for (let y = ROWS - 4; y < ROWS; y++) g.board[y] = Array(COLS).fill('J').fill(null, 9);
  g.board[ROWS - 5][0] = 'T';
  put(g, 'I', 6, 5);
  g.players[0].rotate(1);
  while (g.players[0].move(1));
  g.players[0].piece.y = g.players[0].ghostY();
  g.players[0].hardDrop();
  assert.equal(g.lines, 4);
  assert.equal(g.score, 800);
  assert.equal(g.board[ROWS - 1][0], 'T');
  assert.equal(cells(g.board), 1);
});

test('hold works once per piece and swaps back', () => {
  const g = new Game();
  const first = g.players[0].piece.type;
  assert.equal(g.players[0].holdPiece(), true);
  assert.equal(g.players[0].hold, first);
  assert.equal(g.players[0].holdPiece(), false);
  g.players[0].hardDrop();
  assert.equal(g.players[0].holdPiece(), true);
  assert.equal(g.players[0].piece.type, first);
});

test('a resting piece locks after the delay, a move restarts it', () => {
  const g = new Game();
  put(g, 'O');
  g.players[0].piece.y = g.players[0].ghostY();
  g.update(400);
  g.players[0].move(1);
  g.update(400);
  assert.equal(cells(g.board), 0);
  g.update(100);
  assert.equal(cells(g.board), 4);
});

test('moving back and forth cannot delay the lock forever', () => {
  const g = new Game();
  put(g, 'O');
  g.players[0].piece.y = g.players[0].ghostY();
  for (let i = 0; i < 40; i++) { g.update(100); g.players[0].move(i % 2 ? 1 : -1); }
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
  for (let i = 0; i < 30 && !g.over; i++) g.players[0].hardDrop();
  assert.equal(g.over, true);
});

test('random play keeps the board valid', () => {
  for (let n = 0; n < 200; n++) {
    const g = new Game();
    for (let i = 0; i < 2000 && !g.over; i++) {
      const r = Math.floor(Math.random() * 8);
      if (r < 2) g.players[0].move(-1); else if (r < 4) g.players[0].move(1);
      else if (r === 4) g.players[0].rotate(1); else if (r === 5) g.players[0].rotate(-1);
      else if (r === 6) g.players[0].holdPiece(); else g.players[0].hardDrop();
      g.players[0].softDrop = r === 0;
      g.update(100);
      assert.equal(g.board.length, ROWS);
      assert.ok(g.board.every((row) => row.length === COLS && row.some((c) => !c)));
      if (!g.over) assert.ok(g.players[0].fits(g.players[0].piece.m, g.players[0].piece.x, g.players[0].piece.y));
    }
  }
  assert.equal(HIDDEN, 2);
});

test('a new piece is fully visible at once', () => {
  for (const type of 'IJLOSTZ') {
    const g = new Game();
    put(g, type);
    g.players[0].piece.m.forEach((row, y) => { if (row.some(Boolean)) assert.ok(g.players[0].piece.y + y >= HIDDEN); });
  }
});

test('every lock is reported with its cleared lines', () => {
  const g = new Game();
  const seen = [];
  g.onLock = (lines) => seen.push(lines);
  g.players[0].hardDrop();
  g.board = g.board.map(() => Array(COLS).fill(null));
  for (let y = ROWS - 2; y < ROWS; y++) g.board[y] = Array(COLS).fill('J').fill(null, 8);
  put(g, 'O', 8);
  g.players[0].hardDrop();
  assert.deepEqual(seen, [0, 2]);
});

// Two players on one field

const team = () => new Game({ players: 2 });

test('two players start on their own side of a wider field', () => {
  const g = team();
  assert.equal(g.board[0].length, TEAM_COLS);
  const [a, b] = g.players;
  assert.ok(a.piece.x + a.piece.m.length <= TEAM_COLS / 2);
  assert.ok(b.piece.x >= TEAM_COLS / 2);
});

test('falling pieces cannot move into each other', () => {
  const g = team();
  put(g, 'O', 4, 10, 0);
  put(g, 'O', 6, 10, 1);
  assert.equal(g.players[0].move(1), false);
  assert.equal(g.players[1].move(-1), false);
  assert.equal(g.players[0].move(-1), true);
  assert.equal(g.players[1].move(-1), true);
});

test('a piece on top of the other falling piece waits and does not lock', () => {
  const g = team();
  put(g, 'O', 4, 8, 0);
  put(g, 'O', 4, 10, 1);
  g.players[0].hardDrop();
  assert.equal(g.players[0].piece.y, 8);
  for (let i = 0; i < 20; i++) g.players[0].update(100);
  assert.equal(g.players[0].piece.y, 8);
  assert.equal(cells(g.board), 0);
  g.players[1].move(2);
  g.players[0].update(16);
  assert.ok(g.players[0].piece.y <= 9, 'falls one row, not all the rows it waited for');
});

test('a new piece starts beside the other piece if its place is taken', () => {
  const g = team();
  put(g, 'O', 3, 0, 1);
  g.players[0].spawn('O');
  assert.equal(g.over, false);
  assert.ok(Math.abs(g.players[0].piece.x - 3) >= 2);
});

test('a line clear carries along a piece tucked under the stack', () => {
  const g = team();
  g.board[ROWS - 1] = Array(TEAM_COLS).fill('J').fill(null, 14);
  g.board[ROWS - 5][1] = 'T'; // hangs directly above player 1's piece
  put(g, 'O', 0, ROWS - 4, 0);
  put(g, 'O', 14, ROWS - 2, 1);
  g.players[1].hardDrop();
  assert.equal(g.lines, 1);
  assert.equal(g.board[ROWS - 4][1], 'T');
  assert.equal(g.players[0].piece.y, ROWS - 3);
});

test('both players add to one score, and either can end the game', () => {
  const g = team();
  g.players[0].hardDrop();
  const first = g.score;
  g.players[1].hardDrop();
  assert.ok(first > 0 && g.score > first);
  for (let i = 0; i < 30 && !g.over; i++) g.players[1].hardDrop();
  assert.equal(g.over, true);
  const { x } = g.players[0].piece;
  g.players[0].move(1);
  assert.equal(g.players[0].piece.x, x);
});

test('random play by two keeps the field valid and never gets stuck', () => {
  for (let n = 0; n < 300; n++) {
    const g = team();
    let locks = 0;
    g.onLock = () => { locks++; };
    for (let i = 0; i < 3000 && !g.over; i++) {
      for (const p of g.players) {
        const r = Math.floor(Math.random() * 40);
        if (r < 12) p.move(-1); else if (r < 24) p.move(1);
        else if (r < 28) p.rotate(1); else if (r < 32) p.rotate(-1);
        else if (r === 32) p.holdPiece(); else if (r === 33) p.hardDrop();
        p.softDrop = r > 34;
      }
      g.update(100);
      assert.ok(g.board.every((row) => row.length === TEAM_COLS && row.some((c) => !c)));
      if (!g.over) for (const p of g.players) assert.ok(p.fits(p.piece.m, p.piece.x, p.piece.y));
    }
    assert.ok(g.over || locks > 50);
  }
});

// Two boards: rows sent to the other player

// Clears `lines` lines at once with an upright I in the last column.
function clearLines(g, lines) {
  for (let y = ROWS - lines; y < ROWS; y++) g.board[y] = Array(COLS).fill('J').fill(null, 9);
  put(g, 'I', 5, 5);
  g.players[0].rotate(1);
  while (g.players[0].move(1));
  g.players[0].hardDrop();
}

test('1, 2, 3 and 4 lines send 0, 1, 2 and 4 rows', () => {
  const sent = [1, 2, 3, 4].map((lines) => {
    const g = new Game();
    let rows = 0;
    g.onAttack = (n) => { rows += n; };
    clearLines(g, lines);
    assert.equal(g.lines, lines);
    return rows;
  });
  assert.deepEqual(sent, [0, 1, 2, 4]);
});

test('incoming rows push the stack up when a piece lands, with one shared gap', () => {
  const g = new Game();
  g.board[ROWS - 1][0] = 'T';
  g.incoming = 3;
  put(g, 'O', 4);
  g.players[0].hardDrop();
  assert.equal(g.incoming, 0);
  assert.equal(g.board.length, ROWS);
  assert.equal(g.board[ROWS - 4][0], 'T');
  const gaps = g.board.slice(-3).map((row) => {
    assert.equal(row.filter((c) => c === 'X').length, COLS - 1);
    return row.indexOf(null);
  });
  assert.equal(new Set(gaps).size, 1);
  assert.equal(g.over, false);
});

test('a clear cancels incoming rows before it sends any', () => {
  const g = new Game();
  let rows = 0;
  g.onAttack = (n) => { rows += n; };
  g.incoming = 3;
  clearLines(g, 3);
  assert.deepEqual([g.incoming, rows], [1, 0]);
  clearLines(g, 4);
  assert.deepEqual([g.incoming, rows], [0, 3]);
});

test('rows that push the stack over the top end the game', () => {
  const g = new Game();
  for (let y = 4; y < ROWS; y++) g.board[y][0] = 'J';
  g.incoming = 6;
  put(g, 'O', 5);
  g.players[0].hardDrop();
  assert.equal(g.over, true);
});

test('incoming rows do not change the order of the pieces', () => {
  const numbers = Array.from({ length: 500 }, Math.random);
  const play = (incoming) => {
    let i = 0;
    const g = new Game({ random: () => numbers[i++] });
    const types = [];
    for (let n = 0; n < 40; n++) {
      types.push(g.players[0].piece.type);
      g.incoming = incoming;
      g.players[0].hardDrop();
      g.board.forEach((row) => row.fill(null));
      g.over = false;
    }
    return types.join('');
  };
  assert.equal(play(0), play(2));
});

test('the level goes up every 10 lines, or stays at 1 in a steady game', () => {
  const normal = new Game();
  const steady = new Game({ steady: true });
  for (const game of [normal, steady]) game.lines = 95;
  assert.equal(normal.level, 10);
  assert.equal(steady.level, 1);
  assert.equal(steady.gravity, 1000);
  assert.ok(normal.gravity < 300);
});
