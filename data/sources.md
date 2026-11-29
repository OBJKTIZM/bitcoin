# BTC/USD daily history: sources, stitching, checks

Rows after 2026-11-13 were added with `npm run prices` (Coinbase daily candles, same convention). The original build: built 2026-11-11 by `build_dataset.py` and refreshed 2026-11-13 with `raw/coinbase_candles_daily_14.json` (run `python3 -I build_dataset.py raw . --include-open-day` from this folder; without `--include-open-day` the series stops at the last complete day). The script reads only `raw/` and does not use the network. `build_log.txt` is the script's QA output. `raw_SHA256SUMS.txt` holds the checksums of every raw file.

**Coverage:** 2009-10-05 to 2026-11-13. Every row through 2026-11-12 is a complete UTC day; the last row (2026-11-13) is the day still open when the data was refreshed (2026-11-13 04:51 UTC), flagged `partial`: its close is the latest price and its high and low are the range so far. There are 6,249 rows, one per UTC calendar day, with no gaps, no duplicates and no zero or negative prices. **Close convention:** close of day D is the last price before 24:00 UTC on D. For exchange candles this is the candle that opens at 00:00 UTC on D. Coin Metrics `PriceUSD` uses the same convention (checked: its 2026-11-10 value equals its 2026-11-11 00:00 `ReferenceRateUSD`, and it matches the Bitstamp and Coinbase closes of the 2026-11-10 candle).

## Era summary

| Era | Dates | `source` tag | Rows | Flag |
|---|---|---|---|---|
| New Liberty Standard (NLS) 2009 table | 2009-10-05 – 2010-01-01 | `nls_quote` | 89 | `quoted` |
| No surviving NLS table, last rate carried forward | 2010-01-02 – 2010-01-15 | `nls_quote` | 14 | `interpolated` |
| NLS revised-formula table | 2010-01-16 – 2010-03-02 | `nls_quote_zorinaq` | 46 | `quoted` |
| Gap, log-linear interpolation | 2010-03-03 – 2010-04-24 (except 03-16) | `interp` | 52 | `interpolated` |
| First Bitcoin Market bid ($0.0067) | 2010-03-16 | `bcm_bid` | 1 | `quoted` |
| Bitcoin Market trades | 2010-04-25 – 2010-07-17 | `bcm` (53 trade days), `interp` (31 no-trade days) | 84 | `sparse` / `interpolated` |
| Mt. Gox trades | 2010-07-18 – 2013-04-30 | `mtgox` | 1012 | mostly blank |
| TradeHill during the Gox hack halt | 2011-06-20 – 2011-06-25 | `tradehill` | 6 | `review` |
| Bitstamp daily candles | 2013-05-01 – 2015-07-19 | `bitstamp` | 807 | mostly blank |
| Coin Metrics during the Bitstamp halt | 2015-01-06 – 2015-01-08 | `coinmetrics` | 3 | `review` |
| Coinbase Exchange daily candles | 2015-07-20 – 2026-11-13 | `coinbase` | 4135 | mostly blank (last row `partial`) |

**Flag counts:** blank 5,896; `quoted` 136; `interpolated` 97; `sparse` 53; `divergent` 54; `review` 9; `anomaly` 3; `partial` 1; `missing` 0.

## Per-era detail

### 1. New Liberty Standard, 2009-10-05 – 2010-03-02 (`quoted`)
- **What it is:** formula prices (electricity cost of mining), not trades. The first rate is $1 = 1,309.03 BTC, about $0.000764/BTC.
- **2009-10-05 – 2010-01-01:** `raw/jlopp_new_liberty_standard_history.csv`, from github.com/jlopp/bitcoin-exchange-rates-block-height (commit 5a467e3, no license file). Its README cites http://newlibertystandard.wikifoundry.com/page/2009+Exchange+Rate.
  - Checked against Zorinaq's table (below) for all 89 days: largest difference 0.074%, which is Zorinaq's 6-decimal rounding.
  - Spot checks against the BullionStar article: 17 Dec 2009 at 1,630.33 BTC/$ gives 0.00061337 (file: 0.00061337), and 28 Dec 2009 at 1,578.76 BTC/$ gives 0.00063340 (file: 0.00063340).
