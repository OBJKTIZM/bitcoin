// What each Cycles-page panel shows. Three ways to cut the same history:
//   halving → halving   one panel per halving cycle (Bull first)
//   peak → peak         "bear to bull": each panel runs from one cycle top to
//                       the next, so it reads Bear, Floor, Recovery, Runway,
//                       halving, Bull
//   halving → next peak a halving cycle plus the Bull run that follows it
// The page and the PNG export both build their panels from these specs.
import { DATA, PROJECTED_PEAK, type Cycle, type Phase } from '../data/load';
import type { Settings } from '../state';
import { fmtInt, fmtMonthYear, fmtPct, yearOf } from './format';
import { dayTicks, yearTicks } from './scales';
import type { XTick } from './render';

export interface PanelSpec {
  key: string;
  title: string;
  sub: string;
  live: boolean;
  stats: string;
  cycles: Cycle[];
  extraPhases: Phase[];
  /** Date window the panel is cut to, or null for a whole halving cycle. */
  clip: [number, number] | null;
  /** Price is drawn from `from` to `to`. */
  from: number;
  to: number;
  /** Day 0 of the shared day axis: the cycle start, or the opening top. */
  day0: number;
  /** Left edge, and right edge in calendar mode. */
  x0: number;
  x1: number;
  /** 0% and 100% of the cycle, for the percent axis. */
  p0: number;
  p1: number;
  /** The halving the "days from the halving" axis lines panels up on. */
  anchor: number;
  /** Projected next peak (live panel only): a dot is drawn there and the price scale fits it. */
  projection?: { t: number; price: number };
}

/** The bear → bull rows run exactly from one peak to the next, with no sliver of the neighbouring cycle. */
const PEAK_LEAD = 0;

function halvingSpecs(s: Settings): PanelSpec[] {
  return DATA.cycles
    .filter((c) => s.c0 || c.id !== 0)
    .map((c0) => {
      const c = c0;
      const top = c.viewStart > c.start ? `Top −${c.end - c.topDate}d` : `Top +${c.daysToTop}d`;
      const soFar = c.lowConfirmed ? '' : ' so far';
      const stats = c.live ? `${top} · Bear ${fmtPct(c.drawdownPct)} so far` : `${top} · Bear ${fmtPct(c.drawdownPct)} · Low −${c.daysLowToNext}d${soFar}`;
      return {
        key: String(c.id),
        title: c.viewStart > c.start ? `${fmtMonthYear(c.viewStart)} → ${c.endEvent}` : c.label,
        sub: `${yearOf(c.viewStart)}–${yearOf(c.end)}`,
        live: c.live,
        stats,
        cycles: [c],
        extraPhases: [],
        // Cycle 0 is cut at its first shown day, so nothing from the genesis era
        // appears when another axis leaves room to its left.
        clip: c.viewStart > c.start ? ([c.viewStart, Infinity] as [number, number]) : null,
        from: c.viewStart,
        to: c.end,
        day0: c.viewStart,
        x0: c.viewStart,
        x1: c.end,
        p0: c.viewStart,
        p1: c.end,
        anchor: c.end,
      };
    });
}

