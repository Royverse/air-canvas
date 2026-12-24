import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recognize, morph } from '../src/lib/shapes.js';
import { random } from './hands.js';

const shaky = (pts, amount = 2, seed = 3) => { const r = random(seed); return pts.map(([x, y]) => [x + r.gauss() * amount, y + r.gauss() * amount]); };
const ring = (cx, cy, rx, ry, n = 80, from = 0) => Array.from({ length: n + 1 }, (_, i) => [cx + rx * Math.cos(from + i / n * 6.2), cy + ry * Math.sin(from + i / n * 6.2)]);
const path = (cs, per = 20) => cs.slice(0, -1).flatMap((p, i) => Array.from({ length: per }, (_, k) => [p[0] + (cs[i + 1][0] - p[0]) * k / per, p[1] + (cs[i + 1][1] - p[1]) * k / per])).concat([cs.at(-1)]);

test('a wobbly line becomes straight, and level when it nearly is', () => {
  const s = recognize(shaky(path([[10, 100], [310, 112]]), 1.5));
  assert.equal(s?.kind, 'line');
  assert.ok(Math.abs(s.points[0][1] - s.points.at(-1)[1]) < 0.01, 'level');
});

test('circles, ellipses, boxes and triangles', () => {
  assert.equal(recognize(shaky(ring(200, 200, 90, 88), 2.5))?.kind, 'circle');
  assert.equal(recognize(shaky(ring(200, 200, 150, 70), 2.5))?.kind, 'ellipse');
  assert.equal(recognize(shaky(path([[50, 50], [300, 54], [298, 200], [52, 196], [50, 52]]), 2))?.kind, 'rectangle');
  assert.equal(recognize(shaky(path([[100, 300], [200, 100], [300, 300], [102, 298]]), 2))?.kind, 'triangle');
});

test('writing is left alone', () => {
  const zig = path([[0, 0], [30, 60], [60, 0], [90, 60], [120, 0], [150, 60]], 10);
  assert.equal(recognize(zig), null);
  const s = Array.from({ length: 60 }, (_, i) => [100 + 40 * Math.sin(i / 59 * Math.PI * 2), i * 3]);
  assert.equal(recognize(s), null);
  assert.equal(recognize([[0, 0], [5, 1], [9, 0], [12, 2]]), null, 'too small');
});

test('a tidied box is square to the page and goes round the way it was drawn', () => {
  const s = recognize(shaky(path([[50, 50], [52, 200], [300, 198], [298, 52], [51, 50]]), 2));
  assert.equal(s.kind, 'rectangle');
  const xs = s.points.map((p) => Math.round(p[0]));
  assert.ok(new Set(xs).size > 4);
  assert.ok(Math.hypot(s.points[0][0] - 50, s.points[0][1] - 50) < 12, 'starts where the pen did');
  assert.ok(s.points[8][0] < 60, 'first side goes down, as drawn');
});

test('the in-between runs from the stroke to the shape', () => {
  const from = [[0, 0], [10, 5], [20, 0]];
  const to = [[0, 0], [10, 0], [20, 0]];
  assert.deepEqual(morph(from, to, 1, 3)[1].map(Math.round), [10, 0]);
  assert.ok(morph(from, to, 0.5, 3)[1][1] > 0);
});

test('ink runs smoothly through its points and is thinner where the pen lands and leaves', async () => {
  const { sampleCurve, taper } = await import('../src/lib/ink.js');
  const c = sampleCurve([[0, 0, 4], [10, 0, 4], [20, 10, 8]], 1);
  assert.deepEqual(c[0].slice(0, 2), [0, 0]);
  assert.deepEqual(c.at(-1).slice(0, 3), [20, 10, 8]);
  assert.ok(c.every((p, i) => !i || Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) <= 1.2));
  assert.ok(taper(0, 200, 6) < 0.5 && taper(100, 200, 6) === 1 && taper(200, 200, 6) < 0.5);
});
