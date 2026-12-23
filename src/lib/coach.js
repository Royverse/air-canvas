// The one line of advice under the title. Pure, so every case can be tested.

/**
 * @param s now, startedAt, seenAt (last time a hand was seen, or null),
 *          light (0..255 or null), fps, ms (to read one picture), palm, margin, strokes, state, spaceHint
 * @returns { text, tone } where tone is info | good | warn
 */
export function advise(s) {
  const missing = s.seenAt === null ? s.now - s.startedAt : s.now - s.seenAt;
  if (s.seenAt === null || missing > 700) {
    if (s.light !== null && s.light < 45) return { text: 'Too dark. Try a lamp or face a window.', tone: 'warn' };
    if (missing < 700) return { text: 'Looking for your hand', tone: 'info' };
    if (s.seenAt !== null && s.margin !== null && s.margin < 0.04) return { text: 'Your hand left the picture', tone: 'warn' };
    return { text: 'Show your hand to the camera', tone: 'info' };
  }
  if (s.palm > 0.42) return { text: 'Move back a little', tone: 'warn' };
  if (s.palm < 0.06) return { text: 'Move a little closer', tone: 'warn' };
  if (s.margin !== null && s.margin < 0.015) return { text: 'Keep your hand inside the picture', tone: 'warn' };
  if (s.ms > 85) return { text: 'This device reads the camera slowly. Write slowly too.', tone: 'warn' };
  if (s.fps !== null && s.fps < 11) return { text: 'The camera is slow. More light helps.', tone: 'warn' };
  if (s.state === 'down' || s.state === 'holding') return { text: 'Writing', tone: 'good' };
  if (s.strokes === 0) return { text: 'Pinch your thumb and finger to write', tone: 'info' };
  if (s.strokes < 3) return { text: 'Open your fingers to move', tone: 'info' };
  return { text: 'Ready', tone: 'good' };
}

/** Why the camera didn't start, in words someone can act on. */
export function cameraProblem(error, secure = true) {
  if (!secure) return 'The camera needs a secure (https) page. You can still draw by hand.';
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'The camera is blocked. Allow it in your browser’s site settings, or carry on with a mouse, finger or stylus.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found. You can still draw with a mouse, finger or stylus.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Another app may be using the camera. Close it and try again.';
    default:
      return 'Hand tracking couldn’t start. Try again, or carry on with a mouse, finger or stylus.';
  }
}
