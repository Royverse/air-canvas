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

/** Draws a stroke. Curves run through the middle of each pair of points. */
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
  } else {
    for (let i = 0; i < points.length; i += 1) drawPiece(ctx, points, i);
  }
  ctx.restore();
}

function drawPiece(ctx, pts, i) {
  const p = pts[i];
  const a = pts[i - 1];
  const b = pts[i + 1];
  ctx.beginPath();
  ctx.lineWidth = p[2];
  if (a) ctx.moveTo((a[0] + p[0]) / 2, (a[1] + p[1]) / 2);
  else ctx.moveTo(p[0], p[1]);
  if (a && b) ctx.quadraticCurveTo(p[0], p[1], (p[0] + b[0]) / 2, (p[1] + b[1]) / 2);
  else if (b) ctx.lineTo((p[0] + b[0]) / 2, (p[1] + b[1]) / 2);
  else ctx.lineTo(p[0], p[1]);
  ctx.stroke();
}
