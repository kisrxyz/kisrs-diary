import { describe, expect, it } from 'vitest';
import { MIN_QUERY, searchEntries } from './search';

const at = (d: number, h = 12) => new Date(2026, 11, d, h).getTime();
const e = (id: string, text: string, t: number) => ({ id, text, createdAt: t });

const list = [
  e('a', 'Первый снег, который не растаял к обеду.', at(1)),
  e('b', 'Снег. Опять снег.', at(5)),
  e('c', 'Кофе и автобус.', at(3)),
  e('d', '', at(6)),
  e('e', 'Ёлку поставили во дворе.', at(7)),
];

describe('searchEntries', () => {
  it('короткий запрос ничего не ищет', () => {
    expect(MIN_QUERY).toBe(2);
    expect(searchEntries(list, ' с ')).toEqual({ hits: [], total: 0 });
    expect(searchEntries(list, '   ')).toEqual({ hits: [], total: 0 });
  });

  it('находит без учёта регистра, новые сверху', () => {
    const r = searchEntries(list, 'СНЕГ');
    expect(r.total).toBe(2);
    expect(r.hits.map((h) => h.id)).toEqual(['b', 'a']);
    expect(r.hits[0]).toMatchObject({ at: at(5), snippet: { before: '', match: 'Снег', after: '. Опять снег.' } });
  });

  it('«е» находит «ё», подсвечено исходное написание', () => {
    const r = searchEntries(list, 'елку');
    expect(r.hits.map((h) => h.id)).toEqual(['e']);
    expect(r.hits[0]!.snippet.match).toBe('Ёлку');
  });

  it('фраза ищется целиком, пробелы по краям не мешают', () => {
    expect(searchEntries(list, '  кофе и ').hits.map((h) => h.id)).toEqual(['c']);
    expect(searchEntries(list, 'кофе автобус').total).toBe(0);
  });

  it('показывает не больше limit, но считает все', () => {
    const many = Array.from({ length: 30 }, (_, i) => e('m' + i, 'день ' + i, at(1) + i));
    const r = searchEntries(many, 'день', 10);
    expect(r.total).toBe(30);
    expect(r.hits).toHaveLength(10);
    expect(r.hits[0]!.id).toBe('m29');
  });
});
