// Settings panel. Built to be used with the chart still in view: on a phone it
// is a bottom sheet over the lower half of the screen and the charts stay
// scrollable above it; on a wider screen it sits on the right and the chart
// narrows beside it. Nothing dims the chart, so every change shows at once.
//
// Layout: the settings in everyday use come first, as short segmented
// controls and tap-to-toggle pills. Everything else is folded into "More".
// Explanations live in each control's tooltip (title), not on screen.
import { exportPng } from './export';
import { DEFAULTS, getState, setState, type Settings } from '../state';

type Seg = { kind: 'seg'; key: keyof Settings; label: string; opts: [string, string, string?][] };
type Pill = { kind: 'pill'; key: keyof Settings; label: string; tip: string; needs?: (s: Settings) => boolean };

const PAGE: Seg = { kind: 'seg', key: 'view', label: 'Page', opts: [['cycles', 'Cycles', 'Rows of cycles, one per row'], ['history', 'History', 'The whole price history on one chart'], ['overlay', 'Overlay', 'Every cycle laid over the others']] };

const VIEW: Seg[] = [
  { kind: 'seg', key: 'x', label: 'X-axis', opts: [['pct', '%', 'Every row stretched to full width'], ['dates', 'Dates', 'Each row has its own calendar'], ['days', 'Days', 'One shared day scale from each row’s start'], ['halving', 'Halving', 'Rows line up on the halving']] },
];

// Settings in everyday use, in the order they matter on screen (all but Realized price and Best buys on by default).
const SHOW: Pill[] = [
  { kind: 'pill', key: 'labels', label: 'Phase labels', tip: 'Bull, Bear and Buy names on each box' },
  { kind: 'pill', key: 'phasebox', label: 'Phase %', tip: 'Each phase’s own % move, low in its zone: Bear top → low, Buy low → halving, Bull halving → top', needs: (s) => s.labels },
  { kind: 'pill', key: 'bigpct', label: 'Big %', tip: 'Large Bear and Bull % in the bottom corners; Bull counted from the cycle low to the top; no Buy %', needs: (s) => s.labels && s.phasebox },
  { kind: 'pill', key: 'bestbuys', label: 'Best buys', tip: 'Dots on the five deepest dips inside each Buy zone (the lowest one in red)' },
  { kind: 'pill', key: 'pricedots', label: 'Price dots', tip: 'The price at each row’s start and end (and on each halving, with Halving price on)' },
  { kind: 'pill', key: 'hprice', label: 'Halving price', tip: 'A dot and the price where the line crosses each halving', needs: (s) => s.pricedots },
  { kind: 'pill', key: 'hyear', label: 'Halving label', tip: 'HALVING on the row’s year line, over the halving line', needs: (s) => s.rowyears },
  { kind: 'pill', key: 'lowdays', label: 'Low → halving', tip: 'A hairline from each Bear low to the next halving, with the number of days' },
  { kind: 'pill', key: 'phasedays', label: 'Bear & Bull days', tip: 'A hairline with the number of days across the top of each Bear and each Bull' },
  { kind: 'pill', key: 'rowyears', label: 'Cycle years', tip: 'The year each row starts and ends, above it: 2021 ··· 2025. Tap it to minimize or open the row' },
  { kind: 'pill', key: 'cyclebar', label: 'Cycle bar', tip: 'A bar down the left of each row: CYCLE 1, 2, 3 … from the top' },
  { kind: 'pill', key: 'ruler', label: 'Ruler', tip: 'The year line as a ruler: a tick for each month, a longer one each January. Off: a dotted line', needs: (s) => s.rowyears },
  { kind: 'pill', key: 'todaylabel', label: 'Today label', tip: 'TODAY in small red capitals up the live row’s red line' },
  { kind: 'pill', key: 'proj', label: 'Next peak', tip: 'Runs the 200-day average on to the projected $250k peak (dashed), with its end value in green' },
  { kind: 'pill', key: 'zoneline', label: 'Coloured line', tip: 'Price line red in the Bear and green in the Buy zone and Bull (off: white)' },
  { kind: 'pill', key: 'meme', label: 'Meme layout', tip: 'Older cycles two to a row, the current cycle full width below' },
  { kind: 'pill', key: 'cross', label: 'Death cross', tip: 'The 50-day (blue) and 200-day (white) averages, with a red mark at each death cross (50-day falls below the 200-day) and a gold mark at each golden cross (it rises back above)' },
  { kind: 'pill', key: 'ma', label: '200-day avg', tip: 'Average close of the last 200 days (faint white line). With Next peak on, a dashed simulated path runs on to the projected peak' },
  { kind: 'pill', key: 'rp', label: 'Realized price', tip: 'The average price every coin last moved at on-chain (gold line). Shaded where price fell below it' },
];

const MORE_SEGS: Seg[] = [
  { kind: 'seg', key: 'beartiers', label: 'Bear', opts: [['off', 'Off'], ['three', '3 tiers', 'Three crash waves, split at the biggest relief rallies'], ['balanced', 'Balanced', 'The two biggest crashes that set a new low'], ['crashes', 'Crashes', 'A line at every sharp drop']] },
];

