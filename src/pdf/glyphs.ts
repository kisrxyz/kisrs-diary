// Эмодзи и знаки, которых нет в Lora, для книги в PDF: устройство рисует их своим шрифтом (на iPhone и Mac —
// цветные эмодзи Apple) на canvas, и они встают в строку картинками.

import type { GlyphFallback } from './makeBook';

const PX = 96;
const FONT = `${PX}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", -apple-system, system-ui, sans-serif`;
/** Поля картинки в долях кегля: над базовой линией 1, под ней 0,3, слева 0,04. */
const ASCENT = 1;
const DESCENT = 0.3;
const PAD = 0.04;

export function canvasGlyphs(color: string): GlyphFallback | undefined {
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) return undefined;
  probe.font = FONT;
  const ems = new Map<string, number>();
  const em = (s: string) => {
    let w = ems.get(s);
    if (w === undefined) ems.set(s, (w = probe.measureText(s).width / PX));
    return w;
  };
  return {
    measure: (s, size) => em(s) * size,
    async draw(s) {
      const w = em(s) + 2 * PAD;
      const h = ASCENT + DESCENT;
      const c = document.createElement('canvas');
      c.width = Math.ceil(w * PX);
      c.height = Math.ceil(h * PX);
      const g = c.getContext('2d');
      if (!g) return null;
      g.font = FONT;
      g.fillStyle = color;
      g.textBaseline = 'alphabetic';
      g.fillText(s, PAD * PX, ASCENT * PX);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
      if (!blob) return null;
      return { png: new Uint8Array(await blob.arrayBuffer()), w: c.width / PX, h: c.height / PX, base: ASCENT, dx: PAD };
    },
  };
}
