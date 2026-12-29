// Sound: the music ("Korobeiniki", a Russian folk song, in two synthesized voices) and the effects.
(function (root) {
  'use strict';

  const LOOKAHEAD = 0.2; // seconds of notes handed to the audio clock in advance
  const TIMER_MS = 50;
  const VOLUME = 0.12; // of the music
  const EFFECT_VOLUME = 0.25;
  const CHIME = ['C5', 'E5', 'G5', 'C6', 'E6']; // one line plays two notes, four lines all five

  // One string per bar of 4 beats. Note:length in half beats, "-" is a rest.
  const PART_A = [
    'E5:2 B4:1 C5:1 D5:2 C5:1 B4:1', 'A4:2 A4:1 C5:1 E5:2 D5:1 C5:1',
    'B4:3 C5:1 D5:2 E5:2', 'C5:2 A4:2 A4:2 -:2',
    'D5:3 F5:1 A5:2 G5:1 F5:1', 'E5:3 C5:1 E5:2 D5:1 C5:1',
    'B4:2 B4:1 C5:1 D5:2 E5:2', 'C5:2 A4:2 A4:2 -:2',
  ];
  const PART_B = [
    'E5:4 C5:4', 'D5:4 B4:4', 'C5:4 A4:4', 'G#4:4 B4:4',
    'E5:4 C5:4', 'D5:4 B4:4', 'C5:2 E5:2 A5:4', 'G#5:6 -:2',
  ];
  const BASS_A = ['E2', 'A2', 'E2', 'A2', 'D2', 'C2', 'E2', 'A2'];
  const BASS_B = ['A2', 'E2', 'A2', 'E2', 'A2', 'E2', 'A2', 'E2'];

  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  function frequency(note) {
    const semitones = NAMES.indexOf(note.slice(0, -1)) + 12 * Number(note.slice(-1));
    return 440 * Math.pow(2, (semitones - 57) / 12); // 57 is A4
  }

  // The song as half-beat steps: each lists the notes that start there.
  function buildSong() {
    const steps = [];
    const add = (bars, bass) => bars.forEach((bar, i) => {
      const start = steps.length;
      const low = frequency(bass[i]);
      for (let s = 0; s < 8; s++) {
        steps.push([{ voice: 'bass', freq: s % 2 ? low * 2 : low, length: 1 }]);
      }
      let at = start;
      for (const item of bar.split(' ')) {
        const [note, length] = item.split(':');
        if (note !== '-') steps[at].push({ voice: 'lead', freq: frequency(note), length: Number(length) });
        at += Number(length);
      }
      if (at !== start + 8) throw new Error(`Bar is not 4 beats long: ${bar}`);
    });
    add(PART_A, BASS_A);
    add(PART_A, BASS_A);
    add(PART_B, BASS_B);
    return steps;
  }

  class Music {
    constructor() {
      this.song = buildSong();
      this.muted = false;
      this.level = 1;
      this.ctx = null;
      this.out = null;
      this.timer = null;
    }

    // Seconds per half beat; the music gets faster with the level.
    get stepTime() {
      return 30 / (144 + 4 * (Math.min(this.level, 20) - 1));
    }

    // Browsers allow sound only after a key press or click, so call this from one.
    unlock() {
      if (!this.ctx && root.AudioContext) this.ctx = new root.AudioContext();
      this.resume();
    }

    start() {
      this.stop();
      this.unlock();
      if (!this.ctx) return;
      this.out = this.ctx.createGain();
      this.out.gain.value = this.muted ? 0 : VOLUME;
      this.out.connect(this.ctx.destination);
      this.step = 0;
      this.nextTime = this.ctx.currentTime + 0.05;
      this.timer = setInterval(() => this.schedule(), TIMER_MS);
    }

    stop() {
      clearInterval(this.timer);
      this.timer = null;
      if (this.out) this.out.disconnect(); // also silences notes already scheduled
      this.out = null;
    }

    // Suspending freezes the audio clock, so the tune continues where it stopped.
    pause() { if (this.ctx) this.ctx.suspend(); }
    resume() { if (this.ctx) this.ctx.resume(); }

    setMuted(muted) {
      this.muted = muted;
      if (this.out) this.out.gain.value = muted ? 0 : VOLUME;
    }

    // Separate from the music, so that stopping the music does not cut an effect short.
    effectOutput() {
      const out = this.ctx.createGain();
      out.gain.value = EFFECT_VOLUME;
      out.connect(this.ctx.destination);
      return out;
    }

    // Rows are on their way to a board: two falling tones, played twice. They start late enough
    // to stand apart from the chime of the clear that sent the rows.
    warning() {
      if (!this.ctx || this.muted) return;
      const out = this.effectOutput();
      ['A4', 'D#4', 'A4', 'D#4'].forEach((note, i) => {
        const at = this.ctx.currentTime + 0.35 + i * 0.13;
        this.tone('sawtooth', frequency(note), at, at + 0.12, 0.6, out);
      });
    }

    // The sound of a piece landing, with a chime if it cleared lines.
    landed(lines) {
      if (!this.ctx || this.muted) return;
      const now = this.ctx.currentTime;
      const out = this.effectOutput();
      const thud = this.tone('triangle', 170, now, now + 0.12, 1, out);
      thud.frequency.setValueAtTime(170, now);
      thud.frequency.exponentialRampToValueAtTime(50, now + 0.12);
      if (!lines) return;
      CHIME.slice(0, lines + 1).forEach((note, i) => {
        const at = now + 0.04 + i * 0.07;
        this.tone('square', frequency(note), at, at + (i === lines ? 0.3 : 0.09), 0.5, out);
      });
    }

    schedule() {
      const now = this.ctx.currentTime;
      if (this.nextTime < now) this.nextTime = now; // late timer: do not rush to catch up
      while (this.nextTime < now + LOOKAHEAD) {
        for (const n of this.song[this.step]) this.play(n, this.nextTime);
        this.nextTime += this.stepTime;
        this.step = (this.step + 1) % this.song.length;
      }
    }

    play({ voice, freq, length }, time) {
      const end = time + length * this.stepTime * 0.9;
      if (voice === 'lead') this.tone('square', freq, time, end, 0.5, this.out);
      else this.tone('triangle', freq, time, end, 0.8, this.out);
    }

    tone(type, freq, time, end, peak, out) {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      env.gain.setValueAtTime(0, time);
      env.gain.linearRampToValueAtTime(peak, time + 0.01);
      env.gain.linearRampToValueAtTime(peak * 0.5, end - 0.03);
      env.gain.linearRampToValueAtTime(0, end);
      osc.connect(env);
      env.connect(out);
      osc.start(time);
      osc.stop(end);
      return osc;
    }
  }

  if (typeof module !== 'undefined') module.exports = { Music, frequency };
  else root.Music = Music;
})(typeof window === 'undefined' ? globalThis : window);
