// Режим «страницы» (spec §3.1, §10): как страница ложится в окно, подпись внизу и как понять жест листания.
// Сама раскладка текста по страницам — CSS multi-column (src/ui/book.ts): одна колонка — одна страница.

/** С этой ширины окна виден разворот из двух страниц (Mac). */
export const SPREAD_FROM = 960;

export interface Geometry {
  spread: boolean;
  /** Ширина и высота одной страницы (колонки). */
  pageW: number;
  pageH: number;
  /** Промежуток между колонками. */
  gap: number;
  /** Поля листа: текст начинается в padX от края листа и padY от верха. */
  padX: number;
  padY: number;
  /** Лист внутри книги: на телефоне — вся область, на развороте — по центру, вокруг виден стол. */
  sheetLeft: number;
  sheetTop: number;
  sheetW: number;
  sheetH: number;
  /** Ширина потока текста: одна страница или разворот. */
  flowW: number;
  /** От начала одной колонки до начала следующей. */
  col: number;
  /** Шаг листания: страница или разворот. */
  stride: number;
}

/** w, h — размер области книги между шапкой и строкой с номером страницы. */
export function pageGeometry(w: number, h: number): Geometry {
  w = Math.floor(w);
  h = Math.floor(h);
  if (w >= SPREAD_FROM) {
    const padX = 60;
    const padY = 46;
    const gap = 2 * padX;
    const pageW = Math.floor((Math.min(w - 96, 1240) - 2 * padX - gap) / 2);
    const flowW = 2 * pageW + gap;
    const sheetW = flowW + 2 * padX;
    const sheetTop = 12;
    const sheetH = h - 2 * sheetTop;
    const col = pageW + gap;
    return {
      spread: true, pageW, pageH: sheetH - 2 * padY, gap, padX, padY,
      sheetLeft: Math.round((w - sheetW) / 2), sheetTop, sheetW, sheetH, flowW, col, stride: 2 * col,
    };
  }
  const pageW = Math.min(w - 44, 600);
  const padX = Math.floor((w - pageW) / 2);
  const padY = 14;
  const gap = 2 * padX;
  const col = pageW + gap;
  return {
    spread: false, pageW, pageH: h - 2 * padY, gap, padX, padY,
    sheetLeft: 0, sheetTop: 0, sheetW: w, sheetH: h, flowW: pageW, col, stride: col,
  };
}

/** Подпись внизу: «Декабрь · 12», на развороте «Декабрь · 7–8». page — номер страницы или разворота с нуля. */
export function pageLabel(page: number, spread: boolean, month: string): string {
  const n = spread ? `${2 * page + 1}–${2 * page + 2}` : `${page + 1}`;
  return month ? `${month} · ${n}` : n;
}

/**
 * Палец отпустили после сдвига (dx, dy) за ms миллисекунд на странице шириной width.
 * 1 — следующая страница, −1 — предыдущая, 0 — остаться: сдвиг маленький и медленный или движение вертикальное.
 */
export function swipeFlip(dx: number, dy: number, ms: number, width: number): -1 | 0 | 1 {
  const ax = Math.abs(dx);
  if (ax < Math.abs(dy) * 1.2) return 0;
  const far = ax >= width * 0.25;
  const fast = ax >= 30 && ax / Math.max(ms, 1) >= 0.3;
  if (!far && !fast) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * Трекпад и колесо мыши. Один жест листает одну страницу: трекпад после жеста ещё долго присылает события
 * по инерции, поэтому следующий жест засчитывается только после паузы. Вниз и вправо — дальше.
 * Возвращает функцию: (deltaX, deltaY, время в мс) → 1, −1 или 0.
 */
export function wheelFlipper(threshold = 24, quietMs = 200): (dx: number, dy: number, t: number) => -1 | 0 | 1 {
  let acc = 0;
  let last = -Infinity;
  let locked = false;
  return (dx, dy, t) => {
    if (t - last > quietMs) {
      acc = 0;
      locked = false;
    }
    last = t;
    if (locked) return 0;
    acc += Math.abs(dx) > Math.abs(dy) ? dx : dy;
    if (Math.abs(acc) < threshold) return 0;
    locked = true;
    const dir = acc > 0 ? 1 : -1;
    acc = 0;
    return dir;
  };
}
