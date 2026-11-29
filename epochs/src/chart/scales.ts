import { scaleUtc } from 'd3-scale';
import { DAY_MS, dayDate, type Cycle } from '../data/load';
import { MONTHS, fmtInt } from './format';
import type { XTick } from './render';

/** Longest cycle in days, including the H5 estimate range, so every panel can
 *  share one "days since cycle start" axis. */
export function sharedSpan(cycles: Cycle[]): number {
  return Math.max(...cycles.map((c) => (c.endRange?.[1] ?? c.end) - c.start));
}

/** Ticks every 250 days from the cycle start: 0, 250, 500 (the meme), 750 … */
export function dayTicks(start: number, span: number, step = 250): XTick[] {
  const out: XTick[] = [];
  for (let d = 0; d <= span; d += step) out.push({ t: start + d, label: fmtInt(d) });
  return out;
}

/** Calendar ticks: years when zoomed out, months and days when zoomed in. */
export function dateTicks(x0: number, x1: number, count: number): XTick[] {
  const sc = scaleUtc().domain([dayDate(x0), dayDate(x1)]);
  return sc.ticks(Math.max(2, count)).map((d) => {
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    const label = m === 0 && day === 1 ? String(d.getUTCFullYear()) : day === 1 ? MONTHS[m] : `${MONTHS[m]} ${day}`;
    return { t: d.getTime() / DAY_MS, label };
  });
}

/** Year labels only: one tick per Jan 1, thinned to every 2nd, 5th or 10th year
 *  (on round years) when there are more than `count` of them, so every panel
 *  reads the same way whatever its length. */
export function yearTicks(x0: number, x1: number, count: number): XTick[] {
  const years: number[] = [];
  for (let y = dayDate(x0).getUTCFullYear(); y <= dayDate(x1).getUTCFullYear() + 1; y++) {
    const t = Date.UTC(y, 0, 1) / DAY_MS;
    if (t >= x0 && t <= x1) years.push(y);
  }
  const step = [1, 2, 5, 10].find((k) => years.length / k <= Math.max(2, count)) ?? 10;
  return years.filter((y) => y % step === 0).map((y) => ({ t: Date.UTC(y, 0, 1) / DAY_MS, label: String(y) }));
}

/** The first day of every month in view, for the little ruler under a chart.
 *  `year` marks the January ones. */
export function monthMarks(x0: number, x1: number): { t: number; year: boolean }[] {
  const out: { t: number; year: boolean }[] = [];
  const d0 = dayDate(x0);
  for (let y = d0.getUTCFullYear(), m = d0.getUTCMonth(); ; m++) {
    if (m > 11) { m = 0; y++; }
    const t = Date.UTC(y, m, 1) / DAY_MS;
    if (t > x1) break;
    if (t >= x0) out.push({ t, year: m === 0 });
  }
  return out;
}

/** Type scale by chart width: 11px on phones up to 16px on a 2560px monitor. */
export function fontSizeFor(width: number): number {
  if (width < 560) return 11;
  if (width < 1000) return 12;
  if (width < 1700) return 13;
  if (width < 2200) return 14;
  return 16;
}
