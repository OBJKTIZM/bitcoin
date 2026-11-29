import { getState, setState, type Settings } from '../state';

// The toolbar (bottom of the screen): the price scale on the left, the Cycles row
// switch in the middle, the live price and the settings gear on the right.
// The page switch (Cycles / History / Overlay) lives in the settings panel;
// on History and Overlay a back button takes its place here.

/** How the Cycles page cuts history into rows. */
const ROWS: [Settings['by'], string, string][] = [
  ['peak', 'Bear → Bull', 'Each row runs from one top to the next'],
  ['halving', 'Halvings', 'Each row runs from one halving to the next'],
  ['nextbull', 'Next bull', 'Each row is a halving cycle plus the Bull run after it'],
];

const ICON_GEAR = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>`;


export function mountHeader(el: HTMLElement, onGear: () => void): (s: Settings) => void {
  el.innerHTML = `
    <div class="ltools"><button class="icon yscale" data-act="yscale" aria-label="Price scale"></button></div>
    <button class="back" data-act="cycles" title="Back to the Cycles page">← Cycles</button>
    <div class="rows" role="radiogroup" aria-label="Cut cycles by">${ROWS.map(([v, l, tip]) => `<button role="radio" data-by="${v}" title="${tip}">${l}</button>`).join('')}</div>
    <div class="tools">
      <button class="icon" data-act="gear" title="Display settings" aria-label="Display settings">${ICON_GEAR}</button>
    </div>`;
  el.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest('button[data-act]') as HTMLButtonElement | null;
    if (b?.dataset.act === 'cycles') { setState({ view: 'cycles' }, { push: true }); return; }
    if (b?.dataset.act === 'gear') onGear();
    if (b?.dataset.act === 'yscale') setState({ y: getState().y === 'log' ? 'linear' : 'log' });
    const r = (ev.target as Element).closest('button[data-by]') as HTMLButtonElement | null;
    if (r) setState({ by: r.dataset.by as Settings['by'] });
  });
  const update = (s: Settings) => {
    // Rows only applies to the Cycles page; the price scale to Cycles and History.
    el.classList.toggle('no-rows', s.view !== 'cycles');
    el.querySelectorAll<HTMLButtonElement>('button[data-by]').forEach((b) => {
      const on = b.dataset.by === s.by;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    const y = el.querySelector('.yscale') as HTMLButtonElement;
    y.hidden = s.view === 'overlay';
    y.textContent = s.y === 'log' ? 'LOG' : 'LIN';
    y.title = s.y === 'log' ? 'Price scale: log. Tap for linear' : 'Price scale: linear. Tap for log';
    y.classList.toggle('lin', s.y === 'linear');
  };
  update(getState());
  return update;
}
