// Cycles page: stacked panels sharing one x scale. The panels come from
// chart/panels.ts (halving → halving, or peak → peak).
import { DATA, dayAt, todayUp } from '../data/load';
import { getState, setState, type Settings } from '../state';
import { renderChart, type ChartResult } from '../chart/render';
import { fontSizeFor } from '../chart/scales';
import { rowSpecs, xLayout, type PanelSpec } from '../chart/panels';
import { measure } from '../chart/labels';
import { yearOf, fmtPriceFull } from '../chart/format';
import { T } from '../theme';
import { hideTip } from '../ui/tooltip';
import type { Page } from '../main';

// ---- hover label: each panel shows its own price and date beside the dot ------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dLong = (t: number) => { const d = new Date(t * 86400000); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
/** A small two-line card (price, then date) beside the hover dot; flips left near the right edge. */
function hoverLabel(r: { res: ChartResult }, tt: number, close: number, x: number, y: number): string {
  const { r: R, t: top, b } = r.res.plot;
  const fp = fmtPriceFull(close);
  const fd = dLong(tt);
  const w = Math.max(measure(fp, 13, 700), measure(fd, 10, 500)) + 16;
  const h = 36;
  const bx = x + 12 + w <= R - 2 ? x + 12 : x - 12 - w;
  const by = Math.max(top + 2, Math.min(b - h - 2, y - h / 2));
  return `<rect x="${bx}" y="${by}" width="${w}" height="${h}" rx="7" fill="#0b0f17" fill-opacity="0.92" stroke="#ffffff" stroke-opacity="0.14"/>` +
    `<text x="${bx + 8}" y="${by + 16}" font-size="13" font-weight="700" fill="${T.ink}">${fp}</text>` +
    `<text x="${bx + 8}" y="${by + 29}" font-size="10" font-weight="500" fill="${T.ink2}">${fd}</text>`;
}

