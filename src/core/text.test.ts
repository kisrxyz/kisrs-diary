import { describe, expect, it } from 'vitest';
import { cleanText, foldForSearch, matches, shorten, snippet, typography } from './text';

describe('cleanText: переносы как в Telegram', () => {
  it('каждый перенос остаётся строкой, пустые строки внутри остаются', () => {
    expect(cleanText('Утро.\nКофе.\n\nПока всё хорошо.')).toBe('Утро.\nКофе.\n\nПока всё хорошо.');
  });
  it('убирает пробелы в конце строк и пустые строки по краям, \\r\\n → \\n', () => {
    expect(cleanText('\n\n  Первая  \r\nвторая\t\n\n')).toBe('  Первая\nвторая');
  });
  it('пустой текст', () => {
    expect(cleanText('  \n \n')).toBe('');
  });
});

describe('поиск', () => {
  it('ё и е — одна буква, регистр не важен, длина не меняется', () => {
    const s = 'Ещё Ёлка';
    expect(foldForSearch(s)).toBe('еще елка');
    expect(foldForSearch(s)).toHaveLength(s.length);
  });

  it('matches смотрит во все поля', () => {
    expect(matches('сенека', 'Пока мы откладываем жизнь', 'Сенека, письма')).toBe(true);
    expect(matches('елка', 'Ёлка во дворе')).toBe(true);
    expect(matches('кот', 'собака', undefined)).toBe(false);
    expect(matches('  ', 'что угодно')).toBe(false);
  });

  it('snippet находит совпадение и сохраняет исходное написание', () => {
    const s = snippet('Первый снег, который не растаял к обеду.', 'СНЕГ');
    expect(s).toEqual({ before: 'Первый ', match: 'снег', after: ', который не растаял к обеду.', cutStart: false, cutEnd: false });
  });

  it('snippet подсвечивает «ё», даже если искали через «е»', () => {
    expect(snippet('Начал печатать и стёр.', 'стер')?.match).toBe('стёр');
  });

  it('snippet обрезает длинный текст по словам', () => {
    const long = 'слово '.repeat(30) + 'НЕБО ' + 'другое '.repeat(30);
    const s = snippet(long, 'небо', 20, 20)!;
    expect(s.cutStart).toBe(true);
    expect(s.cutEnd).toBe(true);
    expect(s.before.startsWith('слово')).toBe(true);
    expect(s.after.trimEnd().endsWith('другое')).toBe(true);
  });

  it('snippet без совпадения', () => {
    expect(snippet('текст', 'нет')).toBeNull();
  });
});

describe('typography', () => {
  it('дефис между словами — тире, прямые кавычки — ёлочки', () => {
    expect(typography('Усталость - не лень. Он сказал "привет", а я "(ну да)"')).toBe('Усталость — не лень. Он сказал «привет», а я «(ну да)»');
  });
  it('дефис внутри слова не трогает', () => {
    expect(typography('кто-то где-нибудь')).toBe('кто-то где-нибудь');
  });
  it('тире в начале строки (диалог)', () => {
    expect(typography('- Привет.\n- Привет.')).toBe('— Привет.\n— Привет.');
  });
});

describe('shorten', () => {
  it('короткий текст как есть, первая строка', () => {
    expect(shorten('Коротко.', 40)).toBe('Коротко.');
    expect(shorten('Первая строка\nвторая', 40)).toBe('Первая строка…');
  });

  it('длинный режется по слову', () => {
    expect(shorten('Пока мы откладываем жизнь, она проходит.', 20)).toBe('Пока мы откладываем…');
    expect(shorten('Оченьдлинноеслово без пробелов', 10)).toBe('Оченьдлинн…');
  });
});
