// The first visit: before anyone has a camera on, a hand writes on the page
// the way the app works. A small picture shows the hand pinching, the pen
// follows it, the ink thins where the hand speeds up, and a wobbly underline
// is held still at the end and tidied straight. It runs on the same ink and
// shape code as real writing. Nothing it draws is kept.

import { StrokeBuilder, sampleCurve, drawStroke } from './lib/ink.js';
import { recognize, morph } from './lib/shapes.js';
import { BONES } from './lib/hand.js';

// "hello", joined up, in letter units: the baseline is y = 0, an "l" reaches
// up to about -2.45. Run through a smooth curve when drawn.
const HELLO = [
  [-0.25, -0.02], [0.05, -0.28], [0.36, -0.95], [0.52, -1.75], [0.53, -2.3], [0.4, -2.47], [0.27, -2.2], [0.2, -1.4], [0.17, -0.6], [0.15, 0],
  [0.22, -0.45], [0.38, -0.85], [0.58, -0.95], [0.72, -0.78], [0.74, -0.4], [0.76, -0.08], [0.9, 0.02], [1.05, -0.12],
  [1.25, -0.38], [1.42, -0.72], [1.42, -0.97], [1.27, -1.0], [1.14, -0.75], [1.13, -0.35], [1.25, -0.05], [1.48, 0.01], [1.66, -0.2],
  [1.86, -0.75], [2.02, -1.5], [2.07, -2.2], [1.97, -2.47], [1.82, -2.3], [1.76, -1.6], [1.76, -0.8], [1.82, -0.2], [1.98, 0.02], [2.18, -0.2],
  [2.38, -0.75], [2.54, -1.5], [2.59, -2.2], [2.49, -2.47], [2.34, -2.3], [2.28, -1.6], [2.28, -0.8], [2.34, -0.2], [2.5, 0.02], [2.7, -0.15],
  [2.86, -0.55], [3.0, -0.9], [3.12, -1.0], [2.95, -0.95], [2.8, -0.65], [2.82, -0.2], [3.0, 0.01], [3.22, -0.15], [3.33, -0.55], [3.24, -0.92], [3.1, -1.0],
  [3.3, -0.98], [3.55, -1.02], [3.75, -1.1],
];
const BOX = { left: -0.3, right: 3.85, top: -2.5, bottom: 0.75 }; // the word and its underline
const UNIT = 60; // strokes are built at this many pixels to a letter unit, then scaled
const INK = '#1e293b';
const LINE = '#7f77dd';

// The hand in the picture, in palms, from photographs of a real pinch (see
// test/hands.js). Thumb and index tip move between open and pinched.
const HAND = {
  0: [0, 0], 1: [-0.25, -0.18], 2: [-0.42, -0.4], 3: [-0.5, -0.66], 5: [-0.25, -0.96], 6: [-0.3, -1.35], 7: [-0.3, -1.55],
  9: [0, -1], 10: [0.03, -1.4], 11: [0.05, -1.7], 12: [0.06, -1.95], 13: [0.21, -0.93], 14: [0.27, -1.3], 15: [0.3, -1.6], 16: [0.32, -1.8],
  17: [0.4, -0.8], 18: [0.5, -1.1], 19: [0.55, -1.3], 20: [0.58, -1.48],
};
const THUMB = [[-0.58, -1.1], [-0.76, -1.0]];
const INDEX = [[-0.3, -1.85], [-0.72, -0.86]];
const PINCH_AT = [-0.74, -0.93];

const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => k * k * (3 - 2 * k);

