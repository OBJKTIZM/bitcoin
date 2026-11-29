import { DATA, dayAt, LOW_CONFIDENCE, PHASE_LABEL, PROJECTED_PEAK, maAt, rpAt, simulateMA, phasesFor, liveMode, cycleAt, type Cycle, type Phase } from '../data/load';
import { getState } from '../state';
import { projectedPeakDay } from '../chart/panels';
import { fmtDate, fmtInt, fmtPriceFull } from '../chart/format';
import { T } from '../theme';

let el: HTMLDivElement | null = null;
function node(): HTMLDivElement {
  if (!el) {
    el = document.createElement('div');
    el.className = 'tip';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  return el;
}

export function showTip(html: string, clientX: number, clientY: number): void {
  const n = node();
  n.innerHTML = html;
  n.classList.add('on');
  const r = n.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let x = clientX + 14;
  if (x + r.width > vw - 8) x = clientX - r.width - 14;
  x = Math.max(8, Math.min(vw - r.width - 8, x));
  let y = clientY - r.height - 12;
  if (y < 8) y = Math.min(vh - r.height - 8, clientY + 16);
  n.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
}
export function hideTip(): void {
  el?.classList.remove('on');
}

const FLAG_TEXT: Record<string, string> = {
  quoted: 'Quoted formula price, not a trade',
  interpolated: 'Interpolated across a gap',
  sparse: 'Few trades that day',
  divergent: 'Sources differ by more than 2%',
  review: 'Substitute source during an exchange halt',
  anomaly: 'Known bad print removed',
  partial: 'Day still open: latest price and the range so far',
};

/** Tooltip body for one day. `detail` adds source and flag rows (History). */
export function dayTip(t: number, opts: { cycle?: Cycle | null; detail?: boolean; extra?: Phase[] } = {}): string {
  const d = dayAt(t);
  const cyc = opts.cycle ?? cycleAt(t);
  const list = cyc ? phasesFor(cyc, liveMode(getState()), getState().buyzone) : [];
  const ph = list.find((p) => t >= p.start && t < p.end) ?? opts.extra?.find((p) => t >= p.start && t <= p.end) ?? (cyc && t === cyc.end ? list[list.length - 1] : null);
  const rows: string[] = [];
  rows.push(`<div class="tip-date">${fmtDate(t)}</div>`);
  if (cyc) {
    const n = t - cyc.start;
    const from = cyc.startEvent === 'Genesis' ? 'genesis' : cyc.startEvent;
    const left = cyc.end - t;
    rows.push(`<div class="tip-sub">${fmtInt(n)} days after ${from} · ${fmtInt(left)} before ${cyc.endEvent}${cyc.endEstimated ? ' (est.)' : ''}</div>`);
  }
  if (d) {
    rows.push('<dl>');
    rows.push(`<dt>Close</dt><dd>${fmtPriceFull(d.close)}</dd>`);
    const m = getState().ma ? maAt(t) : null;
    if (m != null) rows.push(`<dt style="color:${T.maInk}">${DATA.maDays}-day avg</dt><dd>${fmtPriceFull(m)} <small class="tip-pct">price ${Math.abs((d.close / m - 1) * 100).toFixed(0)}% ${d.close >= m ? 'above' : 'below'}</small></dd>`);
    const rp = getState().rp ? rpAt(t) : null;
    if (rp != null) rows.push(`<dt style="color:${T.rpInk}">Realized price</dt><dd>${fmtPriceFull(rp)} <small class="tip-pct">price ${Math.abs((d.close / rp - 1) * 100).toFixed(0)}% ${d.close >= rp ? 'above' : 'below'}</small></dd>`);
    if (d.high != null) rows.push(`<dt>High</dt><dd>${fmtPriceFull(d.high)}</dd>`);
    if (d.low != null) rows.push(`<dt>Low</dt><dd>${fmtPriceFull(d.low)}</dd>`);
    if (opts.detail) rows.push(`<dt>Source</dt><dd>${d.source}</dd>`);
    rows.push('</dl>');
  } else if (t < DATA.firstDay) {
    rows.push(`<div class="tip-note">No market price before ${fmtDate(DATA.firstDay)}</div>`);
  } else {
    rows.push(`<div class="tip-note">No price yet</div>`);
    const st = getState();
    const peakT = projectedPeakDay();
    const sim = st.ma && st.proj && peakT != null && t <= peakT ? simulateMA(peakT, PROJECTED_PEAK) : null;
    if (sim) rows.push(`<dl><dt style="color:${T.maInk}">${DATA.maDays}-day avg</dt><dd>${fmtPriceFull(sim.ma[t - sim.t0])} <small class="tip-pct">simulated</small></dd></dl>`);
  }
  if (ph) {
    const status = ph.status === 'confirmed' ? '' : ` · ${ph.status.replace('_', ' ')}`;
    rows.push(`<div class="tip-phase"><i style="background:${T.phase[ph.name]}"></i>${PHASE_LABEL[ph.name]}${status}</div>`);
  }
  if (cyc && t === cyc.topDate) rows.push(`<div class="tip-mark">Cycle top · intraday high ${fmtPriceFull(cyc.topPrice)}</div>`);
  if (cyc && t === cyc.lowDate) rows.push(`<div class="tip-mark">Cycle low${cyc.lowConfirmed ? '' : getState().bottom ? ' (taken as the bottom)' : ' so far'} · intraday low ${fmtPriceFull(cyc.lowPrice)}</div>`);
  if (d && d.flag && (opts.detail || LOW_CONFIDENCE.has(d.flag) || d.flag === 'partial')) rows.push(`<div class="tip-note">${FLAG_TEXT[d.flag] ?? d.flag}</div>`);
  return rows.join('');
}
