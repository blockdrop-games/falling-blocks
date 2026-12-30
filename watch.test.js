'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Seat, STEP_MS } = require('./watch.js');

const run = (seat, ms) => { for (let t = 0; t < ms; t += STEP_MS) seat.step(STEP_MS); };

test('every level gets the same blocks, in every game', () => {
  const [a, b] = ['easy', 'hard'].map((level) => new Seat(level, { seed: 7, junk: true }));
  const blocks = (seat) => [seat.game.players[0].piece.type, ...seat.game.players[0].queue].join('');
  assert.strictEqual(blocks(a), blocks(b));
  const first = blocks(a);
  for (const seat of [a, b]) { seat.finished.push(1); seat.start(); }
  assert.strictEqual(blocks(a), blocks(b));
  assert.notStrictEqual(blocks(a), first);
});

test('a finished game is counted once and the next one starts by itself', () => {
  const seat = new Seat('easy', { seed: 3, junk: true });
  while (!seat.game.over) seat.game.players[0].hardDrop();
  const { game, blocks } = seat;
  seat.game.over = false; // let the seat notice the end itself
  seat.game.players[0].update = () => { game.over = true; };
  seat.step(STEP_MS);
  assert.deepStrictEqual(seat.finished, [seat.blocks]);
  assert.ok(seat.blocks >= blocks);
  run(seat, 2100);
  assert.notStrictEqual(seat.game, game);
  assert.strictEqual(seat.finished.length, 1);
});

test('the results add up', () => {
  const seat = new Seat('hard', { seed: 5, junk: false });
  assert.strictEqual(seat.results().average, '–');
  run(seat, 30000);
  const cells = seat.game.board.flat().filter(Boolean).length;
  assert.strictEqual(seat.blocks * 4, cells + seat.game.lines * 10);
  const r = seat.results();
  assert.strictEqual(Number(r.speed), Number((seat.blocks / 30).toFixed(1)));
  seat.finished = [100, 201];
  assert.strictEqual(seat.results().average, '151');
});

test('grey rows come only when they are switched on', () => {
  const grey = (junk) => {
    const seat = new Seat('hard', { seed: 9, junk });
    let seen = false;
    for (let t = 0; t < 45000; t += STEP_MS) { seat.step(STEP_MS); seen = seen || seat.game.board[21].includes('X'); }
    return seen;
  };
  assert.strictEqual(grey(true), true);
  assert.strictEqual(grey(false), false);
});
