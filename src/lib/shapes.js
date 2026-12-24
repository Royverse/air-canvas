// Tidying up. Hold the pen still at the end of a line, circle, box or triangle
// and it is redrawn the way it was meant. Points are [x, y, ...] in page units.
// Pure, so each shape can be tested.

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function length(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i += 1) l += dist(pts[i - 1], pts[i]);
  return l;
}

/** n points spread evenly along the path. */
export function resample(pts, n) {
  const total = length(pts);
  if (pts.length < 2 || total === 0) return Array.from({ length: n }, () => [pts[0][0], pts[0][1]]);
  const out = [[pts[0][0], pts[0][1]]];
  const step = total / (n - 1);
  let want = step;
  let done = 0;
  for (let i = 1; i < pts.length && out.length < n - 1; i += 1) {
    const d = dist(pts[i - 1], pts[i]);
    while (d > 0 && done + d >= want && out.length < n - 1) {
      const k = (want - done) / d;
      out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k]);
      want += step;
    }
    done += d;
  }
  const last = pts[pts.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

function offLine(p, a, b) {
  const l = dist(a, b);
  if (!l) return dist(p, a);
  return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / l;
}

// Douglas-Peucker: the few points that keep the shape.
function corners(pts, tol) {
  if (pts.length < 3) return pts.slice();
  let worst = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = offLine(pts[i], pts[0], pts[pts.length - 1]);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tol) return [pts[0], pts[pts.length - 1]];
  return [...corners(pts.slice(0, at + 1), tol).slice(0, -1), ...corners(pts.slice(at), tol)];
}

const along = (a, b, n) => Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);

function polygon(cs) {
  const out = [];
  for (let i = 0; i < cs.length; i += 1) out.push(...along(cs[i], cs[(i + 1) % cs.length], 8));
  out.push([cs[0][0], cs[0][1]]);
  return out;
}

function snapAngle(a) {
  const quarter = Math.PI / 2;
  const near = Math.round(a / quarter) * quarter;
  return Math.abs(a - near) < 0.14 ? near : a;
}

/**
 * What the stroke was meant to be, or null if it is just writing. Returns
 * { kind: 'line' | 'circle' | 'ellipse' | 'rectangle' | 'triangle', points }.
 */
