// Live prices. On load (and when asked) the app fetches Coinbase BTC-USD daily
// candles for every UTC day after the last finished day built into the app, up
// to today, and merges them in with applyLive(). Coinbase allows browser
// requests from any site. Where the page may not reach other sites (a
// claude.ai artifact blocks them) or the device is offline, the fetch fails
// and the app keeps the built-in history.
import { BUILT_DAYS, DAY_MS, type Day } from './load';

const API = 'https://api.exchange.coinbase.com/products/BTC-USD/candles';
const MAX_CANDLES = 300; // Coinbase returns at most 300 candles per request

/** Coinbase candle: [time (s, UTC day start), low, high, open, close, volume]. */
type Candle = [number, number, number, number, number, number];

const isoDay = (t: number) => new Date(t * DAY_MS).toISOString().slice(0, 10);
const round2 = (v: number) => Math.round(v * 100) / 100;

/** First day to fetch: the last built-in day if it was still open when it was
 *  built (flag "partial"), otherwise the day after it. */
export function fetchFrom(): number {
  const last = BUILT_DAYS[BUILT_DAYS.length - 1];
  return last.flag === 'partial' ? last.t : last.t + 1;
}

export async function fetchLiveDays(signal?: AbortSignal): Promise<Day[]> {
  const today = Math.floor(Date.now() / DAY_MS);
  const from = fetchFrom();
  const out = new Map<number, Day>();
  for (let a = from; a <= today; a += MAX_CANDLES) {
    const b = Math.min(today, a + MAX_CANDLES - 1);
    const url = `${API}?granularity=86400&start=${isoDay(a)}T00:00:00Z&end=${isoDay(b)}T23:59:59Z`;
    const res = await fetch(url, { signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`Coinbase ${res.status}`);
    const rows = (await res.json()) as Candle[];
    if (!Array.isArray(rows)) throw new Error('Coinbase: unexpected response');
    for (const [time, low, high, , close] of rows) {
      const t = Math.round(time / 86_400);
      if (t < from || t > today || !(close > 0)) continue;
      out.set(t, { t, close: round2(close), high: round2(high), low: round2(low), source: 'coinbase', flag: t === today ? 'partial' : '' });
    }
  }
  return [...out.values()].sort((p, q) => p.t - q.t);
}
