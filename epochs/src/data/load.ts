// Data layer. Everything is imported from ../../data at build time, so the app
// always has a full history to draw even offline. On load, src/data/live.ts
// fetches the days after the last built-in row from Coinbase and calls
// applyLive(), which rebuilds DATA with them. Rerun data/compute_cycles.py (or
// `npm run prices`) and rebuild to refresh the built-in data.
import dailyCsv from '../../../data/btc_daily.csv?raw';
import halvingsCsv from '../../../data/btc_halvings.csv?raw';
import cyclesCsv from '../../../data/derived/cycles.csv?raw';
import phasesCsv from '../../../data/derived/phases.csv?raw';
import offsetsCsv from '../../../data/derived/offsets.csv?raw';
import summaryJson from '../../../data/derived/summary.json';
import realizedCsv from '../../../data/realized_price.csv?raw';

/** 'Buy' is not in the data: it is the app's merged Floor + Recovery + Runway box. */
export type PhaseName = 'Bull' | 'Bear' | 'Floor' | 'Recovery' | 'Runway' | 'Buy';
export const PHASE_LABEL: Record<PhaseName, string> = { Bull: 'Bull', Bear: 'Bear', Floor: 'Floor', Recovery: 'Recovery', Runway: 'Runway', Buy: 'Buy Bitcoin' };
export type PhaseStatus = 'confirmed' | 'provisional' | 'in_progress' | 'projected';
export const PHASES: PhaseName[] = ['Bull', 'Bear', 'Floor', 'Recovery', 'Runway'];

/** One UTC day. `t` is the day number (days since 1970-01-01). */
export interface Day {
  t: number;
  close: number;
  high: number | null;
  low: number | null;
  source: string;
  flag: string;
}
export interface Phase {
  cycle: number;
  name: PhaseName;
  start: number;
  end: number;
  days: number;
  startPrice: number | null;
  endPrice: number | null;
  pct: number | null;
  status: PhaseStatus;
}
export interface Offsets {
  sellMeme: number;
  sellFit: number;
  sellWin: [number, number];
  buyMeme: number;
  buyFit: number;
  buyWin: [number, number];
}
/** Rough upper bound for the next Bull peak, in USD. A planning assumption, not data. */
export const PROJECTED_PEAK = 250_000;

export interface Halving {
  n: number; // 1-based
  height: number;
  t: number;
  estimated: boolean;
  /** Estimate range, parsed from the free-text source column when present. */
  range: [number, number] | null;
}
export interface Cycle {
  id: number;
  label: string;
  startEvent: string;
  endEvent: string;
  start: number;
  /** First day the Cycles panel shows. Equals `start`, except for cycle 0,
   *  which opens at the first trade-based price (after the quoted,
   *  interpolated and sparse rows end) instead of at genesis. */
  viewStart: number;
  end: number;
  endEstimated: boolean;
  endRange: [number, number] | null;
  live: boolean;
  startPrice: number | null;
  topDate: number;
  topPrice: number;
  topClose: number;
  daysToTop: number;
  lowDate: number;
  lowPrice: number;
  lowClose: number;
  lowConfirmed: boolean;
  daysTopToLow: number;
  daysLowToNext: number;
  drawdownPct: number;
  length: number;
  phases: Phase[];
  offsets: Offsets | null;
  /** First day after the top whose close is above the top price (the breakout into the next Bull), or null if it has not happened yet. */
  breakout: number | null;
}

export const DAY_MS = 86_400_000;
export const dayNum = (iso: string): number => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
};
export const dayDate = (t: number): Date => new Date(t * DAY_MS);

/** Minimal RFC-4180 CSV parser (handles quoted fields). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() ?? [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

const num = (s: string): number | null => (s === '' || s == null ? null : Number(s));
const req = (s: string): number => Number(s);

/** The price history built into the app (data/btc_daily.csv). */
export const BUILT_DAYS: Day[] = parseCsv(dailyCsv).map((r) => ({
  t: dayNum(r.date),
  close: req(r.close),
  high: num(r.high),
  low: num(r.low),
  source: r.source,
  flag: r.flag,
}));

