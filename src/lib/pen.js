// The air pen: decides when the pen touches the page, and where its tip is.
//
// - Pinch is measured in palms, with a gap between "on" and "off" and a short
//   wait on both, so a flicker neither starts nor breaks a stroke.
// - Between strokes the tip is carried by the knuckles, held out to the place
//   where the fingers will meet. Closing the fingers moves the fingertips by
//   more than half a palm, and following them puts a hook on every letter.
//   Once the pen is down, small movements of the fingers count as well.
// - If the hand is missing for a moment the stroke stays open, and is joined
//   up when the hand comes back.

import { OneEuro2D } from './oneEuro.js';

export const PEN = {
  ON: 0.3, // fingertip gap, in palms, that puts the pen down
  OFF: 0.46, // gap that lifts it
  OPEN: 0.75, // clearly open: lift without waiting as long
  DOWN_MS: 30,
  UP_MS: 85,
  UP_FAST_MS: 40,
  HOLD_MS: 420, // keep a stroke open this long without a hand
  COAST_MS: 100, // the cursor carries on moving for this long
  FIST: 0.42, // index finger folded in: a fist, not a pinch
  SETTLE_MS: 130, // fingers are still closing for this long after the pen lands
  BRIDGE: 1.8, // longest join after a gap, in palms
  SPIKE: 0.8, // fingertips can't move this far from the knuckles in a frame
  NIB: { up: -0.05, across: 0.6 }, // where a pinch lands, from the knuckles, in palms
  RELAX: 0.35, // how fast the tip returns to that place, per palm of travel
};

const smoothstep = (lo, hi, v) => {
  const k = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return k * k * (3 - 2 * k);
};
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const apart = (a, b) => Math.hypot(a.up - b.up, a.across - b.across);

export class AirPen {
  constructor(options = {}) {
    this.o = { ...PEN, ...options };
    this.filter = new OneEuro2D(options.filter);
    this.reset();
  }

  reset() {
    this.filter.reset();
    this.down = false;
    this.finished = [];
    this.points = []; // the stroke so far: { x, y, t } in frame heights
    this.tail = []; // points we may still take back
    this.lead = []; // points from before the pinch was certain
    this.pos = null;
    this.vel = { x: 0, y: 0 };
    this.seen = null; // time of the last good frame
    this.palm = 0.2;
    this.nib = { ...this.o.NIB }; // learned from this writer's own pinches
    this.#forgetHand();
  }