function peakSpecs(s: Settings): PanelSpec[] {
  const cs = DATA.cycles;
  const out: PanelSpec[] = [];
  for (let i = 1; i < cs.length; i++) {
    const prev = cs[i - 1];
    const cur = cs[i];
    const from = prev.topDate - PEAK_LEAD;
    const to = cur.topDate + PEAK_LEAD;
    out.push({
      key: 'p' + i,
      title: `Peak ${yearOf(prev.topDate)} → Peak ${yearOf(cur.topDate)}`,
      sub: `${fmtInt(cur.topDate - prev.topDate)} days`,
      live: false,
      stats: `Bear ${fmtPct(prev.drawdownPct)} in ${prev.daysTopToLow}d · Low −${prev.daysLowToNext}d · Top +${cur.daysToTop}d`,
      cycles: [prev, cur],
      extraPhases: [],
      clip: [from, to],
      from,
      to,
      day0: prev.topDate,
      x0: from,
      x1: to,
      p0: prev.topDate,
      p1: cur.topDate,
      anchor: prev.end,
    });
  }
  // The live cycle: from its top to a projected next top. No cycle exists in
  // the data after the next halving, so the closing Bull is the app's own
  // projection: the halving estimate plus the best-fit sell offset.
  const last = cs[cs.length - 1];
  if (last.live) {
    const sellDays = DATA.fit.sell;
    const nextTop = last.end + sellDays;
    const from = last.topDate - PEAK_LEAD;
    const soFar = ' so far';
    out.push({
      key: 'p' + cs.length,
      title: `Peak ${yearOf(last.topDate)} → next peak`,
      sub: `est. ${fmtMonthYear(nextTop)}`,
      live: true,
      stats: `Bear ${fmtPct(last.drawdownPct)}${soFar} · next peak est. ${last.endEvent} +${sellDays}d`,
      cycles: [last],
      extraPhases: [{ cycle: last.id + 1, name: 'Bull', start: last.end, end: nextTop, days: sellDays, startPrice: null, endPrice: null, pct: null, status: 'projected' }],
      clip: [from, nextTop],
      from,
      to: nextTop,
      day0: last.topDate,
      x0: from,
      x1: nextTop + PEAK_LEAD,
      p0: last.topDate,
      p1: nextTop,
      anchor: last.end,
      projection: s.proj ? { t: nextTop, price: PROJECTED_PEAK } : undefined,
    });
  }
  return out;
}

/** Halving → the next cycle's peak: each row is a whole halving cycle followed
 *  by the Bull run it leads into, so rows open and close with a Bull. The
 *  closing Bull is the same data as the next row's opening Bull. */
function nextBullSpecs(s: Settings): PanelSpec[] {
  const cs = DATA.cycles;
  const sellDays = DATA.fit.sell;
  return halvingSpecs(s).map((base) => {
    const cur = base.cycles[0];
    const next = cs.find((c) => c.id === cur.id + 1);
    if (next) {
      // Ends at the next top: nothing of the Bear after it is drawn.
      const to = next.topDate;
      return {
        ...base,
        key: 'n' + cur.id,
        title: `${base.title} → Peak ${yearOf(next.topDate)}`,
        sub: `${yearOf(cur.viewStart)}–${yearOf(next.topDate)}`,
        live: false,
        stats: `${base.stats} · next top +${next.daysToTop}d`,
        cycles: [cur, next],
        clip: [cur.viewStart, to] as [number, number],
        to,
        x1: to,
        p1: next.topDate,
      };
    }
    // Live cycle: nothing exists after the next halving, so the closing Bull is
    // the app's projection (halving estimate + the best-fit sell offset).
    const nextTop = cur.end + sellDays;
    return {
      ...base,
      key: 'n' + cur.id,
      title: `${base.title} → next peak`,
      sub: `est. ${fmtMonthYear(nextTop)}`,
      stats: `${base.stats} · next peak est. ${cur.endEvent} +${sellDays}d`,
      extraPhases: [{ cycle: cur.id + 1, name: 'Bull' as const, start: cur.end, end: nextTop, days: sellDays, startPrice: null, endPrice: null, pct: null, status: 'projected' as const }],
      clip: [cur.viewStart, nextTop] as [number, number],
      to: nextTop,
      x1: nextTop,
      p1: nextTop,
      projection: s.proj ? { t: nextTop, price: PROJECTED_PEAK } : undefined,
    };
  });
}

/** Day of the projected next peak: the next halving estimate plus the best-fit sell offset. */
export function projectedPeakDay(): number | null {
  const live = DATA.cycles.find((c) => c.live);
  if (!live) return null;
  const sellDays = DATA.fit.sell;
  return live.end + sellDays;
}

/** Short years a row runs, as on its year bar: "2011–13" (or "2029" when both are the same year). */
export function rowYears(p: PanelSpec): string {
  const a = yearOf(p.p0);
  const b = yearOf(p.p1);
  return a === b ? String(a) : `${a}–${String(b).slice(2)}`;
}

/** Every row of the Cycles page, numbered from the top (1 = top, which is what
 *  `s.min` stores), and whether it is minimized to its year line. Rows can only
 *  be minimized while the year lines are shown (they are the control). */
