// Текст записи: абзацы и поиск (spec §3.2, §3.4).

/**
 * Текст как в Telegram: каждый перенос — новая строка, пустая строка остаётся пустой, отступов абзацев нет.
 * Убираем только пробелы в конце строк и пустые строки в начале и в конце. Показывать с `white-space: pre-wrap`.
 */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

/** Типографика при показе: « - » → « — », прямые кавычки → «ёлочки». Текст в базе не меняется. */
export function typography(s: string): string {
  return s
    .replace(/(^|\s)-(\s)/gm, '$1—$2')
    .replace(/(^|[\s(«„])"/gm, '$1«')
    .replace(/"/g, '»');
}

/**
 * Для поиска: регистр не важен, «ё» и «е» — одна буква.
 * Длина строки не меняется, поэтому найденные позиции совпадают с исходным текстом.
 */
export function foldForSearch(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е');
}

export interface Snippet {
  before: string;
  match: string;
  after: string;
  /** Текст обрезан слева / справа — показать «…». */
  cutStart: boolean;
  cutEnd: boolean;
}

/** Кусок текста вокруг первого совпадения; null, если совпадения нет. */
export function snippet(text: string, query: string, before = 50, after = 70): Snippet | null {
  const q = foldForSearch(query.trim());
  if (!q) return null;
  const i = foldForSearch(text).indexOf(q);
  if (i < 0) return null;
  let a = Math.max(0, i - before);
  let b = Math.min(text.length, i + q.length + after);
  // Не резать слово пополам: сдвигаемся к ближайшему пробелу.
  if (a > 0) { const s = text.indexOf(' ', a); if (s >= 0 && s < i) a = s + 1; }
  if (b < text.length) { const s = text.lastIndexOf(' ', b); if (s > i + q.length) b = s; }
  return {
    before: text.slice(a, i),
    match: text.slice(i, i + q.length),
    after: text.slice(i + q.length, b),
    cutStart: a > 0,
    cutEnd: b < text.length,
  };
}

/** Начало текста для подписи: первая строка, не длиннее max знаков, по целому слову, с «…». */
export function shorten(text: string, max: number): string {
  const line = text.split('\n')[0]!.trim();
  const cut = line.length > max;
  if (!cut) return line === text.trim() ? line : line + '…';
  const s = line.lastIndexOf(' ', max);
  const head = (s > 0 ? line.slice(0, s) : line.slice(0, max)).replace(/[\s,;:—–-]+$/, '');
  return head + '…';
}

/** Есть ли запрос в каком-нибудь из полей. */
export function matches(query: string, ...fields: (string | undefined)[]): boolean {
  const q = foldForSearch(query.trim());
  if (!q) return false;
  return fields.some((f) => f !== undefined && foldForSearch(f).includes(q));
}
