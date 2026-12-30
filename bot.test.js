'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Bot, LEVELS, places, landed, judge } = require('./bot.js');
const { Game, ROWS } = require('./engine.js');

// Numbers that look random but are the same in every run.
function numbers(seed) {
  let a = seed;
  return () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
}

// Fills rows from the bottom up; '.' is empty.
function fill(game, rows) {
  rows.forEach((row, i) => { game.board[ROWS - rows.length + i] = [...row].map((c) => (c === '.' ? null : 'X')); });
}

function play(game, bot, ms) {
  for (let t = 0; t < ms && !game.over; t += 16) { bot.update(16); game.update(16); }
}

test('an empty board has the known number of resting places', () => {
  const count = { I: 17, J: 34, L: 34, O: 9, S: 17, T: 34, Z: 17 };
  for (const type of Object.keys(count)) {
    const game = new Game();
    game.players[0].spawn(type);
    assert.strictEqual(places(game.players[0]).length, count[type], type);
  }
});

test('looking for places changes nothing in the game', () => {
  const game = new Game({ random: numbers(5) });
  fill(game, ['XXXX..XXXX', 'XXX...XXXX']);
  const before = JSON.stringify([game.board, game.players[0].piece, game.score, game.players[0].queue]);
  places(game.players[0]);
  assert.strictEqual(JSON.stringify([game.board, game.players[0].piece, game.score, game.players[0].queue]), before);
});

test('finds places under an overhang', () => {
  const game = new Game();
  fill(game, ['XXX.......', '..........']);
  game.players[0].spawn('I');
  const last = (ROWS - 1) * 10;
  assert.ok(places(game.players[0]).some((p) => p.cells.join() === [0, 1, 2, 3].map((x) => last + x).join()));
});

test('the best play clears four lines when it can', () => {
  const game = new Game();
  fill(game, Array(4).fill('XXXXXXXXX.'));
  game.players[0].spawn('I');
  const bot = new Bot(game, 'hard');
  while (!game.lines && bot.game.board.flat().filter(Boolean).length === 36) { bot.update(16); game.update(16); }
  assert.strictEqual(game.lines, 4);
});

test('landing on top of everything counts as the end', () => {
  const game = new Game();
  assert.strictEqual(landed(game, [0, 1, 2, 3]), null);
  const after = landed(game, [0, 1, 2, 3].map((x) => (ROWS - 1) * 10 + x));
  assert.strictEqual(after.cleared, 0);
  assert.ok(Number.isFinite(judge(after)));
});

test('every level plays by the rules, also with extra rows and high speed', () => {
  for (const level of Object.keys(LEVELS)) {
    const game = new Game({ random: numbers(11) });
    let locks = 0;
    game.onLock = () => { locks++; if (locks % 6 === 0) game.incoming++; };
    game.lines = 150; // level 16
    play(game, new Bot(game, level, numbers(3)), 60000);
    assert.ok(locks > 10, `${level}: ${locks}`);
    assert.ok(game.board.every((row) => row.length === 10));
  }
});

test('a person has time to think: the first move comes after a pause', () => {
  for (const [level, { think }] of Object.entries(LEVELS)) {
    const game = new Game();
    const bot = new Bot(game, level);
    const start = JSON.stringify(game.players[0].piece);
    for (let t = 0; t <= think - 16; t += 16) bot.update(16);
    assert.strictEqual(JSON.stringify(game.players[0].piece), start, level);
  }
});

test('hard beats easy', () => {
  for (let seed = 1; seed <= 3; seed++) {
    const a = new Game({ random: numbers(seed) }), b = new Game({ random: numbers(seed) });
    a.onAttack = (rows) => { b.incoming += rows; };
    b.onAttack = (rows) => { a.incoming += rows; };
    const bots = [new Bot(a, 'hard', numbers(8)), new Bot(b, 'easy', numbers(9))];
    for (let t = 0; t < 600000 && !a.over && !b.over; t += 16) {
      for (const bot of bots) bot.update(16);
      a.update(16); b.update(16);
    }
    assert.ok(b.over && !a.over, `seed ${seed}`);
  }
});
