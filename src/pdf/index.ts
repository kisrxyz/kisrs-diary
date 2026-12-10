// Книга в PDF в приложении: шрифты из сборки (работают и без сети — их хранит service worker), эмодзи рисует
// устройство. Модуль грузится только когда собираешь PDF: обычному запуску дневника он не мешает.

import type { BookInput } from '../core/bookLayout';
import type { Id } from '../core/types';
import mediumUrl from './fonts/Lora-Medium.ttf?url';
import regularUrl from './fonts/Lora-Regular.ttf?url';
import { canvasGlyphs } from './glyphs';
import { makeBookPdf } from './makeBook';

const bytes = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Шрифт не загрузился: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

export async function buildBook(input: BookInput, photo: (id: Id) => Promise<Uint8Array | null>): Promise<{ bytes: Uint8Array; pages: number }> {
  const [regular, medium] = await Promise.all([bytes(regularUrl), bytes(mediumUrl)]);
  return makeBookPdf(input, { fonts: { regular, medium }, photo, glyphs: canvasGlyphs('#2B2420') });
}
