// The gesture engine Air Canvas had before (src/main.js at 7a38cdc), with the
// drawing calls swapped for a list of points and nothing else changed. Kept so
// the tests can measure the new one against it.

const W = 800; const H = 600;
const PINCH_ON = 0.05; const PINCH_OFF = 0.12;
const CONF_RISE = 0.35; const CONF_DECAY = -0.18;
const VELOCITY_EMA_ALPHA = 0.35; const VELOCITY_SUPPRESS_LOW = 8; const VELOCITY_SUPPRESS_HIGH = 25;
const CONF_DECAY_FAST = -0.55; const STAB_FRAMES = 3; const JUMP_PX = 40; const HAND_LOSS_GRACE_FRAMES = 8;
const Q = 0.01; const R = 0.1;

const lerp = (a, b, t) => a + (b - a) * t;
const velocitySuppression = (speed) => {
  if (speed <= VELOCITY_SUPPRESS_LOW) return 0;
  if (speed >= VELOCITY_SUPPRESS_HIGH) return 1;
  const t = (speed - VELOCITY_SUPPRESS_LOW) / (VELOCITY_SUPPRESS_HIGH - VELOCITY_SUPPRESS_LOW);
  return t * t * (3 - 2 * t);
};
const kalmanStep = (measured, state, vel, k) => {
  const predicted = state + vel;
  const kGain = k / (k + R);
  const updated = predicted + kGain * (measured - predicted);
  return { s: updated, v: updated - state, k: (1 - kGain) * k + Q };
};

/** Runs filmed frames through it. Returns runs of ink, in frame heights. */
export function runBefore(film, aspect = 4 / 3) {
  let sx = 0, sy = 0, vx = 0, vy = 0, kx = 1, ky = 1, initialized = false;
  let prevSx = 0, prevSy = 0, handSpeed = 0;
  let pinching = false, pinchConfidence = 0, isStabilising = false, stabFrames = 0;
  let lastX = 0, lastY = 0, handLossCounter = 0;
  const runs = [];
  let run = null;
  const out = (x, y, t) => ({ x: x / W * aspect, y: y / H, t });

  for (const { t, hands } of film) {
    let inked = false;
    if (!hands.length) {
      handLossCounter += 1;
      if (handLossCounter > HAND_LOSS_GRACE_FRAMES) {
        pinchConfidence = Math.max(0, pinchConfidence - 0.15);
        if (pinchConfidence === 0) { pinching = false; isStabilising = false; }
      }
      continue; // the gap is bridged by the next segment, or not
    }
    handLossCounter = 0;
    const lm = hands[0];
    const thumbTip = lm[4]; const indexTip = lm[8];
    const rawX = (1 - indexTip.x) * W; const rawY = indexTip.y * H;
    if (!initialized) { sx = rawX; sy = rawY; prevSx = rawX; prevSy = rawY; initialized = true; }
    const fX = kalmanStep(rawX, sx, vx, kx); const fY = kalmanStep(rawY, sy, vy, ky);
    sx = fX.s; vx = fX.v; kx = fX.k; sy = fY.s; vy = fY.v; ky = fY.k;
    handSpeed = VELOCITY_EMA_ALPHA * Math.hypot(sx - prevSx, sy - prevSy) + (1 - VELOCITY_EMA_ALPHA) * handSpeed;
    prevSx = sx; prevSy = sy;
    const dist = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y, (thumbTip.z - indexTip.z) * 0.5);
    if (dist < PINCH_ON) pinchConfidence = Math.min(1, pinchConfidence + CONF_RISE * (1 - velocitySuppression(handSpeed)));
    else if (dist > PINCH_OFF) pinchConfidence = Math.max(0, pinchConfidence + lerp(CONF_DECAY, CONF_DECAY_FAST, velocitySuppression(handSpeed)));
    const isPinching = pinchConfidence > (pinching ? 0.25 : 0.65);

    if (isPinching && !pinching) {
      isStabilising = true; stabFrames = 0;
      if (Math.hypot(sx - lastX, sy - lastY) > JUMP_PX || !lastX) {
        sx = rawX; sy = rawY; vx = 0; vy = 0; kx = 1; ky = 1; prevSx = sx; prevSy = sy; handSpeed = 0;
      }
    } else if (isPinching && pinching && isStabilising) {
      stabFrames += 1; lastX = sx; lastY = sy;
      if (stabFrames >= STAB_FRAMES) { isStabilising = false; run = [out(sx, sy, t)]; runs.push(run); inked = true; }
    } else if (isPinching && pinching) {
      if (handSpeed < VELOCITY_SUPPRESS_HIGH) {
        if (!run) { run = [out(lastX, lastY, t)]; runs.push(run); }
        run.push(out(sx, sy, t)); inked = true;
      }
      lastX = sx; lastY = sy;
    } else if (isStabilising) { isStabilising = false; stabFrames = 0; }
    pinching = isPinching;
    if (!inked) run = null;
  }
  return runs;
}