function build(days: Day[]) {
  const firstDay = days[0].t;
  const lastDay = days[days.length - 1].t;
  let lastLowConf = firstDay - 1;
  for (const d of days) if (LOW_CONFIDENCE.has(d.flag)) lastLowConf = d.t;
  const firstSolidDay = lastLowConf + 1;

  const halvings: Halving[] = parseCsv(halvingsCsv).map((r, i) => {
    const m = /range (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/.exec(r.source);
    return {
      n: i + 1,
      height: req(r.height),
      t: dayNum(r.timestamp_utc),
      estimated: r.estimated === 'yes',
      range: m ? [dayNum(m[1]), dayNum(m[2])] : null,
    };
  });

  const phases: Phase[] = parseCsv(phasesCsv).map((r) => ({
    cycle: req(r.cycle),
    name: r.phase as PhaseName,
    start: dayNum(r.start_date),
    end: dayNum(r.end_date),
    days: req(r.days),
    startPrice: num(r.start_price),
    endPrice: num(r.end_price),
    pct: num(r.pct_change),
    status: r.status as PhaseStatus,
  }));

  const offsets = new Map<number, Offsets>();
  for (const r of parseCsv(offsetsCsv)) {
    offsets.set(req(r.cycle), {
      sellMeme: dayNum(r.sell_meme_date),
      sellFit: dayNum(r.sell_fit_date),
      sellWin: [dayNum(r.sell_window_start), dayNum(r.sell_window_end)],
      buyMeme: dayNum(r.buy_meme_date),
      buyFit: dayNum(r.buy_fit_date),
      buyWin: [dayNum(r.buy_window_start), dayNum(r.buy_window_end)],
    });
  }

  const cycles: Cycle[] = parseCsv(cyclesCsv).map((r) => {
    const id = req(r.cycle);
    const end = dayNum(r.end_date);
    const endEstimated = r.end_estimated === 'yes';
    const h = halvings.find((x) => x.t === end);
    return {
      id,
      label: r.label,
      startEvent: r.start_event,
      endEvent: r.end_event,
      start: dayNum(r.start_date),
      viewStart: num(r.start_price) == null ? Math.max(dayNum(r.start_date), firstSolidDay) : dayNum(r.start_date),
      end,
      endEstimated,
      endRange: endEstimated && h?.range ? h.range : null,
      live: r.status !== 'complete',
      startPrice: num(r.start_price),
      topDate: dayNum(r.top_date),
      topPrice: req(r.top_price),
      topClose: req(r.top_close),
      daysToTop: req(r.days_start_to_top),
      lowDate: dayNum(r.low_date),
      lowPrice: req(r.low_price),
      lowClose: req(r.low_close),
      lowConfirmed: r.low_confirmed === 'yes',
      daysTopToLow: req(r.days_top_to_low),
      daysLowToNext: req(r.days_low_to_next_halving),
      drawdownPct: req(r.drawdown_pct),
      length: req(r.cycle_length_days),
      phases: phases.filter((p) => p.cycle === id),
      offsets: offsets.get(id) ?? null,
      breakout: null as number | null,
    };
  });
  // Live days can set a new low for the running cycle after the CSVs were made.
  // Move the low there and redraw the projected Floor / Recovery / Runway from it
  // with the same median lengths compute_cycles.py uses.
  const tpl = (summaryJson as any).projection_templates_days ?? {};
  for (const c of cycles) {
    if (!c.live) continue;
    let lo = c.lowDate;
    let min = c.lowPrice;
    for (let t = c.topDate + 1; t <= lastDay; t++) {
      const d = days[t - firstDay];
      const v = d.low ?? d.close;
      if (v < min) { min = v; lo = t; }
    }
    if (lo === c.lowDate) continue;
    const d = days[lo - firstDay];
    c.lowDate = lo;
    c.lowPrice = d.low ?? d.close;
    c.lowClose = d.close;
    c.daysTopToLow = lo - c.topDate;
    c.daysLowToNext = c.end - lo;
    c.drawdownPct = Math.round((c.lowPrice / c.topPrice - 1) * 1000) / 10;
    const fl = lo + (tpl.Floor_median ?? 108);
    const rc = Math.min(fl + (tpl.Recovery_median ?? 85), c.end);
    c.phases = c.phases.map((p): Phase => {
      if (p.name === 'Bear') return { ...p, end: lo, days: lo - p.start, endPrice: c.lowPrice, pct: p.startPrice ? Math.round((c.lowPrice / p.startPrice - 1) * 1000) / 10 : p.pct };
      if (p.name === 'Floor') return { ...p, start: lo, end: fl, days: fl - lo, startPrice: c.lowPrice };
      if (p.name === 'Recovery') return { ...p, start: fl, end: rc, days: rc - fl };
      if (p.name === 'Runway') return { ...p, start: rc, days: p.end - rc };
      return p;
    });
  }

  // Breakout: first close back above each cycle's top (its intraday high).
  for (const c of cycles) {
    for (let t = c.topDate + 1; t <= lastDay; t++) {
      if (days[t - firstDay].close > c.topPrice) { c.breakout = t; break; }
    }
  }

  // 200-day simple moving average of daily closes, computed exactly like sma() in
  // data/compute_cycles.py (the window includes the day itself; the first 199
  // days have no value). The Floor rule in phases.csv uses the same average.
  const MA_DAYS = (summaryJson as any).config?.floor_ma_days ?? 200;
  const ma200: (number | null)[] = new Array(days.length).fill(null);
  let run = 0;
  for (let i = 0; i < days.length; i++) {
    run += days[i].close;
    if (i >= MA_DAYS) run -= days[i - MA_DAYS].close;
    if (i >= MA_DAYS - 1) ma200[i] = run / MA_DAYS;
  }

  // 50-day simple moving average, the same way, and every cross of it with the
  // 200-day: a death cross where the 50-day falls below the 200-day, a golden
  // cross where it rises back above. Each cross is dated on the first day of the
  // new order.
  const ma50: (number | null)[] = new Array(days.length).fill(null);
  let run50 = 0;
  for (let i = 0; i < days.length; i++) {
    run50 += days[i].close;
    if (i >= 50) run50 -= days[i - 50].close;
    if (i >= 49) ma50[i] = run50 / 50;
  }
  const crosses: Cross[] = [];
  let above: boolean | null = null;
  for (let i = 0; i < days.length; i++) {
    const f = ma50[i];
    const sl = ma200[i];
    if (f == null || sl == null) continue;
    const now = f > sl;
    if (above !== null && now !== above) crosses.push({ t: days[i].t, kind: now ? 'golden' : 'death', at: sl, close: days[i].close });
    above = now;
  }

  // Realized price (on-chain average cost basis, from data/realized_price.csv),
  // one slot per price day; null where Coin Metrics has no value.
  const rp: (number | null)[] = new Array(days.length).fill(null);
  for (const r of parseCsv(realizedCsv)) {
    const i = dayNum(r.date) - firstDay;
    const v = Number(r.realized_price);
    if (i >= 0 && i < days.length && v > 0) rp[i] = v;
  }

  const s = summaryJson as any;
  return {
    days,
    ma200,
    ma50,
    crosses,
    rp,
    maDays: MA_DAYS as number,
    firstDay,
    lastDay,
    firstSolidDay,
    lastClose: days[days.length - 1].close,
    halvings,
    cycles,
    genesis: cycles[0].start,
    /** Latest day the app ever needs to show (H5 estimate, or its range end). */
    horizon: Math.max(...cycles.map((c) => c.endRange?.[1] ?? c.end)),
    fit: {
      meme: s.offsets.meme_offset_days as number,
      sell: s.offsets.sell_best_fit_days as number,
      sellRange: s.offsets.sell_range_days as [number, number],
      buy: s.offsets.buy_best_fit_days as number,
      buyRange: s.offsets.buy_range_days as [number, number],
    },
    summary: s,
  };
}

/** A cross of the 50-day and 200-day averages. `at` is the 200-day value on that day. */
export interface Cross { t: number; kind: 'death' | 'golden'; at: number; close: number }

/** The 50-day moving average on a given day, or null. */
export const ma50At = (t: number): number | null => (t >= DATA.firstDay && t <= DATA.lastDay ? DATA.ma50[t - DATA.firstDay] : null);

export const LOW_CONFIDENCE = new Set(['quoted', 'interpolated', 'sparse']);

export let DATA = build(BUILT_DAYS);

/** Merge newer daily rows (from live.ts) over the built-in history and rebuild
 *  DATA. Rows replace built-in days from their first date on and must follow on
 *  without gaps; anything after a gap is ignored. Returns true if DATA changed. */
export function applyLive(rows: Day[]): boolean {
  const add = [...rows].sort((a, b) => a.t - b.t);
  if (!add.length) return false;
  const merged = BUILT_DAYS.filter((d) => d.t < add[0].t);
  if (add[0].t !== merged[merged.length - 1].t + 1) return false;
  for (const d of add) {
    if (d.t !== merged[merged.length - 1].t + 1) break;
    merged.push(d);
  }
  const cur = DATA.days;
  const same = merged.length === cur.length && merged.every((d, i) => d.t === cur[i].t && d.close === cur[i].close && d.high === cur[i].high && d.low === cur[i].low && d.flag === cur[i].flag);
  if (same) return false;
  DATA = build(merged);
  simCache.clear();
  return true;
}

/** True when the latest price is at or above the day before's close (today is up). */
export const todayUp = (): boolean => DATA.days.length < 2 || DATA.lastClose >= DATA.days[DATA.days.length - 2].close;

/** The 200-day moving average on a given day, or null (before the price history
 *  has 200 days, or outside it). */
export const maAt = (t: number): number | null => (t >= DATA.firstDay && t <= DATA.lastDay ? DATA.ma200[t - DATA.firstDay] : null);

/** Realized price (the average price every coin last moved at) on a given day, or null. */
export const rpAt = (t: number): number | null => (t >= DATA.firstDay && t <= DATA.lastDay ? DATA.rp[t - DATA.firstDay] : null);

/** Row for a given day number, or null outside the price history. */
export const dayAt = (t: number): Day | null =>
  t >= DATA.firstDay && t <= DATA.lastDay ? DATA.days[t - DATA.firstDay] : null;

/** Phases to draw for a cycle.
 *  - 'rules': exactly as data/derived/phases.csv has them.
 *  - 'bear':  for the live cycle only, a display override that treats the Bear
 *    as still running to the last data day, with Floor, Recovery and Runway
 *    not yet reached and split evenly across the time left to the next
 *    halving. Complete cycles are never changed, and the CSV is not touched. */
/** How the live cycle's phases are drawn: 'bottom' takes its low so far as the
 *  cycle bottom (Bear ends at the low, the Buy zone is under way); 'bear' keeps
 *  the Bear running to today; 'rules' is phases.csv as computed. */
export type LiveMode = 'bottom' | 'bear' | 'rules';
export const liveMode = (s: { bottom: boolean }): LiveMode => (s.bottom ? 'bottom' : 'bear');

export function phasesFor(c: Cycle, live: LiveMode, buyZone = false): Phase[] {
  const five = fivePhases(c, live);
  return buyZone ? mergeBuyZone(five) : five;
}

/** Meme view: Floor, Recovery and Runway drawn as one box, from the low to the
 *  next halving. Its dates are the Floor start and the Runway end, unchanged. */
function mergeBuyZone(list: Phase[]): Phase[] {
  const tail = list.filter((p) => p.name === 'Floor' || p.name === 'Recovery' || p.name === 'Runway');
  if (tail.length < 2) return list;
  const first = tail[0];
  const last = tail[tail.length - 1];
  const status: PhaseStatus = tail.every((p) => p.status === 'confirmed') ? 'confirmed' : tail.every((p) => p.status === 'projected') ? 'projected' : 'in_progress';
  const pct = first.startPrice != null && last.endPrice != null ? Math.round((last.endPrice / first.startPrice - 1) * 1000) / 10 : null;
  const buy: Phase = { cycle: first.cycle, name: 'Buy', start: first.start, end: last.end, days: last.end - first.start, startPrice: first.startPrice, endPrice: last.endPrice, pct, status };
  return [...list.filter((p) => !tail.includes(p)), buy];
}

function fivePhases(c: Cycle, live: LiveMode): Phase[] {
  if (!c.live || live === 'rules') return c.phases;
  if (live === 'bottom') {
    // The low so far is taken as the bottom: the Bear ends there (no longer
    // provisional), and the Floor that starts at it is under way. Recovery and
    // Runway keep their projected dates from phases.csv.
    const now = DATA.lastDay;
    return c.phases.map((p) =>
      p.name === 'Bear' ? { ...p, status: 'confirmed' as PhaseStatus }
      : p.name === 'Floor' && p.start <= now ? { ...p, status: (p.end > now ? 'in_progress' : 'confirmed') as PhaseStatus, startPrice: c.lowPrice }
      : p,
    );
  }
  const [bull, bear] = c.phases;
  const now = DATA.lastDay;
  if (!bull || !bear || now <= bear.start || now >= c.end) return c.phases;
  const step = (c.end - now) / 3;
  const cuts = [now, Math.round(now + step), Math.round(now + 2 * step), c.end];
  const future = (['Floor', 'Recovery', 'Runway'] as PhaseName[]).map((name, i): Phase => ({
    cycle: c.id, name, start: cuts[i], end: cuts[i + 1], days: cuts[i + 1] - cuts[i], startPrice: null, endPrice: null, pct: null, status: 'projected',
  }));
  return [bull, { ...bear, end: now, days: now - bear.start, endPrice: null, pct: null, status: 'in_progress' }, ...future];
}

export function cycleAt(t: number): Cycle | null {
  return DATA.cycles.find((c) => t >= c.start && t < c.end) ?? (t === DATA.cycles[DATA.cycles.length - 1].end ? DATA.cycles[DATA.cycles.length - 1] : null);
}

export interface BestBuy { t: number; price: number; rank: number; dropPct: number }

/**
 * The best dip-buys inside a window (the Buy zone: low -> next halving).
 * Hindsight rule, chosen to be simple and repeatable:
 *  1. A candidate is a day whose intraday low is the lowest within 20 days either
 *     side (a real trough, not a wiggle on the way); the last 20 days of data are
 *     too recent to confirm.
 *  2. It must be a crash: at least 8% under the highest close of the 45 days before it.
 *  3. Rank candidates by price, lowest first, and take them greedily with at least
 *     30 days between any two picks. Up to `n` (default five).
 * rank 1 is the lowest price; dropPct is how far under that 45-day high it sat.
 */
export function bestBuys(from: number, to: number, n = 5): BestBuy[] {
  const W = 20, LOOK = 45, MIN_DROP = 0.08, GAP = 30;
  const a = Math.max(from, DATA.firstDay);
  // A trough needs W days of price after it to be confirmed, so the newest days never qualify.
  const b = Math.min(to, DATA.lastDay - W);
  const at = (t: number) => DATA.days[t - DATA.firstDay];
  const lowOf = (t: number) => at(t).low ?? at(t).close;
  const cands: BestBuy[] = [];
  for (let t = a; t <= b; t++) {
    const v = lowOf(t);
    let isMin = true;
    for (let k = Math.max(DATA.firstDay, t - W); k <= Math.min(DATA.lastDay, t + W); k++) if (lowOf(k) < v) { isMin = false; break; }
    if (!isMin) continue;
    let hi = 0;
    for (let k = Math.max(DATA.firstDay, t - LOOK); k < t; k++) hi = Math.max(hi, at(k).close);
    if (!(hi > 0) || v > hi * (1 - MIN_DROP)) continue;
    cands.push({ t, price: v, rank: 0, dropPct: (v / hi - 1) * 100 });
  }
  cands.sort((p, q) => p.price - q.price);
  const picks: BestBuy[] = [];
  for (const c of cands) {
    if (picks.length >= n) break;
    if (picks.some((p) => Math.abs(p.t - c.t) < GAP)) continue;
    picks.push(c);
  }
  picks.forEach((p, i) => (p.rank = i + 1));
  return picks.sort((p, q) => p.t - q.t);
}

export interface BearTier { start: number; end: number; floor: number; floorDate: number; pct: number }
export type TierRule = 'three' | 'balanced';

interface Pv { t: number; v: number }
/** Zig-zag on closes: the turning points of every swing of at least `th` (0.2 = 20%). */
function zigzag(a: number, b: number, th: number, exactFall = false): { t: number; v: number; type: 'H' | 'L' }[] {
  const at = (t: number) => DATA.days[t - DATA.firstDay];
  const piv: { t: number; v: number; type: 'H' | 'L' }[] = [{ t: a, v: at(a).close, type: 'H' }];
  let dir = -1;
  let ext: Pv = { t: a, v: at(a).close };
  for (let t = a + 1; t <= b; t++) {
    const c = at(t).close;
    if (dir < 0) {
      if (c < ext.v) ext = { t, v: c };
      else if (c >= ext.v * (1 + th)) { piv.push({ ...ext, type: 'L' }); dir = 1; ext = { t, v: c }; }
    } else if (c > ext.v) ext = { t, v: c };
    else if (c <= (exactFall ? ext.v * (1 - th) : ext.v / (1 + th))) { piv.push({ ...ext, type: 'H' }); dir = -1; ext = { t, v: c }; }
  }
  piv.push({ ...ext, type: dir < 0 ? 'L' : 'H' });
  return piv;
}

/**
 * Split a Bear into three tiers, one per crash wave. A tier's floor is its lowest daily
 * low; pct is that floor against the peak. The last tier runs on to `end` (past the low,
 * if the Bear is still being drawn).
 *  'three':    the two biggest relief rallies (20% zig-zag) that began from a new low are the
 *              dividers; each tier ends at the trough before its rally.
 *  'balanced': on 12% swings, the two dividers are the two biggest crashes (by size of the
 *              fall) that ended at a new low, as long as each tier floor is at least 8% below
 *              the one before, the first tier runs at least 20 days and the last at least 10. If no pair passes, the fall is cut
 *              in equal thirds of log price.
 * Either rule falls back to log thirds when it finds fewer than two dividers. Null if a
 * tier would be under 20 days.
 */
export function bearTiers(start: number, end: number, rule: TierRule = 'three'): BearTier[] | null {
  const MIN_LEN = 20;
  const a = Math.max(start, DATA.firstDay);
  const e = Math.min(end, DATA.lastDay);
  if (e - a < MIN_LEN * 3) return null;
  const at = (t: number) => DATA.days[t - DATA.firstDay];
  const lowOf = (t: number) => at(t).low ?? at(t).close;
  const top = at(a).high ?? at(a).close;
  let L = a;
  for (let t = a; t <= e; t++) if (lowOf(t) < lowOf(L)) L = t;
  if (L - a < MIN_LEN * 2) return null;
  const minOver = (s0: number, s1: number) => {
    let m = s0;
    for (let t = s0; t <= s1; t++) if (lowOf(t) < lowOf(m)) m = t;
    return m;
  };
  const build = (cuts: number[]): BearTier[] =>
    ([[a, cuts[0]], [cuts[0], cuts[1]], [cuts[1], e]] as [number, number][]).map(([s0, s1]) => {
      const m = minOver(s0, s1);
      return { start: s0, end: s1, floor: lowOf(m), floorDate: m, pct: (lowOf(m) / top - 1) * 100 };
    });
  // troughs (L turning points that are new lows) with the relief rally that follows each
  const piv = zigzag(a, L, rule === 'balanced' ? 0.12 : 0.2);
  let prefixMin = Infinity;
  const cand: { t: number; gain: number; drop: number }[] = [];
  for (let i = 1; i + 1 < piv.length; i++) {
    if (piv[i].type !== 'L') continue;
    const isNew = piv[i].v < prefixMin;
    for (let t = piv[i - 1].t; t <= piv[i].t; t++) prefixMin = Math.min(prefixMin, at(t).close);
    if (isNew && piv[i + 1].type === 'H') cand.push({ t: piv[i].t, gain: piv[i + 1].v / piv[i].v - 1, drop: 1 - piv[i].v / piv[i - 1].v });
  }
  const okTrough = (c: { t: number }) => c.t - a >= MIN_LEN && L - c.t >= MIN_LEN;
  let cuts: number[] | null = null;
  if (rule === 'three') {
    const usable = cand.filter(okTrough).sort((p, q) => q.gain - p.gain);
    const pick: number[] = [];
    for (const r of usable) {
      if (pick.length >= 2) break;
      if (pick.every((c) => Math.abs(c - r.t) >= MIN_LEN)) pick.push(r.t);
    }
    if (pick.length === 2) cuts = pick.sort((p, q) => p - q);
  } else {
    const list = cand.filter((c) => c.t - a >= MIN_LEN && L - c.t >= 10).sort((p, q) => p.t - q.t);
    let best = -Infinity;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const c = [list[i].t, list[j].t];
      if (c[1] - c[0] < MIN_LEN) continue;
      const tr = build(c);
      if (tr[1].floor > tr[0].floor * 0.92 || tr[2].floor > tr[1].floor * 0.92) continue;
      const score = list[i].drop + list[j].drop;
      if (score > best) { best = score; cuts = c; }
    }
  }
  if (!cuts) {
    cuts = [];
    const lowP = lowOf(L);
    for (const f of [1 / 3, 2 / 3]) {
      const level = top * Math.pow(lowP / top, f);
      let t = a;
      while (t < L && lowOf(t) > level) t++;
      cuts.push(t);
    }
    cuts[0] = Math.max(cuts[0], a + MIN_LEN);
    cuts[1] = Math.min(Math.max(cuts[1], cuts[0] + MIN_LEN), e - MIN_LEN);
    if (cuts[1] - cuts[0] < MIN_LEN || cuts[0] - a < MIN_LEN || e - cuts[1] < MIN_LEN) return null;
  }
  return build(cuts);
}