export function recognize(raw) {
  if (!raw || raw.length < 4) return null;
  const total = length(raw);
  if (total < 24) return null;
  const pts = resample(raw, 64);
  const a = pts[0];
  const b = pts[pts.length - 1];
  const chord = dist(a, b);

  // A line: nearly as long end to end as along the way, and never far off it.
  if (chord > 0.9 * total) {
    const off = Math.max(...pts.map((p) => offLine(p, a, b)));
    if (off < Math.max(4, 0.07 * chord)) {
      // Close to level or upright? Then make it exactly so.
      const ang = snapAngle(Math.atan2(b[1] - a[1], b[0] - a[0]));
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const h = chord / 2;
      const s = [mid[0] - Math.cos(ang) * h, mid[1] - Math.sin(ang) * h];
      const e = [mid[0] + Math.cos(ang) * h, mid[1] + Math.sin(ang) * h];
      return { kind: 'line', points: [...along(s, e, 12), e] };
    }
    return null;
  }

  // Everything else has to come back to where it began.
  if (chord > Math.max(0.22 * total, 30)) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const box = { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  const size = Math.hypot(box.w, box.h);
  if (Math.min(box.w, box.h) < 0.12 * Math.max(box.w, box.h)) return null; // a loop that is really a scribble

  const loop = pts.slice(0, -1);
  const cx = loop.reduce((s, p) => s + p[0], 0) / loop.length;
  const cy = loop.reduce((s, p) => s + p[1], 0) / loop.length;

  // Polygons: the corners of the closed path.
  let cs = corners([...loop, loop[0]], 0.07 * size).slice(0, -1);
  // The start is rarely a real corner: drop it if the line runs straight through.
  if (cs.length > 3 && offLine(cs[0], cs[cs.length - 1], cs[1]) < 0.06 * size) cs = cs.slice(1);
  const polyErr = (shape) => {
    let worst = 0;
    for (const p of loop) {
      let best = Infinity;
      for (let i = 0; i < shape.length; i += 1) best = Math.min(best, segDist(p, shape[i], shape[(i + 1) % shape.length]));
      worst = Math.max(worst, best);
    }
    return worst / size;
  };

  // An ellipse along the stroke's own main direction.
  let sxx = 0; let syy = 0; let sxy = 0;
  for (const [x, y] of loop) { sxx += (x - cx) ** 2; syy += (y - cy) ** 2; sxy += (x - cx) * (y - cy); }
  const ang = snapAngle(0.5 * Math.atan2(2 * sxy, sxx - syy));
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  const local = loop.map(([x, y]) => [(x - cx) * cos + (y - cy) * sin, -(x - cx) * sin + (y - cy) * cos]);
  let rx = Math.max(...local.map((p) => Math.abs(p[0])));
  let ry = Math.max(...local.map((p) => Math.abs(p[1])));
  rx = (rx + Math.sqrt(2 * local.reduce((s, p) => s + p[0] ** 2, 0) / local.length)) / 2;
  ry = (ry + Math.sqrt(2 * local.reduce((s, p) => s + p[1] ** 2, 0) / local.length)) / 2;
  const ellErr = local.reduce((s, [x, y]) => s + Math.abs(Math.hypot(x / rx, y / ry) - 1), 0) / local.length;

  if (cs.length === 3 && polyErr(cs) < 0.08) return { kind: 'triangle', points: start(polygon(cs), raw[0]) };
  if (cs.length === 4 && polyErr(cs) < 0.08 && ellErr > 0.05) {
    // Square it up along its longest side.
    let longest = 0;
    let dir = 0;
    for (let i = 0; i < 4; i += 1) {
      const p = cs[i];
      const q = cs[(i + 1) % 4];
      if (dist(p, q) > longest) { longest = dist(p, q); dir = Math.atan2(q[1] - p[1], q[0] - p[0]); }
    }
    dir = snapAngle(((dir % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2));
    const c = Math.cos(dir);
    const s = Math.sin(dir);
    const us = cs.map(([x, y]) => (x - cx) * c + (y - cy) * s);
    const vs = cs.map(([x, y]) => -(x - cx) * s + (y - cy) * c);
    const sorted = (v) => [...v].sort((m, n) => m - n);
    const [u0, u1] = [(sorted(us)[0] + sorted(us)[1]) / 2, (sorted(us)[2] + sorted(us)[3]) / 2];
    const [v0, v1] = [(sorted(vs)[0] + sorted(vs)[1]) / 2, (sorted(vs)[2] + sorted(vs)[3]) / 2];
    const back = ([u, v]) => [cx + u * c - v * s, cy + u * s + v * c];
    const rect = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(back);
    return { kind: 'rectangle', points: start(polygon(clockwise(rect, loop)), raw[0]) };
  }
  if (ellErr < 0.11) {
    const round = Math.min(rx, ry) / Math.max(rx, ry) > 0.86;
    if (round) { rx = (rx + ry) / 2; ry = rx; }
    // Go round the same way the hand did, from where it began.
    const turn = Math.sign(area(loop)) || 1;
    const a0 = Math.atan2(local[0][1] / ry, local[0][0] / rx);
    const out = [];
    for (let i = 0; i <= 72; i += 1) {
      const t = a0 + (turn * i * Math.PI * 2) / 72;
      const u = rx * Math.cos(t);
      const v = ry * Math.sin(t);
      out.push([cx + u * cos - v * sin, cy + u * sin + v * cos]);
    }
    return { kind: round ? 'circle' : 'ellipse', points: out };
  }
  return null;
}

function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const k = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy);
}

function area(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

function clockwise(shape, like) {
  return Math.sign(area(shape)) === Math.sign(area(like)) ? shape : shape.slice().reverse();
}

// Begin a closed shape at the corner nearest where the pen began.
function start(closed, from) {
  const ring = closed.slice(0, -1);
  let best = 0;
  for (let i = 0; i < ring.length; i += 8) if (dist(ring[i], from) < dist(ring[best], from)) best = i;
  const out = [...ring.slice(best), ...ring.slice(0, best)];
  out.push(out[0]);
  return out;
}

/**
 * The in-between of two paths, for the moment a stroke turns into its shape.
 * k runs 0 (as written) to 1 (tidied).
 */
export function morph(from, to, k, n = 96) {
  const a = resample(from, n);
  const b = resample(to, n);
  return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * k, p[1] + (b[i][1] - p[1]) * k]);
}
