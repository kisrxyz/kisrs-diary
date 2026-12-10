// Дневник как книга в PDF (spec §8): раскладка по страницам A5. Здесь только геометрия — что и где нарисовать;
// сам PDF собирает src/pdf/makeBook.ts. Шрифт и переносы приходят снаружи (BookFonts), поэтому раскладка
// проверяется тестами без настоящего шрифта.
//
// Книга: титульный лист («Kisr’s Diary» и даты), оглавление с номерами страниц, дальше месяцы — главы, каждая
// с новой страницы. День — заголовком, над записью время (у серии записей в 5 минут — одно), фото на своих местах.
// Как и в режиме страниц: заголовок дня и время не остаются внизу страницы без текста, фото не режется.
// Внизу номер страницы, вверху — месяц (кроме первой страницы главы).

import { bookDates, dayTitle, groupByMonthAndDay, startsGroup, timeLabel } from './dates';
import { typography } from './text';
import { breakText } from './typeset';
import type { Id } from './types';

/** A5 в пунктах PDF. */
export const PAGE = { w: 419.53, h: 595.28 } as const;
/** Полоса набора: x и ширина, верх и низ (от верха листа). */
export const AREA = { x: 52, w: PAGE.w - 104, top: 64, bottom: PAGE.h - 70 } as const;
const AREA_H = AREA.bottom - AREA.top;

export type FontKey = 'regular' | 'medium';
export type Ink = 'ink' | 'muted' | 'accent';

export interface BookFonts {
  /** Ширина строки этим шрифтом и кеглем, в пунктах. */
  measure(s: string, font: FontKey, size: number): number;
  /** Слово с мягкими переносами (U+00AD). */
  hyphenate(word: string): string;
}

/** Что нарисовать. y текста — базовая линия от верха листа; у фото, линии и ссылки — верхний край. */
export type Op =
  | { t: 'text'; x: number; y: number; s: string; font: FontKey; size: number; ink: Ink; track?: number; role: string }
  | { t: 'photo'; x: number; y: number; w: number; h: number; id: Id }
  | { t: 'line'; x: number; y: number; w: number; ink: Ink; thick: number; dots?: boolean }
  | { t: 'link'; x: number; y: number; w: number; h: number; page: number };

export interface BookPage {
  ops: Op[];
}

export interface Book {
  pages: BookPage[];
  /** Главы (месяцы) и номер их первой страницы (с нуля) — для оглавления и закладок PDF. */
  chapters: { title: string; page: number }[];
}

export interface BookInput {
  entries: readonly { id: Id; text: string; photoIds: readonly Id[]; createdAt: number }[];
  /** Размеры фото, которые есть на устройстве. Фото без размеров пропускается. */
  photos: ReadonlyMap<Id, { width: number; height: number }>;
  title: string;
}

// Кегль и интерлиньяж основного текста.
const BODY = 10.5;
const LEAD = 15.6;
const BASE = 11.4; // базовая линия от верха строки
const PHOTO_MAX = 0.62;
/** Разрядка заглавных: 0,105 кегля. Шире — и программы для PDF копируют «Н О Я Б Р Ь» вместо «НОЯБРЬ». */
const caps = (size: number) => size * 0.105;

/** Блок на странице. keepNext — не отрывать от следующего; dropAtTop — не начинать им страницу (пустая строка). */
interface Block {
  h: number;
  before: number;
  keepNext?: boolean;
  breakBefore?: boolean;
  dropAtTop?: boolean;
  chapter?: { key: number; title: string; running: string };
  draw(y: number): Op[];
}

