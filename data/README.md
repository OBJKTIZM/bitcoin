# data/

Everything the app needs, as plain files. The app reads these; it never fetches prices itself.

## Files

| File | What it is |
| --- | --- |
| `btc_daily.csv` | Daily BTC/USD, 2009-10-05 → 2026-11-29, one row per UTC day, no gaps. The last row is the still-open day (flag `partial`). |
| `btc_halvings.csv` | Exact UTC block times of halvings 1–4, plus the estimated 5th (block 1,050,000). |
| `derived/cycles.csv` | One row per cycle (0–4): start/end, top, low, day counts, drawdown. |
| `derived/phases.csv` | Five rows per cycle: Bull, Bear, Floor, Recovery, Runway with dates, prices, status. |
| `derived/offsets.csv` | Per cycle: the meme's ±500-day sell/buy dates, the best-fit dates, the fit window, and errors vs the real top/low. |
| `derived/summary.json` | Best-fit offsets, projection templates, live-cycle status, rule parameters. |
| `derived/config.json` | The rule parameters used. Edit and rerun to move the boxes. |
| `sources.md` | Where every era's prices come from, cross-checks, known anomalies. |
| `compute_cycles.py` | Rebuilds `derived/` from `btc_daily.csv` + `btc_halvings.csv` (stdlib only). |
| `raw/` | The original source downloads (about 69 MB). Not included in this repo; `sources.md` lists where each one came from. |

Rebuild:

```bash
cd data
python3 compute_cycles.py              # or: python3 compute_cycles.py --config derived/config.json
```

## btc_daily.csv

`date, close, high, low, source, flag`

- `close` = last price before 24:00 UTC that day. `high`/`low` = that day's intraday range (blank where the source has none).
- `source`: `nls_quote`, `nls_quote_zorinaq`, `interp`, `bcm_bid`, `bcm`, `mtgox`, `tradehill`, `bitstamp`, `coinmetrics`, `coinbase`.
- `flag`: blank = clean · `quoted` = formula price, not a trade (2009–early 2010) · `interpolated` = gap filled · `sparse` = few trades · `divergent` = sources differ >2% · `review` = substitute source during an exchange halt · `anomaly` = known bad print removed · `partial` = the UTC day was still open when built (close is the latest price, high/low so far).
- No market price exists before 2009-10-05 (genesis was 2009-01-03).

## Cycles

Cycle 0 = Genesis (2009-01-03) → H1. Cycles 1–4 = halving → next halving. Cycle 4 is live; H5 is an estimate (2028-04-15, range 2028-04-10 → 2028-05-18).

## Phase rules (defaults in `derived/config.json`)

| Phase | Starts | Ends |
| --- | --- | --- |
| Bull | Cycle start (halving; genesis for cycle 0) | **Top** = highest intraday high within 730 days of the start (whole span for cycle 0) |
| Bear | Top | **Low** = lowest intraday low after the top, before the next halving |
| Floor | Low | First of 14 straight daily closes above the 200-day average |
| Recovery | End of Floor | Highest close before the first 20% close-to-close drop |
| Runway | End of Recovery | Next halving |

`status` in `phases.csv`: `confirmed` (complete cycle) · `provisional` (live cycle, boundary found but could still move, e.g. a lower low) · `in_progress` (phase running now) · `projected` (not reached yet; length = median of complete cycles 1–3).

Live cycle as of 2026-11-29: price set a new cycle low of $55,106 (intraday) on 2026-11-21, so the Bear now runs from the 2025-10-06 top to that low (provisional, it moves if a lower low comes). Floor, Recovery and Runway are projected from it with the median lengths: Floor to 2027-03-09, Recovery to 2027-06-02, Runway to the estimated fifth halving on 2028-04-15.

To refresh the prices: run `npm run prices` from `epochs/` (pulls the newest Coinbase daily candles into `btc_daily.csv`), then `python3 compute_cycles.py` here.

## Offsets

Halving → top (intraday): 367 / 526 / 548 / 534 days for cycles 1–4. Low → next halving: 542 / 513 / 516 days for cycles 1–3.

- Meme: 500 / 500.
- Best fit: sell **534** days after a halving (range 526–548, cycles 2–4); buy **516** days before the next (range 513–542, cycles 1–3).
- Cycle 1's early top (367 d) is excluded from the sell fit but still shown.
