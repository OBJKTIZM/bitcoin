# Bitcoin Cycle Pattern

A small static web app that tests whether Bitcoin repeats one shared cycle between halvings. It rebuilds two old memes on accurate data: the ±500-day sell/buy idea and the repeating phases, here named **Bull → Bear → Floor → Recovery → Runway**.

- **Cycles** (default page): five halving cycles stacked in one column on a shared "days since cycle start" axis, with phase boxes, tops, lows, halving edges and sell/buy markers. It fits one screen with no scroll from a phone to a large monitor.
- **History**: the full price history on one zoomable chart.
- **Overlay**: cycles 1–4 rebased to 1× at their halving, with the median and range of the complete cycles.

The data and how it was built are documented in `../data/README.md` and `../data/sources.md`. The data folder sits at the top of this repo and is shared by every app in it.

## Run

Needs Node 20 or newer. Run the commands below from this folder (`epochs/`).

```bash
npm install
npm run dev        # http://localhost:5173
```

## Build

```bash
npm run build      # type-checks, then writes static files to dist/
npm run preview    # serves dist/ locally to check the build
```

The build is plain static files: `index.html`, one JS bundle, one CSS file and one font file. The CSV and JSON files are compiled into the bundle, so the app always has the full history to draw. Its one network request is the live price update (below).

## Deploy

Publish the `dist/` folder on any static host. Asset paths are relative (`base: './'`), so it works at a domain root or under a sub-path.

| Host | Build command | Output folder |
| --- | --- | --- |
| Cloudflare Pages | `npm run build` | `dist` |
| Netlify | `npm run build` | `dist` |
| GitHub Pages | `npm run build`, then publish `dist/` (a `gh-pages` branch or a Pages workflow) | `dist` |

`../data/` must be present at build time, because the app imports the files from it.

## Live prices

On load, the app fetches Coinbase BTC-USD daily candles (UTC days, `api.exchange.coinbase.com`, no key, open to browsers) for every day after the last finished row of `btc_daily.csv`, up to today, and redraws with them (`src/data/live.ts`, merged by `applyLive()` in `src/data/load.ts`). Today's row is flagged `partial`. It fetches again when the price chip is tapped and when the app comes back into view after 10 minutes or more.

The chip sits in the header beside the tools (a slim strip under the charts below 720px wide): green dot and the fetch time when live; grey dot and the last built-in date when Coinbase can't be reached (offline, or a host that blocks outside requests, such as a claude.ai artifact). Then the app shows the built-in data.

If live days set a lower low for the running cycle, its low moves there, and the projected Floor, Recovery and Runway are redrawn from it with the median lengths in `summary.json` (108 and 85 days). `derived/` itself is only rebuilt by `compute_cycles.py`.

`npm run prices` brings `btc_daily.csv` itself up to today from the same Coinbase endpoint (it re-pulls a `partial` last row and never touches older rows). Rebuild afterwards so the built-in fallback is current.

## Refresh the data

The app never edits data files. To update them:

```bash
cd ../data
python3 compute_cycles.py           # rebuilds derived/
python3 fetch_realized_price.py     # refreshes realized_price.csv (Coin Metrics, network)
cd ../epochs
npm run check                       # cross-checks the files against each other
npm run build
```

No code change is needed: new rows, a moved phase boundary or a new H5 estimate are picked up from the files. Two things the app reads that are easy to miss:

- The H5 estimate band comes from the text `range YYYY-MM-DD to YYYY-MM-DD` in the `source` column of `btc_halvings.csv`. If that wording changes, the band is not drawn.
- The Buy-line and sell-marker settings were removed from the app; `derived/offsets.csv` is still part of the data and still sets the 534-day sell offset used for the projected peak.

## Three ways to cut the cycles

The Cycles page has three views, switched with **Cut cycles by** in the settings or `?by=` in the URL. Both draw the same data.

- **Halving → halving** (`by=halving`): one panel per halving cycle, reading Bull, Bear, Floor, Recovery, Runway. The shared axis is days since the cycle start.
- **Bull → next bull** (`by=nextbull`): each row is a halving cycle plus the Bull run that follows it, up to that Bull's top. Rows open with a Bull and close with the next one, so the closing Bull of one row is the opening Bull of the row below. It shows what each buy zone led into.
- **Bear → bull** (`by=peak`, the default): each panel runs from one cycle top to the next, reading Bear, Floor, Recovery, Runway, the halving, then Bull. The shared axis is days since the opening top, and each title gives the peak-to-peak length. Each panel shows 18 days of context before its opening top and after its closing top.

