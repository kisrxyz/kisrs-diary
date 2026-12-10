// Поиск (spec §3.4): по записям дневника, тексту мыслей, «откуда» и заметкам. Регистр не важен, «ё» и «е» —
// одна буква, ищется слово или фраза целиком. Найденное — от новых к старым, с куском текста вокруг совпадения.

import { foldForSearch, snippet, type Snippet } from './text';
import type { Id, Thought } from './types';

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

export interface ThoughtHit {
  kind: 'thought' | 'note';
  /** id мысли или заметки. */
  id: Id;
  thoughtId: Id;
  /** Время мысли или заметки. */
  at: number;
  /** Совпадение в тексте мысли или заметки; null — мысль нашлась только по «откуда». */
  snippet: Snippet | null;
  /** Совпадение в «откуда». */
  source: Snippet | null;
  /** Текст мысли: для подписи «к мысли …» и когда нашлось только «откуда». */
  thoughtText: string;
}

export interface ThoughtSearchResult {
  hits: ThoughtHit[];
  total: number;
}

/** Мысли (текст и «откуда») и заметки к ним — одним списком, новые сверху. */
export function searchThoughts(list: readonly Thought[], query: string, limit = 100): ThoughtSearchResult {
  const q = foldForSearch(query.trim());
  if (q.length < MIN_QUERY) return { hits: [], total: 0 };
  const has = (s: string | undefined) => !!s && foldForSearch(s).includes(q);
  const found: ThoughtHit[] = [];
  for (const t of list) {
    const inText = has(t.text);
    const inSource = has(t.source);
    if (inText || inSource)
      found.push({
        kind: 'thought',
        id: t.id,
        thoughtId: t.id,
        at: t.createdAt,
        snippet: inText ? snippet(t.text, query) : null,
        source: inSource ? snippet(t.source!, query) : null,
        thoughtText: t.text,
      });
    for (const n of t.notes ?? [])
      if (has(n.text))
        found.push({ kind: 'note', id: n.id, thoughtId: t.id, at: n.createdAt, snippet: snippet(n.text, query), source: null, thoughtText: t.text });
  }
  found.sort((a, b) => b.at - a.at);
  return { hits: found.slice(0, limit), total: found.length };
}
