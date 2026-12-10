import { describe, expect, it } from 'vitest';
import {
  bookDates, countLabel, dayKey, startsGroup, dayMonthLabel, dayTitle, editorStamp, ENTRY_FORMS, fullStamp, groupByMonthAndDay, monthKey, monthsOf, plural,
  NOTE_FORMS, startedLabel, THOUGHT_FORMS, thoughtDay, timeLabel, trashLeftLabel,
} from './dates';

// Местное время: так же, как его видит владелец на телефоне.
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe('plural', () => {
  it.each([
    [1, 'запись'], [2, 'записи'], [4, 'записи'], [5, 'записей'], [11, 'записей'], [12, 'записей'],
    [14, 'записей'], [21, 'запись'], [22, 'записи'], [25, 'записей'], [101, 'запись'], [111, 'записей'], [0, 'записей'],
  ])('%i → %s', (n, word) => {
    expect(plural(n, ENTRY_FORMS)).toBe(word);
  });

  it('countLabel', () => {
    expect(countLabel(14, ENTRY_FORMS)).toBe('14 записей');
  });
});

describe('подписи дат', () => {
  it('время с нулями', () => {
    expect(timeLabel(at(2026, 12, 8, 9, 5))).toBe('09:05');
    expect(timeLabel(at(2026, 12, 8, 23, 48))).toBe('23:48');
  });

  it('день и месяц в родительном падеже', () => {
    expect(dayMonthLabel(at(2026, 11, 14))).toBe('14 ноября');
  });

  it('заголовок дня с днём недели', () => {
    expect(dayTitle(at(2026, 12, 8))).toBe('8 декабря · вторник');
    expect(dayTitle(at(2026, 11, 14))).toBe('14 ноября · суббота');
  });

  it('даты книги на титульном листе: год пишется один раз, если он общий', () => {
    expect(bookDates(at(2026, 12, 8, 9), at(2026, 12, 8, 23))).toBe('8 декабря 2026');
    expect(bookDates(at(2026, 12, 8), at(2026, 12, 10))).toBe('8 декабря — 10 декабря 2026');
    expect(bookDates(at(2026, 12, 8), at(2027, 3, 3))).toBe('8 декабря 2026 — 3 марта 2027');
  });

  it('шапка окна записи', () => {
    expect(editorStamp(at(2026, 12, 8, 9, 12))).toBe('8 декабря · 09:12');
  });

  it('результат поиска: день, месяц, год и время', () => {
    expect(fullStamp(at(2026, 12, 8, 23, 41))).toBe('8 декабря 2026 · 23:41');
  });

  it('титульный лист', () => {
    expect(startedLabel(at(2026, 12, 8))).toBe('начат 8 декабря 2026');
  });

  it('ключи месяца и дня по местному времени', () => {
    expect(monthKey(at(2026, 12, 31, 23, 59))).toBe(2026 * 12 + 11);
    expect(monthKey(at(2027, 1, 1, 0, 0))).toBe(2027 * 12);
    expect(dayKey(at(2026, 12, 8, 0, 1))).toBe('2026-12-08');
    expect(dayKey(at(2026, 12, 8, 23, 59))).toBe('2026-12-08');
  });
});

