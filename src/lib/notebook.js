// The notebook: pages of strokes, with undo and redo, saved on this device.

import { thinPoints } from './ink.js';

export const PAPERS = ['plain', 'lined', 'grid'];
const MAX_PAGES = 50;

const newPage = (w, h, paper = 'plain') => ({ w, h, paper, strokes: [], undo: [], redo: [] });

export class Notebook {
  constructor(w = 1000, h = 700) {
    this.pages = [newPage(w, h)];
    this.at = 0;
  }

  get page() { return this.pages[this.at]; }

  get canUndo() { return this.page.undo.length > 0; }

  get canRedo() { return this.page.redo.length > 0; }

  get isEmpty() { return this.page.strokes.length === 0; }

  #do(change) {
    const { page } = this;
    page.undo.push(change);
    page.redo = [];
    apply(page, change);
  }

  add(stroke) {
    if (stroke.points.length) this.#do({ add: { ...stroke, points: thinPoints(stroke.points) } });
  }

  /** Swaps the last stroke for its tidied shape. Undo gives the hand-drawn one back. */
  tidy(shape) {
    const { strokes } = this.page;
    if (!strokes.length) return false;
    this.#do({ swap: { from: strokes[strokes.length - 1], to: { ...shape, shape: true, points: thinPoints(shape.points) } } });
    return true;
  }

  /** Empties the page. Undo brings it all back. */
  clear() {
    if (this.isEmpty) return false;
    this.#do({ clear: this.page.strokes });
    return true;
  }

  undo() {
    const change = this.page.undo.pop();
    if (!change) return false;
    if (change.clear) this.page.strokes = change.clear;
    else if (change.swap) this.page.strokes = [...this.page.strokes.slice(0, -1), change.swap.from];
    else this.page.strokes = this.page.strokes.slice(0, -1);
    this.page.redo.push(change);
    return true;
  }

  redo() {
    const change = this.page.redo.pop();
    if (!change) return false;
    this.page.undo.push(change);
    apply(this.page, change);
    return true;
  }

  /** A page nobody has used takes the shape of the window. */
  fit(w, h) {
    const { page } = this;
    if (page.strokes.length || page.undo.length || page.redo.length) return;
    page.w = w;
    page.h = h;
  }

  go(i) { this.at = Math.max(0, Math.min(this.pages.length - 1, i)); }

  addPage(w, h) {
    if (this.pages.length >= MAX_PAGES) return false;
    this.pages.splice(this.at + 1, 0, newPage(w, h, this.page.paper));
    this.at += 1;
    return true;
  }

  /** Only an empty page can go, and never the last one. */
  removePage() {
    if (this.pages.length < 2 || !this.isEmpty) return false;
    this.pages.splice(this.at, 1);
    this.at = Math.min(this.at, this.pages.length - 1);
    return true;
  }

  nextPaper() {
    const { page } = this;
    page.paper = PAPERS[(PAPERS.indexOf(page.paper) + 1) % PAPERS.length];
    return page.paper;
  }

  /** Compact text: tenths of a unit, each point stored as its step from the last. */
  toJSON() {
    return {
      v: 1,
      at: this.at,
      pages: this.pages.map(({ w, h, paper, strokes }) => ({
        w, h, paper, s: strokes.map((s) => ({ c: s.color, z: s.size, ...(s.erase && { e: 1 }), ...(s.shape && { k: 1 }), p: pack(s.points) })),
      })),
    };
  }

  /** Reads saved text. Anything damaged is skipped rather than thrown away with the rest. */
  static from(data) {
    const book = new Notebook();
    if (data?.v !== 1 || !Array.isArray(data.pages)) return book;
    const pages = data.pages.map((p) => {
      if (!(p?.w > 0) || !(p?.h > 0)) return null;
      const page = newPage(p.w, p.h, PAPERS.includes(p.paper) ? p.paper : 'plain');
      for (const s of Array.isArray(p.s) ? p.s : []) {
        if (!Array.isArray(s?.p) || s.p.length < 3 || !s.p.every(Number.isFinite)) continue;
        const stroke = { color: String(s.c), size: Number(s.z) || 4, erase: Boolean(s.e), ...(s.k && { shape: true }), points: unpack(s.p) };
        page.strokes.push(stroke);
        page.undo.push({ add: stroke }); // so undo still works after a visit
      }
      return page;
    }).filter(Boolean);
    if (pages.length) {
      book.pages = pages;
      book.go(Number.isInteger(data.at) ? data.at : 0);
    }
    return book;
  }
}

function apply(page, change) {
  if (change.clear) page.strokes = [];
  else if (change.swap) page.strokes = [...page.strokes.slice(0, -1), change.swap.to];
  else page.strokes = [...page.strokes, change.add];
}

function pack(points) {
  const out = [];
  let last = [0, 0, 0];
  for (const p of points) {
    const now = p.map((v) => Math.round(v * 10));
    out.push(now[0] - last[0], now[1] - last[1], now[2] - last[2]);
    last = now;
  }
  return out;
}

function unpack(flat) {
  const out = [];
  let [x, y, w] = [0, 0, 0];
  for (let i = 0; i + 2 < flat.length; i += 3) {
    x += flat[i]; y += flat[i + 1]; w += flat[i + 2];
    out.push([x / 10, y / 10, Math.max(0.5, w / 10)]);
  }
  return out;
}