export interface Crash { start: number; end: number; startPrice: number; endPrice: number; dropPct: number }
/**
 * Every sharp drop inside a Bear, for the crash lines. A crash is a fall of at least X%
 * from a swing high to the next swing low (confirmed by a bounce of X%). X starts at 20% and
 * steps down through 15%, 12% and 10% until there are about nine crashes, so a short or calm
 * Bear still shows several. Returns the crashes and the X that was used.
 */
export function bearCrashes(start: number, end: number, target = 9): { crashes: Crash[]; threshold: number } {
  const a = Math.max(start, DATA.firstDay);
  const e = Math.min(end, DATA.lastDay);
  const at = (t: number) => DATA.days[t - DATA.firstDay];
  let best: { crashes: Crash[]; threshold: number } | null = null;
  for (const th of [0.2, 0.15, 0.12, 0.1]) {
    const piv = zigzag(a, e, th, true);
    const crashes: Crash[] = [];
    for (let i = 0; i + 1 < piv.length; i++) {
      if (piv[i].type !== 'H' || piv[i + 1].type !== 'L') continue;
      const hiT = piv[i].t, loT = piv[i + 1].t;
      crashes.push({ start: hiT, end: loT, startPrice: at(hiT).close, endPrice: at(loT).close, dropPct: (piv[i + 1].v / piv[i].v - 1) * 100 });
    }
    if (!best || Math.abs(crashes.length - target) < Math.abs(best.crashes.length - target)) best = { crashes, threshold: th };
    if (crashes.length >= 8) break;
  }
  return best ?? { crashes: [], threshold: 0.2 };
}