export function rowSpecs(s: Settings): { spec: PanelSpec; n: number; min: boolean }[] {
  const can = s.rowyears;
  return panelSpecs(s).map((spec, i) => ({ spec, n: i + 1, min: can && s.min.includes(String(i + 1)) }));
}

/** The rows that are drawn as charts (not minimized). If every row is minimized
 *  (an export in clean mode, say), all of them. */
export function visibleSpecs(s: Settings): { spec: PanelSpec; n: number }[] {
  const all = rowSpecs(s);
  const open = all.filter((r) => !r.min);
  return open.length ? open : all;
}

export function panelSpecs(s: Settings): PanelSpec[] {
  return s.by === 'peak' ? peakSpecs(s) : s.by === 'nextbull' ? nextBullSpecs(s) : halvingSpecs(s);
}

/** How the panels share (or do not share) their x-axis. */
export interface XLayout {
  /** True when one axis strip under the last panel serves every panel. */
  shared: boolean;
  caption: string;
  domain(p: PanelSpec): [number, number];
  ticks(p: PanelSpec, count: number): XTick[];
  /** Position of a day on the shared axis, and back, for the synced crosshair. */
  toRel(p: PanelSpec, t: number): number;
  fromRel(p: PanelSpec, rel: number): number;
}

export function xLayout(s: Settings): XLayout {
  // Measured against every panel, so hiding cycle 0 does not rescale the rest.
  const all = panelSpecs({ ...s, c0: true });
  const peak = s.by === 'peak';
  if (s.x === 'dates') {
    return {
      shared: false, caption: '',
      domain: (p) => [p.x0, p.x1],
      // Years only (the month ruler is drawn by the chart itself); labels are
      // narrow, so twice the usual count fits.
      ticks: (p, n) => yearTicks(p.x0, p.x1, n * 2),
      toRel: (_p, t) => t, fromRel: (_p, r) => r,
    };
  }
  if (s.x === 'pct') {
    // Every panel is stretched to full width: 0% at its start (or opening
    // peak), 100% at the halving (or closing peak).
    const m = (p: PanelSpec) => (s.by === 'nextbull' ? (p.p1 - p.p0) * 0.0125 : 0);
    return {
      shared: true, caption: peak ? '% of the way from peak to peak' : s.by === 'nextbull' ? '% of the way to the next peak' : '% of the cycle',
      domain: (p) => [p.p0 - (peak ? m(p) : 0), p.p1 + m(p)],
      ticks: (p) => [0, 1, 2, 3, 4].map((k) => ({ t: p.p0 + ((p.p1 - p.p0) * k) / 4, label: `${k * 25}%` })),
      toRel: (p, t) => (t - p.p0) / (p.p1 - p.p0),
      fromRel: (p, r) => Math.round(p.p0 + r * (p.p1 - p.p0)),
    };
  }
  if (s.x === 'halving') {
    // Panels line up on a halving: the one that ends the panel, or in the
    // peak-to-peak view the one inside it.
    const L = Math.max(...all.map((p) => p.anchor - p.x0));
    const R = Math.max(...all.map((p) => p.x1 - p.anchor));
    return {
      shared: true, caption: 'days from the halving',
      domain: (p) => [p.anchor - L, p.anchor + R],
      ticks: (p) => {
        const out: XTick[] = [];
        for (let k = -Math.floor(L / 250); k <= Math.floor(R / 250); k++) out.push({ t: p.anchor + k * 250, label: k === 0 ? 'Halving' : (k < 0 ? '−' : '+') + fmtInt(Math.abs(k) * 250) });
        return out;
      },
      toRel: (p, t) => t - p.anchor,
      fromRel: (p, r) => p.anchor + r,
    };
  }
  const span = Math.max(...all.map((p) => p.x1 - p.x0));
  return {
    shared: true, caption: peak ? 'days since the previous peak' : 'days since cycle start',
    domain: (p) => [p.x0, p.x0 + span],
    ticks: (p) => dayTicks(p.day0, span).map((tk, i) => (i === 0 ? { ...tk, label: 'Day 0' } : tk)),
    toRel: (p, t) => t - p.day0,
    fromRel: (p, r) => p.day0 + r,
  };
}
