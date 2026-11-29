import { dayDate } from '../data/load';

const trim = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);

/** Compact price: $69k, $1.2k, $15.5k, $152, $31.9, $1.99, $0.0008. */
export function fmtPrice(p: number): string {
  if (!isFinite(p)) return '';
  const a = Math.abs(p);
  if (a >= 1e6) return '$' + trim((p / 1e6).toFixed(a >= 1e7 ? 0 : 1)) + 'M';
  if (a >= 99_950) return '$' + Math.round(p / 1e3) + 'k';
  if (a >= 1000) return '$' + trim((p / 1e3).toFixed(1)) + 'k';
  if (a >= 100) return '$' + Math.round(p);
  if (a >= 10) return '$' + trim(p.toFixed(1));
  if (a >= 1) return '$' + trim(p.toFixed(2));
  if (a === 0) return '$0';
  return '$' + trim(p.toPrecision(2).includes('e') ? p.toFixed(6) : p.toPrecision(2));
}

/** Axis tick: compact, and in cents below one cent so 2009 fits the gutter. */
export function fmtTick(p: number): string {
  if (p >= 1) return fmtPrice(p);
  if (p >= 0.1) return '$' + trim(p.toFixed(2));
  return trim((p * 100).toPrecision(1).includes('e') ? (p * 100).toFixed(4) : String(Number((p * 100).toPrecision(1)))) + '¢';
}

/** Full price for tooltips: $69,000 · $15,460 · $1.99 · $0.00076. */
export function fmtPriceFull(p: number): string {
  if (p >= 1000) return '$' + p.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (p >= 1) return '$' + p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return '$' + trim(p.toPrecision(3).includes('e') ? p.toFixed(7) : p.toPrecision(3));
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(t: number): string {
  const d = dayDate(t);
  return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
export function fmtMonthYear(t: number): string {
  const d = dayDate(t);
  return `${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export const yearOf = (t: number) => dayDate(t).getUTCFullYear();
export const isoDate = (t: number) => dayDate(t).toISOString().slice(0, 10);
export const fmtInt = (n: number) => n.toLocaleString('en-US');
/** Signed percent with a real minus sign: −78%, +94%. */
export const fmtPct = (n: number, digits = 0) => (n < 0 ? '−' : '+') + Math.abs(n).toFixed(digits) + '%';
export const MONTHS = MON;
