// Draws the page: paper at the back, ink on it, and the stroke being written on top.

import { drawStroke } from './lib/ink.js';

const PAPER = '#fffefb';
const RULE = 'rgba(127, 119, 221, 0.26)';

/** Line spacing. Wide, because writing in the air is large. */
export const ruling = (page) => Math.max(38, Math.min(76, Math.round(page.h / 9)));

function drawPaper(ctx, page) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, page.w, page.h);
  if (page.paper === 'plain') return;
  const gap = page.paper === 'grid' ? ruling(page) / 2 : ruling(page);
  ctx.strokeStyle = RULE;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = gap; y < page.h - 4; y += gap) { ctx.moveTo(0, y); ctx.lineTo(page.w, y); }
  if (page.paper === 'grid') for (let x = gap; x < page.w - 4; x += gap) { ctx.moveTo(x, 0); ctx.lineTo(x, page.h); }
  ctx.stroke();
}

export class PageView {
  constructor(sheet, { paper, ink, wet }) {
    this.sheet = sheet;
    this.layers = { paper: paper.getContext('2d'), ink: ink.getContext('2d'), wet: wet.getContext('2d') };
  }

  /** Fits the page inside the stage without stretching it, then draws it all. */
  show(page, stageW, stageH) {
    this.page = page;
    this.scale = Math.min(stageW / page.w, stageH / page.h);
    const w = Math.round(page.w * this.scale);
    const h = Math.round(page.h * this.scale);
    this.sheet.style.width = `${w}px`;
    this.sheet.style.height = `${h}px`;
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    for (const ctx of Object.values(this.layers)) {
      const { canvas } = ctx;
      const cw = Math.round(w * dpr);
      const ch = Math.round(h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      ctx.setTransform(cw / page.w, 0, 0, ch / page.h, 0, 0);
    }
    this.#wipe('paper');
    drawPaper(this.layers.paper, page);
    this.redraw();
  }

  redraw() {
    this.#wipe('ink');
    this.#wipe('wet');
    this.page.strokes.forEach((s) => drawStroke(this.layers.ink, s));
  }

  /** The stroke in progress. The eraser has to work on the ink itself. */
  live(stroke) {
    if (stroke.erase) { drawStroke(this.layers.ink, stroke); return; }
    this.#wipe('wet');
    drawStroke(this.layers.wet, stroke);
  }

  /** A finished stroke joins the ink. */
  settle(stroke) {
    if (stroke.erase) { this.redraw(); return; }
    this.#wipe('wet');
    drawStroke(this.layers.ink, stroke);
  }

  /** Window pixels to page units, kept on the page. */
  toPage(x, y) {
    const r = this.sheet.getBoundingClientRect();
    const k = this.page.w / r.width;
    return {
      x: Math.max(0, Math.min(this.page.w, (x - r.left) * k)),
      y: Math.max(0, Math.min(this.page.h, (y - r.top) * k)),
    };
  }

  #wipe(name) {
    this.layers[name].clearRect(0, 0, this.page.w, this.page.h);
  }
}

/** The page as a PNG, twice its size on screen. */
export function exportPage(page) {
  const make = () => {
    const c = document.createElement('canvas');
    const k = Math.min(2, 4000 / Math.max(page.w, page.h));
    c.width = Math.round(page.w * k);
    c.height = Math.round(page.h * k);
    const ctx = c.getContext('2d');
    ctx.scale(k, k);
    return ctx;
  };
  const ink = make(); // on its own layer, so the eraser doesn't cut the paper
  page.strokes.forEach((s) => drawStroke(ink, s));
  const out = make();
  drawPaper(out, page);
  out.drawImage(ink.canvas, 0, 0, page.w, page.h);
  return new Promise((resolve) => { out.canvas.toBlob(resolve, 'image/png'); });
}
