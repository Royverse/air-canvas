// Runs a filmed sequence through the new tracking, and scores ink against truth.

import { measureHand } from '../src/lib/hand.js';
import { HandLock } from '../src/lib/lock.js';
import { AirPen } from '../src/lib/pen.js';
import { smoothPoints } from '../src/lib/ink.js';

export function runNow(film, { aspect = 4 / 3, options } = {}) {
  const lock = new HandLock();
  const pen = new AirPen(options);
  const strokes = [];
  const steps = [];
  const keep = () => strokes.push(smoothPoints(pen.finished.map((p) => [p.x, p.y, 0])).map(([x, y], i) => ({ x, y, t: pen.finished[i].t })));
  for (const { t, hands } of film) {
    const { hand, fresh } = lock.pick(t, hands.map((h) => measureHand(h, aspect)).filter(Boolean));
    const step = pen.step(t, hand, { fresh });
    if (step.event === 'end' || step.event === 'restart') keep();
    steps.push({ t, ...step });
  }
  if (pen.finish() === 'end') keep();
  return { strokes, steps };
}

const toSegment = (p, a, b) => {
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const u = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a[0] - u * dx, p.y - a[1] - u * dy);
};
export const toPath = (p, path) => {
  let best = path.length === 1 ? Math.hypot(p.x - path[0][0], p.y - path[0][1]) : Infinity;
  for (let i = 1; i < path.length; i += 1) best = Math.min(best, toSegment(p, path[i - 1], path[i]));
  return best;
};

/**
 * count: runs of ink. error: RMS distance from the ink to the letter.
 * worst: furthest stray. shake: RMS second difference, frame to frame wobble.
 * missed: share of the letter with no ink near it. All lengths in frame heights.
 */
export function score(runs, strokes, near = 0.02) {
  // Ink may be drawn with a constant offset without harming the letter, so line
  // the two up by their centres first.
  const ink = runs.flat();
  if (!ink.length) return { count: 0, error: NaN, worst: NaN, shake: NaN, missed: 1 };
  const nearest = (p) => Math.min(...strokes.map((s) => toPath(p, s)));
  let ox = 0; let oy = 0;
  let best = Infinity;
  for (let pass = 0, span = 0.06; pass < 4; pass += 1, span /= 3) {
    const cx = ox; const cy = oy;
    for (let i = -4; i <= 4; i += 1) for (let j = -4; j <= 4; j += 1) {
      const dx = cx + i * span / 4; const dy = cy + j * span / 4;
      const e = ink.reduce((sum, p) => sum + Math.min(0.0016, nearest({ x: p.x + dx, y: p.y + dy }) ** 2), 0);
      if (e < best) { best = e; ox = dx; oy = dy; }
    }
  }
  const moved = runs.map((r) => r.map((p) => ({ x: p.x + ox, y: p.y + oy })));
  const d = moved.flat().map(nearest);
  let shake = 0; let n = 0;
  for (const r of moved) for (let i = 2; i < r.length; i += 1) {
    shake += (r[i].x - 2 * r[i - 1].x + r[i - 2].x) ** 2 + (r[i].y - 2 * r[i - 1].y + r[i - 2].y) ** 2; n += 1;
  }
  let seen = 0; let all = 0;
  const paths = moved.map((r) => r.map((p) => [p.x, p.y]));
  for (const s of strokes) for (let i = 1; i < s.length; i += 1) for (let k = 0; k < 8; k += 1) {
    const p = { x: s[i - 1][0] + (s[i][0] - s[i - 1][0]) * k / 8, y: s[i - 1][1] + (s[i][1] - s[i - 1][1]) * k / 8 };
    all += 1;
    if (paths.some((q) => toPath(p, q) < near)) seen += 1;
  }
  return { count: runs.length, error: Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length), worst: Math.max(...d), shake: Math.sqrt(shake / Math.max(1, n)), missed: 1 - seen / all };
}