In the bull → next bull and bear → bull views the last panel is the live cycle, ending at a projected next top. There is no data after the next halving, so the closing Bull box is the app's own projection: the H5 estimate plus the best-fit sell offset (534 days). Like every projected box, it uses the normal phase color and is marked only by the word "projected" in its label.

## The x-axis

The Cycles page can line its panels up four ways (**X-axis** in the settings, `?x=` in the URL):

- `days`: days since each panel's start, on one shared scale. Shorter cycles end early. The first panel opens in July 2010, 864 days before H1, so it is the shortest; the others run 1,319 to 1,456 days.
- `halving`: days from the halving, on one shared scale. Panels are right-aligned on the halving that ends them (in the bear → bull view, on the halving inside them), so the buy marker falls on the same spot in every panel.
- `pct` (the default): percent of the cycle. Every panel is stretched to full width, which makes cycles of different lengths comparable but means a day is not the same width in every panel.
- `dates`: each panel has its own calendar axis and fills the full width.

## Three display choices that differ from the data files

All are drawn by the app only; nothing in `../data/` is changed.

- **Floor, Recovery and Runway are drawn as one green "Buy Bitcoin" box by default.** It runs from the low to the next halving, using the Floor start and Runway end dates from `phases.csv` unchanged, so the chart reads Bull, Bear, Buy Bitcoin. Turn the **“Buy Bitcoin” box** switch off, or add `?buyzone=0`, to see all five phases. The name is the meme's, not advice.

- **Halvings view.** Every zone gets its big %: the Bull from the halving to the top, the Bear from the top to the bottom, and the Buy zone from the bottom to the next halving (or to today's price while it runs). Each row's year line reads HALVING 2020 ··· 2024 HALVING.
- **Next bull view** rows end at the next top, with nothing of the Bear after it.
- **Cycle bar by default.** A dark strip down the left of each row reads CYCLE 1 … CYCLE 5, top to bottom; the year line above starts where the chart starts. Turn **Cycle bar** off in settings, or add `?cyclebar=0`.
- **Key prices in colour.** Each Bear's top is labelled in red beside its dot, each bottom in green, and a top at the end of a row (the Bull's top) in green to the left of its dot. Tops and bottoms have one dot each. Other prices stay white.
- **Toolbar at the bottom.** LOG/LIN on the left, Bear → Bull · Halvings · Next bull in the centre, the live price and settings on the right. The meme layout moved into settings (**Meme layout**).
- **Death cross (off by default).** Turn on **Death cross** in settings, or add `?cross=1`, to draw the 50-day average (blue) and the 200-day (white), with a red ring and DEATH where the 50-day falls below the 200-day and a gold ring and GOLDEN where it rises back above (`crosses` in `src/data/load.ts`; 26 crosses from 2011 to now). Labels are left off where they would overlap.
- **Ruler year lines by default.** The line above each row is a ruler: a baseline with a short tick at each month and a longer one each January, all below the text, with only the start and end years labelled (plus HALVING and TODAY). Turn **Ruler** off in settings, or add `?ruler=0`, for the dotted line.
- **Coloured line by default.** The price line is red in the Bear and green in the Buy zone and Bull (`lineBear` / `lineBull` in `src/theme.ts`). Turn **Coloured line** off in settings, or add `?zoneline=0`, for a white line.
- **Big % by default.** The phase % figures are large and bold with no outline: the Bear's in its zone's bottom-left corner, the Bull's in its bottom-right corner, and the Bull counts the whole run from the cycle low to the top (the previous cycle's low, where the Buy zone starts), so the 2021 row reads +717% ($15.5k → $126k). The Buy zone has no figure in this mode. Turn **Big %** off in settings, or add `?bigpct=0`, for the smaller centred Bear, Buy and Bull figures (Bull from the halving).
- **Buy and Bull are one green by default.** Under the price line the Buy box (or Floor, Recovery and Runway) is a deep green and the Bull after it a brighter green of the same hue, with a short fade between them centred on the halving line. Each box is drawn as a left-to-right gradient over its own slice of the ramp (`GREEN_RAMP` and `RAMP_SPAN` in `src/theme.ts`), so the two boxes meet on the same colour at the halving. Above the line both boxes are one flat green (`GREEN_FLAT`), with no gradient. Turn **Green ramp** off in More settings, or add `?greens=0`, for the old orange Buy box and flat green Bull.