- **2010-01-16 – 2010-03-02:** the revised-formula NLS table. The only surviving copy I could reach is the data behind Zorinaq's chart (bitcoin.zorinaq.com/price), mirrored in github.com/jsarenik/price.bublina.eu.org (commit 93b4d2f, no license file). Raw files: `raw/zorinaq_via_jsarenik_datapoints.txt` and `raw/zorinaq_via_jsarenik_lynx-dump.txt`.
  - Zorinaq says these values come from two Wayback snapshots: https://web.archive.org/web/20100428024753/http://newlibertystandard.wetpaint.com/page/2009+Exchange+Rate and https://web.archive.org/web/20100301174241/http://newlibertystandard.wetpaint.com/page/Exchange+Rate.
  - The values are rounded to 6 decimals, about 0.03% precision.
- **2010-01-02 – 2010-01-15:** no table survives. The 2010-01-01 rate is carried forward, as Zorinaq also does, and flagged `interpolated`.
- **2010-01-16 jump of +294%:** this is NLS changing its formula (it added rolling averages and broadband costs), not a market move.
- **Not reached:**
  - web.archive.org was refused both from the shell and through WebFetch ("SITE_BLOCKED").
  - wikifoundry was blocked by robots.txt.
  - So I could not transcribe the snapshots myself, including the BullionStar-cited http://web.archive.org/web/20091229132610/http://newlibertystandard.wetpaint.com/page/Exchange+Rate and http://web.archive.org/web/20100427033445/http://newlibertystandard.wetpaint.com/page/Exchange+Rate.
  - The 6 Jun 2010 NLS rate of 221.65 BTC/$ ($0.00451) is not in the series because BCM trades exist that day. It agrees with BCM's roughly $0.0045 in early June.

### 2. Bitcoin Market, 2010-03-16 – 2010-07-17 (`sparse` / `interpolated`)
- **2010-03-16:** dwdollar's first bid, 500 BTC at $0.0067 (BullionStar article). It is a bid, not a trade, so it is tagged `bcm_bid` / `quoted`.
- **First trade:** the 2010-03-17 first trade has no surviving price. I checked bitcointalk topic 20 with WebFetch: the post says only "first real trade around noon".
- **2010-03-03 – 2010-04-24:** log-linear interpolation through three anchors: NLS 0.005472 (03-02), the bid 0.0067 (03-16), and the first surviving BCM trade 0.003 (04-25).
- **2010-04-25 – 2010-07-17:** trade prices from casebitcoin.com via jlopp (`raw/jlopp_bitcoinmarket_history.csv`, 328 trades, prices only, no volumes).
  - Close is the last trade of the UTC day; high and low are the day's extreme trades.
  - Trades stamped 08:00 UTC appear to carry only a date (midnight US Pacific).
  - Days without trades are interpolated in log space.
- **Cross-check:** against Zorinaq's daily volume-weighted average built from bitcoincharts `bcmPPUSD`. 16 of the 53 trade days differ by more than 2%. This is expected when comparing a last-trade close with a VWAP in a market of 1 to 30 trades a day.
- **Real thin-book wicks kept:** 0.0625 on 07-14, 0.0725 on 07-15 and 0.0925 on 07-16.
- **Day-over-day moves over 50%:** 07-12, 07-14, 07-15 and 07-16 (Slashdot surge, July 2010) are real.
- **The bitcoincharts mirror's BCM files** (`raw/bitcoincharts_mirror_jwilkins_bcmPPUSD.csv`) start in Nov 2010, so they do not cover this era.

