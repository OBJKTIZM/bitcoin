// The live price chip: latest price and how fresh it is. Tap to fetch again.
// Wide screens: in the header beside the tools. Narrow: a slim strip under the charts.
import { DATA } from '../data/load';
import { dayDate } from '../data/load';

export type LiveStatus = 'loading' | 'live' | 'offline';

const ICON = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.7-4"/><path d="M12.5 1.5v3h-3"/></svg>';

const usd = (v: number) => '$' + Math.round(v).toLocaleString('en-US');
const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const shortDate = (d: Date) => d.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function mountLive(tools: HTMLElement, onTap: () => void) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'live';
  el.innerHTML = `<span class="dot"></span><span class="p"></span><span class="w"></span>${ICON}`;
  tools.prepend(el);
  document.body.classList.add('has-live');
  const P = el.querySelector('.p') as HTMLElement;
  const W = el.querySelector('.w') as HTMLElement;
  el.addEventListener('click', onTap);

  let status: LiveStatus = 'loading';
  let fetchedAt: Date | null = null;
  const paint = () => {
    el.dataset.s = status;
    el.classList.toggle('spin', status === 'loading');
    P.textContent = usd(DATA.lastClose);
    const builtThrough = shortDate(dayDate(DATA.lastDay));
    if (status === 'loading') {
      W.textContent = 'Updating…';
      el.title = 'Fetching the latest price from Coinbase';
    } else if (status === 'live' && fetchedAt) {
      W.textContent = clock(fetchedAt);
      el.title = `Live from Coinbase, fetched ${clock(fetchedAt)}. Tap to update.`;
    } else {
      W.textContent = builtThrough;
      el.title = `Couldn't reach Coinbase here, showing prices through ${builtThrough}. Tap to try again.`;
    }
  };
  paint();
  return {
    set(s: LiveStatus, at?: Date) {
      status = s;
      if (at) fetchedAt = at;
      paint();
    },
  };
}
