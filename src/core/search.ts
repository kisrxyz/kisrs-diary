// Поиск по дневнику (spec §3.4): регистр не важен, «ё» и «е» — одна буква, ищется слово или фраза целиком.
// Найденное — от новых к старым, с куском текста вокруг совпадения.

import { foldForSearch, snippet, type Snippet } from './text';
import type { Id } from './types';

/** Одна буква находит почти всё — ищем с двух. */
export const MIN_QUERY = 2;

export interface Hit {
  id: Id;
  at: number;
  snippet: Snippet;
}

export interface SearchResult {
  /** Не больше limit, новые сверху. */
  hits: Hit[];
  /** Сколько нашлось всего. */
  total: number;
}

export function searchEntries(list: readonly { id: Id; text: string; createdAt: number }[], query: string, limit = 100): SearchResult {
  const q = foldForSearch(query.trim());
  if (q.length < MIN_QUERY) return { hits: [], total: 0 };
  const found = list.filter((e) => e.text && foldForSearch(e.text).includes(q)).sort((a, b) => b.createdAt - a.createdAt);
  const hits: Hit[] = [];
  for (const e of found.slice(0, limit)) {
    const s = snippet(e.text, query);
    if (s) hits.push({ id: e.id, at: e.createdAt, snippet: s });
  }
  return { hits, total: found.length };
}
