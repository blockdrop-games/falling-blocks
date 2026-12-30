'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Bot, LEVELS, places, landed, judge, lookAhead, Coach } = require('./bot.js');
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
  for (let i = 0; i < 40; i++) for (const [level, { think }] of Object.entries(LEVELS)) {
    const game = new Game({ random: numbers(i + 1) });
    game.players[0].spawn();
    const bot = new Bot(game, level);
    const start = JSON.stringify(game.players[0].piece);
    for (let t = 0; t <= think - 16; t += 16) bot.update(16);
    assert.strictEqual(JSON.stringify(game.players[0].piece), start, level);
  }
});

function think(player, count) {
  const thought = lookAhead(player, count);
  for (;;) { const { done, value } = thought.next(); if (done) return value; }
}

test('expert takes the piece from Hold when that one clears four lines', () => {
  const game = new Game();
  fill(game, Array(4).fill('XXXXXXXXX.'));
  const [player] = game.players;
  player.hold = 'I';
  player.spawn('S');
  assert.strictEqual(think(player, 4).swap, true);
  player.canHold = false; // used already for this piece
  assert.strictEqual(think(player, 4).swap, false);
});

test('expert looks only at the pieces a person sees, and changes nothing while thinking', () => {
  const game = new Game({ random: numbers(21) });
  fill(game, ['XX..XXXXXX', 'XXX.XXXXXX']);
  const [player] = game.players;
  const picture = () => JSON.stringify([game.board, player.piece, player.queue, player.bag, player.hold, player.canHold, game.score, game.over]);
  const before = picture();
  const first = think(player, 4);
  assert.strictEqual(picture(), before);
  player.queue.splice(3, 3, 'I', 'I', 'I'); // beyond the three on the screen
  const second = think(player, 4);
  assert.deepStrictEqual([second.key, second.swap], [first.key, first.swap]);
});

test('expert really uses Hold and lives on in a normal game', () => {
  const game = new Game({ random: numbers(4) });
  let holds = 0;
  const [player] = game.players;
  const { holdPiece } = player;
  player.holdPiece = function () { holds++; return holdPiece.call(this); };
  play(game, new Bot(game, 'expert'), 60000);
  assert.ok(!game.over && game.lines > 30 && holds > 10, `${game.lines} lines, ${holds} holds`);
});

test('tips: a player who follows them all is counted right and does well', () => {
  const game = new Game({ random: numbers(6) });
  const [player] = game.players;
  const coach = new Coach(player);
  game.onLock = () => coach.landed();
  for (let i = 0; i < 150; i++) {
    do coach.update(); while (!coach.tip);
    if (coach.tip.swap) { player.holdPiece(); continue; }
    Object.assign(player.piece, places(player).find((p) => p.key === coach.tip.cells.join()).at.piece);
    player.lock();
  }
  assert.ok(!game.over && coach.given > 80);
  assert.strictEqual(coach.followed, coach.given);
  assert.ok(game.lines * 10 >= coach.given * 4 - 60, 'the stack stays low');
});

test('tips: there is always a place for the falling piece, also when Hold is better', () => {
  const game = new Game({ random: numbers(8) });
  const [player] = game.players;
  const coach = new Coach(player);
  const seen = { true: 0, false: 0 };
  for (let i = 0; i < 80 && !game.over; i++) {
    for (let k = 0; k < 12; k++) coach.update();
    const place = places(player).find((p) => p.key === coach.tip.cells.join());
    assert.ok(place, `piece ${i}`);
    seen[coach.tip.swap]++;
    Object.assign(player.piece, place.at.piece); // never uses Hold
    player.lock();
  }
  assert.ok(seen.true > 5 && seen.false > 5, JSON.stringify(seen));
});

test('tips: no place under an overhang while there is another one', () => {
  const game = new Game({ random: numbers(12) });
  const [player] = game.players;
  const coach = new Coach(player);
  for (let i = 0; i < 60 && !game.over; i++) {
    for (let k = 0; k < 12; k++) coach.update();
    const { cells } = coach.tip;
    const covered = cells.some((c) => game.board.some((row, y) => y < Math.floor(c / 10) && row[c % 10]));
    assert.ok(!covered, `piece ${i}`);
    const all = places(player);
    Object.assign(player.piece, all[(i * 7) % all.length].at.piece); // plays badly, so holes appear
    player.lock();
  }
});

test('tips: a new place when the block has fallen past the old one', () => {
  const game = new Game({ random: numbers(12) });
  fill(game, Array(12).fill('....X.....')); // a tower in the middle
  const [player] = game.players;
  player.spawn('O');
  const coach = new Coach(player);
  for (let k = 0; k < 12; k++) coach.update();
  const left = Math.min(...coach.tip.cells.map((c) => c % 10)) < 4;
  player.piece.x = left ? 6 : 1; // on the other side of the tower, and too low to cross it
  player.piece.y = 15;
  for (let k = 0; k < 12; k++) coach.update();
  assert.ok(places(player).some((p) => p.key === coach.tip.cells.join()));
  assert.strictEqual(Math.min(...coach.tip.cells.map((c) => c % 10)) < 4, !left);
});

test('tips: other places and pieces dropped before the tip do not count as followed', () => {
  const game = new Game({ random: numbers(6) });
  const [player] = game.players;
  const coach = new Coach(player);
  game.onLock = () => coach.landed();
  coach.update();
  player.hardDrop();
  assert.deepStrictEqual([coach.given, coach.followed], [0, 0]);
  do coach.update(); while (!coach.tip);
  const other = places(player).find((p) => p.key !== coach.tip.cells.join());
  Object.assign(player.piece, other.at.piece);
  player.lock();
  assert.deepStrictEqual([coach.given, coach.followed], [1, 0]);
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
