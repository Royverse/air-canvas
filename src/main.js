// Air Canvas: a notepad you can write on in the air, or with a mouse, finger or
// stylus. The thinking lives in ./lib, where it can be tested; this file joins
// it to the page.

import { HandCamera } from './camera.js';
import { PageView, exportPage } from './view.js';
import { Notebook } from './lib/notebook.js';
import { StrokeBuilder, smoothPoints } from './lib/ink.js';
import { BONES, measureHand } from './lib/hand.js';
import { HandLock } from './lib/lock.js';
import { AirPen } from './lib/pen.js';
import { Reach } from './lib/reach.js';
import { advise, cameraProblem } from './lib/coach.js';

const $ = (id) => document.getElementById(id);
const BOOK_KEY = 'air-canvas:notebook';
const PREFS_KEY = 'air-canvas:prefs';
const RUBBER = 3.5; // the eraser is this much wider than the pen
const DWELL_MS = 1000;
const MAGNET = 30; // how far from a button the hand can be and still have it

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };

// ── The notebook and the page ──────────────────────────────────────────────

const stage = $('stage');
const sheet = $('sheet');
const prefs = { color: '#1e293b', size: 6, vary: true, mirror: true, hand: false, met: false, ...read(PREFS_KEY) };
const book = Notebook.from(read(BOOK_KEY));
const view = new PageView(sheet, { paper: $('paperLayer'), ink: $('inkLayer'), wet: $('wetLayer') });
let erasing = false;

let saveTimer = null;
let warnedFull = false;
function saveNow() {
  if (saveTimer === null) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  if (write(BOOK_KEY, book)) warnedFull = false;
  else if (!warnedFull) { warnedFull = true; say('This browser has no room left to save. Save the page as a picture.', 'warn', 8000); }
}
function changed() {
  saveTimer ??= setTimeout(saveNow, 400);
  refresh();
}
window.addEventListener('pagehide', saveNow);
const savePrefs = () => write(PREFS_KEY, prefs);

function layout() {
  const { clientWidth: w, clientHeight: h } = stage;
  if (!w || !h) return;
  book.fit(w, h);
  view.show(book.page, w, h);
  reach.setScreen(window.innerWidth, window.innerHeight);
}

function refresh() {
  $('undoBtn').disabled = !book.canUndo;
  $('redoBtn').disabled = !book.canRedo;
  $('clearBtn').disabled = book.isEmpty && book.pages.length < 2;
  $('saveBtn').disabled = book.isEmpty;
  $('prevBtn').disabled = book.at === 0;
  const last = book.at === book.pages.length - 1;
  const next = $('nextBtn');
  next.classList.toggle('add', last);
  next.disabled = last && book.isEmpty;
  next.title = last ? 'New page' : 'Next page';
  next.setAttribute('aria-label', next.title);
  $('pageNo').textContent = book.pages.length > 1 ? `${book.at + 1}/${book.pages.length}` : '1';
  $('paperBtn').dataset.paper = book.page.paper;
  $('paperBtn').setAttribute('aria-label', `Paper: ${book.page.paper}`);
}

// ── Pen ────────────────────────────────────────────────────────────────────

const penWidth = () => (erasing ? prefs.size * RUBBER + 6 : prefs.size);
const newStroke = (vary = prefs.vary) => new StrokeBuilder({ color: prefs.color, size: penWidth(), erase: erasing, vary });