/** The script: a list of moments { t (ms), x, y (letter units), pinch 0..1, ink }. */
function script() {
  const out = [];
  let t = 0;
  const at = (x, y, pinch, ink = null, dt = 16) => { out.push({ t, x, y, pinch, ink }); t += dt; };

  // The word, slower round the turns, the way a hand writes.
  const word = sampleCurve(HELLO.map(([x, y]) => [x, y, 1]), 0.02);
  const start = word[0];
  for (let i = 0; i < 26; i += 1) at(lerp(start[0] - 0.9, start[0], ease(i / 25)), lerp(start[1] + 0.9, start[1], ease(i / 25)), 0);
  for (let i = 0; i < 8; i += 1) at(start[0], start[1], ease(i / 7));
  for (let i = 1; i < word.length; i += 1) {
    const a = word[i - 1];
    const b = word[i];
    const c = word[i + 1] ?? b;
    const turn = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]));
    const bend = Math.min(Math.PI - Math.abs(turn - Math.PI), 1);
    at(b[0], b[1], 1, 'word', 1.05 + 9 * bend);
  }
  // Open the fingers and travel to the underline.
  const end = word[word.length - 1];
  const u0 = [-0.15, 0.5];
  for (let i = 0; i < 6; i += 1) at(lerp(end[0], end[0] + 0.12, i / 5), lerp(end[1], end[1] - 0.04, i / 5), 1 - ease(i / 5));
  for (let i = 0; i < 30; i += 1) at(lerp(end[0] + 0.12, u0[0], ease(i / 29)), lerp(end[1] - 0.04, u0[1], ease(i / 29)), 0);
  for (let i = 0; i < 8; i += 1) at(u0[0], u0[1], ease(i / 7));
  // A wobbly underline, then the pen rests at the end of it.
  for (let i = 0; i <= 52; i += 1) {
    const k = i / 52;
    at(lerp(u0[0], 3.7, ease(k) * 0.85 + k * 0.15), u0[1] + 0.07 * Math.sin(k * 7.5) + 0.05 * k - 0.025 * Math.sin(k * 19), 1, 'line', 14);
  }
  const last = out[out.length - 1];
  for (let i = 0; i < 42; i += 1) at(last.x + 0.004 * Math.sin(i), last.y, 1, 'rest');
  for (let i = 0; i < 18; i += 1) at(last.x, last.y, 1, 'rest');
  // Let go, and drift away.
  for (let i = 0; i < 10; i += 1) at(last.x + 0.03 * i, last.y - 0.02 * i, 1 - ease(i / 9));
  for (let i = 0; i < 40; i += 1) at(last.x + 0.3 + 0.012 * i, last.y - 0.2 - 0.03 * i, 0, 'away');
  return out;
}

/**
 * Plays the demonstration on `canvas` (a layer over the page) and moves the
 * `cursor` and the hand picture with it. Returns stop(), which fades it all out.
 */
