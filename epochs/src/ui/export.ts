// Stretch goal 3: export the Cycles page in clean mode as a PNG. The panels
// are re-rendered at the target size (not screenshotted), so the image is
// sharp at 1080×1350 and 1920×1080 whatever the window size.
import { getState } from '../state';
import { renderChart } from '../chart/render';
import { fontSizeFor } from '../chart/scales';
import { visibleSpecs, xLayout } from '../chart/panels';
import { T } from '../theme';

export function cyclesSvg(w: number, h: number): string {
  const s = { ...getState(), clean: true };
  // The same rows the Cycles page is showing.
  const specs = visibleSpecs(s).map((r) => r.spec);
  const pad = Math.round(Math.min(w, h) * 0.022);
  const gap = Math.round(pad * 0.45);
  const lay = xLayout(s);
  // Meme layout: the older rows two to a line, the last row full width.
  const meme = s.meme && specs.length > 1;
  const cols = meme ? 2 : 1;
  const lines = meme ? Math.ceil((specs.length - 1) / 2) + 1 : specs.length;
  const ph = Math.floor((h - 2 * pad - gap * (lines - 1)) / lines);
  const cw = Math.floor((w - 2 * pad - gap * (cols - 1)) / cols);
  const fs = fontSizeFor(meme ? w / 2 : w);
  const parts = specs.map((p, i) => {
    const wide = !meme || i === specs.length - 1;
    const line = meme ? (wide ? lines - 1 : Math.floor(i / 2)) : i;
    const col = meme && !wide ? i % 2 : 0;
    const pw = wide ? w - 2 * pad : cw;
    const [x0, x1] = lay.domain(p);
    const res = renderChart({
      uid: 'x' + p.key, width: pw, height: ph, fs, x0, x1, padL: 0, padR: 0, axisH: 0,
      cycles: p.cycles, extraPhases: p.extraPhases, clip: p.clip, priceFrom: p.from, priceTo: p.to, projection: p.projection,
      xTicks: lay.ticks(p, Math.floor(pw / 110)),
      s, mode: 'panel',
    });
    return res.svg.replace('<svg ', `<svg x="${pad + col * (cw + gap)}" y="${pad + line * (ph + gap)}" `);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${T.bg}"/>${parts.join('')}</svg>`;
}

export async function exportPng(w: number, h: number): Promise<void> {
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(cyclesSvg(w, h));
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
  const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bitcoin-cycles-${w}x${h}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
