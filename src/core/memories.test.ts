import { describe, expect, it } from 'vitest';
import { onThisDay, yearsAgoLabel } from './memories';

const at = (s: string) => new Date(s).getTime();
const e = (id: string, s: string) => ({ id, createdAt: at(s) });

describe('onThisDay', () => {
  it('находит записи этого же числа в прошлые годы, ближний год первым', () => {
    const list = [
      e('a', '2024-12-10T09:00'),
      e('b', '2025-12-10T23:30'),
      e('c', '2025-12-10T08:15'),
      e('d', '2025-12-11T00:10'),
      e('e', '2025-12-09T23:50'),
      e('today', '2026-12-10T07:00'),
    ];
    const r = onThisDay(list, at('2026-12-10T12:00'));
    expect(r.map((m) => [m.year, m.yearsAgo, m.items.map((x) => x.id)])).toEqual([
      [2025, 1, ['c', 'b']],
      [2024, 2, ['a']],
    ]);
  });

  it('пусто, если в прошлые годы в этот день ничего не писал', () => {
    expect(onThisDay([e('a', '2025-11-10T09:00'), e('b', '2026-12-10T09:00')], at('2026-12-10T12:00'))).toEqual([]);
  });

  it('29 февраля вспоминается 28-го, если год не високосный', () => {
    const list = [e('leap', '2024-02-29T10:00'), e('feb28', '2024-02-28T10:00')];
    expect(onThisDay(list, at('2025-02-28T12:00')).flatMap((m) => m.items.map((x) => x.id))).toEqual(['feb28', 'leap']);
    // В високосный год — в свой день.
    expect(onThisDay(list, at('2028-02-28T12:00')).flatMap((m) => m.items.map((x) => x.id))).toEqual(['feb28']);
    expect(onThisDay(list, at('2028-02-29T12:00')).flatMap((m) => m.items.map((x) => x.id))).toEqual(['leap']);
  });
});

describe('yearsAgoLabel', () => {
  it('по-русски', () => {
    expect(yearsAgoLabel(1)).toBe('Год назад');
    expect(yearsAgoLabel(2)).toBe('2 года назад');
    expect(yearsAgoLabel(5)).toBe('5 лет назад');
    expect(yearsAgoLabel(21)).toBe('21 год назад');
  });
});