### 3. Mt. Gox, 2010-07-18 – 2013-04-30
- **Source:** bitcoincharts trade file `mtgoxUSD.csv.gz` (8.3M trades, 2010-07-17 to 2014-02-25), mirrored in the jlopp repo as `raw/jlopp_mtgoxUSD.csv.gz`. The original https://api.bitcoincharts.com/v1/csv/ was unreachable (tunnel closed).
- **Aggregation:** UTC daily OHLC from trades. There are no days without trades.
- **Start:** Gox starts 2010-07-18, its first full day. 2010-07-17 had only a few Gox trades (close 0.0495) against BCM's 0.0735, so BCM is kept for 07-17.
- **2011-06-19 hack (`anomaly`):** the fake ~$0.01 prints are not in this file because Gox rolled them back. The row uses the legitimate trades: close 17.51, low 16.85, last trade 17:13 UTC.
- **2011-06-20 – 06-25:** Gox was halted. These days use TradeHill trades (bitcoincharts mirror `raw/bitcoincharts_mirror_jwilkins_thUSD.csv` from github.com/jwilkins/bitcoin-exchange-history, a Feb 2014 mirror of api.bitcoincharts.com/v1/csv). They are flagged `review`. Coin Metrics simply carries 17.51 forward across the halt.
- **2010-10-08 (`anomaly`):** one 100 BTC print at $0.01 (21:15:04 UTC, 87% below every other trade that day) is dropped. The low becomes 0.067.
- **Other early wicks are kept:** these were real trades on a thin book, for example 2010-09-14 high 0.175 and 2011-01-31 high 0.95.
- **Cross-check against Coin Metrics:** CM is effectively Gox-based until April 2013 (median difference 0.0–0.2% by month), so this check is not independent. 36 days differ by more than 2% and are flagged `divergent`. Most are 2010–2011 days where CM's value is not the last trade.
- **2013-04-11 CM error:** CM shows 82.90 while Gox closed at 124.90, so CM is wrong that day.
- **CoinDesk BPI (via Zorinaq):** identical to our Gox closes (median difference 0.000%).
- **Second-venue check:** Gox vs Bitstamp from 2012-06 to 2013-04 has a median difference of 1.05%, with 56 days over 2%. Bitstamp was the thinner market then.

