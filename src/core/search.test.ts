import { describe, expect, it } from 'vitest';
import { MIN_QUERY, searchEntries, searchThoughts } from './search';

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

describe('searchThoughts', () => {
  const n = (id: string, text: string, t: number) => ({ id, text, createdAt: t, updatedAt: t });
  const thoughts = [
    { id: 't1', text: 'Пока мы откладываем жизнь, она проходит.', source: 'Сенека, письма', createdAt: at(1), updatedAt: at(1),
      notes: [n('n1', 'Прочитал в метро, зацепило про жизнь.', at(2)), n('n2', 'Перечитал — уже не так.', at(8))] },
    { id: 't2', text: 'Делай медленно, получится быстрее.', source: 'тренер в зале', createdAt: at(4), updatedAt: at(4) },
    { id: 't3', text: 'Ёлки-палки, как всё просто.', createdAt: at(6), updatedAt: at(6), notes: [] },
  ];

  it('короткий запрос ничего не ищет', () => {
    expect(searchThoughts(thoughts, 'ж')).toEqual({ hits: [], total: 0 });
  });

  it('находит по тексту мысли', () => {
    const r = searchThoughts(thoughts, 'медленно');
    expect(r.total).toBe(1);
    expect(r.hits[0]).toMatchObject({ kind: 'thought', id: 't2', thoughtId: 't2', at: at(4), source: null, thoughtText: 'Делай медленно, получится быстрее.' });
    expect(r.hits[0]!.snippet).toMatchObject({ before: 'Делай ', match: 'медленно' });
  });

  it('находит по «откуда»: текст мысли не подсвечен', () => {
    const r = searchThoughts(thoughts, 'ТРЕНЕР');
    expect(r.hits).toHaveLength(1);
    expect(r.hits[0]).toMatchObject({ kind: 'thought', id: 't2', snippet: null });
    expect(r.hits[0]!.source).toMatchObject({ before: '', match: 'тренер', after: ' в зале' });
  });

  it('совпало и в тексте, и в «откуда» — одна находка с обеими подсветками', () => {
    const r = searchThoughts([{ id: 'x', text: 'Сказал зал', source: 'тренер в зале', createdAt: at(1), updatedAt: at(1) }], 'зал');
    expect(r.total).toBe(1);
    expect(r.hits[0]!.snippet?.match).toBe('зал');
    expect(r.hits[0]!.source?.match).toBe('зал');
  });

  it('находит заметки и мысли вместе, новые сверху по своему времени', () => {
    const r = searchThoughts(thoughts, 'жизн');
    expect(r.hits.map((h) => [h.kind, h.id])).toEqual([['note', 'n1'], ['thought', 't1']]);
    expect(r.hits[0]).toMatchObject({ thoughtId: 't1', at: at(2), thoughtText: 'Пока мы откладываем жизнь, она проходит.' });
  });

  it('«е» находит «ё»', () => {
    expect(searchThoughts(thoughts, 'елки').hits.map((h) => h.id)).toEqual(['t3']);
    expect(searchThoughts(thoughts, 'перечитал').hits.map((h) => h.id)).toEqual(['n2']);
  });

  it('показывает не больше limit, но считает все', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: 'm' + i, text: 'мысль ' + i, createdAt: at(1) + i, updatedAt: at(1) + i }));
    const r = searchThoughts(many, 'мысль', 5);
    expect(r.total).toBe(12);
    expect(r.hits).toHaveLength(5);
    expect(r.hits[0]!.id).toBe('m11');
  });
});
