// npm run prices — bring data/btc_daily.csv up to today from Coinbase daily
// candles (UTC days), the same source and row format build_dataset.py uses for
// the recent era. Re-pulls the last row if it was still open ("partial"),
// appends the days after it, and flags today as "partial". Older rows are not
// touched. Run `npm run build` afterwards to bake the new rows into the app.
// (The app also fetches these days live on load; this keeps the built-in
// fallback current for places where it can't reach Coinbase.)
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('../../data/btc_daily.csv', import.meta.url);
const DAY = 86_400_000;
const iso = (t) => new Date(t * DAY).toISOString().slice(0, 10);
const dayOf = (s) => Date.parse(s + 'T00:00:00Z') / DAY;

const text = readFileSync(FILE, 'utf8');
const nl = text.includes('\r\n') ? '\r\n' : '\n';
const lines = text.trimEnd().split(/\r?\n/);
const last = lines[lines.length - 1].split(',');
const from = last[5] === 'partial' ? dayOf(last[0]) : dayOf(last[0]) + 1;
const today = Math.floor(Date.now() / DAY);
if (from > today) { console.log(`already current through ${last[0]}`); process.exit(0); }

const rows = new Map();
for (let a = from; a <= today; a += 300) {
  const b = Math.min(today, a + 299);
  const url = `https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start=${iso(a)}T00:00:00Z&end=${iso(b)}T23:59:59Z`;
  const res = await fetch(url, { headers: { 'User-Agent': 'bitcoin-cycle-pattern' } });
  if (!res.ok) throw new Error(`Coinbase ${res.status}: ${await res.text()}`);
  for (const [time, low, high, , close] of await res.json()) {
    const t = Math.round(time / 86_400);
    if (t >= from && t <= today) rows.set(t, `${iso(t)},${close.toFixed(2)},${high.toFixed(2)},${low.toFixed(2)},coinbase,${t === today ? 'partial' : ''}`);
  }
}
const keep = lines.filter((l, i) => i === 0 || dayOf(l.slice(0, 10)) < from);
let prev = dayOf(keep[keep.length - 1].slice(0, 10));
for (const t of [...rows.keys()].sort((p, q) => p - q)) {
  if (t !== prev + 1) throw new Error(`gap before ${iso(t)}; file not changed`);
  keep.push(rows.get(t));
  prev = t;
}
writeFileSync(FILE, keep.join(nl) + nl);
console.log(`btc_daily.csv now runs through ${keep[keep.length - 1]}`);