### 4. Switch Gox → Bitstamp on 2013-05-01
- **Why then:** Bitstamp volume was large enough by early 2013 (440k BTC in April 2013 vs Gox's 4.7M). The Gox premium caused by its withdrawal problems starts in May 2013, with a monthly median of +1.7%. It reaches +5.6% in July, about +10% in August through October, and +12.7% in January 2014, after which Gox collapses.
- **Spread at the switch:** on 2013-05-01 Gox closed 116.38 and Bitstamp 116.75, a difference of -0.32%. The prior 6 days were all within 0.6%.
- **Effect on the 2013 top:** the top is taken from Bitstamp, with a 2013-12-04 close of 1132.01. Gox closed 1237.95 that day, about 9% higher, because of its premium.
- **Bitstamp data:** public API https://www.bitstamp.net/api/v2/ohlc/btcusd/?step=86400 (`raw/bitstamp_ohlc_daily_*.json`). It covers 2011-08-18 to today and has no missing days.
- **2015-01-06 – 01-08:** Bitstamp was halted after its hot-wallet hack and shows zero-volume candles. These days use Coin Metrics `PriceUSD`, have no high or low, and are flagged `review`.
- **Cross-check against Coin Metrics:** median difference about 0.2%. Five days exceed 2%: 2013-07-07, 2013-11-09, 2014-01-07, 2014-06-12 and 2015-01-14.
- **2015-01-14 cycle low:** Bitstamp closed 171.41 and Coin Metrics 175.64, a difference of -2.4%. Bitstamp is kept because it was the main USD exchange then and this is a real trade close. The row is flagged `divergent`.

### 5. Switch Bitstamp → Coinbase on 2015-07-20 (first Coinbase API candle)
- **Spread at the switch:** on 2015-07-20 Bitstamp closed 278.96 and Coinbase 280.00, a difference of -0.37%.
- **Why switch:** Coinbase is the largest USD spot venue and tracks the composite (Coin Metrics) more closely than Bitstamp.
  - Median absolute difference from Coin Metrics in 2017: Coinbase 0.24%, Bitstamp 0.30%.
  - Bitstamp traded 2–4% below the other venues during the Dec 2017 top. On 2017-12-17 it closed 18,953, against Coinbase 19,379 and Coin Metrics 19,250.
- **Data:** public API https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400 (`raw/coinbase_candles_daily_*.json`).
- **2017-04-15 (`anomaly`):** Coinbase shows a bad low of $0.06, which is replaced by the Bitstamp low of 1165.00.
- **Cross-checks:**
  - Coin Metrics: 13 days over 2%, flagged `divergent`. All are fast-move days (for example 2020-03-12, 2021-05-12 and 2021-05-19), where the 00:00 timing of different composites matters.
  - Bitstamp: median difference 0.03%, 29 days over 2%, mostly in 2017.
  - Kraken OHLC (last 720 days only, `raw/kraken_ohlc_daily_last720.json`): median difference 0.01%, 0 days over 2%.

### Coin Metrics
- **Use:** cross-check only, plus the 3 Bitstamp-halt days.
- **Sources:**
  - Community API: https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,ReferenceRateUSD (`raw/coinmetrics_api_btc_priceusd.json`, 2010-07-18 to 2026-11-10).
  - GitHub file: https://github.com/coinmetrics/data csv/btc.csv (`raw/coinmetrics_btc.csv`). It stops on 2026-05-23, so the API was used instead.
- **License:** CC BY-NC 4.0 (non-commercial). Only the 3 `coinmetrics` rows depend on it.
- **Trust by era:**
  - Before 2013-05 it is effectively Mt. Gox.
  - After 2013-05 it tracks Bitstamp-like prices; it does not include the Gox premium.
  - It has at least one bad value: 2013-04-11 at 82.90.
  - We trust our exchange closes over CM in 2010–2013. From 2014 onward the two agree to about 0.1–0.3% in the median.

### Realized price (`realized_price.csv`)
- **Use:** the optional gold *Realized price* line in the app (off by default).
- **What it is:** the average price at which every coin last moved on-chain (realized cap ÷ supply), the network's average cost basis.
- **Source:** Coin Metrics community API, https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur. The free tier refuses `CapRealUSD`, but serves MVRV (`CapMVRVCur` = market cap ÷ realized cap), so realized price = `PriceUSD ÷ CapMVRVCur`.
- **Range:** 2010-07-18 to 2026-11-22 (5,972 days; Coin Metrics has no MVRV before 2010-07-18). Refresh with `python3 data/fetch_realized_price.py`.
- **Checks:** 2026-11-22 comes out at $53,205.64, matching the $53.2K that Bitbo and CryptoQuant charts showed that week. The 2022–23 bear spent 179 days below it, the same count Bitbo's chart prints.
- **Note:** it is computed from Coin Metrics' own price, not from our exchange closes, so on a fast day our close can sit slightly the other side of the line from where CM's price did.
- **License:** CC BY-NC 4.0 (non-commercial), as above.

### Zorinaq / CoinDesk BPI series (`raw/zorinaq_via_jsarenik_datapoints.txt`)
- **Use:** an extra check over the whole history.
- **Date convention:** for dates up to 2025-02-06, Zorinaq's date D matches our D. From 2025-02-07 its value is the day's *open*, so its date D matches our D-1.
- **Agreement by era:**

| Era | Median difference | Days over 2% | Note |
|---|---|---|---|
| Gox | 0.000% | 9 | |
| Bitstamp | 0.54% | 116 | BPI averaged in the Gox premium |
| Coinbase to 2025-02-06 | 0.05% | 95 | |
| Coinbase from 2025-02-07 (shifted one day) | 0.009% | 0 | |

## Sanity checks (all pass; see build_log.txt)
- Dates are monotonic with no duplicates, one row per day, no missing days, no zero or negative values.
- Where high and low exist, low ≤ close ≤ high.
- **Day-over-day moves over 50%:** all six are documented above.
  - 2010-01-16: NLS formula change.
  - 2010-07-12, 07-14, 07-15 and 07-16: the BCM / Slashdot surge.
  - 2011-05-10: Gox, +53%, a real rally.

## Key points check

Columns: our close, high and low; Coin Metrics close; Bitstamp close/high/low; Kraken where available.

| Date | Close | High | Low | Source | Coin Metrics | Bitstamp C/H/L | Other |
|---|---|---|---|---|---|---|---|
| 2011-06-08 | 29.60 | 31.91 | 22.21 | mtgox | 29.03 | – (thin) | Gox top |
| 2013-11-30 | 1119.52 | 1163.00 | 1080.00 | bitstamp | 1119.30 | same | Gox 1205.80/1233.00/1150.25 |
| 2013-12-04 | 1132.01 | 1153.27 | 1052.10 | bitstamp | 1134.93 | same | Gox 1237.95/1240.00/1131.73; highest close of that cycle |
| 2015-01-14 | 171.41 | 230.89 | 152.40 | bitstamp (`divergent`) | 175.64 | same | lowest close of that cycle |
| 2017-12-17 | 19378.99 | 19891.99 | 19010.00 | coinbase | 19250.47 | 18953.00/19666.00/18465.00 | highest close was 12-16 at 19650.01 |
| 2018-12-15 | 3183.00 | 3228.69 | 3128.89 | coinbase | 3185.07 | 3179.54/3230.00/3122.28 | lowest close of that cycle |
| 2021-11-10 | 64912.20 | 69000.00 | 62800.00 | coinbase | 64756.08 | 64921.43/69000.00/62856.71 | |
| 2022-11-21 | 15760.14 | 16279.99 | 15460.00 | coinbase | 15778.02 | 15766.00/16269.00/15479.00 | |
| 2025-10-06 | 124720.09 | 126296.00 | 123115.77 | coinbase | 124824.45 | 124728.00/126272.00/123148.00 | Kraken 124766.5/126198.1/123144.1 |
| 2026-06-30 (lowest 2026 close) | 58523.93 | 60191.99 | 58056.00 | coinbase | 58525.08 | 58526.17/60184.93/58076.49 | Kraken 58531.9/60172.5/58100.0 |
| 2026-07-01 (lowest 2026 intraday low) | 59961.45 | 61287.33 | 57717.55 | coinbase | 60065.60 | 59963.46/61280.50/57734.63 | Kraken 59959.4/61270.0/57740.0 |
| 2026-11-10 (latest) | 73697.87 | 75340.23 | 72643.48 | coinbase | 73661.00 | 73697.92/75333.75/72677.46 | Kraken 73700.3/75323.5/72584.6 |

## Halvings (`btc_halvings.csv`)
- **Heights 210000, 420000, 630000 and 840000:** block timestamps (miner header time) come from the mempool.space API (`raw/mempool_block_*.json`). The block hashes were confirmed against blockstream.info (`raw/blockstream_hash_*.txt`).
  - 210000: 2012-11-28 15:24:38Z
  - 420000: 2016-07-09 16:46:13Z
  - 630000: 2020-05-11 19:23:43Z
  - 840000: 2024-04-20 00:09:27Z
- **Estimate for 1050000:** the tip was 975473 at 2026-11-11 20:45:02Z, leaving 74,527 blocks.

| Average block time over | Seconds per block | Estimated date |
|---|---|---|
| Last 2,016 blocks | 642.1 | 2028-05-18 |
| Last 20,160 blocks | 597.7 | 2028-04-10 |
| Last 52,560 blocks (about 1 year) | 603.3 | 2028-04-15 07:07Z |

  - The 1-year figure is used in the CSV, so the estimate is **about 2028-04-15**, with a range of 2028-04-10 to 2028-05-18. Calculation: 1794429902 + 74527 × 603.3 s.

## Could not reach or verify
- **web.archive.org:** refused from the shell and by WebFetch, so I could not transcribe the NLS snapshots myself. The NLS 2010 values rely on Zorinaq's transcription. To verify, open the four wetpaint snapshot URLs above in a browser.
- **api.bitcoincharts.com:** refused. GitHub mirrors (jlopp, jwilkins) were used instead; they are unchanged bitcoincharts files.
- **First BCM trade (2010-03-17) and BCM trades from 03-17 to 04-24:** no record found. The only route would be bitcointalk or archived bitcoinmarket.com pages through a browser.
- **Bitstamp's 1-minute Kaggle dataset, CryptoCompare (needs a key), Binance (HTTP 451) and Yahoo (HTTP 429):** not used.
- **CoinGecko:** limits free history to 365 days, so it was not used.
- **Licensing:**
  - The jlopp and jsarenik repos have no license file.
  - Exchange API data is subject to each exchange's terms of use.
  - Coin Metrics is CC BY-NC 4.0.
