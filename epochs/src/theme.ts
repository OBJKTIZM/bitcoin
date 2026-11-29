import type { PhaseName } from './data/load';

// Phase colors: Bull green, Bear red, and Bitcoin orange for "Buy Bitcoin"
// (the default "greens" setting replaces Buy and Bull with a green ramp; see below). In the five-phase view the buy zone splits into an orange ramp (dark
// Floor, Bitcoin-orange Recovery, light amber Runway). Neighbouring colors were
// checked for separation under protan/deutan simulation, so the green and the
// red lean slightly teal and crimson to stay apart for red-green colour-blind
// viewers.
export const T = {
  bg: '#0a0e16',
  panel: '#0f1521',
  border: '#1d2535',
  grid: 'rgba(148,163,184,0.13)',
  ink: '#e9eef8',
  ink2: '#a3afc4',
  ink3: '#6b7790',
  line: '#f1f4fb',
  /** Price line colours with "Zone-coloured line" on: Bear, and Buy + Bull. */
  lineBear: '#ff6b81',
  /** Halving line on the Cycles rows (and its HALVING label): Bitcoin orange. */
  halvingGlow: '#f7931a',
  lineBull: '#4fe3a3',
  halving: '#d5dcea',
  /** Halving lines and the line where each Bear hands over to the Buy zone:
   *  near-black, so they divide the boxes without pulling the eye. */
  halvingLine: '#05070c',
  bearEnd: '#05070c',
  /** The black box with HALVING on each halving line. */
  halvingBox: '#05070c',
  /** Today on the live cycle (line, dot and label): a brighter red than the Bear box. */
  now: '#ff5c7a',
  /** 200-day moving average line: thin, white at half opacity, so it reads on
   *  every zone colour but stays behind the brighter price line. */
  ma: '#ffffff',
  maOpacity: 0.5,
  /** 50-day average (Death cross view): a soft blue. */
  ma50: '#8fb4ff',
  /** Cross markers: death cross red, golden cross gold. */
  deathCross: '#ff5c7a',
  goldenCross: '#f5c542',
  /** Text that names the average (its label, legend and tooltip): the line
   *  colour itself would vanish on the dark page. */
  maInk: '#c9d1df',
  /** Realized price line, and the shading where price is below it: gold, as on the usual on-chain charts. */
  rp: '#ffc23d',
  rpInk: '#ffd27a',
  rpBelowAlpha: 0.55,
  phase: {
    Bull: '#12a874',
    Bear: '#c42c50',
    Floor: '#7a4a12',
    Recovery: '#f7931a',
    Runway: '#f5d95a',
    Buy: '#f7931a',
  } as Record<PhaseName, string>,
  // Lighter tints of the same hues, for text on the dark surface.
  phaseInk: {
    Bull: '#56d9ab',
    Bear: '#f78ba3',
    Floor: '#dca468',
    Recovery: '#ffb65c',
    Runway: '#f7e391',
    Buy: '#ffb65c',
  } as Record<PhaseName, string>,
  fillAlpha: 0.34,
  /** Extra fill laid over the phase colour below the price line (Cycles panels). */
  fillAlphaUnder: 0.3,
  font: '"Inter Variable", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
};

// ---- Green ramp (setting "greens") ----------------------------------------
// Under the price line, the Buy zone is a deep green and the Bull a brighter
// green of the same hue, with a short fade between them centred on the halving
// line. Each box draws its own slice of the ramp as a horizontal gradient, so
// the two meet on the same colour at the halving. Above the line the boxes are
// one flat green (GREEN_FLAT), no gradient.
// Stops: [position 0..1 along Buy start → Bull end, colour].
export const GREEN_RAMP: [number, string][] = [
  [0, '#0b6e48'],
  [0.42, '#0b6e48'],
  [0.58, '#34d399'],
  [1, '#34d399'],
];
/** Flat box colour behind the price line for Buy and Bull with the ramp on. */
export const GREEN_FLAT = '#12a874';
/** Where each phase sits on the ramp. Buy (or Floor + Recovery + Runway) fills
 *  the first half, Bull the second. */
export const RAMP_SPAN: Partial<Record<PhaseName, [number, number]>> = {
  Floor: [0, 0.17],
  Recovery: [0.17, 0.33],
  Runway: [0.33, 0.5],
  Buy: [0, 0.5],
  Bull: [0.5, 1],
};
const hexRgb = (h: string) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
/** Ramp colour at position f (0..1). */
export function rampAt(f: number): string {
  const x = Math.min(1, Math.max(0, f));
  let i = 0;
  while (i < GREEN_RAMP.length - 2 && x > GREEN_RAMP[i + 1][0]) i++;
  const [p0, c0] = GREEN_RAMP[i];
  const [p1, c1] = GREEN_RAMP[i + 1];
  const k = (x - p0) / (p1 - p0 || 1);
  const a = hexRgb(c0), b = hexRgb(c1);
  return '#' + a.map((v, j) => Math.round(v + (b[j] - v) * k).toString(16).padStart(2, '0')).join('');
}

// Flat colours (swatches, History bands, labels) follow the setting too: with
// the ramp on, each buy-side phase takes the ramp colour at its middle.
const BASE_PHASE = { ...T.phase };
const BASE_INK = { ...T.phaseInk };
const GREEN_INK: Partial<Record<PhaseName, string>> = { Buy: '#93f2bd', Floor: '#a6f5c8', Recovery: '#93f2bd', Runway: '#7fe8ad', Bull: '#56d9ab' };
export function applyPalette(greens: boolean): void {
  Object.assign(T.phase, BASE_PHASE);
  Object.assign(T.phaseInk, BASE_INK);
  if (!greens) return;
  for (const [name, [a, b]] of Object.entries(RAMP_SPAN) as [PhaseName, [number, number]][]) {
    T.phase[name] = rampAt((a + b) / 2);
    T.phaseInk[name] = GREEN_INK[name] ?? T.phaseInk[name];
  }
}

export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
