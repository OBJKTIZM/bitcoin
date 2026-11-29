// Settings store. One object, one set(), state mirrored into the URL query so
// any view can be bookmarked: ?x=days&labels=0&ma=0
/** Bear breakdown: off, three tiers (biggest relief rallies), three tiers (biggest new-low crashes), or a line at every sharp drop. */
export type BearTierMode = 'off' | 'three' | 'balanced' | 'crashes';
export type View = 'cycles' | 'history' | 'overlay';

export interface Settings {
  view: View;
  /** How the Cycles page cuts history into panels: halving → halving,
   *  peak → peak ("bear to bull"), or halving → the next cycle's peak, so each
   *  row opens with a Bull and closes with the following Bull. */
  by: 'halving' | 'peak' | 'nextbull';
  boxes: boolean;
  /** Phase colour boxes drawn black instead of tinted (the brighter fill under the price line stays). */
  blackbg: boolean;
  labels: boolean; // phase labels
  /** A small box beside each phase title: start and end price and the % change. */
  phasebox: boolean;
  /** How each Bear is broken down; see BearTierMode. */
  beartiers: BearTierMode;
  /** Meme view: merge Floor, Recovery and Runway into one "Buy Bitcoin" box. */
  buyzone: boolean;
  /** Buy zone deep green and Bull brighter green, fading into each other at the halving (off: orange Buy, flat green Bull). */
  greens: boolean;
  /** Big phase %: large bold figures with no outline, Bear in its zone's bottom-left
   *  corner, Bull in its bottom-right corner measured from the cycle low to the top;
   *  no Buy figure. */
  bigpct: boolean;
  /** Price line coloured by zone: red in the Bear, green in the Buy zone and Bull. Off: white. */
  zoneline: boolean;
  /** Live cycle: take the low so far as the cycle bottom (Bear over, Buy zone under way). */
  bottom: boolean;
  hhoriz: boolean; // halving box: horizontal, low in the green, left edge on the line (instead of vertical)
  hyear: boolean; // vertical "2012 halving" text beside each halving line (Cycles panels)
  /** Shared x-axis: days since the panel start, days from the halving, percent
   *  of the cycle (every panel full width), or each panel's own calendar. */
  x: 'days' | 'halving' | 'pct' | 'dates';
  y: 'log' | 'linear';
  c0: boolean;
  /** Live cycle: a dot at the projected next peak (PROJECTED_PEAK), with the price scale made to fit it. */
  proj: boolean;
  /** Cycles page: orange markers on the next-best dip-buys inside each Buy zone (the
   *  Bear low itself always keeps its red dot). */
  bestbuys: boolean;
  /** Cycles page: a priced dot at each row's start and end, and a green one on each halving. */
  pricedots: boolean;
  /** Cycles page, with Price dots on: the dot and price on each halving inside a row. */
  hprice: boolean;
  /** Cycles page: a dotted line in the title-box row from each Bear low to the next halving, with its length in days. */
  lowdays: boolean;
  /** Cycles page: a dotted measuring line with the day count across each Bear and each Bull (Low → halving covers the Buy zone). */
  phasedays: boolean;
  /** Cycles page: the years each row runs (2011 – 2013) in a full-height bar on its left. */
  rowyears: boolean;
  /** The year line drawn as a ruler (a tick per month, a longer one each January) instead of a dotted line. */
  ruler: boolean;
  /** A bar down the left of each Cycles row reading "CYCLE 1" … "CYCLE 5" (top to bottom). */
  cyclebar: boolean;
  /** Cycles page: TODAY in small red capitals up the live row's red line. */
  todaylabel: boolean;
  /** A 200-day moving average line over the price, on every chart. */
  ma: boolean;
  /** Death cross view: the 50-day and 200-day averages, with a marker at each death
   *  cross (50-day falls below the 200-day) and golden cross (rises back above). */
  cross: boolean;
  /** Realized price (on-chain average cost basis): a gold line, with the stretches where price fell below it shaded. */
  rp: boolean;
  quality: boolean;
  clean: boolean;
  range: string; // History zoom window "YYYY-MM-DD_YYYY-MM-DD", '' = all
  /** Cycles page: rows minimized to just their year line, as row numbers top to bottom ("123" = rows 1–3); '' = none. */
  min: string;
  /** Cycles page "meme" layout: older rows two to a line, the current cycle full width underneath. */
  meme: boolean;
}