- **The first panel opens in July 2010, not at genesis.** It starts on the first trade-based price, the day after the last `quoted`, `interpolated` or `sparse` row, so the empty 2009 span and the dotted early prices are left out and the panel starts at its left edge like the others. Its Bull box is the part of the `phases.csv` Bull box from that day on. The History page still shows everything back to 2009.
- **The live cycle is drawn as "still in Bear" by default.** The Bear box runs from the top to the last data day, and Floor, Recovery and Runway are shown as not yet reached, split evenly across the time left to the next halving. `phases.csv` says something different (Bear and Floor provisional, Recovery in progress); the app no longer offers that alternative view. Complete cycles always follow `phases.csv` exactly.

## The simulated 200-day average

With **200-day avg** and **Next peak** both on, the 200-day average continues past the last data day as a dashed line, up to the projected $250k peak (the 2028 halving estimate plus the 534-day sell offset). Its end gets a white dot with its value ("$214k"), like the other price dots; the $250k peak itself is not drawn. It is an illustration, not a forecast:

1. Each of the last three full cycles is taken from the same number of days after its top as today is after the live top (about the cycle low), up to its next top.
2. Each is rescaled in time and in log price to run from today's close to $250k on the projected peak date, and the median of the three is smoothed over 45 days. That is the simulated price path.
3. The 200-day average is computed over the last 199 real closes followed by that path (`simulateMA` in `src/data/load.ts`).

With the data to 2026-11-17 it gives about $214k on the peak date. The average does not reach $250k: it lags the price, and at past tops it sat 16% to 84% of the peak price. The History page's tooltip shows the simulated value for any future day.

## Chart labels

Each Cycles row is labelled lightly, so the price line stays the focus:

- **Years:** the year the row starts sits over its left edge and the year it ends over its right, joined by a dotted line (**Cycle years**).
- **Days:** a hairline across the top of each zone with the day count in a gap in the middle, in the zone's colour: Bear and Bull span their phase (**Bear & Bull days**), the Buy zone's runs from the low to the next halving (**Low → halving**).
- **%:** a bold figure low in each zone, each phase's own move (**Phase %**): Bear top → low (low so far while it runs), Buy low → halving, Bull halving → top. A zone that has not started yet shows none.
- **Halving:** a solid white line in the chart, named on the row's year line: "HALVING" breaks the dotted line right over it, with a short tick down to the chart (hidden while the row is minimized) (**Halving label**, needs Cycle years). A halving on a row's own edge (Halving rows) is not labelled: the years above the row name it.
- **Price line:** thinner on the Cycles rows than on History.
- **Tops and lows:** the line is drawn from daily closes, but each cycle's top and low are intraday prices, so a thin wick runs from that day's close to the dot (most visible on the 2026 low: it closed at $60,086 after trading down to $55,106). The live cycle's low label always shows.
- **Today:** the live cycle has a white line of round dots on today's date, a white dot on today's price, and the price itself (e.g. $60,177) in a small dark card near the top of the line. TODAY sits on the row's year line above, with a white tick.

## The current cycle: low taken as the bottom

**Low is the bottom** (on by default, in More settings) takes the current cycle's lowest price so far as its bottom: $55,106 intraday on 2026-11-21. The Bear ends there at −56%, and the orange Buy zone is under way from the low, with its gain so far (+9% at $59,971 on 2026-11-24) and its days to the 2028 halving estimate. If a lower low comes, the data refresh moves the bottom with it. Off keeps the Bear running to today, as before. In the URL: `?bottom=0`.

## Meme layout

The grid button in the top bar (or `?meme=1`) switches the Cycles page to a meme layout: the older cycles as a 2 × 2 grid, the current cycle full width along the bottom. Each chart keeps its year line, HALVING label, day spans and % figures, and gets its own small axis; the font is sized for the half-width charts so all five read alike. Minimized rows are left out of the grid. The PNG export follows the same layout when it is on.

## Minimizing rows