const MORE_PILLS: Pill[] = [
  { kind: 'pill', key: 'boxes', label: 'Phase colours', tip: 'The coloured phase boxes behind the price' },
  { kind: 'pill', key: 'blackbg', label: 'Black background', tip: 'Paint the tinted phase boxes black; only the fill under the price line keeps its colour', needs: (s) => s.boxes },
  { kind: 'pill', key: 'buyzone', label: 'Merge Buy zone', tip: 'Off splits it into Floor, Recovery and Runway' },
  { kind: 'pill', key: 'greens', label: 'Green ramp', tip: 'Buy zone deep green, Bull brighter green, fading into each other at the halving. Off: orange Buy zone, flat green Bull', needs: (s) => s.boxes },
  { kind: 'pill', key: 'bottom', label: 'Low is the bottom', tip: 'Treat the current cycle’s lowest price so far as its bottom: the Bear ends there and the Buy zone has begun. Off keeps the Bear running to today' },
  { kind: 'pill', key: 'c0', label: 'First cycle', tip: 'Show the 2010–2012 row (Halving rows only)', needs: (s) => s.by !== 'peak' },
  { kind: 'pill', key: 'quality', label: 'Dotted early data', tip: 'Dotted line for the unreliable 2009–2010 prices' },
];

const segHtml = (c: Seg) =>
  `<div class="ctl"><span class="lbl">${c.label}</span><div class="seg" role="radiogroup" aria-label="${c.label}">${c.opts
    .map(([v, l, tip]) => `<button role="radio" data-key="${c.key}" data-val="${v}"${tip ? ` title="${tip}"` : ''}>${l}</button>`)
    .join('')}</div></div>`;
const pillsHtml = (ps: Pill[]) =>
  `<div class="pills">${ps.map((p) => `<button class="pill" role="switch" data-key="${p.key}" title="${p.tip}">${p.label}</button>`).join('')}</div>`;

export function mountDrawer(el: HTMLElement): { open(): void; close(): void; isOpen(): boolean; update(s: Settings): void } {
  el.innerHTML = `
    <aside class="sheet" role="dialog" aria-label="Display settings" aria-modal="false">
      <header>
        <h2>Display</h2>
        <button class="txt" data-act="reset" title="Back to the default layout">Reset</button>
        <button class="icon" data-act="close" aria-label="Close settings">✕</button>
      </header>
      <div class="body">
        ${segHtml(PAGE)}
        ${VIEW.map(segHtml).join('')}
        <div class="ctl"><span class="lbl">Show</span>${pillsHtml(SHOW)}</div>
        <details class="more">
          <summary>More<span class="changed" data-more-count></span></summary>
          ${MORE_SEGS.map(segHtml).join('')}
          <div class="ctl extras"><span class="lbl">Extras</span>${pillsHtml(MORE_PILLS)}</div>
        </details>
        <div class="actions">
          <button class="btn primary" data-act="clean" title="Hide everything but the chart; tap or Esc to leave">Clean</button>
          <button class="btn" data-act="copy" title="Every setting is saved in the link">Copy link</button>
          <button class="btn" data-act="png" data-w="1080" data-h="1350" title="Clean Cycles page as a 1080 × 1350 PNG">PNG 4:5</button>
          <button class="btn" data-act="png" data-w="1920" data-h="1080" title="Clean Cycles page as a 1920 × 1080 PNG">PNG 16:9</button>
        </div>
      </div>
    </aside>`;

  const all = [...SHOW, ...MORE_PILLS];
  const moreKeys = [...MORE_SEGS.map((c) => c.key), ...MORE_PILLS.map((p) => p.key)];

  const api = {
    open() {
      el.classList.add('open');
      document.body.classList.add('panel-open');
    },
    close() {
      el.classList.remove('open');
      document.body.classList.remove('panel-open');
    },
    isOpen: () => el.classList.contains('open'),
    update(s: Settings) {
      el.querySelectorAll<HTMLButtonElement>('.seg button').forEach((b) => {
        const on = String(s[b.dataset.key as keyof Settings]) === b.dataset.val;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
      });
      el.querySelectorAll<HTMLButtonElement>('.pill').forEach((b) => {
        const k = b.dataset.key as keyof Settings;
        b.setAttribute('aria-checked', String(!!s[k]));
        const p = all.find((x) => x.key === k);
        b.classList.toggle('dim', !!p?.needs && !p.needs(s));
      });
      // How many settings under "More" differ from the default, so a change
      // hidden in the folded section is not forgotten.
      const n = moreKeys.filter((k) => s[k] !== DEFAULTS[k]).length;
      (el.querySelector('[data-more-count]') as HTMLElement).textContent = n ? ` · ${n} changed` : '';
    },
  };

  el.addEventListener('click', (ev) => {
    const t = ev.target as Element;
    const act = (t.closest('[data-act]') as HTMLElement | null)?.dataset.act;
    if (act === 'close') return api.close();
    if (act === 'clean') { api.close(); return setState({ clean: true }); }
    if (act === 'reset') return setState({ ...DEFAULTS, view: getState().view });
    if (act === 'png') {
      const b = t.closest('[data-act]') as HTMLElement;
      void exportPng(Number(b.dataset.w), Number(b.dataset.h));
      return;
    }
    if (act === 'copy') {
      const btn = t.closest('[data-act]') as HTMLButtonElement;
      navigator.clipboard?.writeText(location.href).then(
        () => { btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = 'Copy link'), 1400); },
        () => { btn.textContent = 'Use address bar'; setTimeout(() => (btn.textContent = 'Copy link'), 2000); },
      );
      return;
    }
    const seg = t.closest('.seg button') as HTMLButtonElement | null;
    if (seg) return setState({ [seg.dataset.key!]: seg.dataset.val } as Partial<Settings>, seg.dataset.key === 'view' ? { push: true } : undefined);
    const pill = t.closest('.pill') as HTMLButtonElement | null;
    if (pill) {
      const k = pill.dataset.key as keyof Settings;
      return setState({ [k]: !getState()[k] } as Partial<Settings>);
    }
  });
  api.update(getState());
  return api;
}
