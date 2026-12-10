import { readFileSync, writeFileSync } from 'node:fs';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { makeBookPdf } from './makeBook';

// Выдуманные записи — не данные владельца.
const font = (name: string) => new Uint8Array(readFileSync(new URL(`./fonts/${name}`, import.meta.url)));
const fonts = { regular: font('Lora-Regular.ttf'), medium: font('Lora-Medium.ttf') };
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const LONG =
  'Длинный день. Много думал о том, зачем вообще всё это записываю. Наверное, чтобы через год открыть и удивиться - ' +
  'как всё было по-другому, и "что тогда казалось важным". Достопримечательности так и не посмотрел, зато выспался.';

async function diary() {
  const photo = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#b98a5e' } }).jpeg().toBuffer();
  const entries = [];
  for (let d = 1; d <= 30; d++) {
    entries.push({ id: 'n' + d, text: d % 2 ? LONG : 'Снег пошёл.\nВечером позвоню маме.', photoIds: [], createdAt: at(2026, 11, d, 9) });
    if (d % 5 === 0) entries.push({ id: 'm' + d, text: 'И ещё одно 🙂 подряд ❤️', photoIds: [], createdAt: at(2026, 11, d, 9, 2) });
  }
  entries.push({ id: 'p', text: 'С фото.', photoIds: ['ph', 'missing'], createdAt: at(2026, 12, 1, 10) });
  entries.push({ id: 'z', text: LONG + '\n\n' + LONG, photoIds: [], createdAt: at(2026, 12, 10, 23, 41) });
  const photos = new Map([['ph', { width: 160, height: 120 }]]);
  return { input: { entries, photos, title: 'Kisr’s Diary' }, photo: async (id: string) => (id === 'ph' ? new Uint8Array(photo) : null) };
}

describe('makeBookPdf', () => {
  it('собирает PDF: листы A5, закладки по месяцам, оглавление со ссылками, название', async () => {
    const { input, photo } = await diary();
    const { bytes, pages } = await makeBookPdf(input, { fonts, photo });
    if (process.env.KD_PDF_OUT) writeFileSync(process.env.KD_PDF_OUT, bytes);

    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(pages);
    expect(pages).toBeGreaterThan(6);
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([420, 595]);
    expect(doc.getTitle()).toBe('Kisr’s Diary');

    const outlines = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict);
    expect(outlines.lookup(PDFName.of('Count'), PDFNumber).asNumber()).toBe(2);

    const annots = doc.getPage(1).node.lookup(PDFName.of('Annots'), PDFArray);
    expect(annots.size()).toBe(2);
    // Шрифт внутри файла — только нужные буквы: файл маленький.
    expect(bytes.length).toBeLessThan(200_000);
  });
});
