import './styles.css';
import { getState, setState, subscribe, type Settings, type View } from './state';
import { resetMeasure } from './chart/labels';
import { mountHeader } from './ui/header';
import { mountDrawer } from './ui/drawer';
import { hideTip } from './ui/tooltip';
import { mountCycles } from './pages/cycles';
import { mountHistory } from './pages/history';
import { mountOverlay } from './pages/overlay';
import { applyLive } from './data/load';
import { applyPalette } from './theme';
import { fetchLiveDays } from './data/live';
import { mountLive } from './ui/live';

export interface Page {
  render(s: Settings, changed?: Set<keyof Settings>): void;
  destroy(): void;
}

const app = document.getElementById('app')!;
app.innerHTML = `<header class="top"></header><main id="page"></main><div class="drawer"></div><div class="toast" aria-live="polite"></div>`;
const pageEl = app.querySelector('#page') as HTMLElement;
const toast = app.querySelector('.toast') as HTMLElement;
const drawer = mountDrawer(app.querySelector('.drawer') as HTMLElement);
const updateHeader = mountHeader(app.querySelector('.top') as HTMLElement, () => (drawer.isOpen() ? drawer.close() : drawer.open()));

const MOUNT: Record<View, (el: HTMLElement) => Page> = { cycles: mountCycles, history: mountHistory, overlay: mountOverlay };
let page: Page | null = null;
let mounted: View | null = null;

function apply(s: Settings, changed?: Set<keyof Settings>): void {
  applyPalette(s.greens);
  document.body.classList.toggle('clean', s.clean);
  document.body.dataset.view = s.view;
  document.title = { cycles: 'Bitcoin Cycle Pattern', history: 'History · Bitcoin Cycle Pattern', overlay: 'Overlay · Bitcoin Cycle Pattern' }[s.view];
  updateHeader(s);
  drawer.update(s);
  if (mounted !== s.view) {
    page?.destroy();
    hideTip();
    page = MOUNT[s.view](pageEl);
    mounted = s.view;
  }
  page!.render(s, changed);
}

let cleanArmed = false;
subscribe((s, changed) => {
  if (changed.has('clean')) {
    cleanArmed = false;
    if (s.clean) {
      setTimeout(() => (cleanArmed = true), 250);
      toast.textContent = 'Clean mode · tap anywhere or press Esc to exit';
      toast.classList.add('on');
      setTimeout(() => toast.classList.remove('on'), 1800);
    } else toast.classList.remove('on');
  }
  apply(s, changed);
});

// Clean mode: any tap or Esc brings the interface back.
if (getState().clean) cleanArmed = true;
window.addEventListener(
  'click',
  (ev) => {
    if (getState().clean && cleanArmed) {
      ev.preventDefault();
      ev.stopPropagation();
      setState({ clean: false });
    }
  },
  true,
);
window.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (getState().clean) setState({ clean: false });
  else if (drawer.isOpen()) drawer.close();
});

// A tap or click outside a chart dismisses any open tooltip.
window.addEventListener('pointerdown', (ev) => {
  if (!(ev.target as Element).closest?.('.plot')) {
    hideTip();
    document.querySelectorAll('.plot .hover').forEach((g) => g.setAttribute('visibility', 'hidden'));
  }
});

apply(getState());
// Live prices: fetch the days after the built-in history on load, when the chip
// is tapped, and when the app comes back into view after 10 minutes or more.
// New data rebuilds DATA, and the page is mounted again to draw it.
const live = mountLive(app.querySelector('.top .tools') as HTMLElement, () => refreshLive());
let lastFetch = 0;
let inFlight: Promise<void> | null = null;
function refreshLive(): Promise<void> {
  if (inFlight) return inFlight;
  live.set('loading');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  inFlight = fetchLiveDays(ctl.signal)
    .then((rows) => {
      lastFetch = Date.now();
      if (applyLive(rows)) {
        hideTip();
        page?.destroy();
        mounted = null;
        apply(getState());
      }
      live.set('live', new Date());
    })
    .catch(() => live.set('offline'))
    .finally(() => {
      clearTimeout(timer);
      inFlight = null;
    });
  return inFlight;
}
refreshLive();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastFetch > 10 * 60_000) refreshLive();
});

// Labels are measured with canvas; re-measure once Inter has loaded.
document.fonts?.ready.then(() => {
  resetMeasure();
  page?.render(getState());
});
