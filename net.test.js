const test = require('node:test');
const assert = require('node:assert');
if (!globalThis.crypto) globalThis.crypto = require('node:crypto').webcrypto;
const { Game, ROWS, COLS } = require('./engine.js');
const { Link, makeCode, readCode, seededRandom, encodeBoard, readMessage } = require('./net.js');

const SIZE = ROWS * COLS;

// Stands in for PeerJS: devices in the same Map can reach each other.
function network() {
  const peers = new Map();
  class Emitter {
    constructor() { this.handlers = {}; }
    on(name, fn) { (this.handlers[name] = this.handlers[name] || []).push(fn); }
    emit(name, value) { for (const fn of this.handlers[name] || []) fn(value); }
  }
  class Connection extends Emitter {
    send(data) { this.other.emit('data', JSON.parse(JSON.stringify(data))); }
    close() {
      if (!this.open) return;
      this.open = false;
      this.emit('close');
      this.other.close();
    }
  }
  return class Peer extends Emitter {
    constructor(id = `guest-${peers.size}`) {
      super();
      this.id = id;
      this.connections = [];
      setImmediate(() => {
        if (peers.has(id)) { this.emit('error', { type: 'unavailable-id' }); return; }
        peers.set(id, this);
        this.emit('open', id);
      });
    }
    connect(id) {
      const [mine, theirs] = [new Connection(), new Connection()];
      mine.other = theirs;
      theirs.other = mine;
      setImmediate(() => {
        const target = peers.get(id);
        if (!target) { this.emit('error', { type: 'peer-unavailable' }); return; }
        this.connections.push(mine);
        mine.open = true;
        theirs.open = true;
        target.connections.push(theirs);
        target.emit('connection', theirs);
        if (!theirs.open) return;
        theirs.emit('open');
        mine.emit('open');
      });
      return mine;
    }
    destroy() { this.destroyed = true; peers.delete(this.id); this.connections.forEach((c) => c.close()); }
  };
}

function device(Peer) {
  const log = [];
  const link = new Link(Peer, SIZE, {
    code: (code) => { link.code = code; },
    open: (isHost) => log.push(`open ${isHost ? 'host' : 'guest'}`),
    message: (m) => log.push(m),
    closed: (reason) => log.push(`closed ${reason}`),
  });
  link.log = log;
  return link;
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(setImmediate); };

async function pair(Peer = network()) {
  const [a, b] = [device(Peer), device(Peer)];
  a.host();
  await settle();
  b.join(a.code);
  await settle();
  return [a, b];
}

test('codes can be typed loosely, wrong ones are refused', () => {
  for (let i = 0; i < 50; i++) {
    const code = makeCode();
    assert.equal(readCode(` ${code.slice(0, 2).toLowerCase()} ${code.slice(2)} `), code);
  }
  for (const bad of ['', null, 'ABC', 'ABCDEF', 'AB0DE', '<b>ab']) assert.equal(readCode(bad), null);
});

test('one seed gives both devices the same pieces', () => {
  const pieces = (seed) => {
    const p = new Game({ random: seededRandom(seed) }).players[0];
    return Array.from({ length: 70 }, () => p.draw()).join('');
  };
  assert.equal(pieces(12345), pieces(12345));
  assert.notEqual(pieces(12345), pieces(12346));
});

test('a board survives the trip', () => {
  const g = new Game();
  g.players[0].hardDrop();
  g.incoming = 2;
  const m = readMessage(JSON.parse(JSON.stringify(encodeBoard(g))), SIZE);
  assert.equal([...m.cells].filter((c) => /[A-Z]/.test(c)).length, 4);
  assert.equal([...m.cells].filter((c) => /[a-z]/.test(c)).length, 4);
  assert.deepEqual([m.score, m.lines, m.incoming], [g.score, 0, 2]);
});

test('odd messages are dropped or limited', () => {
  for (const bad of [null, 5, 'x', {}, { type: 'eval' }, { type: 'attack' }, { type: 'attack', rows: -3 }, { type: 'start', seed: 'x' },
    { type: 'board', cells: '.' }, { type: 'board', cells: '<'.repeat(SIZE) }]) {
    assert.equal(readMessage(bad, SIZE), null);
  }
  assert.equal(readMessage({ type: 'attack', rows: 999 }, SIZE).rows, 4);
  const board = readMessage({ type: 'board', cells: '.'.repeat(SIZE), score: '<b>', lines: Infinity }, SIZE);
  assert.deepEqual([board.score, board.lines, board.incoming], [0, 0, 0]);
});

test('two devices connect, talk and part', async () => {
  const [a, b] = await pair();
  a.send({ type: 'start', seed: 7 });
  b.send({ type: 'attack', rows: 2 });
  b.send({ type: 'nonsense' });
  assert.deepEqual(a.log, ['open host', { type: 'attack', rows: 2 }]);
  assert.deepEqual(b.log, ['open guest', { type: 'start', seed: 7, steady: false }]);
  b.leave();
  assert.equal(a.log.at(-1), 'closed left');
  assert.equal(b.log.at(-1).type, 'start', 'the one who leaves gets no message about it');
});

test('a third device is turned away and does not disturb the game', async () => {
  const Peer = network();
  const [a, b] = await pair(Peer);
  const c = device(Peer);
  c.join(a.code);
  await settle();
  c.stop();
  assert.deepEqual(a.log, ['open host']);
  a.send({ type: 'pause' });
  assert.deepEqual(b.log.at(-1), { type: 'pause' });
  a.stop();
  b.stop();
});

test('an unknown code and a dropped connection are reported', async () => {
  const Peer = network();
  const lost = device(Peer);
  lost.join('ABCDE');
  await settle();
  assert.deepEqual(lost.log, ['closed no-game']);
  const [a, b] = await pair(Peer);
  a.connection.close();
  assert.equal(b.log.at(-1), 'closed lost');
});

test('silence ends the game, but later while paused, and not after this device slept', async () => {
  const [a, b] = await pair();
  a.connection.send = () => {};
  assert.equal(a.silent, false);
  a.heard = Date.now() - 5000;
  assert.equal(a.silent, true);
  a.heard = Date.now() - 15000;
  a.paused = true;
  a.ping();
  assert.equal(a.done, false);
  a.paused = false;
  a.lastPing = Date.now() - 60000;
  a.ping();
  assert.equal(a.done, false);
  a.heard = Date.now() - 15000;
  a.ping();
  assert.equal(a.log.at(-1), 'closed lost');
  b.stop();
});

test('the start message tells whether the level stays the same', () => {
  const read = (steady) => readMessage({ type: 'start', seed: 1, steady }, 220).steady;
  assert.deepEqual([read(true), read(false), read(undefined), read('yes')], [true, false, false, false]);
});