Each row's year line (2021 ········ 2025) is also its minimize button. Tap it and the row folds down to just that line, with the chevron turned sideways; tap it again to open it. The rows still open share the screen, keep their own year lines and the same x-axis, and the PNG export shows only the open rows. The choice is in the URL as `?min=123` (rows 1–3 minimized, counted from the top) and is kept when you switch how cycles are cut. Turning **Cycle years** off hides the year lines and opens every row.

## Realized price

**Realized price** (off by default) draws Bitcoin's realized price as a gold line on every chart: the average price at which every coin last moved on-chain, so roughly what the network paid for its coins on average. Wherever the close was under it, the gap between the two lines is shaded gold. The History page's tooltip gives its value and how far price is above or below it.

- **Data:** `../data/realized_price.csv`, from Coin Metrics' free community API, as price ÷ MVRV (the free tier has no realized cap itself; see `../data/sources.md`). Daily from 2010-07-18. Refresh with `python3 ../data/fetch_realized_price.py`.
- **Scale:** with the line on, each row's price scale stretches down to keep the line in view, since in a Bull, and in the current cycle so far, it runs below every close.
- **What it shows:** every bear market up to 2022–23 closed below it for a while (152 days in 2011–12, 304 in 2014–15, 134 in 2018–19, 179 in 2022–23, plus 6 days in the March 2020 crash). As of 2026-11-22 the current one has not: price $61.1k against a realized price of $53.2k.

## Settings and URLs

The top bar holds the Cycles row switch (Bear → Bull, Halving, Next bull), the LOG/LIN price scale and the gear. The gear opens the display settings, which also hold the page switch (Cycles, History, Overlay); on History and Overlay a "← Cycles" button in the top bar leads back. Every setting is stored in the URL query string, and only non-default values are written, so the default view has a bare URL.

