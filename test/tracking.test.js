import { test } from 'node:test';
import assert from 'node:assert/strict';
import { film, makeHand, random, writing } from './hands.js';
import { runBefore } from './before.js';
import { runNow, score, toPath } from './measure.js';
import { measureHand } from '../src/lib/hand.js';
import { HandLock } from '../src/lib/lock.js';
import { AirPen } from '../src/lib/pen.js';
import { OneEuro2D } from '../src/lib/oneEuro.js';
import { Reach } from '../src/lib/reach.js';

const ASPECT = 4 / 3;
const seeds = [1, 2, 3, 4, 5, 6];
const shift = (steps, from, to) => {
  const s = steps.filter((p) => p.t >= from && p.t < to);
  return Math.max(...s.map((p) => Math.hypot(p.x - s[0].x, p.y - s[0].y)));
};
// A hand held still: pinch(t) gives how closed the fingers are.
const still = (ms, pinch, faults) => film(Array.from({ length: Math.round(ms / 33.3) }, (_, i) => ({ t: i * 33.3, x: 0.6, y: 0.4, pinch: pinch(i * 33.3), on: true })), faults);

test('the pinch gap is the same near or far, and at any tilt', () => {
  const gaps = [0.08, 0.2, 0.4].map((palm) => measureHand(makeHand({ x: 0.6, y: 0.5, palm, pinch: 1 }), ASPECT).gap);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.001);
  assert.ok(gaps[0] < 0.3);
  assert.ok(measureHand(makeHand({ x: 0.6, y: 0.5, pinch: 0 }), ASPECT).gap > 0.6);
});

test('left and right hands put the pen in the same place', () => {
  const right = makeHand({ x: 0.6, y: 0.5, pinch: 1 });
  const left = right.map((p) => ({ ...p, x: 1 - p.x }));
  const a = measureHand(right, ASPECT);
  const b = measureHand(left, ASPECT);
  assert.equal(a.side, -b.side);
  assert.ok(Math.abs(a.tip.across - b.tip.across) < 1e-9 && Math.abs(a.tip.up - b.tip.up) < 1e-9);
});

test('writing comes out in the right number of strokes, closer to the letters than before', () => {
  for (const faults of [{}, { drop: 0.06 }, { flicker: 0.08 }, { spike: 0.03 }, { palm: 0.1, noise: 0.002 }, { palm: 0.34 }, { drop: 0.05, flicker: 0.05, spike: 0.02 }]) {
    for (const speed of [0.3, 0.8]) {
      const { frames, strokes } = writing('Hair', { speed, x: 0.15 });
      for (const seed of seeds) {
        const shot = film(frames, { seed, ...faults });
        const now = score(runNow(shot).strokes, strokes);
        const before = score(runBefore(shot), strokes);
        const label = JSON.stringify({ faults, speed, seed, now, before });
        assert.equal(now.count, strokes.length, label);
        assert.ok(now.error < 0.012, label);
        assert.ok(now.worst < 0.03, label);
        assert.ok(now.missed < 0.12, label);
        // Where the old one drew too little to judge, there is nothing to beat.
        if (before.missed < 0.5) assert.ok(now.error < before.error, label);
      }
    }
  }
});

test('pinching does not move the tip', () => {
  const { steps } = runNow(still(3000, (t) => (t < 1000 ? 0 : Math.min(1, (t - 1000) / 200)), { noise: 0.001 }));
  assert.ok(steps.some((s) => s.event === 'start'));
  assert.ok(shift(steps, 900, 1500) < 0.004, `${shift(steps, 900, 1500)}`);
});

test('a stroke survives the hand vanishing for a third of a second', () => {
  const { frames, strokes } = writing('o', { speed: 0.4 });
  const mid = frames[Math.round(frames.length / 2)].t;
  const shot = film(frames).map((f) => (f.t >= mid && f.t < mid + 330 ? { ...f, hands: [] } : f));
  const { strokes: ink, steps } = runNow(shot);
  assert.equal(ink.length, 1);
  assert.ok(steps.some((s) => s.state === 'holding'));
  assert.ok(score(ink, strokes).error < 0.012);
});

test('a hand that is really gone lifts the pen, and is picked up again at once', () => {
  const hand = (t) => (t > 1000 && t < 2500 ? [] : [makeHand({ x: 0.6, y: 0.4, pinch: 1 })]);
  const shot = Array.from({ length: 120 }, (_, i) => ({ t: i * 33.3, hands: hand(i * 33.3) }));
  const { steps, strokes } = runNow(shot);
  assert.equal(strokes.length, 2);
  assert.ok(steps.find((s) => s.event === 'end').t < 1500);
  assert.ok(steps.filter((s) => s.event === 'start')[1].t < 2500 + 140);
});

