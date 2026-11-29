// Checks the files in data/ against each other and runs the data spot-checks
// from SPEC section 8. Read-only, no dependencies:  npm run check
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const read = (f) => readFileSync(join(root, f), 'utf8');
const csv = (f) => {
  const [head, ...rows] = read(f).trim().split(/\r?\n/).map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
};
const day = (iso) => Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / 864e5;
const iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);

const daily = csv('btc_daily.csv');
const halvings = csv('btc_halvings.csv');
const cycles = csv('derived/cycles.csv');
const phases = csv('derived/phases.csv');
const offsets = csv('derived/offsets.csv');
const summary = JSON.parse(read('derived/summary.json'));
const byDate = new Map(daily.map((d) => [d.date, d]));

let fails = 0;
let passes = 0;
const check = (ok, label, detail = '') => {
  ok ? passes++ : fails++;
  if (!ok || process.argv.includes('-v')) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? '  — ' + detail : ''}`);
};
// Derived prices are rounded to cents, so price comparisons round first.
const cents = (v) => Number(v).toFixed(2);
const eq = (a, b, label) => check(String(a) === String(b), label, String(a) === String(b) ? '' : `got ${a}, expected ${b}`);

// ---- SPEC section 8 spot-checks ------------------------------------------------
const ph = (c, name) => phases.find((p) => p.cycle === String(c) && p.phase === name);
eq(ph(3, 'Recovery').start_date, '2023-01-13', 'spot: cycle 3 Recovery starts 2023-01-13');
eq(ph(3, 'Recovery').end_date, '2023-07-13', 'spot: cycle 3 Recovery ends 2023-07-13');
// Live cycle as of the 2026-11-29 refresh: a new low on 2026-11-21 ($55,106) extended the Bear,
// so Floor, Recovery and Runway are projected from that low with the median lengths.
// These values move whenever the live cycle does; update them after a data refresh.
eq(ph(4, 'Bear').end_date + ' ' + Number(ph(4, 'Bear').end_price), '2026-11-21 55106', 'spot: cycle 4 Bear runs to the 2026-11-21 low, $55,106');
eq(ph(4, 'Recovery').start_date + ' ' + ph(4, 'Recovery').end_date + ' ' + ph(4, 'Recovery').status, '2027-03-09 2027-06-02 projected', 'spot: cycle 4 Recovery projected 2027-03-09 to 2027-06-02');
eq(cycles[3].top_date + ' ' + Number(cycles[3].top_price), '2021-11-10 69000', 'spot: cycle 3 top 2021-11-10 $69,000');
eq(cycles[3].low_date + ' ' + Number(cycles[3].low_price), '2022-11-21 15460', 'spot: cycle 3 low 2022-11-21 $15,460');
eq(ph(4, 'Bear').status + '/' + ph(4, 'Floor').status + '/' + ph(4, 'Runway').status, 'provisional/projected/projected', 'spot: cycle 4 Bear provisional; Floor and Runway projected');

// ---- daily series --------------------------------------------------------------
eq(daily.length, day(daily.at(-1).date) - day('2009-10-05') + 1, `daily: one row per UTC day, ${daily.length} rows`);
if (daily.at(-1).flag === 'partial') check(daily.slice(0, -1).every((r) => r.flag !== 'partial'), 'daily: only the last row is flagged partial (open day)');
eq(daily[0].date, '2009-10-05', 'daily: starts 2009-10-05');
eq(daily.at(-1).date, summary.last_price_date, 'daily: last row equals summary.last_price_date');
eq(Number(daily.at(-1).close), summary.last_close, 'daily: last close equals summary.last_close');
let gaps = 0;
for (let i = 1; i < daily.length; i++) if (day(daily[i].date) - day(daily[i - 1].date) !== 1) gaps++;
eq(gaps, 0, 'daily: one row per day, no gaps');
check(daily.every((d) => Number(d.close) > 0), 'daily: every close is positive');

// ---- cycles vs halvings vs daily -----------------------------------------------
cycles.forEach((c, i) => {
  const id = c.cycle;
  if (i > 0) eq(c.start_date, halvings[i - 1].timestamp_utc.slice(0, 10), `cycle ${id}: start is halving ${i}`);
  eq(c.end_date, halvings[i].timestamp_utc.slice(0, 10), `cycle ${id}: end is halving ${i + 1}`);
  eq(day(c.top_date) - day(c.start_date), c.days_start_to_top, `cycle ${id}: days_start_to_top`);
  eq(day(c.low_date) - day(c.top_date), c.days_top_to_low, `cycle ${id}: days_top_to_low`);
  eq(day(c.end_date) - day(c.low_date), c.days_low_to_next_halving, `cycle ${id}: days_low_to_next_halving`);
  eq(day(c.end_date) - day(c.start_date), c.cycle_length_days, `cycle ${id}: cycle_length_days`);
  eq(cents(byDate.get(c.top_date)?.high), cents(c.top_price), `cycle ${id}: top_price is that day's intraday high`);
  eq(cents(byDate.get(c.low_date)?.low), cents(c.low_price), `cycle ${id}: low_price is that day's intraday low`);
  eq(cents(byDate.get(c.top_date)?.close), cents(c.top_close), `cycle ${id}: top_close`);
  eq(cents(byDate.get(c.low_date)?.close), cents(c.low_close), `cycle ${id}: low_close`);
  eq(((Number(c.low_price) / Number(c.top_price) - 1) * 100).toFixed(1), Number(c.drawdown_pct).toFixed(1), `cycle ${id}: drawdown_pct`);
  if (c.start_price) eq(cents(byDate.get(c.start_date)?.close), cents(c.start_price), `cycle ${id}: start_price is that day's close`);
  // The low must be the lowest intraday low between the top and the next halving (or the last data day).
  let min = Infinity;
  let minDate = '';
  for (let t = day(c.top_date); t <= Math.min(day(c.end_date), day(daily.at(-1).date)); t++) {
    const d = byDate.get(iso(t));
    const v = Number(d.low || d.close);
    if (v < min) { min = v; minDate = d.date; }
  }
  eq(minDate, c.low_date, `cycle ${id}: no lower intraday low between top and next halving`);
});

