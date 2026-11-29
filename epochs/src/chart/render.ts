// The one chart renderer. The Cycles page calls it once per panel with a single
// cycle; the History page calls it once with every cycle and a zoomable window.
// It returns an SVG string drawn at real pixel size (no viewBox scaling), so
// text stays at its set size and lines stay crisp at any devicePixelRatio.
import { scaleLinear, scaleLog } from 'd3-scale';
import { DATA, LOW_CONFIDENCE, PHASE_LABEL, PROJECTED_PEAK, maAt, rpAt, simulateMA, bearCrashes, bearTiers, bestBuys, phasesFor, liveMode, type Cycle, type Phase, todayUp, ma50At } from '../data/load';
import type { Settings } from '../state';
import { T, rgba, rampAt, RAMP_SPAN, GREEN_FLAT, GREEN_RAMP } from '../theme';
import { fmtMonthYear, fmtPrice, fmtTick, isoDate } from './format';
import { monthMarks } from './scales';
import { projectedPeakDay } from './panels';
import { measure, placeBest, type Rect, type Seg, segsWidth } from './labels';

export interface XTick {
  t: number;
  label: string;
}
export interface ChartCfg {
  uid: string;
  width: number;
  height: number;
  fs: number;
  /** Visible x-domain in absolute day numbers. */
  x0: number;
  x1: number;
  padL: number;
  /** Right gutter for y tick labels. */
  padR: number;
  /** Height of this chart's own x-axis label row (0 = none). */
  axisH: number;
  cycles: Cycle[];
  priceFrom: number;
  priceTo: number;
  /** Optional date window. Phase boxes are cut to it, and halving edges and
   *  sell/buy markers outside it are not drawn (peak-to-peak panels). */
  clip?: [number, number] | null;
  /** Extra, app-made phases to draw (a projected Bull after the next halving). */
  extraPhases?: Phase[];
  /** Projected peak to mark with a dot; the price scale is stretched to include it. */
  projection?: { t: number; price: number } | null;
  /** Cycles rows: the row's number and its 0% and 100% dates, for the CYCLE N · YEAR boxes. */
  rowLabel?: { n: number; start: number; end: number };
  /** Width of the margin kept on the left of the plot for the year-range box (0 = none). */
  side?: number;
  xTicks: XTick[];
  /** Draw a small month ruler in the axis row under the plot (calendar axes). */
  ruler?: boolean;
  s: Settings;
  mode: 'panel' | 'history';
}
export interface ChartResult {
  svg: string;
  X: (t: number) => number;
  Y: (p: number) => number;
  plot: { l: number; r: number; t: number; b: number };
  cfg: ChartCfg;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

function yTicks(d0: number, d1: number, Y: (p: number) => number, log: boolean, minGap: number, top: number, bottom: number): number[] {
  const usable = (p: number) => Y(p) > top && Y(p) < bottom;
  const thin = (arr: number[]) => {
    const out: number[] = [];
    for (const p of [...arr].sort((a, b) => b - a)) {
      if (!usable(p)) continue;
      if (!out.length || Math.abs(Y(p) - Y(out[out.length - 1])) >= minGap) out.push(p);
    }
    return out;
  };
  if (!log) return thin(scaleLinear().domain([d0, d1]).ticks(5).filter((p) => p > 0));
  const e0 = Math.floor(Math.log10(d0)) - 1;
  const e1 = Math.ceil(Math.log10(d1)) + 1;
  const decades: number[] = [];
  const fine: number[] = [];
  for (let e = e0; e <= e1; e++) {
    decades.push(10 ** e);
    for (const m of [1, 2, 5]) fine.push(m * 10 ** e);
  }
  const a = thin(decades);
  if (a.length >= 2) return a;
  const b = thin(fine);
  if (b.length >= 2) return b;
  return thin(scaleLinear().domain([d0, d1]).ticks(4).filter((p) => p > 0));
}

export function renderChart(c: ChartCfg): ChartResult {
  const { width: W, height: H, fs, s, uid } = c;
  const clean = s.clean;
  const hist = c.mode === 'history';
  // Cycles panels are plain squares with no outline; the History chart keeps its rounded frame.
  const corner = hist ? 5 : 0;
  const side = c.side ?? 0;
  const plot = { l: c.padL + side, r: W - c.padR, t: 0.5, b: H - c.axisH - 0.5 };
  const pw = Math.max(1, plot.r - plot.l);
  const ph = Math.max(1, plot.b - plot.t);
  const X = (t: number) => plot.l + ((t - c.x0) / (c.x1 - c.x0)) * pw;
  const inView = (t: number) => t >= c.x0 && t <= c.x1;
  const lw = fs >= 15 ? 1.7 : fs >= 13 ? 1.45 : 1.2;
  /** The price line itself: thinner on the Cycles panels than the other lines that use lw. */
  const plw = hist ? lw : fs >= 15 ? 1.1 : fs >= 13 ? 0.95 : 0.8;
  const showPhaseLabels = s.boxes && s.labels && !clean;
  const rowBox0 = s.phasebox && showPhaseLabels && c.mode !== 'history';
  let strip = showPhaseLabels ? fs + 9 : 4;

  const defs: string[] = [];
  const bg: string[] = [];
  /** Brighter fill under the price line (Cycles panels), drawn above the phase boxes. */
  const under: string[] = [];
  const mid: string[] = [];
  const fg: string[] = [];
  const txt: string[] = [];
  const placed: Rect[] = [];
  const vlines: number[] = [];
  /** Green ramp (s.greens): fill for the slice of phase p from day a to day b, a
   *  left-to-right gradient over that slice's part of the ramp. Null for phases
   *  off the ramp (Bear), or with the ramp off. */
  const grads = new Map<string, string>();
  const rampFill = (p: Phase, a: number, b: number): string | null => {
    const span = s.greens ? RAMP_SPAN[p.name] : undefined;
    if (!span || p.end <= p.start) return null;
    const f = (t: number) => span[0] + (span[1] - span[0]) * Math.min(1, Math.max(0, (t - p.start) / (p.end - p.start)));
    const fa = f(a);
    const fb = f(b);
    const key = `${fa.toFixed(4)}_${fb.toFixed(4)}`;
    let id = grads.get(key);
    if (!id) {
      id = `gr-${uid}-${grads.size}`;
      grads.set(key, id);
      // a stop at each end of the slice and at every ramp knee inside it
      const pos = [fa, ...GREEN_RAMP.map(([q]) => q).filter((q) => q > Math.min(fa, fb) && q < Math.max(fa, fb)), fb];
      const stops = pos.map((q) => `<stop offset="${fb === fa ? 0 : ((q - fa) / (fb - fa)).toFixed(4)}" stop-color="${rampAt(q)}"/>`).join('');
      defs.push(`<linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">${stops}</linearGradient>`);
    }
    return `url(#${id})`;
  };
    // ---- phase bands -------------------------------------------------------
  const cl0 = c.clip?.[0] ?? -Infinity;
  const cl1 = c.clip?.[1] ?? Infinity;
  const inClip = (t: number) => t >= cl0 && t <= cl1;
  interface Band { p: Phase; xa: number; xb: number; a: number; b: number }
  const bands: Band[] = [];
  if (s.boxes) {
    {
      for (const p of [...c.cycles.flatMap((cy) => phasesFor(cy, liveMode(s), s.buyzone)), ...(c.extraPhases ?? [])]) {
        if (p.end < c.x0 || p.start > c.x1 || Math.min(p.end, cl1) <= Math.max(p.start, cl0)) continue;
        const segs: { a: number; b: number; kind: string }[] = (
          p.status === 'in_progress' && p.end > DATA.lastDay
            ? [{ a: p.start, b: DATA.lastDay, kind: 'in_progress' }, { a: DATA.lastDay, b: p.end, kind: 'projected' }]
            : [{ a: p.start, b: p.end, kind: p.status as string }]
        )
          .map((sg) => ({ ...sg, a: Math.max(sg.a, cl0), b: Math.min(sg.b, cl1) }))
          .filter((sg) => sg.b > sg.a);
        const col = T.phase[p.name];
        for (const sg of segs) {
          const xa = X(sg.a);
          const xb = X(sg.b);
          const w = xb - xa;
          if (w <= 0) continue;
          // History keeps a 1px seam between boxes; on the Cycles rows the zones meet edge to edge.
          const gap = hist ? (w > 5 ? 1 : 0) : 0;
          const ww = Math.max(0.6, w - gap);
          // data-* attributes carry the source dates so the render can be
          // checked against phases.csv (scripts/verify-render.mjs).
          const meta = `data-phase="${p.name}" data-cycle="${p.cycle}" data-status="${sg.kind}" data-start="${isoDate(sg.a)}" data-end="${isoDate(sg.b)}"`;
          // Projected boxes use the same fill as the rest; only the label says
          // "projected".
          // With the green ramp on, Buy and Bull boxes are one flat green here; the ramp itself fills the area under the price line.
          const flat = s.greens && RAMP_SPAN[p.name] ? GREEN_FLAT : col;
          bg.push(`<rect ${meta} x="${f1(xa)}" y="${plot.t}" width="${f1(ww)}" height="${f1(ph)}" fill="${s.blackbg ? '#000' : rgba(flat, T.fillAlpha)}"/>`);
          // The coloured cap on each phase box is kept on the History page only.
          if (hist) bg.push(`<rect x="${f1(xa)}" y="${plot.t}" width="${f1(ww)}" height="${fs >= 14 ? 3 : 2}" fill="${col}"/>`);
          if (sg.kind === 'provisional' && ww > 3)
            bg.push(`<rect x="${f1(xa + 0.75)}" y="${plot.t + 0.75}" width="${f1(ww - 1.5)}" height="${f1(ph - 1.5)}" fill="none" stroke="${col}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
        }
        bands.push({ p, xa: X(Math.max(p.start, cl0)), xb: X(Math.min(p.end, cl1)), a: Math.max(p.start, cl0), b: Math.min(p.end, cl1) });
      }
    }
  }

  // ---- phase labels (first, so other labels avoid them) --------------------
  // History: if any visible Bull band is too narrow for its label, drop the
  // whole row rather than label a random subset.
  const bullFits = bands.every((bd) => bd.p.name !== 'Bull' || bd.xb < plot.l + 4 || bd.xa > plot.r - 4 || Math.min(plot.r, bd.xb) - Math.max(plot.l, bd.xa) - 8 >= measure('Bull', fs, 600) || Math.min(plot.r, bd.xb) - Math.max(plot.l, bd.xa) < (bd.xb - bd.xa) * 0.5);
  if (hist && !bullFits) strip = 4;
  if (showPhaseLabels && !rowBox0 && (!hist || bullFits)) {
    for (const bd of bands) {
      const xa = Math.max(plot.l, bd.xa);
      const xb = Math.min(plot.r, bd.xb);
      const room = xb - xa - 8;
      const name: Seg = { t: PHASE_LABEL[bd.p.name], fill: T.phaseInk[bd.p.name], weight: 600 };
      const short: Seg = { ...name, t: bd.p.name };
      const suffix: Seg = { t: ' · ' + bd.p.status.replace('_', ' '), fill: T.phaseInk[bd.p.name], weight: 400, opacity: 0.8 };
      const variants: Seg[][] = bd.p.status === 'confirmed' || bd.p.status === 'in_progress' || bd.p.status === 'projected' ? [[name], [short]] : [[name, suffix], [name], [short]];
      const v = variants.find((vv) => segsWidth(vv, fs) <= room);
      if (!v) continue;
      const w = segsWidth(v, fs);
      const r: Rect = { x: (xa + xb) / 2 - w / 2, y: plot.t + 4, w, h: fs + 3 };
      placed.push(r);
      txt.push(text(r.x, r.y + fs * 0.88, v, fs));
    }
  }

  // ---- phase %: each phase's own move, a bold figure low in its zone ------------
  // Bear: top → low (low so far while it runs). Buy: low → halving. Bull: halving → top.
  // No box and no name: the zone's colour says which phase it is.
  const rowBox = s.phasebox && showPhaseLabels && !hist;
  if (rowBox) {
    const fsp = fs + 1;
    const day = (t: number) => DATA.days[Math.min(DATA.lastDay, Math.max(DATA.firstDay, t)) - DATA.firstDay];
    // Each phase's end price; a phase still running ends at its low so far (Bear) or the latest close.
    const endOf = (p: Phase): number | null => {
      if (p.endPrice != null) return p.endPrice;
      if (p.status !== 'in_progress') return null;
      const last = Math.min(p.end, DATA.lastDay);
      if (p.name !== 'Bear') return day(last).close;
      let lo = Infinity;
      for (let t = p.start; t <= last; t++) lo = Math.min(lo, day(t).low ?? day(t).close);
      return lo;
    };
    for (const bd of bands) {
      const p = bd.p;
      if (p.name !== 'Bull' && p.name !== 'Bear' && p.name !== 'Buy') continue;
      const xa = Math.max(plot.l, bd.xa);
      const xb = Math.min(plot.r, bd.xb);
      if (s.bigpct) {
        // Big %: Bear in its bottom-left corner, Bull (and Buy) in their bottom-right corners.
        // Bear → Bull rows leave the Buy zone without a figure; Halving and Next bull rows give it
        // one too (low to its end, or to today's price while it runs), in its bottom-right corner.
        if (p.name === 'Buy' && s.by === 'peak') continue;
        // Bear → Bull rows count the Bull from the cycle low; Halving and Next bull rows,
        // which show the Buy zone's own figure, count each zone on its own (Bull from the halving).
        const prev = p.name === 'Bull' && s.by === 'peak' ? DATA.cycles.find((cy) => cy.id === p.cycle - 1) : undefined;
        // (The first Bull has no price at its start, genesis: it counts from the first price shown.)
        const from = prev ? prev.lowPrice : p.startPrice ?? (bd.a >= DATA.firstDay && bd.a <= DATA.lastDay ? day(bd.a).close : null);
        // The coming Bull (not started yet): the gain so far, from the cycle low to today's price.
        const to = endOf(p) ?? (p.name === 'Bull' && p.start > DATA.lastDay ? DATA.lastClose : null);
        if (from == null || !(from > 0) || to == null || !isFinite(to)) continue;
        const pct = (to / from - 1) * 100;
        const mag = Math.abs(pct);
        const label = (pct < 0 ? '−' : '+') + (mag < 10 ? mag.toFixed(1) : Math.round(mag).toLocaleString('en-US')) + '%';
        const pad = Math.max(8, fs * 0.6);
        const room = xb - xa - 2 * pad;
        let size = fsp * 2.1;
        let w = measure(label, size, 850) * 1.02;
        if (w > room) { size *= room / w; w = room; }
        if (size < fsp) continue;
        const left = p.name === 'Bear';
        const x = left ? xa + pad : xb - pad;
        const base = plot.b - Math.max(6, size * 0.22);
        txt.push(`<text data-phasepct="${p.name}" data-cycle="${p.cycle}" data-from="${from}" x="${f1(x)}" y="${f1(base)}" text-anchor="${left ? 'start' : 'end'}" font-size="${f1(size)}" font-weight="850" letter-spacing="-0.03em" fill="${T.phaseInk[p.name]}" fill-opacity="0.92">${label}</text>`);
        placed.push({ x: left ? x : x - w, y: base - size * 0.74, w, h: size * 0.74 });
        continue;
      }
      const a0 = p.startPrice;
      const b0 = endOf(p);
      if (a0 == null || !(a0 > 0) || b0 == null || !isFinite(b0)) continue;
      const pct = (b0 / a0 - 1) * 100;
      const label = (pct < 0 ? '−' : '+') + Math.round(Math.abs(pct)).toLocaleString('en-US') + '%';
      const w = measure(label, fsp, 750) * 1.04;
      if (w > xb - xa - 8) continue;
      const x = (xa + xb) / 2;
      const base = plot.b - Math.max(6, fs * 0.55);
      txt.push(`<text data-phasepct="${p.name}" data-cycle="${p.cycle}" x="${f1(x)}" y="${f1(base)}" text-anchor="middle" font-size="${fsp}" font-weight="750" letter-spacing="-0.01em" fill="${T.phaseInk[p.name]}" stroke="${T.panel}" stroke-opacity="0.55" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke">${label}</text>`);
      placed.push({ x: x - w / 2, y: base - fsp * 0.8, w, h: fsp });
    }
  }

  // ---- Bear breakdown: three tiers (subtle shading + a floor box each) or a line per crash ----
  if (s.beartiers !== 'off' && !hist && !clean && s.boxes) {
    const fsb = Math.max(9, fs - 1);
    const pad = 5;
    const th = fs + 2;
    const rowTop = plot.t + strip - 1;
    const boxes: { x: number; w: number; segs: Seg[]; xa: number; xb: number }[] = [];
    for (const bd of bands) {
      if (bd.p.name !== 'Bear') continue;
      if (s.beartiers === 'crashes') continue;
      const tiers = bearTiers(bd.p.start, bd.p.end, s.beartiers === 'balanced' ? 'balanced' : 'three');
      if (!tiers) continue;
      tiers.forEach((tr, k) => {
        const xa = Math.max(plot.l, X(Math.max(tr.start, cl0)));
        const xb = Math.min(plot.r, X(Math.min(tr.end, cl1)));
        if (xb - xa < 4) return;
        // Each tier a little deeper red than the one before it.
        if (k > 0) bg.push(`<rect data-tier="${k + 1}" data-cycle="${bd.p.cycle}" x="${f1(xa)}" y="${plot.t}" width="${f1(xb - xa)}" height="${f1(ph)}" fill="${rgba(T.phase.Bear, [0, 0.1, 0.2][k])}"/>`);
        if (k > 0) bg.push(`<line x1="${f1(xa)}" x2="${f1(xa)}" y1="${plot.t}" y2="${plot.b}" stroke="${T.phaseInk.Bear}" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3 3"/>`);
        const ink = T.phaseInk.Bear;
        const price: Seg = { t: fmtPrice(tr.floor), fill: T.ink, weight: 600 };
        const pctS: Seg = { t: ' ' + (tr.pct < 0 ? '−' : '+') + Math.abs(tr.pct).toFixed(0) + '%', fill: ink, weight: 700 };
        // Price and % first, then price alone, then price alone with tighter padding.
        const tries: [Seg[], number][] = [[[price, pctS], pad], [[price], pad], [[price], 3]];
        const pick = tries.find(([g, pd]) => segsWidth(g, fsb) * 1.05 + pd * 2 <= xb - xa - 4);
        if (!pick) return;
        const segs = pick[0];
        const w = segsWidth(segs, fsb) * 1.05 + pick[1] * 2;
        boxes.push({ x: Math.min(xb - 2 - w, Math.max(xa + 2, (xa + xb) / 2 - w / 2)), w, segs, xa, xb });
      });
    }
    if (s.beartiers === 'crashes') {
      // A line at the bottom of every sharp drop, stronger for bigger drops, with its size beside it.
      const taken: [number, number][] = [];
      let labelled = false;
      for (const bd of bands) {
        if (bd.p.name !== 'Bear') continue;
        const { crashes } = bearCrashes(bd.p.start, bd.p.end);
        for (const cr of crashes) {
          if (cr.end < cl0 || cr.end > cl1 || !inView(cr.end)) continue;
          const x = X(cr.end);
          if (x < plot.l + 1 || x > plot.r - 1) continue;
          const mag = -cr.dropPct;
          const alpha = mag >= 50 ? 0.8 : mag >= 35 ? 0.62 : mag >= 20 ? 0.46 : 0.32;
          mid.push(`<line data-crash="${isoDate(cr.end)}" data-drop="${cr.dropPct.toFixed(1)}" x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${T.phaseInk.Bear}" stroke-opacity="${alpha}" stroke-width="${mag >= 40 ? 1.4 : 1}"/>`);
          const lab: Seg[] = [{ t: '−' + mag.toFixed(0) + '%', fill: T.phaseInk.Bear, weight: 700 }];
          const w = segsWidth(lab, fsb);
          for (const lx of [x - w - 3, x + 3]) {
            if (lx < plot.l + 1 || lx + w > plot.r - 1) continue;
            if (taken.some(([a, b]) => lx < b + 6 && lx + w + 6 > a)) continue;
            taken.push([lx, lx + w]);
            txt.push(text(lx, rowTop + fsb * 0.9 + 1.5, lab, fsb));
            placed.push({ x: lx, y: rowTop, w, h: th });
            labelled = true;
            break;
          }
        }
      }
      if (labelled) strip = Math.max(strip, strip + th + 2);
    }
    if (boxes.length) {
      for (const b of boxes) {
        txt.push(`<rect x="${f1(b.x)}" y="${f1(rowTop)}" width="${f1(b.w)}" height="${f1(th)}" rx="2" fill="${rgba(T.panel, 0.8)}" stroke="${rgba(T.phase.Bear, 0.6)}" stroke-width="1"/>`);
        txt.push(text(b.x + (b.w - segsWidth(b.segs, fsb)) / 2, rowTop + 1.5 + fsb * 0.9, b.segs, fsb));
        placed.push({ x: b.x, y: rowTop, w: b.w, h: th });
      }
      strip = Math.max(strip, strip + th + 2);
    }
  }

  // ---- y scale -----------------------------------------------------------
  const a = Math.max(c.priceFrom, Math.ceil(c.x0), DATA.firstDay);
  const b = Math.min(c.priceTo, Math.floor(c.x1), DATA.lastDay);
  let lo = Infinity;
  let hi = -Infinity;
  for (let t = a; t <= b; t++) {
    const p = DATA.days[t - DATA.firstDay].close;
    if (p < lo) lo = p;
    if (p > hi) hi = p;
  }
  for (const cy of c.cycles) {
    if (inView(cy.topDate) && cy.topDate >= c.priceFrom && cy.topDate <= c.priceTo) hi = Math.max(hi, cy.topPrice);
    if (inView(cy.lowDate) && cy.lowDate >= c.priceFrom && cy.lowDate <= c.priceTo) lo = Math.min(lo, cy.lowPrice);
  }
  // Realized price can sit under every close in a row (a Bull, or the current
  // cycle), so with the line on the price scale stretches down to keep it in view.
  if (s.rp) for (let t = a; t <= b; t++) { const v = rpAt(t); if (v != null && v > 0 && v < lo) lo = v; }
  const proj = !hist && c.projection && inView(c.projection.t) ? c.projection : null;
  if (proj) hi = Math.max(hi, proj.price);
  // Simulated continuation of the 200-day average, from the last data day to the
  // projected peak. Drawn with the average and the projected peak both on.
  const liveCy = c.cycles.find((cy) => cy.live);
  const peakT = projectedPeakDay();
  const sim = s.ma && s.proj && liveCy && peakT != null && inView(DATA.lastDay) ? simulateMA(peakT, PROJECTED_PEAK) : null;
  const simTo = sim ? Math.min(sim.t0 + sim.ma.length - 1, Math.floor(c.x1), Math.max(c.priceTo, peakT ?? 0)) : 0;
  if (sim) for (let t = sim.t0; t <= simTo; t++) hi = Math.max(hi, sim.ma[t - sim.t0]);
  if (!isFinite(lo) || !isFinite(hi)) { lo = 1; hi = 10; }
  if (hi / lo < 1.02) { hi *= 1.05; lo /= 1.05; }
  // One dot size and one colour (white) for every priced dot on the chart.
  const dotR = Math.max(3, fs * 0.28);
  // On the Cycles page the title boxes and the low → halving line float over the
  // top of the chart, so the price line sits at the same height whether they are on or off. (The
  // History chart keeps its own room for them.)
  let padT = clean ? 8 : hist ? strip + 8 : 4 + 8;
  let padB = clean ? 8 : fs + 12;
  if (padT + padB > ph * 0.62) { const k = (ph * 0.62) / (padT + padB); padT *= k; padB *= k; }
  const log = s.y === 'log';
  const base = (log ? scaleLog() : scaleLinear()).domain([lo, hi]).range([plot.b - padB, plot.t + padT]);
  const Y = (p: number) => base(p) as number;
  const d0 = base.invert(plot.b) as number;
  const d1 = base.invert(plot.t) as number;

  // ---- patterns ----------------------------------------------------------
  const hs = fs >= 14 ? 8 : 6;
  const hatch = (id: string, color: string, alpha: number) =>
    `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${hs}" height="${hs}" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${hs}" stroke="${color}" stroke-opacity="${alpha}" stroke-width="${hs / 3.2}"/></pattern>`;
  defs.push(hatch(`h-none-${uid}`, T.ink3, 0.28));
  defs.push(`<clipPath id="clip-${uid}"><rect x="${plot.l}" y="${plot.t}" width="${pw}" height="${ph}" rx="${corner}"/></clipPath>`);

  // ---- "no market price" span (genesis → first quoted price) -----------------
  const c0 = c.cycles.find((cy) => cy.startPrice == null);
  if (c0 && c.x0 < DATA.firstDay && c.x1 > c0.start && (c.clip?.[0] ?? -Infinity) <= c0.start) {
    const xa = Math.max(plot.l, X(c0.start));
    const xb = Math.min(plot.r, X(DATA.firstDay));
    bg.push(`<rect x="${f1(xa)}" y="${plot.t}" width="${f1(xb - xa)}" height="${f1(ph)}" fill="${T.bg}" opacity="0.62"/>`);
    bg.push(`<rect x="${f1(xa)}" y="${plot.t}" width="${f1(xb - xa)}" height="${f1(ph)}" fill="url(#h-none-${uid})"/>`);
    if (!clean) {
      const one = 'no market price';
      const lines = measure(one, fs, 500) + 10 <= xb - xa ? [one] : measure('no market', fs, 500) + 8 <= xb - xa ? ['no market', 'price'] : [];
      const cy0 = plot.t + ph * 0.5 - ((lines.length - 1) * (fs + 2)) / 2;
      lines.forEach((ln, i) => {
        const w = measure(ln, fs, 500);
        const r: Rect = { x: (xa + xb) / 2 - w / 2, y: cy0 + i * (fs + 2) - fs / 2, w, h: fs + 2 };
        placed.push(r);
        txt.push(text(r.x, r.y + fs * 0.85, [{ t: ln, fill: T.ink3, weight: 500 }], fs));
      });
    }
  }

  // ---- grid --------------------------------------------------------------
  const ticks = yTicks(d0, d1, Y, log, Math.max(22, fs * 2.1), plot.t + fs * 0.7, plot.b - fs * 0.7);
  // Gridlines only on the History chart: each Cycles panel has its own price
  // scale, so the lines would never line up between panels.
  const showGrid = hist;
  if (showGrid) for (const p of ticks) mid.push(`<line x1="${plot.l}" x2="${plot.r}" y1="${f1(Y(p))}" y2="${f1(Y(p))}" stroke="${T.grid}"/>`);
  for (const tk of showGrid ? c.xTicks : []) {
    const x = X(tk.t);
    if (x < plot.l + 1 || x > plot.r - 1) continue;
    mid.push(`<line x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${T.grid}"/>`);
  }

  // ---- halving edges -----------------------------------------------------
  interface Edge { t: number; label: string; est: boolean; side: 'start' | 'end'; genesis?: boolean }
  const edges: Edge[] = [];
  c.cycles.forEach((cy, i) => {
    // A panel that opens after its cycle start (cycle 0) marks its first shown day.
    if (!hist && cy.viewStart > cy.start) edges.push({ t: cy.viewStart, label: fmtMonthYear(cy.viewStart), est: false, side: 'start', genesis: true });
    else if (i === 0 || !hist) edges.push({ t: cy.start, label: cy.startEvent, est: false, side: 'start', genesis: cy.startEvent === 'Genesis' });
    edges.push({ t: cy.end, label: cy.endEvent + (cy.endEstimated ? ' est.' : ''), est: cy.endEstimated, side: 'end' });
    if (hist && cy.endRange && inClip(cy.end)) {
      const xa = X(cy.endRange[0]);
      const xb = X(cy.endRange[1]);
      mid.push(`<rect data-estimate="${cy.endEvent}" data-start="${isoDate(cy.endRange[0])}" data-end="${isoDate(cy.endRange[1])}" x="${f1(xa)}" y="${plot.t}" width="${f1(Math.max(1, xb - xa))}" height="${f1(ph)}" fill="${T.halving}" opacity="0.13"/>`);
    }
  });
  // One line per date (two adjacent cycles share a halving), inside the window.
  const shownEdges = edges.filter((e, i) => inView(e.t) && inClip(e.t) && edges.findIndex((o) => o.t === e.t) === i);
  for (const e of shownEdges) {
    const x = Math.min(plot.r - 0.75, Math.max(plot.l + 0.75, X(e.t)));
    vlines.push(x);
    mid.push(
      hist
        ? `<line data-edge="${e.label}" data-date="${isoDate(e.t)}" x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${e.genesis ? T.halving : T.halvingLine}" stroke-width="${e.genesis ? 1 : 1.5}" ${e.est ? 'stroke-dasharray="5 4"' : ''} opacity="${e.genesis ? 0.45 : 0.85}"/>`
        : e.genesis
          ? // Genesis: faint and dashed.
            `<line data-edge="${e.label}" data-date="${isoDate(e.t)}" x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${T.ink}" stroke-opacity="0.25" stroke-width="1" stroke-dasharray="2 3"/>`
          : // Cycles panels: a thin Bitcoin-orange line in a soft orange glow.
            `<line data-edge-glow="${e.label}" x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${T.halvingGlow}" stroke-width="7" opacity="0.22"/>` +
            `<line data-edge="${e.label}" data-date="${isoDate(e.t)}" x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${T.halvingGlow}" stroke-width="1.4"/>`,
    );
  }
  // No line at the end of each Bear: the red and green zones meet edge to edge.

  // ---- price line --------------------------------------------------------
  const pp: [number, number][] = [];
  const areaPts: string[] = [];
  if (b >= a) {
    type Run = { low: boolean; col: string; pts: string[] };
    const runs: Run[] = [];
    let cur: Run | null = null;
    let last = '';
    let lastPx = -1e9;
    // Zone-coloured line (s.zoneline, Cycles panels): red in the Bear, green elsewhere.
    const zoneCol = (t: number): string => {
      if (!s.zoneline || hist) return T.line;
      const bd = bands.find((o) => t >= o.p.start && t < o.p.end);
      return !bd ? T.line : bd.p.name === 'Bear' ? T.lineBear : T.lineBull;
    };
    for (let t = a; t <= b; t++) {
      const d = DATA.days[t - DATA.firstDay];
      const isLow = s.quality && LOW_CONFIDENCE.has(d.flag);
      const col = zoneCol(t);
      const x = X(t);
      const y = Y(d.close);
      const pt = `${f1(x)},${f1(y)}`;
      if (!cur || cur.low !== isLow || cur.col !== col) {
        cur = { low: isLow, col, pts: last ? [last] : [] };
        runs.push(cur);
      }
      cur.pts.push(pt);
      areaPts.push(pt);
      last = pt;
      if (x - lastPx >= 1) { pp.push([x, y]); lastPx = x; }
    }
    // The price line doubles as a divider: below it each phase colour is brighter
    // than above it, so the chart reads as a filled shape. Cycles panels only.
    if (!hist && s.boxes && areaPts.length > 1) {
      const x0p = areaPts[0].split(',')[0];
      const x1p = areaPts[areaPts.length - 1].split(',')[0];
      defs.push(`<clipPath id="under-${uid}"><polygon points="${areaPts.join(' ')} ${x1p},${f1(plot.b)} ${x0p},${f1(plot.b)}"/></clipPath>`);
      for (const bd of bands) {
        const w = bd.xb - bd.xa;
        if (w <= 0) continue;
        const ramp = rampFill(bd.p, bd.a, bd.b);
        under.push(`<rect x="${f1(bd.xa)}" y="${plot.t}" width="${f1(Math.max(0.6, w - (hist && w > 5 ? 1 : 0)))}" height="${f1(ph)}" ${ramp ? `fill="${ramp}" fill-opacity="${T.fillAlphaUnder}"` : `fill="${rgba(T.phase[bd.p.name], T.fillAlphaUnder)}"`} clip-path="url(#under-${uid})"/>`);
      }
    }
    // Simulated 200-day average: dashed, same colour, from the last real value on.
    if (sim && simTo > sim.t0) {
      const pts: string[] = [];
      let lastSimPx = -1e9;
      for (let t = sim.t0; t <= simTo; t++) {
        const x = X(t);
        if (x - lastSimPx < 0.75 && t !== simTo) continue;
        lastSimPx = x;
        pts.push(`${f1(x)},${f1(Y(sim.ma[t - sim.t0]))}`);
      }
      if (pts.length > 1)
        fg.push(`<path data-ma-sim="${isoDate(simTo)}" data-ma-sim-end="${Math.round(sim.ma[simTo - sim.t0])}" d="M${pts.join('L')}" fill="none" stroke="${T.ma}" stroke-opacity="${T.maOpacity}" stroke-width="${f1(Math.max(1, lw - 0.25))}" stroke-dasharray="5 4" stroke-linecap="round"/>`);
    }
    // Death cross view: the 50-day average as a thin blue line (the 200-day is drawn below with it).
    if (s.cross) {
      const pts: string[] = [];
      let lastPx = -1e9;
      for (let t = a; t <= b; t++) {
        const m = ma50At(t);
        if (m == null || m <= 0) continue;
        const x = X(t);
        if (x - lastPx < 0.75 && t !== b) continue;
        lastPx = x;
        pts.push(`${f1(x)},${f1(Y(m))}`);
      }
      if (pts.length > 1)
        fg.push(`<path data-ma50 d="M${pts.join('L')}" fill="none" stroke="${T.ma50}" stroke-opacity="0.75" stroke-width="${f1(Math.max(1, lw - 0.25))}" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    // 200-day moving average: a thin, half-transparent white line under the price line.
    if (s.ma || s.cross) {
      const segs: string[][] = [];
      let seg: string[] = [];
      let lastMaPx = -1e9;
      for (let t = a; t <= b; t++) {
        const m = maAt(t);
        if (m == null || m <= 0) {
          if (seg.length > 1) segs.push(seg);
          seg = [];
          continue;
        }
        const x = X(t);
        // One point per pixel keeps the path small on long charts.
        if (x - lastMaPx < 0.75 && t !== b) continue;
        lastMaPx = x;
        seg.push(`${f1(x)},${f1(Y(m))}`);
      }
      if (seg.length > 1) segs.push(seg);
      for (const sg of segs)
        fg.push(`<path data-ma="${DATA.maDays}" d="M${sg.join('L')}" fill="none" stroke="${T.ma}" stroke-opacity="${T.maOpacity}" stroke-width="${f1(Math.max(1, lw - 0.25))}" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    // Cross markers: a ring on the 200-day line at each cross, red for a death
    // cross and gold for a golden cross, labelled DEATH / GOLDEN where there is room.
    if (s.cross && !clean) {
      const fsm = Math.max(8, fs - 3);
      for (const c of DATA.crosses) {
        if (c.t < a || c.t > b) continue;
        const x = X(c.t);
        const y = Y(c.at);
        if (x < plot.l || x > plot.r || y < plot.t || y > plot.b) continue;
        const col = c.kind === 'death' ? T.deathCross : T.goldenCross;
        const r = Math.max(3.5, dotR + 0.5);
        txt.push(`<circle data-cross="${c.kind}" data-date="${isoDate(c.t)}" cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="${T.panel}" fill-opacity="0.6" stroke="${col}" stroke-width="2"/>`);
        placed.push({ x: x - r - 1, y: y - r - 1, w: 2 * r + 2, h: 2 * r + 2 });
        const label = c.kind === 'death' ? 'DEATH' : 'GOLDEN';
        const w = measure(label, fsm, 700) + 2;
        // above the ring if there is room, else below
        for (const ly of [y - r - 4, y + r + fsm + 2]) {
          const rect = { x: x - w / 2, y: ly - fsm, w, h: fsm + 2 };
          if (rect.x < plot.l || rect.x + w > plot.r || rect.y < plot.t + strip || ly > plot.b - 2) continue;
          if (placed.some((p) => rect.x < p.x + p.w && p.x < rect.x + rect.w && rect.y < p.y + p.h && p.y < rect.y + rect.h)) continue;
          txt.push(`<text data-cross-label="${c.kind}" x="${f1(x)}" y="${f1(ly)}" text-anchor="middle" font-size="${fsm}" font-weight="700" letter-spacing="0.06em" fill="${col}" stroke="${T.panel}" stroke-opacity="0.85" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke">${label}</text>`);
          placed.push(rect);
          break;
        }
      }
    }
    // Realized price: shade each stretch where the close is under it (between the
    // two lines), then the gold line itself, both under the price line.
    if (s.rp) {
      const below: string[] = [];
      let up: string[] = [];
      let dn: string[] = [];
      const flush = () => {
        if (up.length > 1) below.push(`<polygon data-rp-below="${up.length}" points="${up.join(' ')} ${dn.reverse().join(' ')}" fill="${rgba(T.rp, T.rpBelowAlpha)}"/>`);
        up = [];
        dn = [];
      };
      const segs: string[][] = [];
      let seg: string[] = [];
      let lastRpPx = -1e9;
      for (let t = a; t <= b; t++) {
        const v = rpAt(t);
        if (v == null || v <= 0) {
          flush();
          if (seg.length > 1) segs.push(seg);
          seg = [];
          continue;
        }
        const x = X(t);
        const close = DATA.days[t - DATA.firstDay].close;
        if (close < v) {
          up.push(`${f1(x)},${f1(Y(v))}`);
          dn.push(`${f1(x)},${f1(Y(close))}`);
        } else flush();
        if (x - lastRpPx < 0.75 && t !== b) continue;
        lastRpPx = x;
        seg.push(`${f1(x)},${f1(Y(v))}`);
      }
      flush();
      if (seg.length > 1) segs.push(seg);
      fg.push(...below);
      // A dark edge under the gold keeps it readable on the orange Buy zone.
      for (const sg of segs)
        fg.push(
          `<path d="M${sg.join('L')}" fill="none" stroke="${T.halvingLine}" stroke-opacity="0.5" stroke-width="${f1(Math.max(1.2, lw) + 1.6)}" stroke-linejoin="round" stroke-linecap="round"/>`,
          `<path data-rp="1" d="M${sg.join('L')}" fill="none" stroke="${T.rp}" stroke-width="${f1(Math.max(1.2, lw))}" stroke-linejoin="round" stroke-linecap="round"/>`,
        );
    }
    for (const r of runs) {
      if (r.pts.length < 2) continue;
      fg.push(
        r.low
          ? `<path d="M${r.pts.join('L')}" fill="none" stroke="${r.col}" stroke-width="${plw + 0.3}" stroke-dasharray="0.1 ${f1(plw * 2.6)}" stroke-linecap="round" opacity="0.62"/>`
          : `<path d="M${r.pts.join('L')}" fill="none" stroke="${r.col}" stroke-width="${r.col === T.line ? plw : plw + 0.4}" stroke-linejoin="round" stroke-linecap="round"/>`,
      );
    }
  }

  const scoreOpts = { plot, pp, vlines, placed };
  const tlOpts = { plot, pp, vlines: [], placed, gap: 4 };
  const chipH = fs + 5;
  const rowY = plot.b - chipH - 3;
  const chip = (r: Rect, label: string, color: string, border: string | null) =>
    `<rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${r.h}" rx="3" fill="${T.bg}" fill-opacity="0.86"${border ? ` stroke="${border}" stroke-opacity="0.35"` : ''}/>` +
    `<text x="${f1(r.x + r.w / 2)}" y="${f1(r.y + r.h / 2)}" dy="0.35em" text-anchor="middle" font-size="${fs - (border ? 1 : 0)}" font-weight="600" fill="${color}">${esc(label)}</text>`;

  // ---- halving chips (History chart) ---------------------------------------
  if (!clean) {
    for (const e of hist ? shownEdges : []) {
      const w = measure(e.label, fs - 1, 600) + 10;
      const h = chipH;
      const x = X(e.t);
      const topY = plot.t + strip + 3;
      const cands: Rect[] =
        hist
          ? [{ x: x + 4, y: topY, w, h }, { x: x - w - 4, y: topY, w, h }]
          : e.side === 'start'
          ? [{ x: x + 4, y: rowY, w, h }, { x: x + 4, y: topY, w, h }, { x: x - w - 4, y: rowY, w, h }]
          : [{ x: x - w - 4, y: rowY, w, h }, { x: x - w - 4, y: topY, w, h }, { x: x + 4, y: rowY, w, h }];
      const got = placeBest([[{ t: e.label, fill: T.ink, weight: 600 }]], fs - 1, () => cands, { ...scoreOpts, pad: 0, size: { w, h } });
      if (!got || (hist && got.score >= 100)) continue;
      placed.push(got.rect);
      txt.push(chip(got.rect, e.label, T.halving, T.halving));
    }
  }

  // ---- "now" marker on the live cycle ------------------------------------
  const live = c.cycles.find((cy) => cy.live);
  if (live && inView(DATA.lastDay) && DATA.lastDay <= c.priceTo) {
    const x = X(DATA.lastDay);
    const y = Y(DATA.lastClose);
    // Red line on a wider dark line, like the halving lines.
    mid.push(`<line data-now-back x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${T.bearEnd}" stroke-width="5" opacity="0.9"/>`);
    // The today line is green when the price is up on the day before, red when it is down.
    const nowCol = todayUp() ? T.lineBull : T.lineBear;
    mid.push(`<line data-now="${isoDate(DATA.lastDay)}" data-up="${todayUp()}" x1="${f1(x)}" x2="${f1(x)}" y1="${plot.t}" y2="${plot.b}" stroke="${nowCol}" stroke-width="${lw}"/>`);
    vlines.push(x);
    // Same size as the best-buy dots, in the brighter "today" red.
    fg.push(`<circle data-nowdot="${DATA.lastClose}" cx="${f1(x)}" cy="${f1(y)}" r="${f1(dotR)}" fill="${T.line}" stroke="${T.panel}" stroke-width="1.5"/>`);
    placed.push({ x: x - dotR - 2, y: y - dotR - 2, w: dotR * 2 + 4, h: dotR * 2 + 4 }); // keep labels off today's dot
    // TODAY sits on the row's year line above (pages/cycles.ts), like HALVING.
    // Without the year lines it is drawn here instead: small red capitals reading
    // upward beside the top of the line, just under the title boxes.
    if (s.todaylabel && !hist && !clean) {
      const fsm = Math.max(9, fs - 2);
      const tw = measure('TODAY', fsm, 700);
      const ty = plot.t + strip + 8 + tw;
      if (!s.rowyears) txt.push(`<text data-today="${isoDate(DATA.lastDay)}" transform="translate(${f1(x - 4)},${f1(ty)}) rotate(-90)" font-size="${fsm}" font-weight="700" letter-spacing="0.06em" fill="${T.ink}" stroke="${T.panel}" stroke-opacity="0.85" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke">TODAY</text>`);
      if (!s.rowyears) placed.push({ x: x - 4 - fsm, y: ty - tw, w: fsm + 2, h: tw });
      // Today's price, reading upward on the right of the line, near its top.
      const pt = fmtPrice(DATA.lastClose);
      const pw = measure(pt, fsm, 700);
      const py = plot.t + strip + 8 + pw;
      const px = x + 4 + fsm * 0.74;
      txt.push(`<text data-todayprice="${DATA.lastClose}" transform="translate(${f1(px)},${f1(py)}) rotate(-90)" font-size="${fsm}" font-weight="700" letter-spacing="0.02em" fill="${nowCol}" stroke="${T.panel}" stroke-opacity="0.85" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke">${pt}</text>`);
      placed.push({ x: x + 2, y: py - pw, w: fsm + 2, h: pw });
    }
  }

  // ---- top / low markers -------------------------------------------------
  // Where each marker was drawn, so the price-dot and low labels below use the
  // same dot instead of drawing a second one beside it.
  const markAt = new Map<number, { x: number; y: number }>();
  for (const cy of c.cycles) {
    const marks = [
      { t: cy.topDate, p: cy.topPrice, top: true, days: `+${cy.daysToTop}d`, solid: true },
      { t: cy.lowDate, p: cy.lowPrice, top: false, days: `−${cy.daysLowToNext}d`, solid: cy.lowConfirmed || (cy.live && s.bottom) },
    ];
    for (const m of marks) {
      if (!inView(m.t) || m.t < c.priceFrom || m.t > c.priceTo) continue;
      const x = X(m.t);
      const y = Y(m.p);
      const meta = `data-mark="${m.top ? 'top' : 'low'}" data-cycle="${cy.id}" data-date="${isoDate(m.t)}" data-price="${m.p}"`;
      markAt.set(m.t, { x, y });
      // The line is drawn from closes, but tops and lows are intraday: a thin wick
      // from that day's close to the high (top) or low (bottom) joins the dot to the line.
      const close = DATA.days[m.t - DATA.firstDay]?.close;
      if (close != null && Math.abs(Y(close) - y) > 1.5)
        fg.push(`<line data-wick="${m.top ? 'top' : 'low'}" data-date="${isoDate(m.t)}" x1="${f1(x)}" x2="${f1(x)}" y1="${f1(Y(close))}" y2="${f1(y)}" stroke="${T.line}" stroke-width="${f1(plw)}" stroke-opacity="0.9" stroke-linecap="round"/>`);
      fg.push(
        m.solid
          ? `<circle ${meta} cx="${f1(x)}" cy="${f1(y)}" r="${f1(dotR)}" fill="${T.line}" stroke="${T.panel}" stroke-width="1.5"/>`
          : `<circle ${meta} cx="${f1(x)}" cy="${f1(y)}" r="${f1(dotR)}" fill="${T.panel}" stroke="${T.line}" stroke-width="1.6"/>`,
      );
    }
  }

  // ---- "now" label (after top/low, so those keep their spots) ------------
  // The live cycle's low label (drawn with the best buys below) is reserved first:
  // when the two crowd each other, today's price label is the one dropped (it is
  // in the tooltip anyway).
  if (!hist && !clean) {
    for (const cy of c.cycles) {
      if (!cy.live || !inView(cy.lowDate) || !inClip(cy.lowDate)) continue;
      const r0 = dotR;
      const y = Math.min(plot.b - r0 - 2, Math.max(plot.t + strip + r0, Y(cy.lowPrice)));
      const w = segsWidth([{ t: fmtPrice(cy.lowPrice), fill: T.ink, weight: 650 }], fs - 1);
      const below = y + r0 + fs * 0.95 <= plot.b - 1;
      // Matches where the low label goes: left of the dot, in the Bear zone.
      const lx = Math.min(plot.r - w - 2, Math.max(plot.l + 2, X(cy.lowDate) - r0 - 3 - w));
      placed.push({ x: lx, y: below ? y + r0 : y - r0 - 3 - fs, w, h: fs });
    }
  }
  if (live && inView(DATA.lastDay) && DATA.lastDay <= c.priceTo) {
    const x = X(DATA.lastDay);
    const y = Y(DATA.lastClose);
    // With the TODAY label on, today's price is written up the line beside it instead.
    if (!clean && !(s.todaylabel && !hist)) {
      // Today's close sits by the red dot.
      const price: Seg[] = [{ t: fmtPrice(DATA.lastClose), fill: T.ink, weight: 650 }];
      const fsN = fs - 1; // the plain price matches the other price dots
      const variants = [price];
      const got = placeBest(variants, fsN, (w, h) => [
        { x: x + dotR + 3, y: y - h / 2, w, h },
        { x: x + dotR + 3, y: y - h - 4, w, h },
        { x: x + dotR + 3, y: y + 5, w, h },
        { x: x - dotR - 5 - w, y: y - h - 6, w, h },
      ], scoreOpts);
      if (got && got.score < 100) { placed.push(got.rect); txt.push(text(got.rect.x, got.rect.y + fsN * 0.85, got.segs, fsN)); }
    }
  }

  // ---- five best buys: numbered dots on the deepest crash-troughs in each Buy zone ----
  if (!hist && !clean) {
    const r0 = dotR;
    const taken: [number, number][] = [];
    for (const cy of c.cycles) {
      const buy = phasesFor(cy, liveMode(s), true).find((p) => p.name === 'Buy');
      if (!buy) continue;
      // In the live cycle the Bear is still running, so the Buy zone starts
      // today and the cycle's low so far sits before it. Give that low the same
      // red dot and price label as the other cycles' lows.
      const picks = bestBuys(buy.start, buy.end);
      if (cy.live && cy.lowDate <= buy.start && cy.lowDate >= cy.topDate && !picks.some((q) => q.t === cy.lowDate)) picks.unshift({ t: cy.lowDate, price: cy.lowPrice, rank: 1, dropPct: 0 });
      for (const bb of picks) {
        // The low (red) always shows; the orange runners-up only with Best buys on.
        if (bb.rank !== 1 && !s.bestbuys) continue;
        if (!inView(bb.t) || !inClip(bb.t)) continue;
        const x = X(bb.t);
        // The cycle low already has its marker dot: label that one.
        const mk = markAt.get(bb.t);
        const y = mk ? mk.y : Math.min(plot.b - r0 - 2, Math.max(plot.t + strip + r0, Y(bb.price)));
        if (!mk) fg.push(`<circle data-bestbuy="${bb.rank}" data-cycle="${cy.id}" data-date="${isoDate(bb.t)}" data-price="${bb.price}" cx="${f1(x)}" cy="${f1(y)}" r="${f1(r0)}" fill="${T.line}" stroke="${T.panel}" stroke-width="1.6"/>`);
        placed.push({ x: x - r0, y: y - r0, w: r0 * 2, h: r0 * 2 });
        // The cycle low in red (it closes the Bear); the other best buys white.
        const lab: Seg[] = [{ t: fmtPrice(bb.price), fill: bb.rank === 1 ? T.lineBear : T.ink, weight: bb.rank === 1 ? 700 : 650 }];
        const w = segsWidth(lab, fs - 1);
        const below = y + r0 + fs * 0.95 <= plot.b - 1;
        const cl = (v: number) => Math.min(plot.r - w - 2, Math.max(plot.l + 2, v));
        // Under the dot first; when a % figure or another label is there (narrow
        // charts), beside it, then above it.
        const top = (yy: number) => yy - fs * 0.85;
        const cands = [
          // the low: just left of the dot, inside the red Bear zone, a little below the line
          ...(bb.rank === 1 ? [{ x: cl(x - r0 - 3 - w), y: y + r0 + fs * 0.75 }] : []),
          ...(below ? [{ x: cl(x - w / 2), y: y + r0 + fs * 0.85 }] : []),
          { x: cl(x + r0 + 3), y: y + fs * 0.3 },
          { x: cl(x - r0 - 3 - w), y: y + fs * 0.3 },
          { x: cl(x - w / 2), y: y - r0 - 3 },
        ];
        const hit = (c: { x: number; y: number }) =>
          placed.some((q) => q.x < c.x + w && c.x < q.x + q.w && q.y < top(c.y) + fs && top(c.y) < q.y + q.h);
        const pick = cands.find((c) => !hit(c)) ?? cands[0];
        if (taken.some(([a, b]) => pick.x < b + 3 && pick.x + w + 3 > a)) continue;
        taken.push([pick.x, pick.x + w]);
        placed.push({ x: pick.x, y: top(pick.y), w, h: fs });
        txt.push(text(pick.x, pick.y, lab, fs - 1));
      }
    }
  }

  // The projected $250k peak itself is not drawn: it only steers the simulated
  // 200-day average, whose end value is labelled instead.

  // ---- year range: "2011 – 2013" in a margin on the left of the row ----------
  // A full-height black box lettered like the HALVING boxes, reading upward,
  // outside the chart so it never covers it. Falls back to "2011–13" when short.
  const outer: string[] = []; // drawn outside the plot's clip
  // Cycle bar (s.cyclebar): "CYCLE 1" reading upward in a dark strip on the left of the row.
  if (s.cyclebar && !hist && !clean && c.rowLabel && side > 0) {
    const w = side - 3;
    const h = plot.b - plot.t;
    const x = plot.l - side;
    const num = String(c.rowLabel.n);
    const fb = Math.max(9, fs - 1);
    const full = measure('CYCLE ', fb, 650) * 1.12 + measure(num, fb, 800) * 1.12 + 10 <= h;
    outer.push(`<rect data-cycle-bar="${num}" x="${f1(x)}" y="${f1(plot.t)}" width="${f1(w)}" height="${f1(h)}" rx="2" fill="${T.halvingBox}"/>`);
    outer.push(`<text transform="translate(${f1(x + w / 2)},${f1(plot.t + h / 2)}) rotate(-90)" text-anchor="middle" dy="0.36em" font-size="${fb}" letter-spacing="0.12em">${full ? `<tspan font-weight="650" fill="${T.ink3}">CYCLE </tspan>` : ''}<tspan font-weight="800" fill="${T.ink}">${num}</tspan></text>`);
  }

  // ---- day spans: a hairline across the top of each zone, the day count in a gap
  // in the middle ("376 DAYS"), in the zone's own colour. Bear and Bull span their
  // phase; the Buy zone's span runs from the low to the next halving.
  if ((s.lowdays || s.phasedays) && !hist && !clean) {
    const fsd = Math.max(8.5, fs - 2);
    const y = plot.t + 4 + fsd * 0.5;
    const cap = 2.5;
    const span = (attr: string, t0: number, t1: number, ink: string) => {
      const days = Math.round(t1 - t0);
      const xa = Math.max(plot.l + 1, X(t0)) + 4;
      const xb = Math.min(plot.r - 1, X(t1)) - 4;
      // "376 DAYS", or "376d" where the zone is too narrow for the full word.
      const label = [`${days} DAYS`, `${days}d`].find((o) => xb - xa >= measure(o, fsd, 600) + 8 + 12);
      if (!label) return;
      const gap = measure(label, fsd, 600) + 8;
      const xm = (xa + xb) / 2;
      const st = `stroke="${ink}" stroke-opacity="0.55" stroke-width="0.75"`;
      const tk = `stroke="${ink}" stroke-opacity="0.75" stroke-width="0.75"`;
      fg.push(`<g ${attr}="${days}" data-from="${isoDate(t0)}" data-to="${isoDate(t1)}">` +
        `<line x1="${f1(xa)}" x2="${f1(xm - gap / 2)}" y1="${f1(y)}" y2="${f1(y)}" ${st}/>` +
        `<line x1="${f1(xm + gap / 2)}" x2="${f1(xb)}" y1="${f1(y)}" y2="${f1(y)}" ${st}/>` +
        `<line x1="${f1(xa)}" x2="${f1(xa)}" y1="${f1(y - cap)}" y2="${f1(y + cap)}" ${tk}/>` +
        `<line x1="${f1(xb)}" x2="${f1(xb)}" y1="${f1(y - cap)}" y2="${f1(y + cap)}" ${tk}/></g>`);
      txt.push(`<text x="${f1(xm)}" y="${f1(y)}" text-anchor="middle" dy="0.35em" font-size="${fsd}" font-weight="600" fill="${ink}">${esc(label)}</text>`);
      placed.push({ x: xa, y: y - fsd / 2 - 1, w: xb - xa, h: fsd + 2 });
    };
    for (const bd of bands) {
      const name = bd.p.name;
      if (name === 'Bear' || name === 'Bull') {
        // Bear: top to low. Bull: halving to top (or to the projected top).
        if (s.phasedays) span('data-phasedays', bd.p.start, bd.p.end, T.phaseInk[name]);
        if (name !== 'Bear' || !s.lowdays) continue;
      } else continue;
      // Low → halving: from the end of this Bear to the end of the Buy zone.
      const t0 = bd.p.end;
      const after = bands.filter((o) => o.p.cycle === bd.p.cycle && o.p.name !== 'Bull' && o.p.name !== 'Bear' && o.p.start >= t0);
      if (!after.length) continue;
      span('data-lowdays', t0, Math.max(...after.map((o) => o.p.end)), T.phaseInk.Buy);
    }
  }

  // ---- price dots: each row's first and last price, and the price on each halving ----
  // Labels sit above the line where there is room (there is rarely room below),
  // pulled in from the row's edges so they stay on screen.
  if (s.pricedots && !hist && !clean && b >= a) {
    const r1 = dotR;
    const day = (t: number) => DATA.days[t - DATA.firstDay];
    type PDot = { t: number; price: number; fill: string; kind: 'start' | 'end' | 'halving' | 'top' };
    const dots: PDot[] = [];
    // A row edge that is a cycle top shows the top (as the Bear % does); otherwise the close.
    const topAt = (t: number) => c.cycles.find((cy) => cy.topDate === t)?.topPrice;
    // An edge that falls on a halving (Halving rows) gets the halving green.
    const isHalving = (t: number) => shownEdges.some((e) => !e.genesis && Math.abs(e.t - t) <= 1);
    if (X(a) <= plot.l + 6) dots.push({ t: a, price: topAt(a) ?? day(a).close, fill: isHalving(a) ? T.phase.Bull : T.line, kind: 'start' });
    if (X(b) >= plot.r - 6) dots.push({ t: b, price: topAt(b) ?? day(b).close, fill: isHalving(b) ? T.phase.Bull : T.line, kind: 'end' });
    for (const e of shownEdges) {
      if (!s.hprice) break; // "Halving price" off: no dot or price at the halving
      if (e.genesis || e.t < a || e.t > b) continue;
      if (X(e.t) <= plot.l + 6 || X(e.t) >= plot.r - 6) continue; // a halving at the row's edge is already an edge dot
      dots.push({ t: e.t, price: day(e.t).close, fill: T.phase.Bull, kind: 'halving' });
    }
    // Every top inside the row gets its price too (in Bear → Bull rows the tops are the row edges).
    for (const cy of c.cycles) {
      const t = cy.topDate;
      if (t < a || t > b || !inView(t) || dots.some((d) => d.t === t)) continue;
      dots.push({ t, price: cy.topPrice, fill: T.line, kind: 'top' });
    }
    // A row that runs a few days past a top (Next bull rows) would show two dots
    // side by side: keep the top and drop the edge dot.
    for (let i = dots.length - 1; i >= 0; i--) {
      const d = dots[i];
      if (d.kind !== 'start' && d.kind !== 'end') continue;
      if (dots.some((o) => o !== d && o.kind === 'top' && Math.abs(X(o.t) - X(d.t)) < 14)) dots.splice(i, 1);
    }
    for (const d of dots) {
      // A top already has its marker dot: label that one rather than adding a second dot.
      const mk = markAt.get(d.t);
      const x = mk ? Math.min(plot.r - r1 - 1, Math.max(plot.l + r1 + 1, mk.x)) : Math.min(plot.r - r1 - 1, Math.max(plot.l + r1 + 1, X(d.t)));
      const y = mk ? mk.y : Math.min(plot.b - r1 - 2, Math.max(plot.t + strip + r1, Y(d.price)));
      if (!mk) fg.push(`<circle data-pricedot="${d.kind}" data-date="${isoDate(d.t)}" data-price="${d.price}" cx="${f1(x)}" cy="${f1(y)}" r="${f1(r1)}" fill="${T.line}" stroke="${T.panel}" stroke-width="1.6"/>`);
      placed.push({ x: x - r1, y: y - r1, w: r1 * 2, h: r1 * 2 });
      // Tops are coloured: red where the Bear starts, green at the end of a row
      // (the top of the Bull before it). Other prices stay white.
      const isTop = d.kind === 'top' || topAt(d.t) != null;
      // A top at the row's right edge (Bear → Bull and Next bull rows) is the Bull's top.
      const atEnd = d.kind === 'end' || x >= plot.r - 30;
      const atStart = d.kind === 'start' || x <= plot.l + 30;
      const lab: Seg[] = [{ t: fmtPrice(d.price), fill: !isTop ? T.ink : atEnd ? T.lineBull : T.lineBear, weight: 700 }];
      const g = r1 + 3;
      const got = placeBest([lab], fs - 1, (w, h) =>
        isTop && atStart
          ? [{ x: x + g - 1, y: y - g - h + 1, w, h }, { x: x + g, y: y + g - 2, w, h }, { x: x + g, y: y - h / 2, w, h }]
          : isTop && atEnd
          ? [{ x: x - g - w, y: y - g - h + 1, w, h }, { x: x - g - w, y: y + g - 2, w, h }, { x: x - g - w, y: y - h / 2, w, h }, { x: x - w - 1, y: y + g + 2, w, h }, { x: x - g - w, y: y + g + h, w, h }, { x: x - w - 1, y: y + g + h + 4, w, h }]
          : d.kind === 'start'
          ? [{ x: x - 2, y: y - g - h, w, h }, { x: x + g, y: y - h / 2, w, h }, { x: x + g, y: y - g - h, w, h }, { x: x - 2, y: y + g, w, h }]
          : d.kind === 'end'
          ? [{ x: x - w - 1, y: y - g - h, w, h }, { x: x - g - w, y: y - h / 2, w, h }, { x: x - g - w, y: y - g - h, w, h }, { x: x - w - 1, y: y + g, w, h }]
          : d.kind === 'top'
          ? [{ x: x - w / 2, y: y - g - h, w, h }, { x: x - w - 1, y: y - g - h, w, h }, { x: x - 2, y: y - g - h, w, h }, { x: x + g, y: y - h / 2, w, h }, { x: x - g - w, y: y - h / 2, w, h }]
          : [{ x: x + 3, y: y - g - h, w, h }, { x: x - w / 2, y: y - g - h, w, h }, { x: x - w - 3, y: y - g - h, w, h }, { x: x + g, y: y - h / 2, w, h }, { x: x - w / 2, y: y + g, w, h }],
        { ...tlOpts, pad: 1 },
      );
      if (got && got.score < 100) { placed.push(got.rect); txt.push(text(got.rect.x, got.rect.y + (fs - 1) * 0.85, got.segs, fs - 1)); }
    }
  }

  // The halving's name is on the row's year line above the chart (pages/cycles.ts).

  // ---- simulated 200-day average: a white priced dot at its end ---------------
  // Same dot and label style as the row-end price dots; the other rows' average
  // lines carry no label.
  if (s.ma && !clean && sim && simTo > sim.t0) {
    const m = sim.ma[simTo - sim.t0];
    const x = Math.min(plot.r - dotR - 1, X(simTo));
    const y = Math.min(plot.b - dotR - 2, Math.max(plot.t + strip + dotR, Y(m)));
    fg.push(`<circle data-ma-sim-dot="${Math.round(m)}" cx="${f1(x)}" cy="${f1(y)}" r="${f1(dotR)}" fill="${T.line}" stroke="${T.panel}" stroke-width="1.6"/>`);
    placed.push({ x: x - dotR, y: y - dotR, w: dotR * 2, h: dotR * 2 });
    const lab: Seg[] = [{ t: fmtPrice(m), fill: T.ink, weight: 650 }];
    const g = dotR + 3;
    const got = placeBest([lab], fs - 1, (w, h) => [
      { x: x - w - 1, y: y - g - h, w, h },
      { x: x - g - w, y: y - h / 2, w, h },
      { x: x - g - w, y: y - g - h, w, h },
      { x: x - w - 1, y: y + g, w, h },
    ], { ...tlOpts, pad: 1 });
    if (got && got.score < 100) { placed.push(got.rect); txt.push(text(got.rect.x, got.rect.y + (fs - 1) * 0.85, got.segs, fs - 1)); }
  }

  // ---- axes text ---------------------------------------------------------
  const axis: string[] = [];
  if (!clean) {
    // The right gutter is optional; with none (padR 0) there is nowhere to put the labels.
    if (c.padR > 0) for (const p of ticks)
      axis.push(`<text x="${f1(plot.r + 6)}" y="${f1(Y(p))}" dy="0.35em" font-size="${fs}" fill="${T.ink3}">${esc(fmtTick(p))}</text>`);
    if (c.axisH > 0) {
      // Ruler: a tick for every month, a longer one at each January. It sits in the
      // axis row, so it never touches the chart. Skipped when ticks would be under 4px apart.
      if (c.ruler) {
        const marks = monthMarks(c.x0, c.x1);
        if (marks.length && pw / marks.length >= 4) {
          const mo = marks.filter((m) => !m.year).map((m) => `M${f1(X(m.t))},${f1(plot.b)}v3`).join('');
          const yr = marks.filter((m) => m.year).map((m) => `M${f1(X(m.t))},${f1(plot.b)}v5.5`).join('');
          axis.push(`<path d="${mo}" stroke="${T.ink3}" stroke-opacity="0.55" stroke-width="1" fill="none"/>`);
          axis.push(`<path d="${yr}" stroke="${T.ink2}" stroke-opacity="0.8" stroke-width="1" fill="none"/>`);
        }
      }
      let lastEnd = -1e9;
      for (const tk of c.xTicks) {
        const x = X(tk.t);
        if (x < plot.l - 1 || x > plot.r + 1) continue;
        const w = measure(tk.label, fs, 500);
        const tx = Math.min(plot.r - w, Math.max(plot.l, x - w / 2));
        if (tx < lastEnd + 8) continue;
        lastEnd = tx + w;
        axis.push(`<text x="${f1(tx)}" y="${f1(plot.b + fs + 4)}" font-size="${fs}" font-weight="500" fill="${T.ink3}">${esc(tk.label)}</text>`);
      }
    }
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family='${T.font}' font-size="${fs}" aria-hidden="true">` +
    `<defs>${defs.join('')}</defs>` +
    `<rect x="${plot.l}" y="${plot.t}" width="${pw}" height="${ph}" rx="${corner}" fill="${T.panel}"/>` +
    `<g clip-path="url(#clip-${uid})">${bg.join('')}${under.join('')}${mid.join('')}${fg.join('')}</g>` +
    (hist ? `<rect x="${plot.l}" y="${plot.t}" width="${pw}" height="${ph}" rx="${corner}" fill="none" stroke="${T.border}"/>` : '') +
    `<g clip-path="url(#clip-${uid})">${txt.join('')}</g>` +
    outer.join('') +
    axis.join('') +
    `<g class="hover" visibility="hidden" pointer-events="none"><line class="hx" y1="${plot.t}" y2="${plot.b}" stroke="${T.ink}" stroke-opacity="0.55" stroke-width="1"/><circle class="hd" r="${f1(dotR + 0.5)}" fill="${T.panel}" stroke="${T.ink}" stroke-width="1.75"/><g class="hl"></g></g>` +
    `</svg>`;

  return { svg, X, Y, plot, cfg: c };
}

/** SVG text with a dark halo so it stays readable over bands and lines. */
function text(x: number, baseline: number, segs: Seg[], fs: number): string {
  const spans = segs
    .map((sg) => `<tspan fill="${sg.fill}" font-weight="${sg.weight ?? 400}"${sg.opacity != null ? ` fill-opacity="${sg.opacity}"` : ''}>${esc(sg.t)}</tspan>`)
    .join('');
  return `<text x="${f1(x)}" y="${f1(baseline)}" font-size="${fs}" xml:space="preserve" stroke="${T.panel}" stroke-opacity="0.9" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${spans}</text>`;
}
