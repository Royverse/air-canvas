// One Euro filter for a 2D point (Casiez, Roussel and Vogel, CHI 2012).
// Holds still when the hand is still and follows closely when it moves.
// Both axes share one speed, so a diagonal is smoothed the same as a line
// straight across and letters keep their shape.

const alpha = (cutoff, dt) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro2D {
  constructor({ minCutoff = 1.3, beta = 24, dCutoff = 4, rest = 0.05 } = {}) {
    Object.assign(this, { minCutoff, beta, dCutoff, rest });
    this.reset();
  }

  reset() {
    this.t = null;
    this.vx = 0;
    this.vy = 0;
  }

  /** t in milliseconds. Returns the smoothed point. */
  filter(t, x, y) {
    if (this.t === null) {
      Object.assign(this, { t, x, y, rx: x, ry: y });
      return { x, y };
    }
    const dt = Math.max(0.001, (t - this.t) / 1000);
    const ad = alpha(this.dCutoff, dt);
    this.vx += ad * ((x - this.rx) / dt - this.vx);
    this.vy += ad * ((y - this.ry) / dt - this.vy);
    // Below `rest` the speed is only the camera's noise.
    const speed = Math.max(0, Math.hypot(this.vx, this.vy) - this.rest);
    const a = alpha(this.minCutoff + this.beta * speed, dt);
    this.x += a * (x - this.x);
    this.y += a * (y - this.y);
    this.rx = x;
    this.ry = y;
    this.t = t;
    return { x: this.x, y: this.y };
  }
}