// ---- Simulated 200-day average, today → projected peak -------------------------
// An illustration, not a forecast. The price path from the last data day to the
// projected peak is the median shape of the past three full cycles, each taken
// from the same number of days after its top as today is after the live top, up
// to its next top, and rescaled (in log price) to run from today's close to the
// projected peak price. The 200-day average is then computed over the last 199
// real closes followed by that path.
export interface SimMA {
  /** Day number of the first value (the last data day). */
  t0: number;
  /** Simulated close for each day from t0 to the peak. */
  price: number[];
  /** 200-day average for each day from t0 to the peak. */
  ma: number[];
}
const simCache = new Map<string, SimMA | null>();

export function simulateMA(peakT: number, peakPrice: number): SimMA | null {
  const key = `${peakT}|${peakPrice}`;
  if (simCache.has(key)) return simCache.get(key)!;
  const { days, firstDay, lastDay, cycles, maDays } = DATA;
  const live = cycles.find((c) => c.live);
  const M = peakT - lastDay;
  let out: SimMA | null = null;
  if (live && M > 0) {
    const since = lastDay - live.topDate;
    // Past top → next top pairs, skipping the first (pre-halving) cycle.
    const shapes: ((u: number) => number)[] = [];
    for (let k = 1; k + 1 < cycles.length; k++) {
      const s = cycles[k].topDate + since;
      const e = cycles[k + 1].topDate;
      if (s >= e || e > lastDay) continue;
      const l0 = Math.log(days[s - firstDay].close);
      const l1 = Math.log(days[e - firstDay].close);
      const n = e - s;
      shapes.push((u) => (Math.log(days[s + Math.round(u * n) - firstDay].close) - l0) / (l1 - l0));
    }
    if (shapes.length) {
      const med = (v: number[]) => { const a = [...v].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
      const raw = Array.from({ length: M + 1 }, (_, k) => med(shapes.map((g) => g(k / M))));
      // 45-day centred smoothing, then pinned so it starts at 0 (today) and ends at 1 (the peak).
      const W = 22;
      const sm = raw.map((_, k) => { const a = Math.max(0, k - W); const b = Math.min(M, k + W); let t = 0; for (let j = a; j <= b; j++) t += raw[j]; return t / (b - a + 1); });
      const s0 = sm[0];
      const sN = sm[M];
      const lp0 = Math.log(days[lastDay - firstDay].close);
      const lP = Math.log(peakPrice);
      const price = sm.map((v, k) => Math.exp(lp0 + (v - s0 + (k / M) * (1 - (sN - s0))) * (lP - lp0)));
      const all = [...days.slice(days.length - maDays).map((d) => d.close), ...price.slice(1)];
      let run = 0;
      for (let j = 0; j < maDays; j++) run += all[j];
      const ma = [run / maDays];
      for (let j = maDays; j < all.length; j++) { run += all[j] - all[j - maDays]; ma.push(run / maDays); }
      out = { t0: lastDay, price, ma };
    }
  }
  simCache.set(key, out);
  return out;
}
