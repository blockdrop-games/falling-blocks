// Fireworks over a board when a player clears two or more lines at once. Sizes are in cells.
(function (root) {
  'use strict';

  const BURSTS = [0, 0, 2, 3, 6]; // by lines cleared at once
  const SPARKS = 34; // per burst
  const DELAY = 130; // ms between two bursts
  const LIFE = 1000; // ms a spark glows
  const FALL = 9; // cells per second, per second
  const COLORS = ['#35c4dc', '#f08a35', '#f2c230', '#52bd5a', '#a862dc', '#e5484d', '#ffffff'];

  class Fireworks {
    constructor(cols, rows, random = Math.random) {
      this.cols = cols;
      this.rows = rows;
      this.random = random;
      this.sparks = [];
    }

    launch(lines) {
      const bursts = BURSTS[lines] || 0;
      for (let b = 0; b < bursts; b++) {
        // Side by side, so they do not all go off in the same place.
        const x = ((b + 0.2 + 0.6 * this.random()) / bursts) * this.cols;
        const y = this.rows * (0.15 + 0.45 * this.random());
        const color = COLORS[Math.floor(this.random() * COLORS.length)];
        for (let i = 0; i < SPARKS; i++) {
          const angle = (i / SPARKS) * 2 * Math.PI;
          const speed = (3 + 5 * this.random()) * (lines === 4 ? 1.3 : 1);
          this.sparks.push({
            x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 2, color,
            age: -b * DELAY, // not lit yet while below 0
          });
        }
      }
    }

    update(ms) {
      const s = ms / 1000;
      for (const spark of this.sparks) {
        spark.age += ms;
        if (spark.age <= 0) continue;
        spark.x += spark.vx * s;
        spark.y += spark.vy * s;
        spark.vx *= 1 - Math.min(1, 1.5 * s); // the air slows them down
        spark.vy += FALL * s;
      }
      this.sparks = this.sparks.filter((spark) => spark.age < LIFE);
    }

    draw(ctx, cell) {
      if (!this.sparks.length) return;
      ctx.save();
      ctx.beginPath(); // sparks stay on their own board
      ctx.rect(0, 0, this.cols * cell, this.rows * cell);
      ctx.clip();
      for (const { x, y, vx, vy, color, age } of this.sparks) {
        if (age <= 0) continue;
        ctx.globalAlpha = 1 - age / LIFE;
        ctx.strokeStyle = color;
        ctx.lineWidth = cell * 0.12;
        ctx.beginPath();
        ctx.moveTo(x * cell, y * cell);
        ctx.lineTo((x - vx * 0.06) * cell, (y - vy * 0.06) * cell);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const api = { Fireworks, LIFE, DELAY };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Show = api;
})(this);
