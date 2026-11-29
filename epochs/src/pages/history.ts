// History page: one chart of the whole price history, drawn by the same
// renderer as the Cycles panels. Wheel / pinch to zoom, drag to pan, a range
// brush underneath, and a tooltip on hover or tap.
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity, type D3ZoomEvent } from 'd3-zoom';
import { DATA, dayAt, dayNum, phasesFor, liveMode } from '../data/load';
import { getState, setState, type Settings } from '../state';
import { renderChart, type ChartResult } from '../chart/render';
import { dateTicks, fontSizeFor } from '../chart/scales';
import { isoDate, yearOf } from '../chart/format';
import { measure } from '../chart/labels';
import { T, rgba } from '../theme';
import { dayTip, hideTip, showTip } from '../ui/tooltip';
import type { Page } from '../main';

const MIN_SPAN = 30; // days

export function mountHistory(root: HTMLElement): Page {
  const full0 = DATA.genesis;
  const full1 = DATA.horizon + 20;
  const fullSpan = full1 - full0;
  let v0 = full0;
  let v1 = full1;
  let res: ChartResult | null = null;
  let frame = 0;
  let pw = 1;
  let hoverT: number | null = null;
  let hoverXY: [number, number] = [0, 0];
  let applying = false;

  root.className = 'page history';
  const ranges: [string, number, number][] = [
    ['All', full0, full1],
    ...DATA.cycles.map((c): [string, number, number] => {
      const end = c.endRange?.[1] ?? c.end;
      const pad = Math.round((end - c.start) * 0.03);
      return [`${yearOf(c.start)}–${String(yearOf(c.end)).slice(2)}`, Math.max(full0, c.start - pad), Math.min(full1, end + pad)];
    }),
  ];
  root.innerHTML = `
    <div class="hbar">${ranges.map(([l], i) => `<button class="chip" data-range="${i}">${l}</button>`).join('')}
      <span class="hint">Scroll or pinch to zoom · drag to pan · double-click to reset</span></div>
    <div class="plot hplot" tabindex="0" aria-label="Bitcoin price history. Arrow keys pan, plus and minus zoom, 0 resets."><div class="svg"></div><div class="catch"></div></div>
    <div class="hbrush" aria-hidden="true"></div>`;
  const plotEl = root.querySelector('.hplot') as HTMLElement;
  const svgEl = plotEl.querySelector('.svg') as HTMLElement;
  const catchEl = plotEl.querySelector('.catch') as HTMLElement;
  const brushEl = root.querySelector('.hbrush') as HTMLElement;

  // ---- view <-> zoom transform ----------------------------------------------
  const zoomer = d3zoom<HTMLElement, unknown>()
    .scaleExtent([1, fullSpan / MIN_SPAN])
    .on('zoom', (ev: D3ZoomEvent<HTMLElement, unknown>) => {
      const { k, x } = ev.transform;
      v0 = full0 + (-x / k / pw) * fullSpan;
      v1 = v0 + fullSpan / k;
      if (ev.sourceEvent) clearHover();
      schedule();
    })
    .on('start', (ev) => { if (ev.sourceEvent?.type === 'mousedown') plotEl.classList.add('grab'); })
    .on('end', () => {
      plotEl.classList.remove('grab');
      if (!applying) saveRange();
    });
  const sel = select(catchEl);
  sel.call(zoomer).on('dblclick.zoom', null);
  catchEl.addEventListener('dblclick', () => setView(full0, full1, true));

  function setView(a: number, b: number, save = false): void {
    let span = Math.max(MIN_SPAN, Math.min(fullSpan, b - a));
    a = Math.max(full0, Math.min(full1 - span, a));
    const k = fullSpan / span;
    const tx = -((a - full0) / fullSpan) * pw * k;
    applying = true;
    sel.call(zoomer.transform, zoomIdentity.translate(tx, 0).scale(k));
    applying = false;
    if (save) saveRange();
  }
  const isFull = () => v0 <= full0 + 1 && v1 >= full1 - 1;
  function saveRange(): void {
    setState({ range: isFull() ? '' : `${isoDate(Math.round(v0))}_${isoDate(Math.round(v1))}` }, { silent: true });
  }
  function readRange(s: Settings): [number, number] {
    if (!s.range) return [full0, full1];
    const [a, b] = s.range.split('_').map(dayNum);
    return b - a >= MIN_SPAN ? [a, b] : [full0, full1];
  }

  // ---- drawing --------------------------------------------------------------
  function schedule(): void {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }
  function draw(): void {
    const s = getState();
    const box = plotEl.getBoundingClientRect();
    if (box.width < 10 || box.height < 10) return;
    const fs = fontSizeFor(root.clientWidth);
    root.style.setProperty('--fs', fs + 'px');
    const padR = s.clean ? 0 : Math.ceil(measure('$100k', fs, 400)) + 12;
    res = renderChart({
      uid: 'h',
      width: Math.floor(box.width),
      height: Math.floor(box.height),
      fs,
      x0: v0,
      x1: v1,
      padL: 0,
      padR,
      axisH: s.clean ? 0 : fs + 8,
      cycles: DATA.cycles,
      priceFrom: DATA.firstDay,
      priceTo: DATA.lastDay,
      xTicks: dateTicks(v0, v1, Math.max(3, Math.floor(box.width / 120))),
      s,
      mode: 'history',
    });
    svgEl.innerHTML = res.svg;
    drawBrush(fs);
    root.querySelectorAll<HTMLElement>('.chip').forEach((b) => {
      const [, a, z] = ranges[Number(b.dataset.range)];
      b.classList.toggle('on', Math.abs(a - v0) < 2 && Math.abs(z - v1) < 2);
    });
    if (hoverT != null) paintHover();
  }

  function layout(): void {
    const box = plotEl.getBoundingClientRect();
    const fs = fontSizeFor(root.clientWidth);
    const padR = getState().clean ? 0 : Math.ceil(measure('$100k', fs, 400)) + 12;
    const next = Math.max(1, Math.floor(box.width) - padR);
    const h = Math.max(1, box.height);
    catchEl.style.width = next + 'px';
    zoomer.extent([[0, 0], [next, h]]).translateExtent([[0, 0], [next, h]]);
    if (next !== pw) {
      pw = next;
      setView(v0, v1);
    }
    schedule();
  }

  // ---- overview brush -------------------------------------------------------
  let bx: (t: number) => number = () => 0;
  function drawBrush(fs: number): void {
    const s = getState();
    if (s.clean) { brushEl.innerHTML = ''; return; }
    const W = Math.floor(brushEl.clientWidth);
    const H = Math.floor(brushEl.clientHeight);
    const l = 0;
    const r = l + pw;
    bx = (t: number) => l + ((t - full0) / fullSpan) * (r - l);
    const lo = Math.log(DATA.days.reduce((m, d) => Math.min(m, d.close), Infinity));
    const hi = Math.log(DATA.days.reduce((m, d) => Math.max(m, d.close), 0));
    const y = (p: number) => H - 6 - ((Math.log(p) - lo) / (hi - lo)) * (H - 12);
    const step = Math.max(1, Math.floor(DATA.days.length / (r - l)));
    const pts: string[] = [];
    for (let i = 0; i < DATA.days.length; i += step) pts.push(`${bx(DATA.days[i].t).toFixed(1)},${y(DATA.days[i].close).toFixed(1)}`);
    const bands = s.boxes
      ? DATA.cycles
          .flatMap((c) => phasesFor(c, liveMode(s), s.buyzone))
          .map((p) => `<rect x="${bx(p.start).toFixed(1)}" y="1" width="${Math.max(0.5, bx(p.end) - bx(p.start)).toFixed(1)}" height="${H - 2}" fill="${rgba(T.phase[p.name], p.status === 'projected' ? 0.1 : 0.22)}"/>`)
          .join('')
      : '';
    const xa = bx(v0);
    const xb = bx(v1);
    const years: string[] = [];
    for (let yv = yearOf(full0) + 1; yv <= yearOf(full1); yv += W < 700 ? 4 : 2) {
      const t = dayNum(`${yv}-01-01`);
      years.push(`<text x="${(bx(t) + 3).toFixed(1)}" y="${H - 5}" font-size="${Math.max(10, fs - 2)}" fill="${T.ink2}" stroke="${T.panel}" stroke-width="3" stroke-opacity="0.85" paint-order="stroke">${yv}</text>`);
    }
    brushEl.innerHTML =
      `<svg width="${W}" height="${H}" font-family='${T.font}'>` +
      `<rect x="${l}" y="0.5" width="${r - l}" height="${H - 1}" rx="4" fill="${T.panel}" stroke="${T.border}"/>${bands}` +
      DATA.halvings.map((h) => `<line x1="${bx(h.t).toFixed(1)}" x2="${bx(h.t).toFixed(1)}" y1="1" y2="${H - 1}" stroke="${T.halving}" stroke-opacity="0.45" ${h.estimated ? 'stroke-dasharray="3 3"' : ''}/>`).join('') +
      `<path d="M${pts.join('L')}" fill="none" stroke="${T.line}" stroke-opacity="0.75" stroke-width="1"/>${years.join('')}` +
      `<path d="M${l},0.5H${xa.toFixed(1)}V${H - 0.5}H${l}ZM${xb.toFixed(1)},0.5H${r}V${H - 0.5}H${xb.toFixed(1)}Z" fill="${T.bg}" fill-opacity="0.62"/>` +
      `<rect x="${xa.toFixed(1)}" y="0.75" width="${Math.max(2, xb - xa).toFixed(1)}" height="${H - 1.5}" rx="3" fill="none" stroke="#8fb0ff" stroke-width="1.5"/>` +
      [xa, xb].map((x) => `<rect x="${(x - 2.5).toFixed(1)}" y="${H / 2 - 9}" width="5" height="18" rx="2.5" fill="#8fb0ff"/>`).join('') +
      `</svg>`;
  }
  let drag: null | { mode: 'move' | 'l' | 'r'; t0: number; a: number; b: number } = null;
  const bt = (clientX: number) => full0 + ((clientX - brushEl.getBoundingClientRect().left) / pw) * fullSpan;
  brushEl.addEventListener('pointerdown', (ev) => {
    const x = ev.clientX - brushEl.getBoundingClientRect().left;
    const xa = bx(v0);
    const xb = bx(v1);
    const grip = ev.pointerType === 'mouse' ? 7 : 16;
    let mode: 'move' | 'l' | 'r' = 'move';
    if (Math.abs(x - xa) <= grip && Math.abs(x - xa) <= Math.abs(x - xb)) mode = 'l';
    else if (Math.abs(x - xb) <= grip) mode = 'r';
    else if (x < xa || x > xb) {
      const span = v1 - v0;
      setView(bt(ev.clientX) - span / 2, bt(ev.clientX) + span / 2);
    }
    drag = { mode, t0: bt(ev.clientX), a: v0, b: v1 };
    brushEl.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  brushEl.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const d = bt(ev.clientX) - drag.t0;
    if (drag.mode === 'move') {
      const span = drag.b - drag.a;
      const a = Math.max(full0, Math.min(full1 - span, drag.a + d));
      setView(a, a + span);
    } else if (drag.mode === 'l') setView(Math.max(full0, Math.min(drag.b - MIN_SPAN, drag.a + d)), drag.b);
    else {
      const b = Math.min(full1, Math.max(drag.a + MIN_SPAN, drag.b + d));
      setView(drag.a, b);
    }
  });
  const endDrag = () => { if (drag) { drag = null; saveRange(); } };
  brushEl.addEventListener('pointerup', endDrag);
  brushEl.addEventListener('pointercancel', endDrag);

  // ---- hover / tap tooltip --------------------------------------------------
  function paintHover(): void {
    if (!res || hoverT == null) return;
    const g = svgEl.querySelector<SVGGElement>('.hover');
    if (!g) return;
    const x = res.X(hoverT);
    const line = g.querySelector('.hx')!;
    const dot = g.querySelector('.hd')!;
    line.setAttribute('x1', x.toFixed(1));
    line.setAttribute('x2', x.toFixed(1));
    const d = dayAt(hoverT);
    if (d) {
      dot.setAttribute('cx', x.toFixed(1));
      dot.setAttribute('cy', res.Y(d.close).toFixed(1));
      dot.setAttribute('visibility', 'inherit');
    } else dot.setAttribute('visibility', 'hidden');
    g.setAttribute('visibility', 'visible');
    showTip(dayTip(hoverT, { detail: true }), hoverXY[0], hoverXY[1]);
  }
  function clearHover(): void {
    hoverT = null;
    hideTip();
    svgEl.querySelector('.hover')?.setAttribute('visibility', 'hidden');
  }
  function hoverAt(ev: PointerEvent): void {
    if (!res || getState().clean) return;
    const box = plotEl.getBoundingClientRect();
    const px = ev.clientX - box.left;
    if (px < res.plot.l || px > res.plot.r) return clearHover();
    let t = Math.round(v0 + ((px - res.plot.l) / (res.plot.r - res.plot.l)) * (v1 - v0));
    let best = 9;
    for (const c of DATA.cycles) for (const sn of [c.topDate, c.lowDate]) {
      const dpx = Math.abs(res.X(sn) - px);
      if (dpx < best) { best = dpx; t = sn; }
    }
    hoverT = Math.max(full0, Math.min(DATA.horizon, t));
    hoverXY = [ev.clientX, ev.clientY];
    paintHover();
  }
  let down: null | { x: number; y: number; time: number } = null;
  catchEl.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' && ev.buttons === 0) hoverAt(ev); });
  catchEl.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') clearHover(); });
  catchEl.addEventListener('pointerdown', (ev) => { down = { x: ev.clientX, y: ev.clientY, time: ev.timeStamp }; });
  catchEl.addEventListener('pointerup', (ev) => {
    if (ev.pointerType !== 'mouse' && down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 10 && ev.timeStamp - down.time < 500) hoverAt(ev);
    down = null;
  });

  // ---- chips + keyboard -----------------------------------------------------
  const onClick = (ev: Event) => {
    const b = (ev.target as Element).closest('.chip[data-range]') as HTMLElement | null;
    if (!b) return;
    const [, a, z] = ranges[Number(b.dataset.range)];
    setView(a, z, true);
  };
  root.addEventListener('click', onClick);
  const onKey = (ev: KeyboardEvent) => {
    const span = v1 - v0;
    const mid = (v0 + v1) / 2;
    if (ev.key === 'ArrowLeft') setView(v0 - span * 0.15, v1 - span * 0.15, true);
    else if (ev.key === 'ArrowRight') setView(v0 + span * 0.15, v1 + span * 0.15, true);
    else if (ev.key === '+' || ev.key === '=') setView(mid - span * 0.35, mid + span * 0.35, true);
    else if (ev.key === '-' || ev.key === '_') setView(mid - span * 0.7, mid + span * 0.7, true);
    else if (ev.key === '0') setView(full0, full1, true);
    else return;
    ev.preventDefault();
  };
  plotEl.addEventListener('keydown', onKey);

  const ro = new ResizeObserver(layout);
  ro.observe(root);
  [v0, v1] = readRange(getState());

  return {
    render(s, changed) {
      if (changed?.has('range')) {
        const [a, b] = readRange(s);
        setView(a, b);
      }
      layout();
    },
    destroy() {
      ro.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener('click', onClick);
      sel.on('.zoom', null);
      clearHover();
      root.innerHTML = '';
    },
  };
}