function showPen() {
  document.querySelectorAll('.ink').forEach((b) => {
    const on = b.hasAttribute('data-erase') ? erasing : !erasing && b.dataset.color === prefs.color;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  $('size').value = prefs.size;
  const shown = penWidth() * view.scale;
  document.documentElement.style.setProperty('--c', prefs.color);
  $('sizeDot').style.setProperty('--s', `${Math.max(2, Math.min(24, prefs.size * view.scale))}px`);
  cursor.style.setProperty('--s', `${Math.max(3, shown)}px`);
  cursor.classList.toggle('rubber', erasing);
}

function setColor(color) { prefs.color = color; erasing = false; showPen(); savePrefs(); }
function setErasing(on) { erasing = on; showPen(); }
function setSize(size) { prefs.size = Math.max(2, Math.min(60, Math.round(size))); showPen(); savePrefs(); }

function commit(stroke) {
  if (!stroke.points.length) return;
  if (stroke.erase && book.isEmpty) { view.redraw(); return; }
  book.add(stroke);
  view.settle(stroke);
  hideWelcome();
  changed();
}

// ── Mouse, finger and stylus ───────────────────────────────────────────────

let drawing = null; // { id, builder }
let stylusAt = -Infinity;

sheet.addEventListener('pointerdown', (e) => {
  if (drawing || e.button > 0 && e.button !== 5) return;
  // While a stylus is in use, a touch is the side of the hand resting on the glass.
  if (e.pointerType === 'pen') stylusAt = e.timeStamp;
  else if (e.pointerType === 'touch' && e.timeStamp - stylusAt < 1500) return;
  e.preventDefault();
  dropAirStroke();
  hideWelcome();
  sheet.setPointerCapture(e.pointerId);
  const wasErasing = erasing;
  if (e.button === 5) erasing = true; // the other end of the stylus
  drawing = { id: e.pointerId, builder: newStroke() };
  erasing = wasErasing;
  extend(e);
});
sheet.addEventListener('pointermove', (e) => { if (drawing?.id === e.pointerId) extend(e); });
for (const type of ['pointerup', 'pointercancel']) {
  sheet.addEventListener(type, (e) => {
    if (drawing?.id !== e.pointerId) return;
    const { stroke } = drawing.builder;
    drawing = null;
    commit({ ...stroke, points: smoothPoints(stroke.points, 1) });
  });
}
function extend(e) {
  const all = e.type === 'pointermove' && e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  for (const p of all.length ? all : [e]) {
    if (p.pointerType === 'pen') stylusAt = p.timeStamp;
    const at = view.toPage(p.clientX, p.clientY);
    drawing.builder.add(at.x, at.y, p.timeStamp, p.pointerType === 'pen' && p.pressure > 0 ? p.pressure : null);
  }
  paintSoon(drawing.builder.stroke);
}

let painting = null;
function paintSoon(stroke) {
  if (!painting) requestAnimationFrame(() => { const s = painting; painting = null; if (s === drawing?.builder.stroke || s === air.builder?.stroke) view.live(s); });
  painting = stroke;
}

// ── Actions ────────────────────────────────────────────────────────────────

function stopStrokes() { drawing = null; dropAirStroke(); }

function undo() { stopStrokes(); if (book.undo()) { view.redraw(); changed(); } }
function redo() { stopStrokes(); if (book.redo()) { view.redraw(); changed(); } }

function clearPage() {
  stopStrokes();
  if (book.clear()) say('Page cleared. Undo brings it back.');
  else if (book.removePage()) say('Empty page removed.');
  else return;
  turnTo(book.at);
}

function turnTo(i) {
  stopStrokes();
  book.go(i);
  layout();
  changed();
}

function nextPage() {
  if (book.at < book.pages.length - 1) turnTo(book.at + 1);
  else if (!book.isEmpty) {
    if (book.addPage(stage.clientWidth, stage.clientHeight)) turnTo(book.at);
    else say('That is as many pages as a notebook holds.', 'warn');
  }
}

function changePaper() {
  const paper = book.nextPaper();
  layout();
  changed();
  say(`${paper[0].toUpperCase()}${paper.slice(1)} paper`);
}

async function savePicture() {
  if (book.isEmpty) return;
  const blob = await exportPage(book.page);
  if (!blob) { say('That page couldn’t be saved as a picture.', 'warn'); return; }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `air-canvas-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  say('Saved as a picture');
}

// ── The status line ────────────────────────────────────────────────────────

let saying = null; // a message that outranks the coaching for a moment
function say(text, tone = 'good', ms = 2600) {
  saying = { until: performance.now() + ms };
  setStatus(text, tone);
  $('announce').textContent = text;
  setTimeout(() => { if (saying && performance.now() >= saying.until - 20) { saying = null; if (!camera.on) setStatus(''); } }, ms);
}
function setStatus(text, tone = 'info') {
  const el = $('status');
  if (el.textContent !== text) { el.textContent = text; el.classList.toggle('wrap', text.length > 44); }
  el.dataset.tone = tone;
  el.hidden = !text;
}

function hideWelcome() {
  $('welcome').hidden = true;
  if (!prefs.met) { prefs.met = true; savePrefs(); }
}

// ── The hand ───────────────────────────────────────────────────────────────

const cursor = $('cursor');
const mirror = $('mirror');
const bones = $('bones').getContext('2d');
const reach = new Reach();
const lock = new HandLock();
const airPen = new AirPen();
// What the pinch is doing: null, 'ink', 'press' (on a button) or 'slide' (the size).
const air = { gesture: null, builder: null, used: 0, target: null, rested: 0, spent: null, t: 0, strokes: 0 };
const seen = { startedAt: 0, at: null, palm: 0.2, margin: null };
let advice = { text: '', since: 0 };
let spaceDown = false;

const camera = new HandCamera($('video'), { onFrame: handFrame, onStop: (error) => cameraOff(cameraProblem(error)) });

function handFrame({ t, hands, aspect, light, fps, ms }) {
  const now = performance.now();
  if (aspect !== reach.aspect) reach.setCamera(aspect);
  mirror.style.aspectRatio = aspect;
  const found = hands.map((h) => measureHand(h, aspect)).filter(Boolean);
  const { hand, fresh } = lock.pick(t, found);
  const step = airPen.step(t, hand, { fresh, hold: spaceDown });
  const dt = Math.min(0.1, (t - air.t) / 1000);
  air.t = t;

  // Finish first: the part of the picture in use may move once the pen is up.
  if (step.event && step.event !== 'start') finishAir(step.event === 'cancel');
  if (step.state !== 'lost') {
    if (hand) {
      Object.assign(seen, { at: now, palm: hand.palm, margin: hand.margin });
      if (fresh) reach.place(step, hand.palm);
      else if (step.state === 'hover' && !step.event) reach.follow(step, hand.palm, dt);
    }
    const p = reach.toScreen(step);
    cursor.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    cursor.style.setProperty('--close', step.gap === null ? 0 : Math.max(0, Math.min(1, (0.85 - step.gap) / 0.55)).toFixed(2));
    aim(step, p, dt);
  } else {
    setTarget(null);
  }
  if (step.event === 'start' || step.event === 'restart') startAir();
  if (step.state === 'down' || step.state === 'holding') penMove(step);
  cursor.dataset.state = step.state;

  drawBones(hands, hand && found.indexOf(hand));
  const text = advise({ now, startedAt: seen.startedAt, seenAt: seen.at, light, fps, ms, palm: seen.palm, margin: seen.margin, strokes: air.strokes, state: step.state });
  // Only change the line once the reason has lasted, so it can be read.
  if (text.text !== advice.text) advice = { ...text, since: now };
  if (!saying && (advice.tone === 'good' || now - advice.since > 350)) setStatus(advice.text, advice.tone);
  if (!$('readout').hidden) {
    $('readout').textContent = `${fps ? Math.round(fps) : '–'} pictures a second, ${ms ? Math.round(ms) : '–'} ms each to read, pinch gap ${step.gap === null ? '–' : step.gap.toFixed(2)}`;
  }
}

// Which button the hand is on, if it is not over the page.
function targetAt(p) {
  const r = sheet.getBoundingClientRect();
  const overlay = $('help').open ? $('help') : !$('welcome').hidden && $('welcome');
  if (!overlay && p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) return null;
  let best = null;
  let bestD = MAGNET;
  for (const el of overlay ? overlay.querySelectorAll('button') : document.querySelectorAll('[data-air]')) {
    if (el.disabled) continue;
    const b = el.getBoundingClientRect();
    const d = Math.hypot(Math.max(b.left - p.x, 0, p.x - b.right), Math.max(b.top - p.y, 0, p.y - b.bottom));
    if (d < bestD) { best = el; bestD = d; }
  }
  return best;
}

function setTarget(el) {
  if (el === air.target) return;
  air.target?.classList.remove('aim');
  air.target?.style.removeProperty('--dwell');
  el?.classList.add('aim');
  air.target = el;
  air.rested = 0;
  if (el !== air.spent) air.spent = null;
}

function aim(step, p, dt) {
  mirror.classList.toggle('aside', near(mirror, p));
  if (step.state !== 'hover') return; // a pinch keeps the button it started on
  const el = targetAt(p);
  setTarget(el);
  if (!el || el === air.spent || el.dataset.air !== '') return;
  // Resting on a button presses it. Closing the fingers is a pinch, so it doesn't count.
  if (step.gap !== null && step.gap > 0.5 && el.type !== 'range') air.rested += dt * 1000;
  el.style.setProperty('--dwell', Math.min(1, air.rested / DWELL_MS).toFixed(2));
  if (air.rested >= DWELL_MS) { press(el); el.style.setProperty('--dwell', 0); }
}

function press(el) {
  air.spent = el; // leave it before it can be pressed by resting again
  air.rested = 0;
  el.click();
}

function near(el, p, by = 40) {
  if (el.hidden) return false;
  const b = el.getBoundingClientRect();
  return p.x > b.left - by && p.x < b.right + by && p.y > b.top - by && p.y < b.bottom + by;
}

function startAir() {
  const first = reach.toScreen(airPen.points[0]);
  const el = air.target ?? targetAt(first);
  if (el?.type === 'range') air.gesture = 'slide';
  else if (el) { air.gesture = 'press'; setTarget(el); press(el); } else if ($('help').open || drawing) air.gesture = 'press'; // nothing to write on
  else {
    air.gesture = 'ink';
    air.builder = newStroke();
    air.used = 0;
  }
}

function penMove(step) {
  if (air.gesture === 'slide' && air.target) {
    const b = air.target.getBoundingClientRect();
    const k = Math.max(0, Math.min(1, (reach.toScreen(step).x - b.left - 8) / (b.width - 16)));
    setSize(2 + 58 * k);
  }
  if (air.gesture !== 'ink') return;
  for (; air.used < airPen.points.length; air.used += 1) {
    const p = airPen.points[air.used];
    const s = reach.toScreen(p);
    const at = view.toPage(s.x, s.y);
    air.builder.add(at.x, at.y, p.t);
  }
  if (air.builder.stroke.points.length) paintSoon(air.builder.stroke);
}

// The finished stroke is built again from the pen's own points, which by now
// have lost the hook where the fingers opened.
function finishAir(cancelled) {
  const { gesture, builder } = air;
  air.gesture = null;
  air.builder = null;
  if (gesture !== 'ink') return;
  if (cancelled) { view.redraw(); return; }
  const points = smoothPoints(airPen.finished.map((p) => {
    const s = reach.toScreen(p);
    const at = view.toPage(s.x, s.y);
    return [at.x, at.y, p.t];
  }));
  const final = new StrokeBuilder({ color: builder.stroke.color, size: builder.stroke.size, erase: builder.stroke.erase, vary: prefs.vary });
  points.forEach(([x, y, t]) => final.add(x, y, t));
  air.strokes += 1;
  commit(final.stroke);
}

/** Lets go of a stroke that something else has interrupted. */
function dropAirStroke() {
  if (air.gesture !== 'ink') return;
  air.gesture = null;
  air.builder = null;
  view.redraw();
}

function liftAir() {
  const event = airPen.finish(air.t);
  if (event) finishAir(event === 'cancel');
}

function drawBones(hands, mine) {
  const { canvas } = bones;
  const w = mirror.clientWidth;
  const h = mirror.clientHeight;
  if (canvas.width !== w * 2 || canvas.height !== h * 2) { canvas.width = w * 2; canvas.height = h * 2; }
  bones.setTransform(2, 0, 0, 2, 0, 0);
  bones.clearRect(0, 0, w, h);
  hands.forEach((lm, i) => {
    bones.strokeStyle = i === mine ? '#b9aefc' : 'rgba(255, 255, 255, 0.3)';
    bones.lineWidth = 1.6;
    bones.lineCap = 'round';
    bones.beginPath();
    for (const [a, b] of BONES) { bones.moveTo((1 - lm[a].x) * w, lm[a].y * h); bones.lineTo((1 - lm[b].x) * w, lm[b].y * h); }
    bones.stroke();
  });
}

// ── Camera on and off ──────────────────────────────────────────────────────

let starting = false;
async function cameraOn() {
  if (starting || camera.on) return;
  starting = true;
  hideWelcome();
  setButton('Starting…', true);
  saying = null;
  setStatus('Allow the camera when your browser asks', 'info');
  try {
    lock.reset();
    airPen.reset();
    Object.assign(seen, { startedAt: performance.now(), at: null });
    air.strokes = 0;
    if (!await camera.start()) return;
    seen.startedAt = performance.now();
    prefs.hand = true;
    savePrefs();
    setButton('Stop camera', true);
  } catch (error) {
    console.warn('Camera or hand tracking did not start.', error);
    cameraOff(cameraProblem(error, window.isSecureContext));
  } finally {
    starting = false;
  }
}

function cameraOff(problem) {
  liftAir();
  camera.stop();
  lock.reset();
  airPen.reset();
  setTarget(null);
  cursor.dataset.state = 'lost';
  mirror.hidden = true;
  setButton('Use my hand', false);
  advice = { text: '', since: 0 };
  if (problem) say(problem, 'warn', 9000);
  else {
    setStatus('');
    prefs.hand = false;
    savePrefs();
  }
}

function setButton(label, on) {
  $('cameraLabel').textContent = label;
  $('cameraBtn').setAttribute('aria-label', label);
  $('cameraBtn').setAttribute('aria-pressed', on);
}

// The picture is there before the tracking is, so show it straight away.
$('video').addEventListener('playing', () => {
  mirror.hidden = false;
  if (starting) setStatus('Getting hand tracking ready. The first time takes a moment.', 'info');
});

const toggleCamera = () => { if (camera.on) cameraOff(); else cameraOn(); };

// A stroke can't carry on in a tab nobody is looking at.
document.addEventListener('visibilitychange', () => { if (document.hidden) { liftAir(); saveNow(); } });

// ── Buttons and keys ───────────────────────────────────────────────────────

document.querySelectorAll('.ink[data-color]').forEach((b) => {
  b.style.setProperty('--c', b.dataset.color);
  b.addEventListener('click', () => setColor(b.dataset.color));
});
document.querySelector('[data-erase]').addEventListener('click', () => setErasing(!erasing));
$('size').addEventListener('input', (e) => setSize(Number(e.target.value)));
$('undoBtn').addEventListener('click', undo);
$('redoBtn').addEventListener('click', redo);
$('clearBtn').addEventListener('click', clearPage);
$('saveBtn').addEventListener('click', savePicture);
$('paperBtn').addEventListener('click', changePaper);
$('prevBtn').addEventListener('click', () => turnTo(book.at - 1));
$('nextBtn').addEventListener('click', nextPage);
$('cameraBtn').addEventListener('click', toggleCamera);
$('welcomeHand').addEventListener('click', cameraOn);
$('welcomeDraw').addEventListener('click', hideWelcome);
$('helpBtn').addEventListener('click', () => { $('readout').hidden = !camera.on; $('help').showModal(); });
$('helpClose').addEventListener('click', () => $('help').close());
$('help').addEventListener('click', (e) => { if (e.target === $('help')) $('help').close(); });
$('vary').addEventListener('change', (e) => { prefs.vary = e.target.checked; savePrefs(); });
$('showMirror').addEventListener('change', (e) => { prefs.mirror = e.target.checked; mirror.classList.toggle('off', !prefs.mirror); savePrefs(); });

// After a click with a mouse, let go of the button, so the space bar is the pen again.
document.addEventListener('click', (e) => { if (e.detail > 0) e.target.closest?.('button')?.blur(); });

document.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    if (key === 'y') { e.preventDefault(); redo(); }
    if (key === 's') { e.preventDefault(); savePicture(); }
    return;
  }
  if (e.altKey || $('help').open) return;
  if (key === ' ') {
    if (camera.on && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); spaceDown = true; }
    return;
  }
  const inks = document.querySelectorAll('.ink[data-color]');
  if (key >= '1' && key <= String(inks.length)) setColor(inks[Number(key) - 1].dataset.color);
  else if (key === 'e') setErasing(!erasing);
  else if (key === 'p') setErasing(false);
  else if (key === '[') setSize(prefs.size - 2);
  else if (key === ']') setSize(prefs.size + 2);
  else if (key === 'g') changePaper();
  else if (key === 'h') toggleCamera();
  else if (key === '?') $('helpBtn').click();
  else if (key === 'delete') clearPage();
  else if (key === 'pageup' && book.at > 0) turnTo(book.at - 1);
  else if (key === 'pagedown') nextPage();
});
document.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });
window.addEventListener('blur', () => { spaceDown = false; });

// ── Start ──────────────────────────────────────────────────────────────────

new ResizeObserver(() => { stopStrokes(); layout(); showPen(); }).observe(stage);
layout();
refresh();
showPen();
setButton('Use my hand', false);
$('vary').checked = prefs.vary;
$('showMirror').checked = prefs.mirror;
mirror.classList.toggle('off', !prefs.mirror);
$('welcome').hidden = prefs.met || !book.isEmpty;

// Someone who wrote by hand last time, and has already allowed the camera, can
// carry on without asking for it again.
if (prefs.hand) {
  navigator.permissions?.query({ name: 'camera' }).then((p) => { if (p.state === 'granted') cameraOn(); }, () => {});
}
