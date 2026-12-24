// Strokes. A stroke is { color, size, erase, points: [[x, y, width], ...] } in
// page units. Everything on the page is drawn from these, on screen and in the
// exported picture alike.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Builds one stroke point by point, thinner where the pen moves quickly. */
export class StrokeBuilder {
  constructor({ color, size, erase = false, vary = true }) {
    this.stroke = { color, size, erase, points: [] };
    this.vary = vary && !erase;
    this.f = 1;
    this.last = null;
  }

  /** pressure is 0..1 from a stylus, or null to go by speed. */
  add(x, y, t, pressure = null) {
    const { stroke, last } = this;
    if (last) {
      const d = Math.hypot(x - last.x, y - last.y);
      if (d < 0.6) return false;
      if (this.vary) {
        const speed = d / Math.max(1, t - last.t); // px per ms
        const want = pressure === null ? 1.12 - 0.42 * clamp(speed / 1.6, 0, 1) : 0.45 + 1.1 * pressure;
        this.f += clamp(d / (stroke.size * 3 + 6), 0.05, 0.5) * (want - this.f);
      }
    } else if (this.vary && pressure !== null) {
      this.f = 0.45 + 1.1 * pressure;
    }
    stroke.points.push([x, y, stroke.size * this.f]);
    this.last = { x, y, t };
    return true;
  }
}

/** Evens out what is left of a shaky hand. The two ends stay where they are. */
export function smoothPoints(points, passes = 2) {
  let pts = points;
  for (let n = 0; n < passes && pts.length > 2; n += 1) {
    const from = pts;
    pts = from.map((p, i) => {
      if (i === 0 || i === from.length - 1) return p;
      const a = from[i - 1];
      const b = from[i + 1];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4, (a[2] + 2 * p[2] + b[2]) / 4];
    });
  }
  return pts;
}

/**
 * Drops points that sit on a straight run, to keep saved pages small. Gaps stay
 * short, because the curve rounds a corner by as much as its neighbours are far.
 */
export function thinPoints(points, tolerance = 0.15, gap = 6) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const a = out[out.length - 1];
    const p = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    const off = len ? Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len : Infinity;
    if (len > gap || off > tolerance || Math.abs(p[2] - a[2]) > 0.3) out.push(p);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Runs a smooth curve (Catmull-Rom) through the points and samples it every
 * `step` units or less, with the width carried along. Returns [x, y, w, along].
 */
export function sampleCurve(points, step = 1.2) {
  const n = points.length;
  if (n < 2) return points.map((p) => [p[0], p[1], p[2], 0]);
  const out = [];
  let along = 0;
  let prev = null;
  const push = (x, y, w) => {
    if (prev) along += Math.hypot(x - prev[0], y - prev[1]);
    prev = [x, y, w, along];
    out.push(prev);
  };
  for (let i = 0; i < n - 1; i += 1) {
    const a = points[i - 1] ?? points[i];
    const b = points[i];
    const c = points[i + 1];
    const d = points[i + 2] ?? c;
    const len = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const parts = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < parts; k += 1) {
      const t = k / parts;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3);
      push(cr(0), cr(1), b[2] + (c[2] - b[2]) * t);
    }
  }
  const last = points[n - 1];
  push(last[0], last[1], last[2]);
  return out;
}

/**
 * How much of its width the pen has at `along` units into a stroke of `total`:
 * a pen meets the paper and leaves it a little thinner than it writes.
 */
export function taper(along, total, size) {
  const reach = Math.min(total / 3, size * 2.2 + 6);
  if (reach <= 0) return 1;
  const ease = (u) => 0.42 + 0.58 * Math.sin((Math.min(1, u) * Math.PI) / 2);
  return Math.min(ease(along / reach), ease((total - along) / (reach * 0.8)));
}

/**
 * Draws a stroke as a run of short round-ended pieces along a smooth curve, so
 * the width can change gently from one end to the other. Pieces of about the
 * same width share a path, which keeps the number of draw calls small.
 */
export function drawStroke(ctx, stroke) {
  const { points } = stroke;
  if (!points.length) return;
  ctx.save();
  if (stroke.erase) ctx.globalCompositeOperation = 'destination-out';
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0][0], points[0][1], points[0][2] / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  // A tidied shape keeps its corners; anything written by hand is a curve.
  const curve = stroke.shape ? sampleCurve(points.flatMap((p, i) => (i && i < points.length - 1 ? [p, p] : [p])), 2) : sampleCurve(points, 1.2);
  const total = curve[curve.length - 1][3];
  const shaped = !stroke.erase && !stroke.shape;
  const width = (p) => (shaped ? p[2] * taper(p[3], total, stroke.size) : p[2]);
  let w = width(curve[0]);
  ctx.beginPath();
  ctx.moveTo(curve[0][0], curve[0][1]);
  for (let i = 1; i < curve.length; i += 1) {
    const p = curve[i];
    ctx.lineTo(p[0], p[1]);
    const next = curve[i + 1] ? width(curve[i + 1]) : null;
    if (next === null || Math.abs(next - w) > Math.max(0.12, w * 0.04)) {
      ctx.lineWidth = w;
      ctx.stroke();
      if (next === null) break;
      w = next;
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
    }
  }
  ctx.restore();
}