test('a flicker of the fingertips neither starts nor breaks a stroke', () => {
  const open = runNow(still(2000, (t) => (Math.round(t / 33.3) % 12 === 0 && t > 300 ? 1 : 0)));
  assert.equal(open.strokes.length, 0);
  const shut = runNow(still(3000, (t) => (t < 300 || t > 2700 ? 0 : Math.round(t / 33.3) % 9 === 0 ? 0.2 : 1)));
  assert.equal(shut.strokes.length, 1);
});

test('a fist is not a pinch', () => {
  const pen = new AirPen();
  const lm = makeHand({ x: 0.6, y: 0.4, pinch: 1 });
  lm[8] = { x: lm[5].x + 0.02, y: lm[5].y + 0.03, z: 0 };
  lm[4] = { x: lm[8].x + 0.01, y: lm[8].y, z: 0 };
  let s;
  for (let i = 0; i < 20; i += 1) s = pen.step(i * 33, measureHand(lm, ASPECT), { fresh: i === 0 });
  assert.equal(s.state, 'hover');
});

test('a second hand never takes the pen while the first is there', () => {
  const { frames, strokes } = writing('Ha', { speed: 0.4, x: 0.15 });
  const shot = film(frames, { drop: 0.05, second: { x: 1.1, y: 0.5, palm: 0.26, pinch: 1, from: 30, to: 200 } });
  const { strokes: ink } = runNow(shot);
  assert.equal(ink.length, 4);
  for (const p of ink.flat()) assert.ok(Math.min(...strokes.map((s) => toPath(p, s))) < 0.05);
});

test('a second hand is taken up once the first has gone', () => {
  const lock = new HandLock();
  const a = measureHand(makeHand({ x: 0.4, y: 0.4 }), ASPECT);
  const b = measureHand(makeHand({ x: 1.0, y: 0.4 }), ASPECT);
  let took = null;
  for (let i = 0; i < 60; i += 1) {
    const t = i * 33;
    const r = lock.pick(t, i < 20 ? [a, b] : [b]);
    if (i >= 3 && i < 20) assert.equal(r.hand, a);
    if (r.fresh && i > 20) took ??= t - 20 * 33;
  }
  assert.ok(took > 300 && took < 500, `${took}`);
});

test('holding the space bar writes without a pinch', () => {
  const pen = new AirPen();
  const events = [];
  for (let i = 0; i < 60; i += 1) {
    const s = pen.step(i * 33, measureHand(makeHand({ x: 0.4 + i * 0.004, y: 0.4 }), ASPECT), { fresh: i === 0, hold: i > 10 && i < 40 });
    if (s.event) events.push(s.event);
  }
  assert.deepEqual(events, ['start', 'end']);
  assert.ok(pen.finished.length > 20);
});

test('the filter is still at rest and keeps up when moving', () => {
  const rnd = random(5);
  const f = new OneEuro2D();
  let rest = 0;
  for (let i = 0; i < 90; i += 1) { const p = f.filter(i * 33, 0.5 + rnd.gauss() * 0.0025, 0.5); if (i > 20) rest += (p.x - 0.5) ** 2; }
  assert.ok(Math.sqrt(rest / 69) < 0.0014, `shakes by ${Math.sqrt(rest / 69)}`);
  const g = new OneEuro2D();
  let p;
  for (let i = 0; i <= 30; i += 1) p = g.filter(i * 33.3, (i / 30) * 0.8, 0.5);
  assert.ok(0.8 - p.x < 0.02, `trails by ${0.8 - p.x}`);
});

test('the page is covered without going near the edge of the picture', () => {
  for (const [w, h] of [[1280, 800], [344, 882], [844, 390], [1920, 1080]]) for (const aspect of [4 / 3, 3 / 4, 16 / 9]) for (const palm of [0.08, 0.2, 0.35]) {
    const r = new Reach();
    r.setCamera(aspect);
    r.setScreen(w, h);
    r.place({ x: aspect / 2, y: 0.5 }, palm);
    assert.ok(r.cx - r.w / 2 > 0.05 && r.cx + r.w / 2 < aspect - 0.05);
    assert.ok(r.cy - r.h / 2 > 0.03 && r.cy + r.h / 2 < 0.85);
    assert.ok(Math.abs(r.w / r.h - w / h) < 1e-6, 'a circle stays a circle');
  }
});

test('going past the edge brings the area along', () => {
  const r = new Reach();
  r.setScreen(1280, 800);
  r.place({ x: 0.6, y: 0.4 }, 0.12);
  const edge = r.cx + r.w / 2;
  assert.equal(r.toScreen({ x: edge + 0.05, y: 0.4 }).x, 1280);
  r.follow({ x: edge + 0.05, y: 0.4 }, 0.12, 0.033);
  assert.ok(Math.abs(r.cx + r.w / 2 - edge - 0.05) < 0.005);
});
