// Даты по-русски и группировка ленты: месяц — глава, день — заголовок (spec §3.1).

export const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'] as const;
export const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'] as const;
export const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'] as const;

/** plural(5, ['запись', 'записи', 'записей']) → 'записей'. */
export function plural(n: number, forms: readonly [string, string, string]): string {
  const a = Math.abs(n) % 10;
  const b = Math.abs(n) % 100;
  if (a === 1 && b !== 11) return forms[0];
  if (a >= 2 && a <= 4 && (b < 10 || b >= 20)) return forms[1];
  return forms[2];
}

/** «5 записей» */
export function countLabel(n: number, forms: readonly [string, string, string]): string {
  return `${n} ${plural(n, forms)}`;
}

export const ENTRY_FORMS = ['запись', 'записи', 'записей'] as const;
export const THOUGHT_FORMS = ['мысль', 'мысли', 'мыслей'] as const;
export const NOTE_FORMS = ['заметка', 'заметки', 'заметок'] as const;

const pad = (n: number) => String(n).padStart(2, '0');

/** «09:05» */
export function timeLabel(t: number): string {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** «8 декабря» */
export function dayMonthLabel(t: number): string {
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
}

/** Заголовок дня в ленте: «8 декабря · вторник». */
export function dayTitle(t: number): string {
  return `${dayMonthLabel(t)} · ${WEEKDAYS[new Date(t).getDay()]}`;
}

/** Шапка окна записи: «8 декабря · 09:12». */
export function editorStamp(t: number): string {
  return `${dayMonthLabel(t)} · ${timeLabel(t)}`;
}

/** Результат поиска: «8 декабря 2026 · 23:41». */
export function fullStamp(t: number): string {
  return `${dayMonthLabel(t)} ${new Date(t).getFullYear()} · ${timeLabel(t)}`;
}

/** Дата мысли в списке: «16 ноября»; год — только если не нынешний. */
export function thoughtDay(t: number, now = Date.now()): string {
  const y = new Date(t).getFullYear();
  return y === new Date(now).getFullYear() ? dayMonthLabel(t) : `${dayMonthLabel(t)} ${y}`;
}

/** Корзина: «осталось 3 дня» до того, как удалённое сотрётся насовсем. Последний день — «остался 1 день». */
export function trashLeftLabel(deletedAt: number, now: number, days = 30): string {
  const DAY = 24 * 60 * 60 * 1000;
  const n = Math.max(1, Math.ceil((deletedAt + days * DAY - now) / DAY));
  return `${plural(n, ['остался', 'осталось', 'осталось'])} ${countLabel(n, ['день', 'дня', 'дней'])}`;
}

/** Титульный лист: «начат 14 ноября 2026». */
export function startedLabel(t: number): string {
  return `начат ${dayMonthLabel(t)} ${new Date(t).getFullYear()}`;
}

/** Даты книги в PDF: «8 декабря — 10 декабря 2026», «8 декабря 2026 — 3 марта 2027»; один день — «8 декабря 2026». */
export function bookDates(first: number, last: number): string {
  const y1 = new Date(first).getFullYear();
  const y2 = new Date(last).getFullYear();
  if (dayKey(first) === dayKey(last)) return `${dayMonthLabel(first)} ${y1}`;
  if (y1 === y2) return `${dayMonthLabel(first)} — ${dayMonthLabel(last)} ${y2}`;
  return `${dayMonthLabel(first)} ${y1} — ${dayMonthLabel(last)} ${y2}`;
}

/** Ключ месяца: год * 12 + месяц. Сравнимы и сортируются как числа. */
export function monthKey(t: number): number {
  const d = new Date(t);
  return d.getFullYear() * 12 + d.getMonth();
}

/** Ключ дня по местному времени: «2026-12-08». */
export function dayKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface DayGroup<T> {
  key: string;
  /** Время первой записи дня. */
  at: number;
  items: T[];
}

export interface MonthGroup<T> {
  key: number;
  /** «Декабрь» */
  name: string;
  year: number;
  count: number;
  days: DayGroup<T>[];
}

/** Раскладывает записи по месяцам и дням от старых к новым. Исходный массив не трогает. */
export function groupByMonthAndDay<T extends { createdAt: number }>(items: readonly T[]): MonthGroup<T>[] {
  const sorted = [...items].sort((a, b) => a.createdAt - b.createdAt);
  const months: MonthGroup<T>[] = [];
  for (const item of sorted) {
    const mk = monthKey(item.createdAt);
    let month = months[months.length - 1];
    if (!month || month.key !== mk) {
      const d = new Date(item.createdAt);
      month = { key: mk, name: MONTHS[d.getMonth()], year: d.getFullYear(), count: 0, days: [] };
      months.push(month);
    }
    const dk = dayKey(item.createdAt);
    let day = month.days[month.days.length - 1];
    if (!day || day.key !== dk) {
      day = { key: dk, at: item.createdAt, items: [] };
      month.days.push(day);
    }
    day.items.push(item);
    month.count++;
  }
  return months;
}

export interface MonthInfo {
  key: number;
  name: string;
  year: number;
  count: number;
}

/** Оглавление (spec §3.3): месяцы от старых к новым и сколько в каждом записей. */
export function monthsOf(items: readonly { createdAt: number }[]): MonthInfo[] {
  const byKey = new Map<number, MonthInfo>();
  for (const { createdAt } of items) {
    const key = monthKey(createdAt);
    const m = byKey.get(key);
    if (m) m.count++;
    else {
      const d = new Date(createdAt);
      byKey.set(key, { key, name: MONTHS[d.getMonth()], year: d.getFullYear(), count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => a.key - b.key);
}

/** Записи подряд с промежутком не больше 5 минут идут одной группой: время пишется только у первой. */
export const GROUP_GAP_MS = 5 * 60 * 1000;

/** Начинает ли запись новую группу (нужно ли показать её время). prevAt — время предыдущей записи того же дня. */
export function startsGroup(prevAt: number | undefined, at: number, gap = GROUP_GAP_MS): boolean {
  return prevAt === undefined || at - prevAt > gap;
}
