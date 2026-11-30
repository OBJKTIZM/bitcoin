// Cycles page: stacked panels sharing one x scale. The panels come from
// chart/panels.ts (halving → halving, or peak → peak).
import { DATA, dayAt } from '../data/load';
import { getState, setState, type Settings } from '../state';
import { renderChart, type ChartResult, type DaySpan } from '../chart/render';
import { fontSizeFor } from '../chart/scales';
import { rowSpecs, xLayout, type PanelSpec } from '../chart/panels';
import { measure } from '../chart/labels';
import { yearOf, fmtPriceFull } from '../chart/format';
import { T } from '../theme';
import { hideTip } from '../ui/tooltip';
import type { Page } from '../main';

// ---- hover: the readout is split three ways ------------------------------------
// The date sits on the row's year line, the day count rides in the days bar of the
// section under the crosshair ("DAY 210"), and the price sits in a small dark box
// centred above the dot. A click (or tap) hides them all; another brings them back.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dLong = (t: number) => { const d = new Date(t * 86400000); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
const f1 = (n: number) => n.toFixed(1);
/** Today's price in a dark box centred above the dot (below it when there is no room). */
function priceBox(r: { res: ChartResult }, close: number, x: number, y: number, fs: number): string {
  const { l, r: R, t: top } = r.res.plot;
  const s0 = r.res.spans[0];
  const ceil = s0 ? s0.y + s0.fsd / 2 + 4 : top + 2;
  const fp = fmtPriceFull(close);
  const w = measure(fp, fs, 700) + 16;
  const h = fs + 11;
  const bx = Math.max(l + 2, Math.min(R - w - 2, x - w / 2));
  let by = y - h - 10;
  if (by < ceil) by = y + 10;
  return `<rect x="${f1(bx)}" y="${f1(by)}" width="${f1(w)}" height="${f1(h)}" rx="7" fill="#0b0f17" fill-opacity="0.92" stroke="#ffffff" stroke-opacity="0.14"/>` +
    `<text x="${f1(bx + w / 2)}" y="${f1(by + h / 2 + fs * 0.36)}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${T.ink}">${fp}</text>`;
}
/** The days bar for the section under the crosshair: its hairline with "DAY n" riding at the crosshair. */
function dayRider(sp: DaySpan, t: number, x: number): string {
  const label = `DAY ${Math.round(t - sp.t0)}`;
  const w = measure(label, sp.fsd, 650) + 10;
  const lx = Math.max(sp.xa, Math.min(sp.xb - w, x - w / 2));
  const st = `stroke="${sp.ink}" stroke-opacity="0.55" stroke-width="0.75"`;
  const tk = `stroke="${sp.ink}" stroke-opacity="0.75" stroke-width="0.75"`;
  const ln = (a: number, b: number) => (b - a > 1 ? `<line x1="${f1(a)}" x2="${f1(b)}" y1="${f1(sp.y)}" y2="${f1(sp.y)}" ${st}/>` : '');
  return ln(sp.xa, lx - 2) + ln(lx + w + 2, sp.xb) +
    `<line x1="${f1(sp.xa)}" x2="${f1(sp.xa)}" y1="${f1(sp.y - 2.5)}" y2="${f1(sp.y + 2.5)}" ${tk}/><line x1="${f1(sp.xb)}" x2="${f1(sp.xb)}" y1="${f1(sp.y - 2.5)}" y2="${f1(sp.y + 2.5)}" ${tk}/>` +
    `<text x="${f1(lx + w / 2)}" y="${f1(sp.y)}" dy="0.35em" text-anchor="middle" font-size="${sp.fsd}" font-weight="650" fill="${sp.ink}">${label}</text>`;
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
      // TODAY, in white, the same way, over the live cycle's "now" line; its tick is white like the line.
      const today = s.todaylabel && p.cycles.some((c) => c.live) && inRow(DATA.lastDay) ? mark(DATA.lastDay, 'TODAY', ' now', T.ink) : '';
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
            ? `<button class="pyears${s.ruler ? ' ruled' : ''}" data-row="${n}" aria-expanded="${!min}" title="${min ? 'Show' : 'Minimize'} ${yearOf(p.p0)}–${yearOf(p.p1)}">${CHEV}<span>${hvWord(p, 'start')}${yearOf(p.p0)}</span><i></i><span class="y1">${yearOf(p.p1)}${hvWord(p, 'end')}</span>${ruler(p)}${halvings(p)}<b class="hvdate" aria-hidden="true"></b></button>`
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
  let shown = true; // a click or tap on a chart hides the readouts; another brings them back
  function onMove(ev: PointerEvent): void {
    const s = getState();
    if (s.clean || !shown) return clearHover();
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
    const fs = parseFloat(root.style.getPropertyValue('--fs')) || 13;
    for (const r of results) {
      const tt = r === hit ? t : lay.shared ? lay.fromRel(r.spec, rel) : NaN;
      const g = r.plotEl.querySelector<SVGGElement>('.hover');
      const dateEl = r.plotEl.parentElement?.querySelector<HTMLElement>('.hvdate') ?? null;
      r.plotEl.querySelectorAll('[data-span]').forEach((e) => e.removeAttribute('visibility'));
      if (!g) continue;
      if (!isFinite(tt) || tt > r.spec.x1 || tt < r.spec.x0) { g.setAttribute('visibility', 'hidden'); dateEl?.classList.remove('on'); continue; }
      const x = r.res.X(tt);
      const line = g.querySelector('.hx')!;
      const dot = g.querySelector('.hd')!;
      const hl = g.querySelector('.hl')!;
      // The crosshair starts under the days bar, so it never runs through the DAY label.
      const s0 = r.res.spans[0];
      line.setAttribute('y1', f1(s0 ? s0.y + s0.fsd / 2 + 3 : r.res.plot.t));
      line.setAttribute('x1', f1(x));
      line.setAttribute('x2', f1(x));
      line.setAttribute('stroke-opacity', r === hit ? '0.6' : '0.35');
      let extra = '';
      // Days: the section under the crosshair swaps its total for a riding DAY n.
      const sp = r.res.spans.find((q) => tt >= q.t0 && tt <= q.t1);
      if (sp) {
        r.plotEl.querySelectorAll(`[data-span="${sp.key}"]`).forEach((e) => e.setAttribute('visibility', 'hidden'));
        extra += dayRider(sp, tt, x);
      }
      // Price: in a dark box above the dot.
      const d = tt >= r.spec.from && tt <= r.spec.to ? dayAt(tt) : null;
      if (d) {
        const y = r.res.Y(d.close);
        dot.setAttribute('cx', f1(x));
        dot.setAttribute('cy', f1(y));
        dot.setAttribute('visibility', 'inherit');
        extra += priceBox(r, d.close, x, y, Math.max(11, fs - 1));
      } else dot.setAttribute('visibility', 'hidden');
      hl.innerHTML = extra;
      g.setAttribute('visibility', 'visible');
      // Date: small grey text on the row's year line, over the crosshair.
      if (dateEl) {
        dateEl.textContent = dLong(tt);
        dateEl.classList.add('on');
        const bw = dateEl.parentElement!.clientWidth;
        const half = dateEl.offsetWidth / 2;
        dateEl.style.left = `${Math.max(half, Math.min(bw - half, x))}px`;
      }
    }
    hideTip();
  }
  function clearHover(): void {
    hideTip();
    root.querySelectorAll('.hover').forEach((g) => g.setAttribute('visibility', 'hidden'));
    root.querySelectorAll('.hover .hl').forEach((g) => { g.innerHTML = ''; });
    root.querySelectorAll('[data-span][visibility]').forEach((e) => e.removeAttribute('visibility'));
    root.querySelectorAll('.hvdate.on').forEach((e) => e.classList.remove('on'));
  }
  // Mouse: moving tracks; a click on a chart hides or brings back the readouts.
  // Touch: dragging tracks; a tap hides or brings them back.
  let down: { x: number; y: number; moved: boolean } | null = null;
  const onPointerMove = (ev: PointerEvent) => {
    if (ev.pointerType === 'mouse') return onMove(ev);
    if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 6) { down.moved = true; onMove(ev); }
  };
  const onDown = (ev: PointerEvent) => {
    if (!(ev.target as Element).closest?.('.plot')) { if (ev.pointerType !== 'mouse') clearHover(); down = null; return; }
    down = { x: ev.clientX, y: ev.clientY, moved: false };
  };
  const onUp = (ev: PointerEvent) => {
    const d = down;
    down = null;
    if (!d || d.moved || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 6) return;
    // Showing → hide them; not showing (hidden, or a phone that has not touched yet) → show them here.
    const visible = !!root.querySelector('.hover[visibility="visible"]');
    shown = !visible;
    if (shown) onMove(ev);
    else clearHover();
  };
  const onCancel = () => { down = null; };
  const onLeave = (ev: PointerEvent) => { if (ev.pointerType === 'mouse') clearHover(); };
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onCancel);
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
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onCancel);
      root.removeEventListener('pointerleave', onLeave);
      clearHover();
      root.innerHTML = '';
    },
  };
}
