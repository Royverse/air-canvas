// Turns the model's 21 landmarks into the few numbers the pen needs.
//
// Positions are in "frame heights": x runs 0..aspect and is mirrored, so it
// matches what you see of yourself, and y runs 0..1. One unit is the same
// distance in both directions, which landmarks on their own don't give you.

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_KNUCKLE = 5;
const INDEX_TIP = 8;
const MIDDLE_KNUCKLE = 9;
const LITTLE_KNUCKLE = 17;

/** Bones between landmarks, for drawing the preview. */
export const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export function measureHand(landmarks, aspect, score = 1) {
  if (!landmarks || landmarks.length < 21) return null;
  const at = (i) => ({ x: (1 - landmarks[i].x) * aspect, y: landmarks[i].y, z: (landmarks[i].z || 0) * aspect });
  const wrist = at(WRIST);
  const thumb = at(THUMB_TIP);
  const index = at(INDEX_TIP);
  const k1 = at(INDEX_KNUCKLE);
  const k2 = at(MIDDLE_KNUCKLE);
  const k4 = at(LITTLE_KNUCKLE);
  const flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // Size of the palm. Any one bone shrinks when the hand tilts, so take the
  // longest of three, scaled to about the same length on a real hand.
  const palm = Math.max(flat(wrist, k2), flat(wrist, k1) * 1.03, flat(k1, k4) * 1.4);
  if (!(palm > 0.015) || !Number.isFinite(palm)) return null;

  // The palm's own directions: up the middle finger, and across towards the
  // index finger. Read in these, a pinch looks the same at any tilt and on
  // either hand.
  const len = flat(wrist, k2) || 1;
  const up = { x: (k2.x - wrist.x) / len, y: (k2.y - wrist.y) / len };
  const side = Math.sign((k1.x - k4.x) * -up.y + (k1.y - k4.y) * up.x) || 1;
  const anchor = { x: (k1.x + k2.x) / 2, y: (k1.y + k2.y) / 2 };
  const dx = (thumb.x + index.x) / 2 - anchor.x;
  const dy = (thumb.y + index.y) / 2 - anchor.y;

  const xs = [thumb.x, index.x, k1.x, k2.x, wrist.x];
  const ys = [thumb.y, index.y, k1.y, k2.y];
  return {
    palm,
    score,
    // The knuckles hardly move when the fingers pinch, so they anchor the pen.
    anchor,
    up,
    side,
    // Where the two fingertips meet, from the knuckles, in palms.
    tip: { up: (dx * up.x + dy * up.y) / palm, across: ((dx * -up.y + dy * up.x) * side) / palm },
    // Gap between the fingertips, in palms: the same near the camera or far.
    gap: flat(thumb, index) / palm,
    // How far the index finger reaches from its knuckle. Small means a fist.
    reach: Math.hypot(index.x - k1.x, index.y - k1.y, index.z - k1.z) / palm,
    // Distance from the pinching fingers to the nearest edge of the picture.
    margin: Math.min(Math.min(...xs), aspect - Math.max(...xs), Math.min(...ys), 1 - Math.max(...ys)),
  };
}
