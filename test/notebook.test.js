import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Notebook } from '../src/lib/notebook.js';
import { StrokeBuilder, smoothPoints, thinPoints } from '../src/lib/ink.js';
import { advise, cameraProblem } from '../src/lib/coach.js';

const stroke = (n = 1) => ({ color: '#123456', size: 6, erase: false, points: [[n, n, 6], [n + 10.04, n + 5, 5.5], [n + 20, n, 6]] });
const saved = (book) => Notebook.from(JSON.parse(JSON.stringify(book)));

test('undo and redo, with clear among them', () => {
  const b = new Notebook();
  b.add(stroke(1)); b.add(stroke(2)); b.clear(); b.add(stroke(3));
  assert.equal(b.page.strokes.length, 1);
  b.undo(); b.undo();
  assert.equal(b.page.strokes.length, 2);
  b.undo(); b.undo();
  assert.ok(b.isEmpty && !b.canUndo && !b.undo());
  b.redo(); b.redo(); b.redo(); b.redo();
  assert.equal(b.page.strokes[0].points[0][0], 3);
  b.undo(); b.add(stroke(9));
  assert.ok(!b.canRedo, 'something new ends redo');
});

test('a notebook comes back as it was saved, and can still be undone', () => {
  const b = new Notebook(800, 600);
  b.add(stroke(1)); b.nextPaper(); b.addPage(300, 700); b.add({ ...stroke(4), erase: true });
  const c = saved(b);
  assert.equal(c.at, 1);
  assert.equal(c.pages[0].paper, 'lined');
  assert.equal(c.page.strokes[0].erase, true);
  assert.deepEqual([c.page.w, c.page.h], [300, 700]);
  assert.ok(Math.abs(c.pages[0].strokes[0].points[1][0] - 11.04) <= 0.06);
  assert.ok(c.undo() && c.isEmpty);
});

test('damaged saves lose only the damaged part', () => {
  for (const bad of [null, 3, {}, { v: 1 }, { v: 1, pages: [null, { w: 'x' }] }]) assert.equal(Notebook.from(bad).pages.length, 1);
  const data = JSON.parse(JSON.stringify((() => { const b = new Notebook(); b.add(stroke()); b.add(stroke(2)); return b; })()));
  data.pages[0].s[0].p[2] = null;
  assert.equal(Notebook.from(data).page.strokes.length, 1);
});

test('pages: only an empty one can be removed, and one always stays', () => {
  const b = new Notebook();
  assert.ok(!b.removePage());
  b.add(stroke()); b.addPage(10, 10);
  assert.ok(b.removePage());
  assert.equal(b.at, 0);
  assert.ok(!b.isEmpty);
});

test('an unused page takes the shape of the window, a used one keeps its own', () => {
  const b = new Notebook(100, 100);
  b.fit(200, 300);
  assert.equal(b.page.h, 300);
  b.add(stroke()); b.fit(500, 500);
  assert.equal(b.page.h, 300);
});

test('lines thin out with speed, unless asked not to', () => {
  const draw = (ms, vary) => { const s = new StrokeBuilder({ color: '#000', size: 10, vary }); for (let i = 0; i < 30; i += 1) s.add(i * 12, 0, i * ms); return s.stroke.points.at(-1)[2]; };
  assert.ok(draw(4, true) < 8.5 && draw(4, true) > 6);
  assert.ok(draw(60, true) > 10);
  assert.equal(draw(4, false), 10);
});

test('smoothing keeps the ends, thinning keeps the shape and corners', () => {
  const zig = Array.from({ length: 41 }, (_, i) => [i, i % 2, 4]);
  const s = smoothPoints(zig);
  assert.deepEqual([s[0], s.at(-1)], [zig[0], zig.at(-1)]);
  assert.ok(Math.max(...s.slice(2, -2).map((p) => Math.abs(p[1] - 0.5))) < 0.1);
  const corner = [...Array.from({ length: 50 }, (_, i) => [i, 0, 4]), ...Array.from({ length: 50 }, (_, i) => [49, i + 1, 4])];
  const t = thinPoints(corner);
  assert.ok(t.length < 40);
  assert.ok(t.some(([x, y]) => x === 49 && y === 0));
  assert.ok(t.every((p, i) => !i || Math.hypot(p[0] - t[i - 1][0], p[1] - t[i - 1][1]) <= 7));
});

test('advice fits what is wrong', () => {
  const fine = { now: 10000, startedAt: 0, seenAt: 9990, light: 120, fps: 30, palm: 0.2, margin: 0.2, strokes: 5, state: 'hover' };
  const says = (change) => advise({ ...fine, ...change }).text;
  assert.equal(says({}), 'Ready');
  assert.match(says({ seenAt: null }), /Show your hand/);
  assert.match(says({ seenAt: 8000, light: 20 }), /dark/);
  assert.match(says({ seenAt: 9000, margin: 0.01 }), /left the picture/);
  assert.match(says({ palm: 0.5 }), /back a little/);
  assert.match(says({ palm: 0.04 }), /closer/);
  assert.match(says({ strokes: 0 }), /Pinch/);
  assert.equal(says({ state: 'holding' }), 'Writing');
  assert.match(cameraProblem({ name: 'NotAllowedError' }), /blocked/);
  assert.match(cameraProblem({ name: 'NotAllowedError' }, false), /https/);
});

test('a tidied stroke can be undone back to the hand-drawn one, and is saved as a shape', () => {
  const b = new Notebook();
  b.add(stroke(1)); b.add(stroke(2));
  b.tidy({ color: '#123456', size: 6, erase: false, points: [[0, 0, 6], [50, 0, 6]] });
  assert.equal(b.page.strokes.length, 2);
  assert.ok(b.page.strokes[1].shape);
  const c = saved(b);
  assert.ok(c.page.strokes[1].shape && !c.page.strokes[0].shape);
  b.undo();
  assert.equal(b.page.strokes[1].points[0][0], 2);
  b.redo();
  assert.ok(b.page.strokes[1].shape);
});
