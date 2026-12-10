// Набор текста для книги в PDF: строки по ширине полосы, переносы по слогам, выключка по ширине.
// Переносы строк — как в ленте (spec §3.2): каждый перенос — новая строка, пустая строка остаётся пустой.

const SHY = '\u00AD';
const NBSP = '\u00A0';
const DASH = /^[—–]/u;
const ONE_LETTER = /(^|\u00A0)\p{L}$/u;
/** Пробел может сжаться на 15 % — так строки плотнее и реже нужен перенос. */
const SHRINK = 0.15;
/** Строка «редкая», если пробелам пришлось бы растянуться больше чем на 80 % — тогда переносим слово. */
const LOOSE = 0.8;

export interface TypesetOptions {
  /** Ширина текста. */
  measure: (s: string) => number;
  /** Слово с мягкими переносами (U+00AD) в местах, где его можно перенести. */
  hyphenate: (word: string) => string;
  /** Ширина пробела. */
  space: number;
}

export interface Line {
  /** Пустой массив — пустая строка. */
  words: string[];
  widths: number[];
  /** Растянуть по ширине полосы: все строки абзаца, кроме последней. */
  justify: boolean;
  /** Последняя строка абзаца (до переноса строки в тексте). */
  last: boolean;
}

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;
const plain = (s: string) => s.replaceAll(SHY, '');

/**
 * Где слово можно перенести: по слогам (с дефисом в конце строки) и после своего дефиса (без нового).
 * По обе стороны — не меньше двух букв. Хвост сохраняет мягкие переносы, чтобы его можно было перенести ещё раз.
 */
export function hyphenPoints(word: string): { head: string; tail: string }[] {
  const out: { head: string; tail: string }[] = [];
  for (let i = 1; i < word.length - 1; i++) {
    const c = word[i];
    if (c !== SHY && c !== '-' && c !== '‐') continue;
    const head = plain(word.slice(0, c === SHY ? i : i + 1));
    const tail = word.slice(i + 1);
    if (letters(head) < 2 || letters(tail) < 2) continue;
    out.push({ head: c === SHY ? head + '-' : head, tail });
  }
  return out;
}

/**
 * Слова строки, как их нельзя разрывать по правилам русского набора: тире держится за слово перед ним, а слово из
 * одной буквы (предлог, союз) — за следующее. Склеиваются неразрывным пробелом.
 */
function glue(words: string[]): string[] {
  const out: string[] = [];
  for (const w of words) {
    const prev = out[out.length - 1];
    if (prev !== undefined && (DASH.test(w) || ONE_LETTER.test(prev))) out[out.length - 1] = prev + NBSP + w;
    else out.push(w);
  }
  return out;
}

/** Разбить текст записи на строки шириной maxW. */
export function breakText(text: string, maxW: number, o: TypesetOptions): Line[] {
  const cache = new Map<string, number>();
  const widthOf = (s: string) => {
    let w = cache.get(s);
    if (w === undefined) cache.set(s, (w = o.measure(s)));
    return w;
  };
  const fits = (natural: number, gaps: number) => natural - gaps * o.space * SHRINK <= maxW + 1e-6;

  const lines: Line[] = [];
  for (const hard of plain(text).split('\n')) {
    // hy — слово уже размечено переносами (хвост перенесённого слова).
    const queue = glue(hard.split(/[ \t]+/).filter(Boolean)).map((s) => ({ s, hy: false }));
    if (!queue.length) {
      lines.push({ words: [], widths: [], justify: false, last: true });
      continue;
    }
    let words: string[] = [];
    let widths: number[] = [];
    let width = 0;
    const add = (s: string) => {
      const w = widthOf(s);
      width += (words.length ? o.space : 0) + w;
      words.push(s);
      widths.push(w);
    };
    const flush = (last: boolean) => {
      lines.push({ words, widths, justify: !last && words.length > 1, last });
      words = [];
      widths = [];
      width = 0;
    };
    // Влезет ли ещё кусок шириной w в текущую строку.
    const room = (w: number) => (words.length ? fits(width + o.space + w, words.length) : w <= maxW + 1e-6);

    while (queue.length) {
      const item = queue.shift()!;
      const s = plain(item.s);
      if (room(widthOf(s))) {
        add(s);
        continue;
      }
      // Не влезает. Строка без него вышла бы редкой — переносим слово по слогам.
      const loose = !words.length || (maxW - width) / Math.max(1, words.length - 1) > LOOSE * o.space;
      if (loose) {
        const points = hyphenPoints(item.hy ? item.s : o.hyphenate(s));
        const p = points.findLast((x) => room(widthOf(x.head)));
        if (p) {
          add(p.head);
          flush(false);
          queue.unshift({ s: p.tail, hy: true });
          continue;
        }
      }
      if (words.length) {
        flush(false);
        queue.unshift(item);
        continue;
      }
      // Слово шире полосы и не переносится (адрес сайта) — режем по знакам.
      const chars = [...s];
      let n = 1;
      while (n < chars.length && widthOf(chars.slice(0, n + 1).join('')) <= maxW) n++;
      add(chars.slice(0, n).join(''));
      flush(false);
      queue.unshift({ s: chars.slice(n).join(''), hy: false });
    }
    flush(true);
  }
  return lines;
}