export function mountCycles(root: HTMLElement): Page {
  let results: { spec: PanelSpec; res: ChartResult; plotEl: HTMLElement }[] = [];
  let axisEl: HTMLElement | null = null;
  let frame = 0;

  /** Chevron for the year line: points down when the row is open, right when minimized. */
  const CHEV = '<svg class="chev" viewBox="0 0 10 10" width="9" height="9" aria-hidden="true"><path d="M2.5 3.5 5 6.2 7.5 3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function structure(s: Settings): void {
    // In clean mode the year lines are hidden, so minimized rows are left out entirely.
    // Meme layout leaves minimized rows out: the grid has no room for a lone year line.
    const rows = rowSpecs(s).filter((r) => !((s.clean || s.meme) && r.min));
    const meme = s.meme && rows.length > 1;
    const shared = xLayout(s).shared && !meme;
    // The shared 0–100% axis under the last row is not drawn, to give the rows its height.
    const axis = false;
    root.className = 'page cycles' + (shared ? ' shared-axis' : '') + (meme ? ' meme' : '');
    root.style.setProperty('--n', String(rows.length));
    // Open rows share the height; a minimized row is just its year line. In the
    // meme layout the older rows sit two to a line and the last spans both columns.
    root.style.gridTemplateRows = meme
      ? Array(Math.ceil((rows.length - 1) / 2) + 1).fill('var(--rowh, minmax(0, 1fr))').join(' ')
      : rows.map((r) => (r.min ? 'auto' : 'var(--rowh, minmax(0, 1fr))')).join(' ') + (shared && axis ? ' auto' : '');
    // Cycle years: "2021 ······ 2025" above each row, start year over the chart's
    // left edge and end year over its right. Tapping it minimizes or opens the row.
    const years = s.rowyears && !s.clean;
    const lay = xLayout(s);
    /** "HALVING" on the year line, over each halving inside the row (a halving
     *  on the row's own edge is already named by the years), with a short tick down
     *  to the chart's halving line. */
    const halvings = (p: PanelSpec): string => {
      const [d0, d1] = lay.domain(p);
      const inRow = (t: number) => t > d0 + 2 && t < d1 - 2 && (!p.clip || (t >= p.clip[0] && t <= p.clip[1]));
      const mark = (t: number, label: string, cls: string, tick = '') => {
        const f = (((t - d0) / (d1 - d0)) * 100).toFixed(3);
        const at = `calc(var(--side, 0px) + (100% - var(--side, 0px)) * ${(Number(f) / 100).toFixed(5)})`;
        return `<b class="hv${cls}" style="left: clamp(calc(var(--side, 0px) + 3.2em), ${at}, calc(100% - 3.2em))">${label}</b><span class="hvtick${cls}" aria-hidden="true" style="left: ${at}${tick ? `; background: ${tick}` : ''}"></span>`;
      };
      // TODAY, in white, the same way, over the live cycle's "now" line; its tick is green or red like the line.
      const today = s.todaylabel && p.cycles.some((c) => c.live) && inRow(DATA.lastDay) ? mark(DATA.lastDay, 'TODAY', ' now', todayUp() ? T.lineBull : T.lineBear) : '';
      if (!s.hyear) return today;
      const ts = new Set<number>();
      for (const c of p.cycles) {
        if (c.startEvent !== 'Genesis') ts.add(c.start);
        ts.add(c.end);
      }
      return [...ts].filter(inRow).map((t) => mark(t, 'HALVING', '')).join('') + today;
    };
    /** Ruler (s.ruler): the year line as a baseline with a short tick at each month
     *  start and a longer one at each January, kept under the labels. */
    const ruler = (p: PanelSpec): string => {
      if (!s.ruler) return '';
      const [d0, d1] = lay.domain(p);
      const ticks: string[] = [];
      const a = new Date(d0 * 86_400_000);
      let y = a.getUTCFullYear();
      let m = a.getUTCMonth() + 1;
      for (;;) {
        if (m > 11) { m = 0; y++; }
        const t = Date.UTC(y, m, 1) / 86_400_000;
        if (t >= d1) break;
        const f = (((t - d0) / (d1 - d0)) * 100).toFixed(3);
        ticks.push(`<span class="${m === 0 ? 'y' : 'm'}" style="left:${f}%"></span>`);
        m++;
      }
      return `<span class="ruler" aria-hidden="true">${ticks.join('')}</span>`;
    };
    // Halving rows name their ends: "HALVING 2020 ··· 2024 HALVING" (the first row
    // starts at the first price, not a halving, so its start is the year alone).
    const hvWord = (p: PanelSpec, end: 'start' | 'end'): string =>
      !(s.by === 'halving' && (end === 'end' || p.cycles[0]?.startEvent !== 'Genesis')) ? ''
      : end === 'start' ? '<em class="hvw hvw0">HALVING</em> ' : ' <em class="hvw">HALVING</em>';
    root.innerHTML =
      rows
        .map(({ spec: p, n, min }, i) => {
          const head = years
            ? `<button class="pyears${s.ruler ? ' ruled' : ''}" data-row="${n}" aria-expanded="${!min}" title="${min ? 'Show' : 'Minimize'} ${yearOf(p.p0)}–${yearOf(p.p1)}">${CHEV}<span>${hvWord(p, 'start')}${yearOf(p.p0)}</span><i></i><span class="y1">${yearOf(p.p1)}${hvWord(p, 'end')}</span>${ruler(p)}${halvings(p)}</button>`
            : '';
          const wide = meme && i === rows.length - 1;
          return `<section class="panel${years ? '' : ' notitle'}${min ? ' min' : ''}${wide ? ' wide' : ''}" data-cycle="${p.key}">
            ${head}
            ${min ? '' : `<div class="plot" role="img" aria-label="${p.title}, ${p.sub}. ${p.stats}."></div>`}
          </section>`;
        })
        .join('') + (shared && axis ? '<footer class="xaxis"></footer>' : '');
    axisEl = root.querySelector('.xaxis');
  }

  // Tap a year line to minimize its row, or open it again.
  root.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest?.('button.pyears') as HTMLButtonElement | null;
    if (!b) return;
    const n = b.dataset.row!;
    const s = getState();
    const set = new Set(s.min.split('').filter(Boolean));
    if (set.has(n)) set.delete(n);
    else set.add(n);
    setState({ min: [...set].sort().join('') }, { push: true });
  });

  function draw(): void {
    const s = getState();
    const rows = rowSpecs(s).filter((r) => !r.min);
    const specs = rows.map((r) => r.spec);
    const lay = xLayout(s);
    const meme = s.meme && rows.length > 1;
    results = [];
    const plots = Array.from(root.querySelectorAll<HTMLElement>('.plot'));
    // Read all sizes first, then write, to avoid layout thrash.
    // Meme layout: sized for the half-width charts, so all five read alike.
    const fs = fontSizeFor(meme ? root.clientWidth / 2 : root.clientWidth);
    root.style.setProperty('--fs', fs + 'px');
    // Cycle bar: a strip down the left of each row; the year line above lines up with the chart beside it.
    const side = s.cyclebar && !meme && !s.clean ? Math.round(fs * 1.7 + 4) : 0;
    root.style.setProperty('--side', side + 'px');
    const sizes = plots.map((p) => p.getBoundingClientRect());
    // No price labels on the cycle panels: the chart runs to the right edge.
    const padR = 0;
    plots.forEach((plotEl, i) => {
      const spec = specs[i];
      const { width, height } = sizes[i];
      if (!spec || width < 10 || height < 10) return;
      const [x0, x1] = lay.domain(spec);
      const res = renderChart({
        uid: 'c' + spec.key,
        width: Math.floor(width),
        height: Math.floor(height),
        fs,
        x0,
        x1,
        padL: 0,
        padR,
        axisH: (lay.shared && !meme) || s.clean ? 0 : fs + 8,
        cycles: spec.cycles,
        extraPhases: spec.extraPhases,
        clip: spec.clip,
        priceFrom: spec.from,
        priceTo: spec.to,
        projection: spec.projection,
        rowLabel: { n: rows[i].n, start: spec.p0, end: spec.p1 },
        side,
        xTicks: lay.ticks(spec, Math.max(3, Math.floor(width / 110))),
        ruler: s.x === 'dates',
        s,
        mode: 'panel',
      });
      plotEl.innerHTML = res.svg;
      results.push({ spec, res, plotEl });
    });
    if (axisEl && results.length) {
      // One axis strip for all panels, positioned from the first panel's scale.
      const { res, spec } = results[0];
      const w = res.cfg.width;
      const h = fs + 9;
      const capW = measure(lay.caption, fs, 400);
      let lastEnd = -1e9;
      const labels = lay
        .ticks(spec, 0)
        .map((tk) => {
          const lw = measure(tk.label, fs, 500);
          const cx = res.X(tk.t);
          if (cx < res.plot.l - 1 || cx > res.plot.r + 1) return '';
          const x = Math.min(res.plot.r - lw, Math.max(res.plot.l, cx - lw / 2));
          if (x < lastEnd + 10) return '';
          lastEnd = x + lw;
          return `<text x="${x.toFixed(1)}" y="${fs + 2}" font-size="${fs}" font-weight="500" fill="${T.ink3}">${tk.label}</text>`;
        })
        .join('');
      const capFits = lastEnd + 16 + capW <= res.plot.r;
      axisEl.innerHTML = `<svg width="${w}" height="${h}" font-family='${T.font}'>${labels}${capFits ? `<text x="${res.plot.r}" y="${fs + 2}" text-anchor="end" font-size="${fs}" fill="${T.ink3}">${lay.caption}</text>` : ''}</svg>`;
    }
  }

  // ---- hover: one crosshair, mirrored at the same cycle day in every panel ----
  function onMove(ev: PointerEvent): void {
    const s = getState();
    if (s.clean) return;
    const plotEl = (ev.target as Element).closest?.('.plot') as HTMLElement | null;
    const hit = results.find((r) => r.plotEl === plotEl);
    if (!hit) return clearHover();
    const box = hit.plotEl.getBoundingClientRect();
    const px = ev.clientX - box.left;
    const { res, spec } = hit;
    if (px < res.plot.l || px > res.plot.r) return clearHover();
    const { x0, x1 } = res.cfg;
    let t = Math.round(x0 + ((px - res.plot.l) / (res.plot.r - res.plot.l)) * (x1 - x0));
    // Snap to the top, low and "now" markers when the pointer is close.
    const snaps = [...spec.cycles.flatMap((c) => [c.topDate, c.lowDate]), ...(spec.live ? [DATA.lastDay] : [])].filter((d) => d >= spec.from && d <= spec.to);
    let best = 9;
    for (const sn of snaps) {
      const dpx = Math.abs(res.X(sn) - px);
      if (dpx < best) { best = dpx; t = sn; }
    }
    t = Math.max(spec.x0, Math.min(spec.x1, t));
    const lay = xLayout(s);
    const rel = lay.toRel(spec, t);
    for (const r of results) {
      const tt = r === hit ? t : lay.shared ? lay.fromRel(r.spec, rel) : NaN;
      const g = r.plotEl.querySelector<SVGGElement>('.hover');
      if (!g) continue;
      if (!isFinite(tt) || tt > r.spec.x1 || tt < r.spec.x0) { g.setAttribute('visibility', 'hidden'); continue; }
      const x = r.res.X(tt);
      const line = g.querySelector('.hx')!;
      const dot = g.querySelector('.hd')!;
      line.setAttribute('x1', x.toFixed(1));
      line.setAttribute('x2', x.toFixed(1));
      line.setAttribute('stroke-opacity', r === hit ? '0.6' : '0.28');
      const d = tt >= r.spec.from && tt <= r.spec.to ? dayAt(tt) : null;
      const hl = g.querySelector('.hl');
      if (d) {
        dot.setAttribute('cx', x.toFixed(1));
        dot.setAttribute('cy', r.res.Y(d.close).toFixed(1));
        dot.setAttribute('visibility', 'inherit');
        if (hl) hl.innerHTML = hoverLabel(r, tt, d.close, x, r.res.Y(d.close));
      } else {
        dot.setAttribute('visibility', 'hidden');
        if (hl) hl.innerHTML = '';
      }
      g.setAttribute('visibility', 'visible');
    }
    // Each panel labels its own price and date (above); no floating tooltip here.
    hideTip();
  }
  function clearHover(): void {
    hideTip();
    root.querySelectorAll('.hover').forEach((g) => g.setAttribute('visibility', 'hidden'));
  }
  const onLeave = (ev: PointerEvent) => { if (ev.pointerType === 'mouse') clearHover(); };
  const onDown = (ev: PointerEvent) => {
    if (ev.pointerType !== 'mouse') {
      if ((ev.target as Element).closest?.('.plot')) onMove(ev);
      else clearHover();
    }
  };
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerleave', onLeave);

  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  });
  ro.observe(root);

  return {
    render(s) {
      clearHover();
      structure(s);
      draw();
    },
    destroy() {
      ro.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerleave', onLeave);
      clearHover();
      root.innerHTML = '';
    },
  };
}