| Key | Values | Default |
| --- | --- | --- |
| `view` | `cycles`, `history`, `overlay` | `cycles` |
| `by` | `halving`, `nextbull`, `peak` (how the Cycles page cuts panels) | `peak` |
| `boxes` | `1`, `0` (phase boxes) | `1` |
| `blackbg` | `1`, `0` (Black background: the tinted phase boxes are painted black; only the brighter fill under the price line keeps its colour; needs `boxes=1`) | `0` |
| `labels` | `1`, `0` (phase labels) | `1` |
| `buyzone` | `1`, `0` (merge Floor, Recovery and Runway into "Buy Bitcoin") | `1` |
| `hyear` | `1`, `0` (a small black box reading HALVING on each halving line, the price line running through it, on the Cycles panels; halving lines and the line at the end of each Bear are drawn near-black, today's line on the live cycle in red) | `1` |
| `hhoriz` | `1`, `0` (halving box laid flat along the bottom of the chart, in the Bull, left edge on the halving line, instead of vertical; needs `hyear=1`) | `1` |
| `x` | `days`, `halving`, `pct`, `dates` (see "The x-axis" below) | `pct` |
| `y` | `log`, `linear` | `log` |
| `c0` | `1`, `0` (Cycle 0 panel) | `1` |
| `phasebox` | `1`, `0` (Phase %: a box per phase with its name; Bear adds its drop from top to low, Bull its full gain from the previous Bear's low to its top, the Buy zone gets no box; needs `labels=1`) | `1` |
| `beartiers` | `off`, `three`, `balanced`, `crashes` (Bear breakdown: `three` = each Bear shaded in three tiers split at the two biggest relief rallies, with a floor-price box per tier; `balanced` = three tiers split at the two biggest crashes that set a new low, each floor at least 8% under the last; `crashes` = a line at every sharp drop, about nine per Bear, threshold 20% loosening to 10%, with the drop size; needs `boxes=1`) | `off` |
| `bestbuys` | `1`, `0` (Best buys: dots on the five deepest dips inside each Buy zone. The lowest one is red, the rest plain; the Bear low keeps its dot either way) | `0` |
| `pricedots` | `1`, `0` (Price dots: a dot with its price at each row's first and last day and on each halving. Every priced dot on the Cycles page is white and the same size) | `1` |
| `lowdays` | `1`, `0` (Low → halving: a thin dashed Buy-orange measuring line with end caps in the title-box row across the Buy zone, from each Bear low to the next halving, with the number of days in a black box in the middle, for example 516 DAYS) | `1` |
| `phasedays` | `1`, `0` (Bear & Bull days: a dotted measuring line with its day count across each Bear, top to low, and each Bull, halving to top; the live row's Bear runs to today and its Bull to the projected peak) | `1` |
| `rowyears` | `1`, `0` (Cycle years: the years each row runs, like 2011 – 2013, in a full-height black bar in a margin on the row's left, outside the chart; the live row ends at the projected peak's year) | `1` |
| `todaylabel` | `1`, `0` (Today label: TODAY on the live row's year line, over the white dotted "today" line) | `1` |
| `ma` | `1`, `0` (200-day moving average line on every chart) | `0` |
| `rp` | `1`, `0` (Realized price: gold on-chain average-cost line on every chart, shaded where price is below it) | `0` |
| `quality` | `1`, `0` (dotted low-confidence data) | `1` |
| `clean` | `1`, `0` (clean mode) | `0` |
| `range` | `YYYY-MM-DD_YYYY-MM-DD` (History zoom window) | full history |
| `bottom` | `1`, `0` (Low is the bottom: the current cycle's low so far ends its Bear and starts the Buy zone) | `1` |
| `meme` | `1`, `0` (Meme layout: older cycles 2 × 2, current cycle full width below) | `0` |
| `min` | row numbers top to bottom, e.g. `123` (Cycles rows minimized; set by tapping a row's year line) | none |

The default Cycles view is bear → bull rows on a percent axis, with the Bull, Bear and Buy boxes, a name and % change on each phase, best-buy dots, price dots, a flat HALVING box on each halving line, the low → halving day count, cycle years and a TODAY label. The settings panel holds only these switches plus the Page, X-axis and Bear breakdown controls. The History page always shows its gridlines and halving labels.

Examples: `?by=halving&x=days` (halving rows on the shared day axis), `?beartiers=crashes` (a line at every sharp Bear drop), `?clean=1`, `?view=history&range=2020-01-01_2024-06-30`.

Clean mode hides the header, the settings and all text, and leaves the boxes, the price line, the top/low dots, the halving edges and any sell/buy lines. Tap anywhere or press Esc to leave it. The settings drawer can also export the clean Cycles page as a PNG at 1080×1350 or 1920×1080.

Cycles page hover: one crosshair runs through all five charts at the same cycle day, and each row splits its readout three ways: the date in small grey text on the row's year line, the day count riding in the days bar of the section under the crosshair (DAY 213 in place of 377 DAYS), and the close in a small dark box centred above the dot. Click a chart (or tap, on a phone) to hide the readouts; click again to bring them back. On a phone, drag to move the crosshair. The History and Overlay pages keep the full tooltip.

History page controls: scroll or pinch to zoom, drag to pan, drag the range brush under the chart, double-click to reset. With the chart focused, the arrow keys pan, `+` and `-` zoom and `0` resets.

## Checks

```bash
npm run check      # data files agree with each other, plus spot-checks of known dates and prices
```

## Code layout

```
index.html
src/
  main.ts            boot, page switching, clean mode
  state.ts           settings, defaults, URL query read/write
  theme.ts           colors and font
  data/load.ts       parses the CSV/JSON files into typed cycles, phases, offsets
  chart/render.ts    the chart renderer used by both the Cycles panels and History
  chart/labels.ts    text measuring and label collision avoidance
  chart/panels.ts    what each Cycles panel shows, for both views
  chart/scales.ts    shared day axis, calendar ticks, type scale
  chart/format.ts    "$69k", dates, percentages
  pages/cycles.ts    five-panel page
  pages/history.ts   full history with zoom, pan, brush
  pages/overlay.ts   rebased overlay
  ui/                header, settings drawer, tooltip, PNG export
scripts/
  check-data.mjs  refresh-prices.mjs
```

Colors: Bull is green, Bear is red and "Buy Bitcoin" is Bitcoin orange (`#f7931a`). In the five-phase view the buy zone splits into an orange ramp: dark Floor, Bitcoin-orange Recovery, light amber Runway. Neighbouring colors were checked for separation under protanopia and deuteranopia simulation, which is why the green leans slightly teal and the red slightly crimson. All of them are set in `src/theme.ts`.

## Not built

Two stretch goals are not implemented: live rule sliders (a port of `compute_cycles.py`) and the optional "fetch latest price" button.
