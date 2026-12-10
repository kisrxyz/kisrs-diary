// «В этот день» (spec §8): что писал в этот же день в прошлые годы.

import { plural } from './dates';

export interface Memory<T> {
  year: number;
  yearsAgo: number;
  /** Записи того дня, от ранних к поздним. */
  items: T[];
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/**
 * Записи из прошлых лет с тем же месяцем и числом, что сегодня; ближний год первым.
 * 29 февраля в невисокосный год вспоминается 28-го.
 */
export function onThisDay<T extends { createdAt: number }>(items: readonly T[], now: number): Memory<T>[] {
  const today = new Date(now);
  const y = today.getFullYear();
  const m = today.getMonth();
  const d = today.getDate();
  const withLeapDay = m === 1 && d === 28 && !isLeap(y);
  const byYear = new Map<number, T[]>();
  for (const it of items) {
    const t = new Date(it.createdAt);
    const ty = t.getFullYear();
    if (ty >= y || t.getMonth() !== m) continue;
    const td = t.getDate();
    if (td !== d && !(withLeapDay && td === 29)) continue;
    const list = byYear.get(ty);
    if (list) list.push(it);
    else byYear.set(ty, [it]);
  }
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({ year, yearsAgo: y - year, items: list.sort((a, b) => a.createdAt - b.createdAt) }));
}

/** «Год назад», «2 года назад», «5 лет назад». */
export function yearsAgoLabel(n: number): string {
  return n === 1 ? 'Год назад' : `${n} ${plural(n, ['год', 'года', 'лет'])} назад`;
}
