// Overlay page (stretch goal 1): cycles 1–4 on one "days since halving" axis,
// each rebased to 1× at its halving, with the median and range of the three
// complete cycles as a template. Cycle 0 has no price at genesis, so it has
// nothing to rebase to and is left out.
import { scaleLog } from 'd3-scale';
import { DATA, dayAt, type Cycle } from '../data/load';
import { getState } from '../state';
import { dayTicks, fontSizeFor, sharedSpan } from '../chart/scales';
import { fmtDate, fmtInt, fmtPriceFull, yearOf } from '../chart/format';
import { measure } from '../chart/labels';
import { T } from '../theme';
import { hideTip, showTip } from '../ui/tooltip';
import type { Page } from '../main';

const COLORS: Record<number, string> = { 1: '#a08cf5', 2: '#5b93f0', 3: '#2fbfa0', 4: '#ffc94d' };
const fmtX = (m: number) => (m >= 100 ? Math.round(m) : m >= 10 ? m.toFixed(1) : m.toFixed(2)) + '×';
const name = (c: Cycle) => `${yearOf(c.start)}–${String(yearOf(c.end)).slice(2)}`;

export function mountOverlay(root: HTMLElement): Page {
  const cycles = DATA.cycles.filter((c) => c.startPrice != null);
  const complete = cycles.filter((c) => !c.live);
  const span = sharedSpan(DATA.cycles);
  const ratio = (c: Cycle, d: number): number | null => {
    const t = c.start + d;
    if (t > c.end) return null;
    const row = dayAt(t);
    return row ? row.close / c.startPrice! : null;
  };
  // Template from the complete cycles: median and min–max per cycle day.
  const tmpl: { d: number; med: number; lo: number; hi: number }[] = [];
  for (let d = 0; d <= span; d++) {
    const v = complete.map((c) => ratio(c, d)).filter((x): x is number => x != null).sort((a, b) => a - b);
    if (v.length < complete.length) break;
    tmpl.push({ d, med: v.length % 2 ? v[(v.length - 1) / 2] : Math.sqrt(v[v.length / 2 - 1] * v[v.length / 2]), lo: v[0], hi: v[v.length - 1] });
  }

  root.className = 'page overlay';
  root.innerHTML = `
    <div class="obar">${cycles.map((c) => `<span class="lg"><svg width="16" height="10"><line x1="0" x2="16" y1="5" y2="5" stroke="${COLORS[c.id]}" stroke-width="${c.live ? 3 : 2}"/></svg>${c.label} · ${name(c)}${c.live ? ' · live' : ''}</span>`).join('')}
      <span class="lg"><svg width="16" height="10"><line x1="0" x2="16" y1="5" y2="5" stroke="${T.ink}" stroke-width="1.6" stroke-dasharray="4 3"/></svg>Median of complete cycles</span>
      <span class="hint">Each cycle starts at 1× on its halving day · band = range of the three complete cycles</span></div>
    <div class="plot"></div>`;
  const plotEl = root.querySelector('.plot') as HTMLElement;
  let geo: null | { X: (d: number) => number; Y: (m: number) => number; l: number; r: number } = null;

  function draw(): void {
    const s = getState();
    const box = plotEl.getBoundingClientRect();
    const W = Math.floor(box.width);
    const H = Math.floor(box.height);
    if (W < 10 || H < 10) return;
    const fs = fontSizeFor(root.clientWidth);
    root.style.setProperty('--fs', fs + 'px');
    const padR = s.clean ? 0 : Math.ceil(measure('100×', fs)) + 12;
    const axisH = s.clean ? 0 : fs + 8;
    const l = 0;
    const r = W - padR;
    const t = 0.5;
    const b = H - axisH - 0.5;
    const endLabel = (c: Cycle, m: number) => `${name(c)} · ${fmtX(m)}${c.live ? ' now' : ''}`;
    const wide = W >= 900 && !s.clean;
    const room = wide ? Math.ceil(measure('2012–16 · 53.2× ', fs, 600)) + 20 : 0;
    const X = (d: number) => l + (d / span) * (r - l - room);
    let lo = Infinity;
    let hi = 0;
    const series = cycles.map((c) => {
      const pts: [number, number][] = [];
      for (let d = 0; d <= span; d++) {
        const m = ratio(c, d);
        if (m == null) break;
        pts.push([d, m]);
        lo = Math.min(lo, m);
        hi = Math.max(hi, m);
      }
      return { c, pts };
    });
    const y = scaleLog().domain([lo, hi]).range([b - 14, t + (s.clean ? 10 : fs + 16)]);
    const Y = (m: number) => y(m) as number;
    geo = { X, Y, l, r: r - room };
    const lw = fs >= 15 ? 2 : 1.6;
    const out: string[] = [];
    out.push(`<rect x="${l}" y="${t}" width="${r - l}" height="${b - t}" rx="5" fill="${T.panel}"/>`);
    const ticks = [0.5, 1, 2, 5, 10, 20, 50, 100].filter((m) => Y(m) > t + 8 && Y(m) < b - 8);
    for (const m of ticks) {
      out.push(`<line x1="${l}" x2="${r}" y1="${Y(m).toFixed(1)}" y2="${Y(m).toFixed(1)}" stroke="${m === 1 ? 'rgba(213,220,234,0.45)' : T.grid}"/>`);
      if (!s.clean) out.push(`<text x="${r + 6}" y="${Y(m).toFixed(1)}" dy="0.35em" font-size="${fs}" fill="${T.ink3}">${m}×</text>`);
    }
    const xt = dayTicks(0, span);
    let lastEnd = -1e9;
    xt.forEach((tk, i) => {
      const x = X(tk.t);
      if (x > l + 1 && x < r - 1) out.push(`<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${t}" y2="${b}" stroke="${T.grid}"/>`);
      if (s.clean) return;
      const label = i === 0 ? 'Day 0' : tk.label;
      const w = measure(label, fs, 500);
      const tx = Math.max(l, x - w / 2);
      if (tx < lastEnd + 10 || tx + w > r) return;
      lastEnd = tx + w;
      out.push(`<text x="${tx.toFixed(1)}" y="${(b + fs + 4).toFixed(1)}" font-size="${fs}" font-weight="500" fill="${T.ink3}">${label}</text>`);
    });
    if (!s.clean) {
      const cap = 'days since halving';
      if (lastEnd + 16 + measure(cap, fs) <= r) out.push(`<text x="${r}" y="${(b + fs + 4).toFixed(1)}" text-anchor="end" font-size="${fs}" fill="${T.ink3}">${cap}</text>`);
    }
    // Template band + median.
    const up = tmpl.map((p) => `${X(p.d).toFixed(1)},${Y(p.hi).toFixed(1)}`);
    const dn = tmpl.map((p) => `${X(p.d).toFixed(1)},${Y(p.lo).toFixed(1)}`).reverse();
    out.push(`<path d="M${up.join('L')}L${dn.join('L')}Z" fill="${T.ink}" fill-opacity="0.07"/>`);
    // Cycle lines, live cycle last and heavier.
    const ends: { y: number; x: number; label: string; color: string }[] = [];
    for (const { c, pts } of series) {
      const col = COLORS[c.id];
      out.push(`<path d="M${pts.map(([d, m]) => `${X(d).toFixed(1)},${Y(m).toFixed(1)}`).join('L')}" fill="none" stroke="${col}" stroke-width="${c.live ? lw + 1 : lw}" stroke-linejoin="round" stroke-opacity="${c.live ? 1 : 0.9}"/>`);
      for (const [td, tp] of [[c.topDate, c.topPrice], [c.lowDate, c.lowPrice]] as [number, number][]) {
        out.push(`<circle cx="${X(td - c.start).toFixed(1)}" cy="${Y(tp / c.startPrice!).toFixed(1)}" r="${Math.max(3, fs * 0.3)}" fill="${col}" stroke="${T.panel}" stroke-width="2"/>`);
      }
      const [ld, lm] = pts[pts.length - 1];
      if (wide || c.live) ends.push({ x: X(ld), y: Y(lm), label: endLabel(c, lm), color: col });
    }
    const medPath = `M${tmpl.map((p) => `${X(p.d).toFixed(1)},${Y(p.med).toFixed(1)}`).join('L')}`;
    out.push(`<path d="${medPath}" fill="none" stroke="${T.panel}" stroke-width="${lw + 2.5}" stroke-opacity="0.55"/><path d="${medPath}" fill="none" stroke="${T.ink}" stroke-width="${lw}" stroke-dasharray="2 5" stroke-linecap="round"/>`);
    if (!s.clean) {
      // Direct labels at the line ends, nudged apart vertically.
      ends.sort((p, q) => p.y - q.y);
      for (let i = 1; i < ends.length; i++) if (Math.abs(ends[i].x - ends[i - 1].x) < 200 && ends[i].y - ends[i - 1].y < fs + 3) ends[i].y = ends[i - 1].y + fs + 3;
      for (const e of ends) {
        const w = measure(e.label, fs, 600);
        const right = e.x + 8 + w <= r - 2;
        out.push(`<text x="${(right ? e.x + 8 : e.x - 8).toFixed(1)}" y="${e.y.toFixed(1)}" dy="${right ? '0.35em' : '-0.7em'}" text-anchor="${right ? 'start' : 'end'}" font-size="${fs}" font-weight="600" fill="${T.ink}" stroke="${T.panel}" stroke-width="3" stroke-opacity="0.9" paint-order="stroke"><tspan fill="${e.color}">● </tspan>${e.label}</text>`);
      }
    }
    out.push(`<rect x="${l}" y="${t}" width="${r - l}" height="${b - t}" rx="5" fill="none" stroke="${T.border}"/>`);
    out.push(`<line class="hx" y1="${t}" y2="${b}" stroke="${T.ink}" stroke-opacity="0.55" visibility="hidden"/>`);
    plotEl.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family='${T.font}'>${out.join('')}</svg>`;
  }

  function onMove(ev: PointerEvent): void {
    if (!geo || getState().clean || !(ev.target as Element).closest?.('.plot')) return clear();
    const px = ev.clientX - plotEl.getBoundingClientRect().left;
    if (px < geo.l || px > geo.r) return clear();
    const d = Math.max(0, Math.min(span, Math.round(((px - geo.l) / (geo.r - geo.l)) * span)));
    const line = plotEl.querySelector('.hx');
    line?.setAttribute('x1', geo.X(d).toFixed(1));
    line?.setAttribute('x2', geo.X(d).toFixed(1));
    line?.setAttribute('visibility', 'visible');
    const rows = cycles
      .map((c) => {
        const m = ratio(c, d);
        const row = dayAt(c.start + d);
        return `<dt><i style="background:${COLORS[c.id]}"></i>${name(c)}</dt><dd>${m != null && row ? `${fmtX(m)} <small>${fmtPriceFull(row.close)} · ${fmtDate(c.start + d)}</small>` : '<small>—</small>'}</dd>`;
      })
      .join('');
    const tp = tmpl[d];
    showTip(`<div class="tip-date">Day ${fmtInt(d)} after the halving</div><dl class="ov">${rows}${tp ? `<dt>Median</dt><dd>${fmtX(tp.med)} <small>range ${fmtX(tp.lo)}–${fmtX(tp.hi)}</small></dd>` : ''}</dl>`, ev.clientX, ev.clientY);
  }
  function clear(): void {
    hideTip();
    plotEl.querySelector('.hx')?.setAttribute('visibility', 'hidden');
  }
  const onLeave = (ev: PointerEvent) => { if (ev.pointerType === 'mouse') clear(); };
  const onDown = (ev: PointerEvent) => { if (ev.pointerType !== 'mouse') onMove(ev); };
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerleave', onLeave);
  let frame = 0;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); });
  ro.observe(root);

  return {
    render() { clear(); draw(); },
    destroy() {
      ro.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerleave', onLeave);
      clear();
      root.innerHTML = '';
    },
  };
}