// ---- phases --------------------------------------------------------------------
for (const c of cycles) {
  const ps = phases.filter((p) => p.cycle === c.cycle);
  eq(ps.map((p) => p.phase).join(','), 'Bull,Bear,Floor,Recovery,Runway', `cycle ${c.cycle}: five phases in order`);
  eq(ps[0].start_date, c.start_date, `cycle ${c.cycle}: Bull starts at the cycle start`);
  eq(ps[0].end_date, c.top_date, `cycle ${c.cycle}: Bull ends at the top`);
  eq(ps[1].end_date, c.low_date, `cycle ${c.cycle}: Bear ends at the low`);
  eq(ps[4].end_date, c.end_date, `cycle ${c.cycle}: Runway ends at the next halving`);
  for (let i = 1; i < ps.length; i++) eq(ps[i].start_date, ps[i - 1].end_date, `cycle ${c.cycle}: ${ps[i].phase} starts where ${ps[i - 1].phase} ends`);
  for (const p of ps) eq(day(p.end_date) - day(p.start_date), p.days, `cycle ${c.cycle}: ${p.phase} day count`);
}

// ---- offsets -------------------------------------------------------------------
const o = summary.offsets;
for (const r of offsets) {
  const c = cycles.find((x) => x.cycle === r.cycle);
  const h = day(r.halving_date);
  const n = day(r.next_halving_date);
  eq(r.halving_date + '/' + r.next_halving_date, c.start_date + '/' + c.end_date, `offsets ${r.cycle}: halving dates match cycles.csv`);
  eq(r.sell_meme_date, iso(h + o.meme_offset_days), `offsets ${r.cycle}: sell meme = halving + ${o.meme_offset_days}`);
  eq(r.sell_fit_date, iso(h + o.sell_best_fit_days), `offsets ${r.cycle}: sell fit = halving + ${o.sell_best_fit_days}`);
  eq(r.sell_window_start + '/' + r.sell_window_end, iso(h + o.sell_range_days[0]) + '/' + iso(h + o.sell_range_days[1]), `offsets ${r.cycle}: sell window`);
  eq(r.buy_meme_date, iso(n - o.meme_offset_days), `offsets ${r.cycle}: buy meme = next halving − ${o.meme_offset_days}`);
  eq(r.buy_fit_date, iso(n - o.buy_best_fit_days), `offsets ${r.cycle}: buy fit = next halving − ${o.buy_best_fit_days}`);
  eq(r.buy_window_start + '/' + r.buy_window_end, iso(n - o.buy_range_days[1]) + '/' + iso(n - o.buy_range_days[0]), `offsets ${r.cycle}: buy window`);
  eq(r.actual_top_date + '/' + r.actual_low_date, c.top_date + '/' + c.low_date, `offsets ${r.cycle}: actual top/low match cycles.csv`);
  eq(day(r.actual_top_date) - day(r.sell_fit_date), r.top_error_fit_days, `offsets ${r.cycle}: top_error_fit_days`);
  eq(day(r.actual_low_date) - day(r.buy_fit_date), r.low_error_fit_days, `offsets ${r.cycle}: low_error_fit_days`);
}
// ---- realized price (data/realized_price.csv, optional gold line) ----------------
const rp = csv('realized_price.csv');
check(rp.length > 5000, 'realized price: over 5,000 days', String(rp.length));
check(rp.every((r, i) => i === 0 || day(r.date) === day(rp[i - 1].date) + 1), 'realized price: one row per day, no gaps, sorted');
check(rp.every((r) => Number(r.realized_price) > 0 && Number(r.mvrv) > 0), 'realized price: every value positive');
eq(rp[0].date, '2010-07-18', 'realized price: starts 2010-07-18 (first Coin Metrics MVRV)');
check(rp.at(-1).date >= daily.at(-1).date || day(daily.at(-1).date) - day(rp.at(-1).date) <= 3, 'realized price: reaches the last price day (within 3 days)', rp.at(-1).date + ' vs ' + daily.at(-1).date);
// Days the close spent under realized price in the 2018–19 and 2022–23 bears
// (Bitbo's chart prints 140 and 179 from its own data; ours, from Coin Metrics, are 134 and 179).
const below = (a, b) => rp.filter((r) => r.date >= a && r.date <= b && Number(r.mvrv) < 1).length;
eq(below('2018-01-01', '2019-12-31'), 134, 'realized price: 134 days below in the 2018–19 bear');
eq(below('2022-01-01', '2023-12-31'), 179, 'realized price: 179 days below in the 2022–23 bear');

// live_cycle_status describes the in_progress phase; it is empty when none is running.
const running = phases.find((p) => p.status === 'in_progress');
if (running) {
  eq(summary.live_cycle_status.projected_end_date, running.end_date, 'summary: projected end of the running phase matches phases.csv');
  eq(summary.live_cycle_status.phase_start, running.start_date, 'summary: live phase start matches phases.csv');
} else check(Object.keys(summary.live_cycle_status).length === 0, 'summary: no phase in progress, live_cycle_status is empty');

console.log(`\n${passes} checks passed, ${fails} failed${process.argv.includes('-v') ? '' : ' (run with -v to list every check)'}`);
process.exit(fails ? 1 : 0);