export function layoutBook(input: BookInput, fonts: BookFonts): Book {
  const width = (s: string, font: FontKey, size: number, track = 0) => fonts.measure(s, font, size) + track * Math.max(0, [...s].length - 1);
  const text = (s: string, x: number, y: number, size: number, o: { font?: FontKey; ink?: Ink; track?: number; role: string }): Op => ({
    t: 'text', x, y, s, size, font: o.font ?? 'regular', ink: o.ink ?? 'ink', ...(o.track ? { track: o.track } : {}), role: o.role,
  });
  const center = (s: string, y: number, size: number, o: { font?: FontKey; ink?: Ink; track?: number; role: string }): Op =>
    text(s, PAGE.w / 2 - width(s, o.font ?? 'regular', size, o.track) / 2, y, size, o);

  const months = groupByMonthAndDay(input.entries);
  const blocks: Block[] = [];
  const space = fonts.measure(' ', 'regular', BODY);
  const typeset = { measure: (s: string) => fonts.measure(s, 'regular', BODY), hyphenate: fonts.hyphenate, space };

  for (const m of months) {
    const title = `${m.name} ${m.year}`;
    blocks.push({
      h: 118,
      before: 0,
      breakBefore: true,
      chapter: { key: m.key, title, running: title.toUpperCase() },
      draw: (y) => [
        center(m.name, y + 52, 21, { font: 'medium', role: 'chapter' }),
        center(String(m.year), y + 74, 7.5, { ink: 'muted', track: caps(7.5), role: 'chapter-year' }),
      ],
    });
    m.days.forEach((d, di) => {
      blocks.push({
        h: 16,
        before: di === 0 ? 0 : 24,
        keepNext: true,
        draw: (y) => [center(dayTitle(d.at).toUpperCase(), y + 11, 7.3, { ink: 'muted', track: caps(7.3), role: 'day' })],
      });
      let prevAt: number | undefined;
      let first = true;
      for (const e of d.items) {
        const shots = e.photoIds.flatMap((id) => {
          const p = input.photos.get(id);
          return p ? [{ id, ar: p.width / p.height }] : [];
        });
        const lines = e.text ? breakText(typography(e.text), AREA.w, typeset) : [];
        if (!shots.length && !lines.length) continue;
        const cont = !startsGroup(prevAt, e.createdAt);
        prevAt = e.createdAt;
        const own: Block[] = [];
        if (!cont)
          own.push({
            h: 14,
            before: first ? 4 : 12,
            keepNext: true,
            draw: (y) => [text(timeLabel(e.createdAt), AREA.x, y + 10, 7.8, { ink: 'muted', track: 0.3, role: 'time' })],
          });
        for (const s of shots) {
          const w = Math.min(AREA.w, AREA_H * PHOTO_MAX * s.ar);
          const h = w / s.ar;
          own.push({ h, before: own.length ? 4 : 6, draw: (y) => [{ t: 'photo', x: AREA.x + (AREA.w - w) / 2, y, w, h, id: s.id }] });
        }
        // Абзац (до переноса строки) не оставляет одну строку внизу или вверху страницы.
        let start = 0;
        lines.forEach((l, i) => {
          const line: Block = { h: LEAD, before: i === 0 && own.length ? (shots.length ? 6 : 0) : 0, dropAtTop: !l.words.length, draw: (y) => drawLine(l, y + BASE) };
          const n = l.last ? i - start + 1 : 0;
          own.push(line);
          if (l.last) {
            if (n >= 2) {
              own[own.length - n]!.keepNext = true;
              own[own.length - 2]!.keepNext = true;
            }
            start = i + 1;
          }
        });
        // Время записи и первые две строки — вместе.
        const firstLine = own.findIndex((b) => b.h === LEAD);
        if (firstLine >= 0 && firstLine < own.length - 1 && !shots.length) own[firstLine]!.keepNext = true;
        if (cont) own[0]!.before = 6;
        blocks.push(...own);
        first = false;
      }
    });
  }

  function drawLine(l: { words: string[]; widths: number[]; justify: boolean }, y: number): Op[] {
    if (!l.words.length) return [];
    const sum = l.widths.reduce((a, b) => a + b, 0);
    // Последняя строка абзаца не растягивается; но если ей пришлось сжать пробелы — сжимаем и здесь.
    const natural = sum + (l.words.length - 1) * space;
    if (!l.justify && natural <= AREA.w + 1e-6) return [text(l.words.join(' '), AREA.x, y, BODY, { role: 'body' })];
    const gap = (AREA.w - sum) / (l.words.length - 1);
    let x = AREA.x;
    return l.words.map((w, i) => {
      const op = text(w, x, y, BODY, { role: 'body' });
      x += l.widths[i]! + gap;
      return op;
    });
  }

  // ---------- оглавление: сколько страниц займёт, известно заранее ----------
  const years = new Set(months.map((m) => m.year));
  const manyYears = years.size > 1;
  type Row = { year: number } | { month: (typeof months)[number] };
  const rows: Row[] = [];
  for (const m of months) {
    if (manyYears && !rows.some((r) => 'year' in r && r.year === m.year)) rows.push({ year: m.year });
    rows.push({ month: m });
  }
  const ROW = 22;
  const slots: { row: Row; page: number; y: number }[] = [];
  let tp = 0;
  let ry = AREA.top + 74;
  for (const row of rows) {
    // Год не остаётся внизу страницы без своих месяцев.
    if (ry + ('year' in row ? 2 : 1) * ROW > AREA.bottom + 1e-6) {
      tp++;
      ry = AREA.top + ROW;
    }
    slots.push({ row, page: tp, y: ry });
    ry += ROW;
  }
  const tocPages = tp + 1;
  const startPage = 1 + tocPages;

  // ---------- страницы текста ----------
  type Body = { ops: Op[]; running: string; opener: boolean };
  const body: Body[] = [];
  const chapters: Book['chapters'] = [];
  let cur: Body | null = null;
  let y = 0;
  let running = '';
  const newPage = () => {
    cur = { ops: [], running, opener: false };
    body.push(cur);
    y = AREA.top;
  };
  const atTop = () => y === AREA.top;
  const place = (b: Block) => {
    if (atTop() && b.dropAtTop) return;
    let before = atTop() ? 0 : b.before;
    if (!atTop() && y + before + b.h > AREA.bottom + 1e-6) {
      newPage();
      if (b.dropAtTop) return;
      before = 0;
    }
    cur!.ops.push(...b.draw(y + before));
    y += before + b.h;
    if (b.chapter) {
      cur!.opener = true;
      running = b.chapter.running;
      cur!.running = running;
      chapters.push({ title: b.chapter.title, page: startPage + body.length - 1 });
    }
  };
  for (let i = 0; i < blocks.length; ) {
    let j = i;
    while (j < blocks.length - 1 && blocks[j]!.keepNext && !blocks[j + 1]!.breakBefore) j++;
    const group = blocks.slice(i, j + 1);
    if (!cur || (group[0]!.breakBefore && !atTop())) newPage();
    const need = (top: boolean) => group.reduce((s, b, k) => s + b.h + (k === 0 && top ? 0 : b.before), 0);
    if (!atTop() && y + need(false) > AREA.bottom + 1e-6 && need(true) <= AREA_H) newPage();
    group.forEach(place);
    i = j + 1;
  }

  // ---------- титульный лист ----------
  const list = input.entries;
  const firstAt = Math.min(...list.map((e) => e.createdAt));
  const lastAt = Math.max(...list.map((e) => e.createdAt));
  const ty = PAGE.h * 0.4;
  const titlePage: BookPage = {
    ops: list.length
      ? [
          center(input.title, ty, 27, { font: 'medium', role: 'title' }),
          { t: 'line', x: PAGE.w / 2 - 17, y: ty + 20, w: 34, ink: 'accent', thick: 1.1 },
          center(bookDates(firstAt, lastAt).toUpperCase(), ty + 44, 7.6, { ink: 'muted', track: caps(7.6), role: 'dates' }),
        ]
      : [center(input.title, ty, 27, { font: 'medium', role: 'title' })],
  };

  // ---------- оглавление ----------
  const toc: BookPage[] = Array.from({ length: tocPages }, () => ({ ops: [] }));
  toc[0]!.ops.push(center('Оглавление', AREA.top + 30, 15, { font: 'medium', role: 'toc-title' }));
  let chapter = 0;
  for (const { row: r, page, y: ry } of slots) {
    const ops = toc[page]!.ops;
    if ('year' in r) {
      ops.push(center(String(r.year), ry + 2, 7.5, { ink: 'muted', track: caps(7.5), role: 'toc-year' }));
    } else {
      const c = chapters[chapter++]!;
      const name = manyYears ? r.month.name : c.title;
      const num = String(c.page + 1);
      const nw = width(name, 'regular', 11);
      const pw = width(num, 'regular', 11);
      ops.push(text(name, AREA.x, ry, 11, { role: 'toc-name' }));
      ops.push(text(num, AREA.x + AREA.w - pw, ry, 11, { role: 'toc-page' }));
      const a = AREA.x + nw + 8;
      const b = AREA.x + AREA.w - pw - 8;
      if (b > a) ops.push({ t: 'line', x: a, y: ry - 0.5, w: b - a, ink: 'muted', thick: 0.9, dots: true });
      ops.push({ t: 'link', x: AREA.x, y: ry - 15, w: AREA.w, h: ROW, page: c.page });
    }
  }

  // ---------- номер страницы и колонтитул ----------
  const pages: BookPage[] = [titlePage, ...toc];
  body.forEach((p, i) => {
    const n = String(startPage + i + 1);
    const ops = [...p.ops, center(n, PAGE.h - 40, 8.5, { ink: 'muted', role: 'folio' })];
    if (!p.opener && p.running) ops.push(center(p.running, 38, 6.8, { ink: 'muted', track: caps(6.8), role: 'running' }));
    pages.push({ ops });
  });
  return { pages, chapters };
}
