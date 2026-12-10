import { describe, expect, it } from 'vitest';
import { breakText, hyphenPoints } from './typeset';

// Выдуманный шрифт: каждый знак шириной 1, пробел — 1.
const measure = (s: string) => [...s].length;
// Переносы — по «|» в словаре, остальные слова не переносятся.
const DICT: Record<string, string> = {
  записываю: 'за|пи|сы|ваю',
  'записываю,': 'за|пи|сы|ваю,',
  достопримечательности: 'до|сто|при|ме|ча|тель|но|сти',
  вообще: 'во|об|ще',
};
const hyphenate = (w: string) => (DICT[w] ?? w).replace(/\|/g, '\u00AD');
const opts = { measure, hyphenate, space: 1 };
const texts = (text: string, w: number) => breakText(text, w, opts).map((l) => l.words.join(' '));

describe('breakText', () => {
  it('короткий текст — одна строка, не растягивается', () => {
    const [l] = breakText('Снег пошёл.', 30, opts);
    expect(l).toMatchObject({ words: ['Снег', 'пошёл.'], justify: false, last: true });
  });

  it('длинный — по словам, все строки кроме последней растягиваются', () => {
    const lines = breakText('раз два три четыре пять шесть', 14, opts);
    expect(lines.map((l) => l.words.join(' '))).toEqual(['раз два три', 'четыре пять', 'шесть']);
    expect(lines.map((l) => l.justify)).toEqual([true, true, false]);
  });

  it('каждый перенос строки — новая строка, пустая строка остаётся пустой (как в Telegram)', () => {
    const lines = breakText('Первая\n\nТретья', 30, opts);
    expect(lines.map((l) => l.words)).toEqual([['Первая'], [], ['Третья']]);
    expect(lines.map((l) => l.last)).toEqual([true, true, true]);
  });

  it('лишние пробелы между словами схлопываются', () => {
    expect(texts('  раз   два  ', 30)).toEqual(['раз два']);
  });

  it('переносит слово по слогам, если строка иначе выходит слишком редкой', () => {
    // «Он» + «записываю,» не влезает в 10; без переноса в строке осталось бы одно «Он».
    expect(texts('Он записываю, всё', 10)).toEqual(['Он записы-', 'ваю, всё']);
  });

  it('не переносит, если строка и так плотная', () => {
    expect(texts('раз два три вообще', 12)).toEqual(['раз два три', 'вообще']);
  });

  it('тире не начинает строку: держится за слово перед ним', () => {
    // «удивиться» влезает в строку, «—» уже нет: переходят вместе.
    const lines = texts('раз два удивиться — и всё', 18);
    expect(lines.some((l) => l.startsWith('—'))).toBe(false);
    expect(lines).toEqual(['раз два', 'удивиться\u00A0— и\u00A0всё']);
  });

  it('однобуквенное слово (предлог, союз) не остаётся в конце строки', () => {
    const lines = texts('раз два три в лес', 13);
    expect(lines.every((l) => !/(^|\s)\p{L}$/u.test(l))).toBe(true);
    expect(lines).toEqual(['раз два три', 'в\u00A0лес']);
  });

  it('слово с дефисом разрывается после дефиса без нового знака', () => {
    expect(texts('ab cd кто-нибудь', 10)).toEqual(['ab cd кто-', 'нибудь']);
  });

  it('слово длиннее строки режется по знакам', () => {
    const lines = texts('https://example.com/very/long/path', 10);
    expect(lines.every((l) => measure(l) <= 10)).toBe(true);
    expect(lines.join('')).toBe('https://example.com/very/long/path');
  });

  it('ни одна строка не шире полосы', () => {
    const t = 'Длинный день достопримечательности много думал о том зачем вообще всё это записываю, наверное чтобы через год открыть';
    for (const w of [9, 12, 17, 25, 40])
      for (const l of breakText(t, w, opts)) {
        const natural = l.widths.reduce((a, b) => a + b, 0) + Math.max(0, l.words.length - 1);
        // Пробелы сжимаются не больше чем на 15 %.
        expect(natural - (l.words.length - 1) * 0.15).toBeLessThanOrEqual(w + 1e-9);
      }
  });
});

describe('hyphenPoints', () => {
  it('места переноса: по слогам — с дефисом, после своего дефиса — без; хвост помнит свои места', () => {
    expect(hyphenPoints('во\u00ADоб\u00ADще')).toEqual([
      { head: 'во-', tail: 'об\u00ADще' },
      { head: 'вооб-', tail: 'ще' },
    ]);
    expect(hyphenPoints('кто-нибудь')).toEqual([{ head: 'кто-', tail: 'нибудь' }]);
  });

  it('не оставляет одну букву на строке', () => {
    expect(hyphenPoints('о\u00ADкно')).toEqual([]);
    expect(hyphenPoints('ок\u00ADно,')).toEqual([{ head: 'ок-', tail: 'но,' }]);
  });
});
