// Maps a comfortable part of the camera picture to the whole screen, so the
// hand never has to go near the edge of the picture, where tracking fails.
//
// The part is sized by the hand (about four palms across, the same sweep of the
// arm whether you sit close or far) and keeps the shape of the screen, so a
// circle in the air is a circle on the page. It is placed around your hand when
// it first appears, and if the hand goes past an edge the part moves with it,
// the way a mouse mat can be shifted under a mouse.

export const REACH = {
  PALMS: 4.4,
  MAX_W: 0.66, // of the picture
  MAX_H: 0.6,
  MIN: 0.42, // of the largest size
  EDGE_X: 0.07, // of a frame height, kept clear at the sides
  TOP: 0.05,
  BOTTOM: 0.2, // the palm hangs below the fingertips
};

const clamp = (v, lo, hi) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));

export class Reach {
  constructor(options = {}) {
    this.o = { ...REACH, ...options };
    this.aspect = 4 / 3;
    this.screen = { w: 1280, h: 720 };
    this.palm = null;
    this.cx = null;
    this.cy = null;
    this.#size();
  }

  setCamera(aspect) { this.aspect = aspect; this.#size(); this.#keepIn(); }

  setScreen(w, h) { this.screen = { w, h }; this.#size(); this.#keepIn(); }

  /** A new hand: size the part to it, and centre on it if it is out of range. */
  place(p, palm) {
    this.palm = palm;
    this.#size();
    const inside = this.cx !== null
      && Math.abs(p.x - this.cx) < this.w / 2 && Math.abs(p.y - this.cy) < this.h / 2;
    if (!inside) { this.cx = p.x; this.cy = p.y; }
    this.#keepIn();
  }

  /** Call while the pen is up. Never while it is down: the page would slide. */
  follow(p, palm, dt) {
    if (this.cx === null) { this.place(p, palm); return; }
    this.palm += (palm - this.palm) * Math.min(1, dt / 2.5);
    this.#size();
    this.cx += Math.max(0, p.x - (this.cx + this.w / 2)) - Math.max(0, this.cx - this.w / 2 - p.x);
    this.cy += Math.max(0, p.y - (this.cy + this.h / 2)) - Math.max(0, this.cy - this.h / 2 - p.y);
    this.#keepIn();
  }

  /** Frame heights to screen pixels. */
  toScreen(p) {
    return {
      x: clamp(((p.x - (this.cx ?? this.aspect / 2)) / this.w + 0.5) * this.screen.w, 0, this.screen.w),
      y: clamp(((p.y - (this.cy ?? 0.4)) / this.h + 0.5) * this.screen.h, 0, this.screen.h),
    };
  }

  #size() {
    const { o } = this;
    const shape = this.screen.w / this.screen.h;
    const most = Math.min(this.aspect * o.MAX_W, o.MAX_H * shape);
    // For a tall screen the long way is up and down, so size that by the palm.
    const want = this.palm === null ? most : this.palm * o.PALMS * Math.min(1, shape);
    this.w = clamp(want, most * o.MIN, most);
    this.h = this.w / shape;
  }

  #keepIn() {
    if (this.cx === null) return;
    const { o } = this;
    this.cx = clamp(this.cx, o.EDGE_X + this.w / 2, this.aspect - o.EDGE_X - this.w / 2);
    this.cy = clamp(this.cy, o.TOP + this.h / 2, 1 - o.BOTTOM - this.h / 2);
  }
}
