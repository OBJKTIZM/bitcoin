// Text measuring and label placement. Each label offers a list of candidate
// rectangles (and shorter text variants); the candidate that collides least
// with the price line, other labels and the plot edge wins.
import { T } from '../theme';

export interface Rect { x: number; y: number; w: number; h: number }
export interface Seg { t: string; fill: string; weight?: number; opacity?: number }

let ctx: CanvasRenderingContext2D | null = null;
const cache = new Map<string, number>();

export function measure(textStr: string, fs: number, weight = 400): number {
  const key = `${weight}|${fs}|${textStr}`;
  const hit = cache.get(key);
  if (hit != null) return hit;
  if (!ctx) ctx = document.createElement('canvas').getContext('2d');
  let w: number;
  if (ctx) {
    ctx.font = `${weight} ${fs}px ${T.font}`;
    w = ctx.measureText(textStr).width;
  } else w = textStr.length * fs * 0.56;
  cache.set(key, w);
  return w;
}
/** Call after web fonts load: earlier measurements used the fallback font. */
export const resetMeasure = () => cache.clear();

export const segsWidth = (segs: Seg[], fs: number) => segs.reduce((n, s) => n + measure(s.t, fs, s.weight ?? 400), 0);

const overlap = (a: Rect, b: Rect, padX = 1, padY = 1) => a.x < b.x + b.w + padX && a.x + a.w + padX > b.x && a.y < b.y + b.h + padY && a.y + a.h + padY > b.y;

export interface ScoreOpts {
  plot: { l: number; r: number; t: number; b: number };
  pp: [number, number][];
  vlines: number[];
  placed: Rect[];
  /** Extra clearance around the rect when testing the price line. */
  pad?: number;
  /** Minimum horizontal gap to already-placed labels (default 1px). */
  gap?: number;
  /** Fixed size (for chips and rotated labels) instead of the text size. */
  size?: { w: number; h: number };
}

export function score(r: Rect, o: ScoreOpts): number {
  let sc = 0;
  const m = 2;
  if (r.x < o.plot.l + m || r.x + r.w > o.plot.r - m || r.y < o.plot.t + m || r.y + r.h > o.plot.b - m) sc += 1000;
  for (const p of o.placed) if (overlap(r, p, o.gap ?? 1)) sc += 100;
  const pad = o.pad ?? 1.5;
  for (const [x, y] of o.pp) {
    if (x < r.x - pad) continue;
    if (x > r.x + r.w + pad) break;
    if (y > r.y - pad && y < r.y + r.h + pad) sc += 3;
  }
  for (const x of o.vlines) if (x > r.x && x < r.x + r.w) sc += 1;
  return sc;
}

/** Try each text variant (longest first) at each candidate position. A shorter
 *  variant is used only when the longer one cannot be placed cleanly. */
export function placeBest(
  variants: Seg[][],
  fs: number,
  candidates: (w: number, h: number) => Rect[],
  o: ScoreOpts,
): { rect: Rect; segs: Seg[]; score: number } | null {
  let best: { rect: Rect; segs: Seg[]; score: number } | null = null;
  for (const segs of variants) {
    const w = o.size?.w ?? segsWidth(segs, fs);
    const h = o.size?.h ?? fs + 2;
    for (const rect of candidates(w, h)) {
      const sc = score(rect, o);
      if (!best || sc < best.score) best = { rect, segs, score: sc };
      if (sc === 0) return best;
    }
    if (best && best.score < 3) return best;
  }
  return best;
}