describe('groupByMonthAndDay', () => {
  const e = (id: string, t: number) => ({ id, createdAt: t });

  it('пустой список', () => {
    expect(groupByMonthAndDay([])).toEqual([]);
  });

  it('сортирует от старых к новым и раскладывает по месяцам и дням', () => {
    const items = [
      e('c', at(2026, 12, 8, 8, 50)),
      e('a', at(2026, 11, 14, 21, 10)),
      e('b', at(2026, 11, 14, 21, 16)),
      e('d', at(2026, 12, 8, 9, 30)),
      e('x', at(2026, 11, 19, 23, 48)),
    ];
    const months = groupByMonthAndDay(items);
    expect(months.map((m) => `${m.name} ${m.year}: ${m.count}`)).toEqual(['Ноябрь 2026: 3', 'Декабрь 2026: 2']);
    expect(months[0]!.days.map((d) => d.key)).toEqual(['2026-11-14', '2026-11-19']);
    expect(months[0]!.days[0]!.items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(months[1]!.days[0]!.items.map((i) => i.id)).toEqual(['c', 'd']);
    expect(months[1]!.days[0]!.at).toBe(at(2026, 12, 8, 8, 50));
  });

  it('один и тот же месяц разных лет — разные главы', () => {
    const months = groupByMonthAndDay([e('a', at(2026, 12, 1)), e('b', at(2027, 12, 1))]);
    expect(months.map((m) => `${m.name} ${m.year}`)).toEqual(['Декабрь 2026', 'Декабрь 2027']);
  });

  it('не меняет исходный массив', () => {
    const items = [e('b', at(2026, 12, 2)), e('a', at(2026, 12, 1))];
    groupByMonthAndDay(items);
    expect(items.map((i) => i.id)).toEqual(['b', 'a']);
  });
});

describe('startsGroup: время только у первой записи из серии', () => {
  const t0 = at(2026, 11, 28, 13, 2);
  const min = 60 * 1000;
  it('первая запись дня — всегда со временем', () => {
    expect(startsGroup(undefined, t0)).toBe(true);
  });
  it('через 2 и ровно 5 минут — без времени', () => {
    expect(startsGroup(t0, t0 + 2 * min)).toBe(false);
    expect(startsGroup(t0, t0 + 5 * min)).toBe(false);
  });
  it('через 5 минут и 1 секунду — снова со временем', () => {
    expect(startsGroup(t0, t0 + 5 * min + 1000)).toBe(true);
  });
  it('цепочка: считается от предыдущей записи, а не от первой', () => {
    const times = [t0, t0 + 4 * min, t0 + 8 * min, t0 + 20 * min];
    expect(times.map((t, i) => startsGroup(times[i - 1], t))).toEqual([true, false, false, true]);
  });
});

describe('monthsOf: оглавление', () => {
  const e = (t: number) => ({ createdAt: t });

  it('пустой дневник — пустое оглавление', () => {
    expect(monthsOf([])).toEqual([]);
  });

  it('месяцы от старых к новым, у каждого число записей', () => {
    const list = [e(at(2026, 12, 8)), e(at(2026, 11, 14)), e(at(2026, 12, 1)), e(at(2027, 1, 3)), e(at(2026, 11, 30, 23, 59))];
    expect(monthsOf(list)).toEqual([
      { key: 2026 * 12 + 10, name: 'Ноябрь', year: 2026, count: 2 },
      { key: 2026 * 12 + 11, name: 'Декабрь', year: 2026, count: 2 },
      { key: 2027 * 12, name: 'Январь', year: 2027, count: 1 },
    ]);
  });
});

describe('мысли и заметки', () => {
  it('формы слов', () => {
    expect(countLabel(3, THOUGHT_FORMS)).toBe('3 мысли');
    expect(countLabel(1, NOTE_FORMS)).toBe('1 заметка');
    expect(countLabel(5, NOTE_FORMS)).toBe('5 заметок');
  });

  it('дата мысли: год только если не нынешний', () => {
    const now = at(2026, 12, 10);
    expect(thoughtDay(at(2026, 11, 16), now)).toBe('16 ноября');
    expect(thoughtDay(at(2025, 3, 2), now)).toBe('2 марта 2025');
  });
});

describe('корзина: сколько осталось', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const t0 = at(2026, 12, 1);

  it('только что удалил — 30 дней', () => {
    expect(trashLeftLabel(t0, t0)).toBe('осталось 30 дней');
    expect(trashLeftLabel(t0, t0 + 1000)).toBe('осталось 30 дней');
  });

  it('формы и последний день', () => {
    expect(trashLeftLabel(t0, t0 + 9 * DAY)).toBe('остался 21 день');
    expect(trashLeftLabel(t0, t0 + 27 * DAY)).toBe('осталось 3 дня');
    expect(trashLeftLabel(t0, t0 + 29.5 * DAY)).toBe('остался 1 день');
    expect(trashLeftLabel(t0, t0 + 31 * DAY)).toBe('остался 1 день');
  });
});
