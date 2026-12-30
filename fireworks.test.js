'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Fireworks } = require('./fireworks.js');

const after = (lines) => { const f = new Fireworks(10, 20); f.launch(lines); return f; };

test('only two or more lines set off fireworks, and more lines a bigger show', () => {
  assert.strictEqual(after(0).sparks.length, 0);
  assert.strictEqual(after(1).sparks.length, 0);
  assert.ok(after(2).sparks.length > 0);
  assert.ok(after(3).sparks.length > after(2).sparks.length);
  assert.ok(after(4).sparks.length > after(3).sparks.length);
});

test('the show ends within two seconds and leaves nothing behind', () => {
  const f = after(4);
  for (let t = 0; t < 2000; t += 16) f.update(16);
  assert.strictEqual(f.sparks.length, 0);
});

test('bursts start inside the board', () => {
  for (let i = 0; i < 50; i++) {
    assert.ok(after(4).sparks.every(({ x, y }) => x > 0 && x < 10 && y > 0 && y < 20));
  }
});
