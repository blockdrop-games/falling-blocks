const test = require('node:test');
const assert = require('node:assert');
const { Music, frequency } = require('./music.js');

// Records notes instead of playing them; the test moves the clock.
class FakeContext {
  constructor() { this.currentTime = 0; this.notes = []; }
  suspend() { this.state = 'suspended'; }
  resume() { this.state = 'running'; }
  createGain() {
    const gain = { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} };
    return { gain, connect() {}, disconnect() { this.off = true; } };
  }
  createOscillator() {
    const notes = this.notes;
    return {
      frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, stop() {},
      start(time) { notes.push({ time, type: this.type, freq: this.frequency.value }); },
    };
  }
}

function started(t) {
  globalThis.AudioContext = FakeContext;
  const m = new Music();
  m.start();
  t.after(() => m.stop());
  return m;
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);

test('note names give the right pitch', () => {
  near(frequency('A4'), 440);
  near(frequency('C5'), 523.25);
  near(frequency('G#4'), 415.3);
});

test('the melody starts with E B C D and loops', (t) => {
  const m = started(t);
  const total = m.song.length * m.stepTime;
  for (; m.ctx.currentTime < total + 2; m.ctx.currentTime += 0.05) m.schedule();
  const lead = m.ctx.notes.filter((n) => n.type === 'square');
  ['E5', 'B4', 'C5', 'D5'].forEach((n, i) => near(lead[i].freq, frequency(n)));
  const again = lead.find((n) => n.time > total);
  near(again.time, 0.05 + total);
  near(again.freq, frequency('E5'));
});

test('a frozen clock schedules nothing more', (t) => {
  const m = started(t);
  m.schedule();
  const count = m.ctx.notes.length;
  m.pause();
  for (let i = 0; i < 20; i++) m.schedule();
  assert.equal(m.ctx.notes.length, count);
});

test('higher levels play faster', () => {
  const m = new Music();
  const slow = m.stepTime;
  m.level = 5;
  assert.ok(m.stepTime < slow);
});

test('mute survives a restart, and restart cuts the old notes', (t) => {
  const m = started(t);
  const old = m.out;
  m.setMuted(true);
  assert.equal(old.gain.value, 0);
  m.start();
  assert.equal(old.off, true);
  assert.equal(m.out.gain.value, 0);
  m.setMuted(false);
  assert.ok(m.out.gain.value > 0);
});

test('landing thuds, more lines chime longer, mute silences both', (t) => {
  const m = new Music();
  m.landed(1); // before the first game there is no sound yet, and no error
  const s = started(t);
  const count = (lines) => { s.ctx.notes = []; s.landed(lines); return s.ctx.notes.length; };
  assert.deepEqual([0, 1, 2, 3, 4].map(count), [1, 3, 4, 5, 6]);
  s.setMuted(true);
  assert.equal(count(4), 0);
});

test('the warning plays after the landing sound, and mute silences it', (t) => {
  const m = new Music();
  m.warning(); // no sound yet before the first game, and no error
  const s = started(t);
  s.ctx.notes = [];
  s.warning();
  assert.equal(s.ctx.notes.length, 4);
  assert.ok(s.ctx.notes.every((n) => n.time > 0.3));
  s.setMuted(true);
  s.warning();
  assert.equal(s.ctx.notes.length, 4);
});
