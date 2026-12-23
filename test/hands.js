// A made-up hand for the tests: 21 landmarks from a script, with the faults a
// real camera adds. Seeded, so every run is the same.

export function random(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next());
  return { next, gauss };
}

const lerp = (a, b, k) => a + (b - a) * k;

// Palm frame, in palms. [open, pinched] for the two fingertips that matter.
const FIXED = {
  0: [0, 0], 1: [-0.25, -0.18], 2: [-0.42, -0.4], 3: [-0.5, -0.66], 5: [-0.25, -0.96], 6: [-0.3, -1.35], 7: [-0.3, -1.55],
  9: [0, -1], 10: [0.03, -1.4], 11: [0.05, -1.7], 12: [0.06, -1.95], 13: [0.21, -0.93], 14: [0.27, -1.3], 15: [0.3, -1.6], 16: [0.32, -1.8],
  17: [0.4, -0.8], 18: [0.5, -1.1], 19: [0.55, -1.3], 20: [0.58, -1.48],
};
// The places come from real photographs: pinched, the fingertips meet about 0.6
// of a palm to the side of the knuckles, and open they sit well above that.
const THUMB = [[-0.58, -1.1], [-0.76, -1.0]];
const INDEX = [[-0.3, -1.85], [-0.72, -0.86]];

/** Where the pinching fingertips meet, relative to the wrist, in palms. */
export const PINCH_AT = [(THUMB[1][0] + INDEX[1][0]) / 2, (THUMB[1][1] + INDEX[1][1]) / 2];

/**
 * Landmarks for a hand whose pinch point is at (x, y), in frame heights as the
 * writer sees it (mirrored). pinch runs 0 open to 1 closed. The fingers move,
 * the palm does not: that is what a real pinch does to the picture.
 */
export function makeHand({ x, y, palm = 0.2, pinch = 0, aspect = 4 / 3, noise = 0, rnd = null }) {
  const pts = [];
  for (let i = 0; i < 21; i += 1) {
    let p = FIXED[i];
    if (i === 4) p = [lerp(THUMB[0][0], THUMB[1][0], pinch), lerp(THUMB[0][1], THUMB[1][1], pinch)];
    if (i === 8) p = [lerp(INDEX[0][0], INDEX[1][0], pinch), lerp(INDEX[0][1], INDEX[1][1], pinch)];
    const px = x + (p[0] - PINCH_AT[0]) * palm + (rnd ? rnd.gauss() * noise : 0);
    const py = y + (p[1] - PINCH_AT[1]) * palm + (rnd ? rnd.gauss() * noise : 0);
    pts.push({ x: 1 - px / aspect, y: py, z: 0 });
  }
  return pts;
}

const ease = (k) => k * k * (3 - 2 * k);

/** Letters as polylines in a unit box, so each has strokes we know. */
export const LETTERS = {
  a: [[[0.8, 0.45], [0.55, 0.36], [0.28, 0.45], [0.18, 0.68], [0.3, 0.92], [0.55, 0.95], [0.78, 0.75], [0.8, 0.4], [0.8, 0.95]]],
  i: [[[0.5, 0.4], [0.5, 0.95]], [[0.5, 0.14], [0.51, 0.15]]],
  r: [[[0.3, 0.4], [0.3, 0.95], [0.3, 0.65], [0.45, 0.44], [0.7, 0.42]]],
  H: [[[0.2, 0.05], [0.2, 0.95]], [[0.8, 0.05], [0.8, 0.95]], [[0.2, 0.5], [0.8, 0.5]]],
  o: [Array.from({ length: 25 }, (_, i) => [0.5 + 0.32 * Math.sin(i / 24 * Math.PI * 2), 0.65 - 0.3 * Math.cos(i / 24 * Math.PI * 2)])],
};

/**
 * Writes `text` in the air: a list of 30 fps frames, each { t, pinch, x, y, on },
 * where on says the writer means to be writing.
 */
export function writing(text, { x = 0.35, y = 0.28, size = 0.2, speed = 0.45, fps = 30, travel = 0.35 } = {}) {
  const strokes = [...text].flatMap((ch, n) => LETTERS[ch].map((s) => s.map(([px, py]) => [x + (n + px) * size * 0.95, y + py * size])));
  const frames = [];
  const dt = 1000 / fps;
  let t = 0;
  let at = strokes[0][0];
  const push = (px, py, pinch, on) => { frames.push({ t, x: px, y: py, pinch, on }); t += dt; };
  for (let i = 0; i < 15; i += 1) push(...at, 0, false);
  strokes.forEach((s, n) => {
    // Move there with an open hand, then close the fingers over about 130 ms.
    const go = n ? Math.round(travel * fps) : 0;
    const from = at;
    for (let i = 1; i <= go; i += 1) push(lerp(from[0], s[0][0], ease(i / go)), lerp(from[1], s[0][1], ease(i / go)), 0, false);
    for (let i = 1; i <= 4; i += 1) push(...s[0], ease(i / 4), false);
    for (let i = 0; i < 3; i += 1) push(...s[0], 1, true);
    const lens = s.slice(1).map((p, i) => Math.hypot(p[0] - s[i][0], p[1] - s[i][1]));
    const total = lens.reduce((a, b) => a + b, 0);
    const steps = Math.max(2, Math.round(total / speed * fps));
    for (let i = 1; i <= steps; i += 1) {
      let d = total * i / steps;
      let k = 0;
      while (k < lens.length - 1 && d > lens[k]) { d -= lens[k]; k += 1; }
      const u = Math.min(1, d / lens[k]);
      push(lerp(s[k][0], s[k + 1][0], u), lerp(s[k][1], s[k + 1][1], u), 1, true);
    }
    at = s[s.length - 1];
    // Open again. The writer is already leaving for the next stroke.
    const next = strokes[n + 1]?.[0] ?? at;
    for (let i = 1; i <= 4; i += 1) push(lerp(at[0], next[0], 0.03 * i), lerp(at[1], next[1], 0.03 * i), 1 - ease(i / 4), false);
    at = [lerp(at[0], next[0], 0.12), lerp(at[1], next[1], 0.12)];
  });
  for (let i = 0; i < 20; i += 1) push(...at, 0, false);
  return { frames, strokes };
}

/** Adds the faults. Returns { t, hands: [landmarks, ...], truth } for each frame. */
export function film(frames, { seed = 1, noise = 0.0025, drop = 0, dropRun = 3, flicker = 0, spike = 0, second = null, palm = 0.2, aspect = 4 / 3 } = {}) {
  const rnd = random(seed);
  let gone = 0;
  return frames.map((f, i) => {
    if (!gone && rnd.next() < drop) gone = 1 + Math.floor(rnd.next() * dropRun);
    const missing = gone > 0;
    if (gone) gone -= 1;
    let pinch = f.pinch;
    if (f.on && rnd.next() < flicker) pinch = 0.35; // the model misreads the fingertips for a frame
    const hands = [];
    if (!missing) {
      const jump = spike && rnd.next() < spike ? 0.45 : 0;
      hands.push(makeHand({ x: f.x + jump, y: f.y, palm, pinch, aspect, noise, rnd }));
    }
    if (second && i >= second.from && i < second.to) hands.push(makeHand({ x: second.x, y: second.y, palm: second.palm ?? palm, pinch: second.pinch ?? 0, aspect, noise, rnd }));
    return { t: f.t, hands, truth: f };
  });
}
