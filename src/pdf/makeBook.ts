// Дневник как книга в PDF (spec §8). Раскладку по страницам делает src/core/bookLayout.ts, здесь — сам файл:
// шрифт Lora внутри PDF (только нужные буквы), переносы по-русски, фото, оглавление со ссылками и закладки.
// Всё собирается на устройстве, без сети: файл никуда не уходит.
//
// Эмодзи и знаков, которых нет в Lora, рисует устройство (GlyphFallback): они встают в строку картинками.
// Без него (в тестах) на их месте остаётся пробел нужной ширины.

import fontkit from '@pdf-lib/fontkit';
import { hyphenateSync } from 'hyphen/ru';
import {
  LineCapStyle, PDFDocument, PDFHexString, PDFName, popGraphicsState, pushGraphicsState, rgb, setCharacterSpacing, type PDFFont, type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { layoutBook, PAGE, type BookInput, type FontKey, type Ink } from '../core/bookLayout';
import type { Id } from '../core/types';

export interface GlyphFallback {
  /** Ширина знака (кластера) при кегле size, в пунктах. */
  measure(cluster: string, size: number): number;
  /** Знак картинкой PNG. Размеры в долях кегля: ширина, высота, базовая линия от верха, сдвиг влево. */
  draw(cluster: string): Promise<{ png: Uint8Array; w: number; h: number; base: number; dx: number } | null>;
}

export interface MakeBookOptions {
  fonts: { regular: Uint8Array; medium: Uint8Array };
  /** JPEG фото по id; null — фото нет на устройстве. */
  photo: (id: Id) => Promise<Uint8Array | null>;
  glyphs?: GlyphFallback;
}

const INK: Record<Ink, ReturnType<typeof rgb>> = {
  ink: rgb(0x2b / 255, 0x24 / 255, 0x20 / 255),
  muted: rgb(0x6e / 255, 0x63 / 255, 0x59 / 255),
  accent: rgb(0x8e / 255, 0x3b / 255, 0x2f / 255),
};

const SHY = '\u00AD';
const graphemes = new Intl.Segmenter('ru', { granularity: 'grapheme' });

export async function makeBookPdf(input: BookInput, o: MakeBookOptions): Promise<{ bytes: Uint8Array; pages: number }> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font: Record<FontKey, PDFFont> = {
    regular: await doc.embedFont(o.fonts.regular, { subset: true }),
    medium: await doc.embedFont(o.fonts.medium, { subset: true }),
  };

  // Какие знаки есть в Lora. Остальное (эмодзи, редкие символы) рисует устройство.
  const lora = fontkit.create(o.fonts.regular);
  const hasChar = new Map<number, boolean>();
  const own = (cluster: string) => {
    if (cluster.includes('️')) return false; // эмодзи-вид знака
    for (const ch of cluster) {
      const cp = ch.codePointAt(0)!;
      let ok = hasChar.get(cp);
      if (ok === undefined) hasChar.set(cp, (ok = lora.hasGlyphForCodePoint(cp)));
      if (!ok) return false;
    }
    return true;
  };
  /** Строка кусками: свои знаки — текстом, чужие — по одному кластеру. */
  const runs = (s: string): { s: string; own: boolean }[] => {
    if (own(s)) return [{ s, own: true }];
    const out: { s: string; own: boolean }[] = [];
    for (const { segment } of graphemes.segment(s)) {
      const mine = own(segment);
      const last = out[out.length - 1];
      if (mine && last?.own) last.s += segment;
      else out.push({ s: segment, own: mine });
    }
    return out;
  };
  const otherWidth = (cluster: string, size: number) => o.glyphs?.measure(cluster, size) ?? size;

  const widths = new Map<string, number>();
  const measure = (s: string, f: FontKey, size: number): number => {
    const key = f + size + '|' + s;
    let w = widths.get(key);
    if (w === undefined) {
      w = 0;
      for (const r of runs(s)) w += r.own ? font[f].widthOfTextAtSize(r.s, size) : otherWidth(r.s, size);
      widths.set(key, w);
    }
    return w;
  };
  const hyphenated = new Map<string, string>();
  const hyphenate = (word: string): string => {
    let h = hyphenated.get(word);
    if (h === undefined) hyphenated.set(word, (h = hyphenateSync(word, { hyphenChar: SHY, minWordLength: 5 })));
    return h;
  };

  const book = layoutBook(input, { measure, hyphenate });

  const pages: PDFPage[] = book.pages.map(() => doc.addPage([PAGE.w, PAGE.h]));
  const photos = new Map<Id, PDFImage | null>();
  const glyphImages = new Map<string, { img: PDFImage; w: number; h: number; base: number; dx: number } | null>();

  for (const [i, bp] of book.pages.entries()) {
    // Большая книга собирается не одним куском: телефон между страницами успевает отвечать.
    if (i % 16 === 15) await new Promise((r) => setTimeout(r));
    const page = pages[i]!;
    for (const op of bp.ops) {
      if (op.t === 'text') {
        const y = PAGE.h - op.y;
        const color = INK[op.ink];
        if (op.track) page.pushOperators(pushGraphicsState(), setCharacterSpacing(op.track));
        let x = op.x;
        for (const r of runs(op.s)) {
          if (r.own) page.drawText(r.s, { x, y, size: op.size, font: font[op.font], color });
          else await drawGlyph(page, r.s, x, y, op.size);
          x += (r.own ? font[op.font].widthOfTextAtSize(r.s, op.size) : otherWidth(r.s, op.size)) + (op.track ?? 0) * [...r.s].length;
        }
        if (op.track) page.pushOperators(popGraphicsState());
      } else if (op.t === 'photo') {
        let img = photos.get(op.id);
        if (img === undefined) {
          img = await embedPhoto(op.id);
          photos.set(op.id, img);
        }
        if (img) page.drawImage(img, { x: op.x, y: PAGE.h - op.y - op.h, width: op.w, height: op.h });
      } else if (op.t === 'line') {
        page.drawLine({
          start: { x: op.x, y: PAGE.h - op.y },
          end: { x: op.x + op.w, y: PAGE.h - op.y },
          thickness: op.thick,
          color: INK[op.ink],
          ...(op.dots ? { dashArray: [0.01, 3.4], lineCap: LineCapStyle.Round } : {}),
        });
      } else {
        // Строка оглавления — ссылка на первую страницу главы.
        const annot = doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [op.x, PAGE.h - op.y - op.h, op.x + op.w, PAGE.h - op.y],
          Border: [0, 0, 0],
          Dest: [pages[op.page]!.ref, 'XYZ', null, null, null],
        });
        page.node.addAnnot(doc.context.register(annot));
      }
    }
  }

  // Закладки PDF: месяцы.
  if (book.chapters.length) {
    const root = doc.context.nextRef();
    const refs = book.chapters.map(() => doc.context.nextRef());
    book.chapters.forEach((c, i) => {
      doc.context.assign(
        refs[i]!,
        doc.context.obj({
          Title: PDFHexString.fromText(c.title),
          Parent: root,
          Dest: [pages[c.page]!.ref, 'XYZ', null, null, null],
          ...(i > 0 ? { Prev: refs[i - 1]! } : {}),
          ...(i < refs.length - 1 ? { Next: refs[i + 1]! } : {}),
        }),
      );
    });
    doc.context.assign(root, doc.context.obj({ Type: 'Outlines', First: refs[0]!, Last: refs[refs.length - 1]!, Count: refs.length }));
    doc.catalog.set(PDFName.of('Outlines'), root);
  }

  doc.setTitle(input.title, { showInWindowTitleBar: true });
  doc.setCreator(input.title);
  doc.setProducer(input.title);
  doc.setLanguage('ru');
  const bytes = await doc.save();
  return { bytes, pages: pages.length };

  async function embedPhoto(id: Id): Promise<PDFImage | null> {
    const data = await o.photo(id);
    if (!data) return null;
    try {
      return await doc.embedJpg(data);
    } catch {
      try {
        return await doc.embedPng(data);
      } catch {
        return null;
      }
    }
  }

  async function drawGlyph(page: PDFPage, cluster: string, x: number, y: number, size: number): Promise<void> {
    if (!o.glyphs) return;
    let g = glyphImages.get(cluster);
    if (g === undefined) {
      const d = await o.glyphs.draw(cluster).catch(() => null);
      g = d ? { img: await doc.embedPng(d.png), w: d.w, h: d.h, base: d.base, dx: d.dx } : null;
      glyphImages.set(cluster, g);
    }
    if (!g) return;
    page.drawImage(g.img, { x: x - g.dx * size, y: y - (g.h - g.base) * size, width: g.w * size, height: g.h * size });
  }
}