export function playDemo({ sheet, canvas, cursor, figure, avoid, reduced = false }) {
  const ctx = canvas.getContext('2d');
  const bones = figure.querySelector('canvas').getContext('2d');
  const moments = script();
  const word = new StrokeBuilder({ color: INK, size: 4.8 });
  const line = new StrokeBuilder({ color: LINE, size: 4.6, vary: false });
  let tidy = null; // { from, to, t0 }
  let stopped = false;
  let i = 0;
  let t0 = null;

  // Where the letter units sit on the page, worked out again every frame so a
  // turned phone or a resized window just carries on.
  function place() {
    const r = sheet.getBoundingClientRect();
    const card = avoid?.offsetParent ? avoid.getBoundingClientRect() : null;
    const bottom = card && card.top < r.bottom ? card.top - r.top - 20 : r.height;
    // On a narrow page the hand picture sits above the word, not over it.
    const f = figure.hidden ? null : figure.getBoundingClientRect();
    const top = f && r.width < 640 ? Math.max(0, f.bottom - r.top) : 0;
    const w = r.width * 0.84;
    const h = Math.max(80, (bottom - top) * 0.8);
    const u = Math.min(w / (BOX.right - BOX.left), h / (BOX.bottom - BOX.top), 84);
    const cx = r.width / 2 - ((BOX.left + BOX.right) / 2) * u;
    const cy = Math.max(12, (top + bottom) / 2) - ((BOX.top + BOX.bottom) / 2) * u;
    return { r, u, cx, cy };
  }

  function draw(g) {
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const cw = Math.round(g.r.width * dpr);
    const ch = Math.round(g.r.height * dpr);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    const k = (g.u / UNIT) * dpr;
    ctx.setTransform(k, 0, 0, k, g.cx * dpr, g.cy * dpr);
    drawStroke(ctx, word.stroke);
    if (tidy) {
      const now = Math.min(1, (performance.now() - tidy.t0) / 260);
      const pts = now < 1 ? morph(tidy.from, tidy.to, 1 - (1 - now) ** 3) : tidy.to;
      drawStroke(ctx, { color: LINE, size: line.stroke.size, shape: true, points: pts.map((p) => [p[0], p[1], line.stroke.size]) });
    } else drawStroke(ctx, line.stroke);
  }

  function showHand(m) {
    const fw = figure.clientWidth;
    const fh = figure.clientHeight;
    const c = bones.canvas;
    if (c.width !== fw * 2 || c.height !== fh * 2) { c.width = fw * 2; c.height = fh * 2; }
    bones.setTransform(2, 0, 0, 2, 0, 0);
    bones.clearRect(0, 0, fw, fh);
    // The pinch point moves over the middle of the picture as the pen moves over the page.
    const nx = (m.x - BOX.left) / (BOX.right - BOX.left);
    const ny = (m.y - BOX.top) / (BOX.bottom - BOX.top);
    const px = fw * (0.2 + 0.32 * nx);
    const py = fh * (0.36 + 0.24 * ny);
    const palm = fh * 0.36;
    const pts = [];
    for (let n = 0; n < 21; n += 1) {
      let p = HAND[n];
      if (n === 4) p = [lerp(THUMB[0][0], THUMB[1][0], m.pinch), lerp(THUMB[0][1], THUMB[1][1], m.pinch)];
      if (n === 8) p = [lerp(INDEX[0][0], INDEX[1][0], m.pinch), lerp(INDEX[0][1], INDEX[1][1], m.pinch)];
      pts.push([px + (p[0] - PINCH_AT[0]) * palm, py + (p[1] - PINCH_AT[1]) * palm]);
    }
    bones.lineCap = 'round';
    bones.lineJoin = 'round';
    bones.strokeStyle = '#b9aefc';
    bones.lineWidth = 1.8;
    bones.beginPath();
    for (const [a, b] of BONES) { bones.moveTo(...pts[a]); bones.lineTo(...pts[b]); }
    bones.stroke();
    bones.fillStyle = '#fff';
    for (const n of [4, 8]) { bones.beginPath(); bones.arc(...pts[n], 2.6, 0, Math.PI * 2); bones.fill(); }
    if (m.pinch > 0.8) {
      bones.strokeStyle = `rgba(185, 174, 252, ${(m.pinch - 0.8) * 5})`;
      bones.lineWidth = 1.5;
      bones.beginPath();
      bones.arc((pts[4][0] + pts[8][0]) / 2, (pts[4][1] + pts[8][1]) / 2, 7, 0, Math.PI * 2);
      bones.stroke();
    }
  }

  function moveCursor(m, g) {
    const x = g.r.left + g.cx + m.x * g.u;
    const y = g.r.top + g.cy + m.y * g.u;
    cursor.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    cursor.style.setProperty('--close', Math.max(0, Math.min(1, m.pinch)).toFixed(2));
    cursor.style.setProperty('--c', m.ink === 'line' || m.ink === 'rest' ? LINE : INK);
    cursor.style.setProperty('--s', `${Math.max(3, 5 * (g.u / UNIT))}px`);
    cursor.dataset.state = m.ink === 'away' ? 'lost' : m.pinch > 0.85 ? 'down' : 'hover';
    cursor.classList.toggle('resting', m.ink === 'rest');
  }

  function feed(m) {
    const x = m.x * UNIT;
    const y = m.y * UNIT;
    if (m.ink === 'word') word.add(x, y, m.t);
    if (m.ink === 'line') line.add(x, y, m.t);
    if (m.ink === 'rest' && !tidy) {
      // The real recognizer decides, exactly as it does for a visitor's own line.
      const shape = recognize(line.stroke.points);
      if (shape && moments.filter((n) => n.ink === 'rest' && n.t <= m.t).length > 34) {
        tidy = { from: line.stroke.points, to: shape.points, t0: performance.now() };
      }
    }
  }

  if (reduced) {
    moments.forEach(feed);
    tidy = tidy && { ...tidy, t0: -1e9 };
    draw(place());
    figure.hidden = true;
    return () => { canvas.classList.add('gone'); };
  }

  figure.hidden = false;
  const frame = (now) => {
    if (stopped) return;
    t0 ??= now;
    const t = now - t0;
    while (i < moments.length && moments[i].t <= t) feed(moments[i++]);
    const g = place();
    const m = moments[Math.min(i, moments.length - 1)];
    if (i < moments.length) {
      moveCursor(m, g);
      showHand(m);
    } else {
      cursor.dataset.state = 'lost';
      figure.classList.add('gone');
    }
    draw(g);
    // Keep drawing a little after the end, so a resize still finds the page right.
    if (i < moments.length || (tidy && performance.now() - tidy.t0 < 400)) requestAnimationFrame(frame);
    else { watch = new ResizeObserver(() => !stopped && draw(place())); watch.observe(sheet); }
  };
  let watch = null;
  requestAnimationFrame(frame);

  return function stop() {
    if (stopped) return;
    stopped = true;
    watch?.disconnect();
    cursor.dataset.state = 'lost';
    canvas.classList.add('gone');
    figure.classList.add('gone');
    setTimeout(() => { figure.hidden = true; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); }, 450);
  };
}
