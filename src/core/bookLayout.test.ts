import { describe, expect, it } from 'vitest';
import { AREA, layoutBook, PAGE, type Book, type BookFonts, type Op } from './bookLayout';

// Выдуманный шрифт: каждый знак — полкегля. Переносов нет.
const fonts: BookFonts = { measure: (s, _f, size) => [...s].length * size * 0.5, hyphenate: (w) => w };
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const WORDS = 'утро холодно кофе автобус опоздал зато успел дочитать главу вечером позвоню маме снег пошёл'.split(' ');
const words = (n: number, seed = 0) => Array.from({ length: n }, (_, i) => WORDS[(i * 7 + seed) % WORDS.length]).join(' ');

type E = { id: string; text: string; photoIds: string[]; createdAt: number };
const entry = (id: string, createdAt: number, text: string, photoIds: string[] = []): E => ({ id, text, photoIds, createdAt });

function diary(): E[] {
  const list: E[] = [];
  let n = 0;
  for (let d = 1; d <= 30; d++) {
    list.push(entry('a' + n++, at(2026, 11, d, 9), words(5 + ((d * 13) % 70), d)));
    if (d % 3 === 0) list.push(entry('a' + n++, at(2026, 11, d, 9, 3), words(8, d)));
    if (d % 4 === 0) list.push(entry('a' + n++, at(2026, 11, d, 22), words(30 + d, d) + '\n\n' + words(12, d)));
  }
  list.push(entry('p1', at(2026, 12, 1, 10), 'С фото.', ['wide']));
  list.push(entry('p2', at(2026, 12, 2, 10), '', ['tall']));
  list.push(entry('last', at(2026, 12, 10, 23), words(40)));
  return list;
}
const photos = new Map([
  ['wide', { width: 1600, height: 1200 }],
  ['tall', { width: 1000, height: 3000 }],
]);
const make = (list: E[] = diary()) => layoutBook({ entries: list, photos, title: 'Kisr’s Diary' }, fonts);
const texts = (ops: Op[], role?: string) => ops.flatMap((o) => (o.t === 'text' && (!role || o.role === role) ? [o.s] : []));
const bodyPages = (b: Book) => b.pages.slice(b.chapters[0]!.page);