  #forgetHand() {
    this.out = null; // the tip as we hold it, from the knuckles
    this.rel = null; // the fingertips as last seen, the same way
    this.gapWas = null;
    this.up = null;
    this.size = null;
    this.gaps = [];
    this.pinchSince = null;
    this.openSince = null;
    this.liftFrom = null;
    this.restGap = null;
    this.spikes = 0;
    this.lead = [];
  }

  /**
   * One camera frame. `hand` comes from measureHand, or is null when missing.
   * Returns { state, x, y, gap, event } where state is lost | hover | down |
   * holding and event is null | start | end | cancel | restart (one stroke
   * ended and the next began in the same frame). `points` is the stroke being
   * written, `finished` the last one to end, trimmed.
   */
  step(t, hand, { fresh = false, hold = false } = {}) {
    const { o } = this;
    if (hand && !fresh && this.rel) {
      // One fingertip leaping while the palm stays put is a misread, not a move.
      if (apart(hand.tip, this.rel) > o.SPIKE && this.spikes < 2) { this.spikes += 1; hand = null; }
    }
    if (!hand) return this.#missing(t);

    let event = null;
    this.spikes = 0;
    if (fresh) {
      if (this.down) event = this.#lift(t, this.seen);
      this.filter.reset();
      this.#forgetHand();
    }

    const gapMs = this.seen === null ? 0 : t - this.seen;
    const last = this.pos;
    this.palm = hand.palm;
    const slope = this.#slope(t, hand.gap);
    const raw = this.#tip(t, hand, slope);
    const p = this.filter.filter(t, raw.x, raw.y);

    if (last && gapMs > 0 && gapMs < 250 && !fresh) {
      const k = 0.5;
      this.vel.x += k * ((p.x - last.x) / gapMs - this.vel.x);
      this.vel.y += k * ((p.y - last.y) / gapMs - this.vel.y);
    } else {
      this.vel = { x: 0, y: 0 };
    }

    // Back after a gap mid-stroke: join up if it is near enough, else lift.
    if (this.down && gapMs > 70 && last) {
      if (dist(p, last) > o.BRIDGE * hand.palm) event = this.#lift(t, this.seen);
      else this.points.push(...bridge(last, p, this.lastVel, this.seen, t));
    }
    this.lastVel = { ...this.vel };
    this.pos = p;
    this.seen = t;

    const point = { x: p.x, y: p.y, t, raw, out: { ...this.out } };
    const pinched = hold || (hand.gap < o.ON && (this.down || hand.reach > o.FIST));

    if (!this.down) {
      if (pinched) {
        this.pinchSince ??= t;
        this.lead.push(point);
        if (hold || t - this.pinchSince >= o.DOWN_MS) {
          this.down = true;
          this.points = this.lead;
          this.lead = [];
          this.tail = [];
          this.openSince = null;
          this.liftFrom = null;
          this.restGap = hand.gap;
          event = event ? 'restart' : 'start';
        }
      } else {
        this.pinchSince = null;
        this.lead = [];
      }
    } else {
      this.#noteOpening(t, hand.gap, slope);
      if (!hold && hand.gap > o.OFF) {
        this.openSince ??= t;
        this.tail.push(point);
        const wait = hand.gap > o.OPEN ? o.UP_FAST_MS : o.UP_MS;
        if (t - this.openSince >= wait) event = this.#lift(t, this.liftFrom ?? this.openSince);
      } else {
        this.openSince = null;
        this.points.push(...this.tail, point);
        this.tail = [];
      }
    }
    return { state: this.down ? 'down' : 'hover', x: p.x, y: p.y, gap: hand.gap, event };
  }

  /** Lift now, for example when the camera is switched off. */
  finish(t) {
    return this.down ? this.#lift(t, Infinity) : null;
  }

  #missing(t) {
    if (this.seen === null || !this.pos) return { state: 'lost', x: 0, y: 0, gap: null, event: null };
    const gone = t - this.seen;
    // Carry the cursor on a little, slowing down, so a dropped frame doesn't show.
    const coast = Math.min(gone, this.o.COAST_MS);
    const k = coast * (1 - coast / (2.5 * this.o.COAST_MS));
    const x = this.pos.x + this.vel.x * k;
    const y = this.pos.y + this.vel.y * k;
    if (gone <= this.o.HOLD_MS) return { state: this.down ? 'holding' : 'hover', x, y, gap: null, event: null };
    const event = this.down ? this.#lift(t, Infinity) : null;
    this.#forgetHand();
    return { state: 'lost', x, y, gap: null, event };
  }

  #lift(t, from) {
    this.down = false;
    const before = this.points;
    const kept = from === null ? before : before.filter((p) => p.t < from);
    this.points = kept.length ? kept : before.slice(0, 1);
    // Smoothing trails the hand a little. Finish where the hand really was.
    const end = this.points[this.points.length - 1];
    if (end?.raw && kept.length > 2) this.points.push({ ...end.raw, t: end.t + 1 });
    // Take back what the opening fingers did to the tip as well.
    if (end?.out) this.out = { ...end.out };
    this.finished = this.points;
    this.tail = [];
    this.pinchSince = null;
    this.openSince = null;
    this.liftFrom = null;
    this.lead = [];
    // A blink of a pinch while the hand was sweeping past is not writing.
    const first = this.points[0];
    const final = this.points[this.points.length - 1];
    const ms = first && final ? final.t - first.t : 0;
    const fast = Math.hypot(this.vel.x, this.vel.y) * 1000 > 3 * this.palm;
    if (!first || (ms < 70 && fast)) return 'cancel';
    return 'end';
  }

  // How quickly the fingers are opening (+) or closing (-), in palms a second.
  #slope(t, gap) {
    this.gaps.push({ t, gap });
    while (this.gaps.length > 2 && t - this.gaps[1].t >= 60) this.gaps.shift();
    const from = this.gaps[0];
    const dt = (t - from.t) / 1000;
    return dt > 0 && dt < 0.25 ? (gap - from.gap) / dt : 0;
  }

  #tip(t, hand, slope) {
    const { o } = this;
    const rel = hand.tip;
    if (!this.out) {
      this.out = { ...this.nib };
      this.up = { ...hand.up };
      this.size = hand.palm;
    } else {
      // Direction and size change slowly, so the jitter can be taken out of them.
      this.up.x += 0.5 * (hand.up.x - this.up.x);
      this.up.y += 0.5 * (hand.up.y - this.up.y);
      this.size += 0.35 * (hand.palm - this.size);
      if (this.down && t - this.points[0].t > o.SETTLE_MS) {
        // Follow the fingers, except while they open or for a one-frame misread.
        // A misread jumps out and back, and leaving out both jumps cancels them.
        const opening = smoothstep(0.7, 1.8, Math.abs(slope));
        const jump = smoothstep(0.1, 0.25, Math.abs(hand.gap - this.gapWas));
        const follow = 1 - Math.max(opening, jump);
        this.out.up += follow * (rel.up - this.rel.up);
        this.out.across += follow * (rel.across - this.rel.across);
        if (follow === 1 && hand.gap < o.ON) {
          this.nib.up += 0.03 * (rel.up - this.nib.up);
          this.nib.across += 0.03 * (rel.across - this.nib.across);
        }
      } else if (!this.down) {
        // Ease back to the usual place while the hand travels, where it won't show.
        const k = Math.min(0.2, (o.RELAX * dist(hand.anchor, this.anchor)) / hand.palm);
        this.out.up += k * (this.nib.up - this.out.up);
        this.out.across += k * (this.nib.across - this.out.across);
      }
    }
    this.rel = rel;
    this.gapWas = hand.gap;
    this.anchor = hand.anchor;
    const { up, out, size } = this;
    const across = { x: -up.y * hand.side, y: up.x * hand.side };
    return {
      x: hand.anchor.x + (out.up * up.x + out.across * across.x) * size,
      y: hand.anchor.y + (out.up * up.y + out.across * across.y) * size,
    };
  }

  // Remember when the fingers began to part, so the end of the stroke can be
  // trimmed back to there once it turns out to be a real lift.
  #noteOpening(t, gap, slope) {
    if (slope > 0.9 && gap > this.restGap + 0.05) {
      this.liftFrom ??= this.gaps[0].t;
    } else if (gap < this.o.OFF) {
      this.liftFrom = null;
      if (Math.abs(slope) < 0.7) this.restGap += 0.2 * (gap - this.restGap);
    }
  }
}

// Points to fill a gap, leaving in the direction the hand was already going.
function bridge(a, b, vel, t0, t1) {
  const ms = t1 - t0;
  const n = Math.min(8, Math.floor(ms / 33));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let vx = (vel?.x || 0) * ms;
  let vy = (vel?.y || 0) * ms;
  const speed = Math.hypot(vx, vy);
  const chord = Math.hypot(dx, dy);
  if (speed > chord && speed > 0) { vx *= chord / speed; vy *= chord / speed; }
  const out = [];
  for (let i = 1; i < n; i += 1) {
    const k = i / n;
    out.push({ x: a.x + vx * k + (dx - vx) * k * k, y: a.y + vy * k + (dy - vy) * k * k, t: t0 + ms * k });
  }
  return out;
}
