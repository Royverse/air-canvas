// Keeps hold of one hand.
//
// Each frame the model offers zero, one or two hands. The lock follows the one
// that is where our hand should be by now, ignores the rest, and treats an
// impossible jump as a missing frame. Another hand (or a face taken for one)
// only gets the pen once ours has been gone for a while.

export const LOCK = {
  RELOCK_MS: 380, // ours has to be missing this long before another hand is taken
  FORGET_MS: 900, // after this we have no hand at all
  CONFIRM: 2, // frames a new hand must hold still-ish to be believed
  JUMP: 0.75, // allowed movement in palms, plus...
  SPEED: 11, // ...this many palms a second...
  FAR: 2.2, // ...but never further than this
  SIZE: 1.7, // biggest believable change of size between frames
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class HandLock {
  constructor(options = {}) {
    this.o = { ...LOCK, ...options };
    this.reset();
  }

  reset() {
    this.held = null; // last accepted hand
    this.t = null;
    this.v = { x: 0, y: 0 };
    this.rival = null;
    this.rivalFrames = 0;
  }

  /** Returns { hand, fresh }: the hand to use this frame, or null if missing. */
  pick(t, hands) {
    const { o } = this;
    if (this.held && t - this.t > o.FORGET_MS) this.reset();

    if (this.held) {
      const gap = (t - this.t) / 1000;
      const coast = Math.min(gap, 0.12);
      const want = {
        x: this.held.anchor.x + this.v.x * coast,
        y: this.held.anchor.y + this.v.y * coast,
      };
      const allowed = this.held.palm * Math.min(o.FAR, o.JUMP + o.SPEED * gap);
      let best = null;
      let bestD = Infinity;
      for (const hand of hands) {
        const size = hand.palm / this.held.palm;
        const d = dist(hand.anchor, want);
        if (d > allowed || size > o.SIZE || size < 1 / o.SIZE) continue;
        if (d < bestD) { best = hand; bestD = d; }
      }
      if (best) return this.#accept(t, best, false);
      if (t - this.t < o.RELOCK_MS) {
        this.#watch(hands);
        return { hand: null, fresh: false };
      }
    }

    // No hand of ours. Take the largest one, once it has shown up twice.
    const candidate = this.#watch(hands);
    if (candidate && this.rivalFrames >= o.CONFIRM) {
      this.held = null;
      return this.#accept(t, candidate, true);
    }
    return { hand: null, fresh: false };
  }

  #watch(hands) {
    const next = hands.reduce((a, b) => (!a || b.palm > a.palm ? b : a), null);
    if (!next) { this.rival = null; this.rivalFrames = 0; return null; }
    const same = this.rival && dist(next.anchor, this.rival.anchor) < next.palm * 1.2;
    this.rivalFrames = same ? this.rivalFrames + 1 : 1;
    this.rival = next;
    return next;
  }

  #accept(t, hand, fresh) {
    if (this.held && !fresh) {
      const dt = Math.max(0.008, (t - this.t) / 1000);
      const a = 0.5;
      this.v.x += a * ((hand.anchor.x - this.held.anchor.x) / dt - this.v.x);
      this.v.y += a * ((hand.anchor.y - this.held.anchor.y) / dt - this.v.y);
    } else {
      this.v = { x: 0, y: 0 };
    }
    this.held = hand;
    this.t = t;
    this.rival = null;
    this.rivalFrames = 0;
    return { hand, fresh };
  }
}