export const DEFAULTS: Settings = {
  view: 'cycles',
  by: 'peak',
  boxes: true,
  blackbg: false,
  labels: true,
  phasebox: true,
  beartiers: 'off',
  buyzone: true,
  greens: true,
  bigpct: true,
  zoneline: true,
  bottom: true,
  hyear: true,
  hhoriz: true,
  x: 'pct',
  y: 'log',
  c0: true,
  proj: true,
  bestbuys: false,
  pricedots: true,
  hprice: false,
  lowdays: true,
  phasedays: true,
  rowyears: true,
  ruler: true,
  cyclebar: true,
  todaylabel: true,
  ma: false,
  cross: false,
  rp: false,
  quality: true,
  clean: false,
  range: '',
  min: '',
  meme: false,
};

const ENUMS: Partial<Record<keyof Settings, readonly string[]>> = {
  view: ['cycles', 'history', 'overlay'],
  by: ['halving', 'peak', 'nextbull'],
  beartiers: ['off', 'three', 'balanced', 'crashes'],
  x: ['days', 'halving', 'pct', 'dates'],
  y: ['log', 'linear'],
};
const BOOLS: (keyof Settings)[] = ['boxes', 'blackbg', 'labels', 'phasebox', 'buyzone', 'greens', 'bigpct', 'zoneline', 'bottom', 'meme', 'hyear', 'hhoriz', 'c0', 'proj', 'bestbuys', 'pricedots', 'hprice', 'lowdays', 'phasedays', 'rowyears', 'ruler', 'cyclebar', 'todaylabel', 'ma', 'cross', 'rp', 'quality', 'clean'];

export function parseQuery(search: string): Settings {
  const q = new URLSearchParams(search);
  const s: any = { ...DEFAULTS };
  for (const [k, allowed] of Object.entries(ENUMS)) {
    const v = q.get(k);
    if (v != null && allowed!.includes(v)) s[k] = v;
  }
  for (const k of BOOLS) {
    const v = q.get(k);
    if (v === '0' || v === '1') s[k] = v === '1';
  }
  const r = q.get('range');
  if (r && /^\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}$/.test(r)) s.range = r;
  const min = q.get('min');
  if (min && /^[1-9]+$/.test(min)) s.min = [...new Set(min)].sort().join('');
  return s as Settings;
}

/** Only non-default keys are written, so the default view has a bare URL. */
export function toQuery(s: Settings): string {
  const q = new URLSearchParams();
  for (const k of Object.keys(DEFAULTS) as (keyof Settings)[]) {
    const v = s[k];
    if (v === DEFAULTS[k]) continue;
    q.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }
  const str = q.toString();
  return str ? '?' + str : '';
}

type Listener = (s: Settings, changed: Set<keyof Settings>) => void;
const listeners = new Set<Listener>();
let current: Settings = typeof location !== 'undefined' ? parseQuery(location.search) : { ...DEFAULTS };

export const getState = (): Settings => current;
export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setState(patch: Partial<Settings>, opts: { push?: boolean; silent?: boolean } = {}): void {
  const changed = new Set<keyof Settings>();
  for (const k of Object.keys(patch) as (keyof Settings)[]) {
    if (patch[k] !== undefined && patch[k] !== current[k]) changed.add(k);
  }
  if (!changed.size) return;
  current = { ...current, ...patch };
  // Some hosts (sandboxed frames, file://) refuse URL changes; the settings
  // still apply for the session, they just are not written to the address bar.
  try {
    const url = location.pathname + toQuery(current) + location.hash;
    if (opts.push) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  } catch {
    /* keep going without a shareable URL */
  }
  if (!opts.silent) listeners.forEach((fn) => fn(current, changed));
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    const next = parseQuery(location.search);
    const changed = new Set<keyof Settings>();
    for (const k of Object.keys(next) as (keyof Settings)[]) if (next[k] !== current[k]) changed.add(k);
    current = next;
    if (changed.size) listeners.forEach((fn) => fn(current, changed));
  });
}