describe('layoutBook', () => {
  it('размер листа — A5', () => {
    expect(PAGE.w).toBeCloseTo(419.53, 1);
    expect(PAGE.h).toBeCloseTo(595.28, 1);
  });

  it('титульный лист: название и даты книги, без номера страницы', () => {
    const b = make();
    expect(texts(b.pages[0]!.ops)).toEqual(['Kisr’s Diary', '1 НОЯБРЯ — 10 ДЕКАБРЯ 2026']);
  });

  it('оглавление: месяцы с номерами страниц, по строке можно перейти', () => {
    const b = make();
    expect(b.chapters.map((c) => c.title)).toEqual(['Ноябрь 2026', 'Декабрь 2026']);
    const toc = b.pages[1]!.ops;
    expect(texts(toc, 'toc-title')).toEqual(['Оглавление']);
    expect(texts(toc, 'toc-name')).toEqual(['Ноябрь 2026', 'Декабрь 2026']);
    expect(texts(toc, 'toc-page')).toEqual(b.chapters.map((c) => String(c.page + 1)));
    expect(toc.flatMap((o) => (o.t === 'link' ? [o.page] : []))).toEqual(b.chapters.map((c) => c.page));
  });

  it('несколько лет — в оглавлении годы заголовками, месяцы без года', () => {
    const b = make([entry('x', at(2025, 12, 31, 23), 'Старый год.'), entry('y', at(2026, 1, 1, 1), 'Новый год.')]);
    expect(b.chapters.map((c) => c.title)).toEqual(['Декабрь 2025', 'Январь 2026']);
    expect(texts(b.pages[1]!.ops).slice(1)).toEqual(['2025', 'Декабрь', '3', '2026', 'Январь', '4']);
  });

  it('длинное оглавление переходит на следующие страницы, год не остаётся внизу один', () => {
    const list: E[] = [];
    for (let y = 2020; y <= 2026; y++) for (let m = 1; m <= 12; m++) list.push(entry(`${y}-${m}`, at(y, m, 5), 'Запись.'));
    const b = make(list);
    expect(b.chapters).toHaveLength(84);
    const tocPages = b.chapters[0]!.page - 1;
    expect(tocPages).toBeGreaterThan(1);
    const toc = b.pages.slice(1, 1 + tocPages);
    expect(toc.flatMap((p) => texts(p.ops, 'toc-page'))).toEqual(b.chapters.map((c) => String(c.page + 1)));
    for (const p of toc) {
      const roles = p.ops.flatMap((o) => (o.t === 'text' ? [o.role] : []));
      expect(roles[roles.length - 1]).toBe('toc-page');
      for (const o of p.ops) if (o.t === 'text') expect(o.y).toBeLessThanOrEqual(AREA.bottom);
    }
  });

  it('каждый месяц — с новой страницы, на ней нет колонтитула', () => {
    const b = make();
    expect(b.chapters[0]!.page).toBe(2);
    for (const c of b.chapters) {
      const ops = b.pages[c.page]!.ops;
      expect(texts(ops, 'chapter')).toEqual([c.title.split(' ')[0]]);
      expect(texts(ops, 'running')).toEqual([]);
    }
  });

  it('номер страницы внизу на каждой странице текста, колонтитул — месяц', () => {
    const b = make();
    const first = b.chapters[0]!.page;
    expect(texts(b.pages[0]!.ops, 'folio')).toEqual([]);
    bodyPages(b).forEach((p, i) => {
      expect(texts(p.ops, 'folio')).toEqual([String(first + i + 1)]);
      if (!b.chapters.some((c) => c.page === first + i)) expect(texts(p.ops, 'running')).toHaveLength(1);
    });
    expect(texts(b.pages[first + 1]!.ops, 'running')).toEqual(['НОЯБРЬ 2026']);
  });

  it('текст записей весь на месте и по порядку', () => {
    const list = diary();
    const b = make(list);
    const got = bodyPages(b).flatMap((p) => texts(p.ops, 'body')).join(' ').split(/\s+/);
    const want = list.map((e) => e.text).join(' ').split(/\s+/).filter(Boolean);
    expect(got).toEqual(want);
  });

  it('дни — заголовками, время — только у первой записи серии в 5 минут', () => {
    const b = make([entry('1', at(2026, 12, 8, 9), 'Раз.'), entry('2', at(2026, 12, 8, 9, 4), 'Два.'), entry('3', at(2026, 12, 8, 23, 41), 'Три.')]);
    const ops = b.pages[2]!.ops;
    expect(texts(ops, 'day')).toEqual(['8 ДЕКАБРЯ · ВТОРНИК']);
    expect(texts(ops, 'time')).toEqual(['09:00', '23:41']);
  });

  it('заголовок дня и время не остаются внизу страницы без текста', () => {
    for (let k = 0; k < 12; k++) {
      const list = diary().map((e, i) => ({ ...e, text: e.text ? e.text + ' ' + words((i * k) % 9) : e.text }));
      for (const p of bodyPages(make(list))) {
        const roles = p.ops.flatMap((o) => (o.t === 'text' && o.role !== 'folio' && o.role !== 'running' ? [o.role] : o.t === 'photo' ? ['photo'] : []));
        const lastHead = Math.max(roles.lastIndexOf('day'), roles.lastIndexOf('time'));
        if (lastHead >= 0) expect(roles.slice(lastHead + 1).some((r) => r === 'body' || r === 'photo')).toBe(true);
      }
    }
  });

  it('фото целиком на странице, внутри полей и не выше 62 % полосы', () => {
    const b = make();
    const shots = b.pages.flatMap((p) => p.ops.filter((o) => o.t === 'photo'));
    expect(shots).toHaveLength(2);
    for (const o of shots) {
      if (o.t !== 'photo') continue;
      expect(o.y).toBeGreaterThanOrEqual(AREA.top - 1e-6);
      expect(o.y + o.h).toBeLessThanOrEqual(AREA.bottom + 1e-6);
      expect(o.x).toBeGreaterThanOrEqual(AREA.x - 1e-6);
      expect(o.x + o.w).toBeLessThanOrEqual(AREA.x + AREA.w + 1e-6);
      expect(o.h).toBeLessThanOrEqual((AREA.bottom - AREA.top) * 0.62 + 1e-6);
      expect(o.w / o.h).toBeCloseTo(o.id === 'wide' ? 4 / 3 : 1 / 3, 3);
    }
  });

  it('строки текста не выходят за поля', () => {
    for (const p of bodyPages(make()))
      for (const o of p.ops)
        if (o.t === 'text' && o.role === 'body') {
          expect(o.y).toBeGreaterThan(AREA.top);
          expect(o.y).toBeLessThanOrEqual(AREA.bottom);
          expect(o.x + fonts.measure(o.s, o.font, o.size)).toBeLessThanOrEqual(AREA.x + AREA.w + 1e-6);
        }
  });

  it('строки, кроме последней в абзаце, растянуты по ширине полосы', () => {
    const b = make([entry('1', at(2026, 12, 8, 9), words(60) + '\nкоротко')]);
    const lines = new Map<number, Op[]>();
    for (const o of b.pages[2]!.ops) if (o.t === 'text' && o.role === 'body') lines.set(o.y, [...(lines.get(o.y) ?? []), o]);
    const rows = [...lines.values()];
    const right = (ops: Op[]) => {
      const o = ops[ops.length - 1]!;
      return o.t === 'text' ? o.x + fonts.measure(o.s, o.font, o.size) : 0;
    };
    for (const r of rows.slice(0, -2)) expect(right(r)).toBeCloseTo(AREA.x + AREA.w, 3);
    expect(texts(rows[rows.length - 1]!)).toEqual(['коротко']);
  });
});
