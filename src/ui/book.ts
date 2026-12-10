// Книга на экране: лента (прокрутка) или страницы. Прокручивается только лента внутри рамки (.book), страница
// приложения стоит на месте — см. app.css «рамка приложения».
//
// Страницы — CSS multi-column (spec §10): поток текста высотой в страницу, колонка шириной в страницу, лишнее
// уходит в колонки правее. Листание — сдвиг потока на шаг «страница + промежуток» (на развороте — две колонки).
// Номер страницы у элемента — по его положению от начала потока.

import { computed, signal } from '@preact/signals';
import { pageGeometry, pageLabel, type Geometry } from '../core/pages';
import type { Target } from '../state/reading';

let book: HTMLElement | null = null;
let flow: HTMLElement | null = null;

/** Записи дневника, мысли в списке и заметки — то, на чём «стоит» чтение. id у элемента — 'e' + id. */
const ITEMS = '.entry, .thought, .t-head';
const elOf = (id: string) => document.getElementById('e' + id);

export function setBook(b: HTMLElement | null, f: HTMLElement | null): void {
  book = b;
  flow = f;
}

// ---------- лента ----------

/** Лента у самого низа: новые записи, рост поля ввода и клавиатура не отрывают её от низа. */
let stuck = true;

export function nearBottom(px = 120): boolean {
  return !!book && book.scrollTop + book.clientHeight >= book.scrollHeight - px;
}
export function onBookScrolled(): void {
  stuck = nearBottom(40);
}
export function isStuck(): boolean {
  return stuck;
}

export function toBottom(smooth = false): void {
  if (!book) return;
  if (geo) return goToPage(count - 1, smooth ? 'anim' : 'instant');
  if (smooth) book.scrollTo({ top: book.scrollHeight, behavior: 'smooth' });
  else book.scrollTop = book.scrollHeight;
  stuck = true;
}

/** Сколько от верха ленты до элемента. */
function offsetIn(el: Element): number {
  return el.getBoundingClientRect().top - book!.getBoundingClientRect().top + book!.scrollTop;
}

// ---------- страницы ----------

export interface PageState {
  page: number;
  count: number;
  spread: boolean;
  label: string;
  /** Месяц, который сейчас на странице (ключ monthKey), или null на титульном листе. */
  month: number | null;
  /** Номер страницы, с которой начинается месяц (для оглавления): ключ месяца → номер с 1. */
  monthPages: ReadonlyMap<number, number>;
}
/** null — сейчас лента. */
export const pageState = signal<PageState | null>(null);
/** Виден разворот. Отдельно от pageState: рамка перерисовывается только при смене разворота, а не на каждой странице. */
export const spreadOn = computed(() => !!pageState.value?.spread);

let geo: Geometry | null = null;
let page = 0;
let count = 1;
let months: { key: number; name: string; page: number; col: number }[] = [];
/** Где читаешь: запись вверху страницы и на сколько страниц от её начала. 'end' — пока ещё нигде (открыть в конце). */
type Place = { id: string; offset: number } | 'start' | 'end';
let place: Place = 'end';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function columnOf(el: Element): number {
  const f = flow!.getBoundingClientRect();
  return Math.max(0, Math.floor((el.getBoundingClientRect().left - f.left + 4) / geo!.col));
}
function pageOf(el: Element): number {
  const c = columnOf(el);
  return geo!.spread ? Math.floor(c / 2) : c;
}

/** Записи по порядку; номер страницы у них не убывает — ищем делением пополам. */
function firstFrom(els: ArrayLike<HTMLElement>, p: number): number {
  let lo = 0;
  let hi = els.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pageOf(els[mid]!) < p) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function placeNow(): Place {
  const els = flow!.querySelectorAll<HTMLElement>(ITEMS);
  const i = firstFrom(els, page);
  if (i < els.length && pageOf(els[i]!) === page) return { id: els[i]!.id, offset: 0 };
  if (i > 0) return { id: els[i - 1]!.id, offset: page - pageOf(els[i - 1]!) };
  return 'start';
}

function pageOfTarget(t: Target): number | null {
  if (t === 'end') return count - 1;
  if (t === 'start') return 0;
  const el = 'id' in t ? elOf(t.id) : flow!.querySelector(`.month[data-m="${t.month}"] .month-h`);
  return el ? pageOf(el) : null;
}

/** Разложить книгу по страницам под текущий размер окна. at — куда встать; без него — туда, где читал. */
export function layoutPages(at?: Target | null): void {
  if (!book || !flow) return;
  const r = book.getBoundingClientRect();
  if (r.width < 50 || r.height < 50) return;
  const g = pageGeometry(r.width, r.height);
  geo = g;
  const st = book.style;
  const px = (n: number) => n + 'px';
  st.setProperty('--sheet-left', px(g.sheetLeft));
  st.setProperty('--sheet-top', px(g.sheetTop));
  st.setProperty('--sheet-w', px(g.sheetW));
  st.setProperty('--sheet-h', px(g.sheetH));
  st.setProperty('--pad-x', px(g.padX));
  st.setProperty('--pad-y', px(g.padY));
  st.setProperty('--page-w', px(g.pageW));
  st.setProperty('--page-h', px(g.pageH));
  st.setProperty('--gap', px(g.gap));
  st.setProperty('--flow-w', px(g.flowW));

  const end = flow.querySelector('.end');
  const last = end ? columnOf(end) : 0;
  count = (g.spread ? Math.floor(last / 2) : last) + 1;
  months = [...flow.querySelectorAll<HTMLElement>('.month')].map((m) => {
    const h = m.querySelector('.month-h') ?? m;
    const col = columnOf(h);
    return { key: Number(m.dataset.m), name: m.querySelector('.m')?.textContent ?? '', col, page: g.spread ? Math.floor(col / 2) : col };
  });

  let p: number | null = null;
  if (at) p = pageOfTarget(at);
  else if (place === 'end') p = count - 1;
  else if (place === 'start') p = 0;
  else {
    const el = document.getElementById(place.id);
    p = el ? pageOf(el) + place.offset : page;
  }
  page = clamp(p ?? page);
  setX(false);
  place = placeNow();
  publish();
}

/** Ушли из страниц в ленту. */
export function leavePages(): void {
  if (!geo) return;
  geo = null;
  if (flow) {
    flow.getAnimations().forEach((a) => a.cancel());
    flow.style.transform = '';
    flow.style.transition = '';
  }
  fading = false;
  pageState.value = null;
}

export function geometry(): Geometry | null {
  return geo;
}

const clamp = (p: number) => Math.max(0, Math.min(count - 1, p));

function publish(): void {
  let m: (typeof months)[number] | undefined;
  for (const x of months) if (x.page <= page) m = x;
  pageState.value = {
    page,
    count,
    spread: geo!.spread,
    label: pageLabel(page, geo!.spread, m?.name ?? ''),
    month: m?.key ?? null,
    monthPages: new Map(months.map((x) => [x.key, x.col + 1])),
  };
}

/** Перейти на страницу (на развороте — на разворот). anim — сдвиг на телефоне, мягкая смена на развороте. */
export function goToPage(p: number, how: 'anim' | 'instant' = 'anim'): void {
  if (!geo || !flow) return;
  const next = clamp(p);
  const moved = next !== page;
  page = next;
  if (how === 'instant' || reduced.matches) setX(false);
  else if (geo.spread) {
    if (moved) fade();
  } else setX(true);
  place = placeNow();
  publish();
}

export function flip(dir: number): void {
  goToPage(page + dir);
}

const xOf = (p: number) => -p * geo!.stride;

function setX(animate: boolean): void {
  if (!flow || !geo) return;
  if (fading) return; // смена разворота сама встанет на текущую страницу, когда текст погаснет
  flow.style.transition = animate ? '' : 'none';
  flow.style.transform = `translate3d(${xOf(page)}px,0,0)`;
  if (!animate) {
    void flow.offsetWidth;
    flow.style.transition = '';
  }
}

// Разворот не едет через корешок: текст гаснет и проявляется уже на новом месте, чуть сдвигаясь в сторону листания.
let fading = false;
function fade(): void {
  if (!flow || !geo || fading) return;
  const f = flow;
  const x0 = new DOMMatrixReadOnly(getComputedStyle(f).transform).m41;
  const dir = Math.sign(x0 - xOf(page));
  fading = true;
  const out = f.animate(
    [
      { opacity: 1, transform: `translate3d(${x0}px,0,0)` },
      { opacity: 0, transform: `translate3d(${x0 - dir * 10}px,0,0)` },
    ],
    { duration: 110, easing: 'ease-in', fill: 'forwards' },
  );
  out.onfinish = () => {
    fading = false;
    if (!geo) return out.cancel();
    const x = xOf(page);
    const d = Math.sign(x0 - x);
    f.style.transition = 'none';
    f.style.transform = `translate3d(${x}px,0,0)`;
    out.cancel();
    f.animate(
      [
        { opacity: 0, transform: `translate3d(${x + d * 14}px,0,0)` },
        { opacity: 1, transform: `translate3d(${x}px,0,0)` },
      ],
      { duration: 220, easing: 'cubic-bezier(.22,.7,.2,1)' },
    );
  };
}

/** Палец тянет страницу (телефон): страница едет за ним, у первой и последней — туго. */
export function dragBy(dx: number): void {
  if (!flow || !geo || geo.spread || fading) return;
  const edge = (page === 0 && dx > 0) || (page === count - 1 && dx < 0);
  flow.style.transition = 'none';
  flow.style.transform = `translate3d(${xOf(page) + (edge ? dx / 3 : dx)}px,0,0)`;
}

/** Палец отпустили: dir — куда листать (0 — вернуться на место). */
export function dragEnd(dir: number): void {
  if (!flow || !geo) return;
  flow.style.transition = '';
  if (geo.spread) {
    if (dir) flip(dir);
    return;
  }
  const next = clamp(page + dir);
  if (next === page) setX(true);
  else goToPage(next);
}

// ---------- оба вида ----------

/** Что сейчас вверху: запись (или начало книги). Нужно, чтобы при смене вида остаться на том же месте. */
export function anchor(): Target | null {
  if (!book || !flow) return null;
  if (geo) {
    if (place === 'start') return null;
    if (place === 'end') return 'end';
    return { id: place.id.slice(1) };
  }
  if (stuck) return 'end';
  const els = flow.querySelectorAll<HTMLElement>(ITEMS);
  const top = book.getBoundingClientRect().top + 8;
  let lo = 0;
  let hi = els.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (els[mid]!.getBoundingClientRect().bottom <= top) lo = mid + 1;
    else hi = mid;
  }
  return lo < els.length ? { id: els[lo]!.id.slice(1) } : 'end';
}

/** Куда вернуться к этой мысли из её страницы: в ленте — ровно на ту же прокрутку, в страницах — на её страницу. */
export function returnTo(id: string): Target {
  return !geo && book ? { id, top: book.scrollTop } : { id };
}

/** Месяц, который сейчас читаешь (для оглавления). */
export function currentMonth(): number | null {
  if (!flow) return null;
  const ps = pageState.value;
  if (ps) return ps.month;
  const a = anchor();
  const el = a === 'end' ? flow.querySelector('.month:last-of-type') : a && a !== 'start' && 'id' in a ? elOf(a.id) : null;
  const m = el?.closest<HTMLElement>('.month');
  return m ? Number(m.dataset.m) : null;
}

/** Показать запись, месяц или конец книги. smooth — с прокруткой или листанием; instant — сразу (смена вида). */
export function reveal(t: Target, how: 'smooth' | 'instant'): void {
  if (!book || !flow) return;
  if (geo) {
    const p = pageOfTarget(t);
    if (p !== null) goToPage(p, how === 'smooth' ? 'anim' : 'instant');
    return;
  }
  if (t === 'end') return toBottom(how === 'smooth');
  if (t === 'start') {
    book.scrollTo({ top: 0, behavior: how === 'smooth' ? 'smooth' : 'instant' });
    stuck = false;
    return;
  }
  const isEntry = 'id' in t;
  if (isEntry && t.top !== undefined && how === 'instant') {
    book.scrollTop = t.top;
    stuck = nearBottom(40);
    return;
  }
  const el = isEntry ? elOf(t.id) : flow.querySelector(`.month[data-m="${t.month}"] .month-h`);
  if (!el) return;
  if (isEntry && how === 'smooth') el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  else {
    const top = Math.max(0, offsetIn(el) - (isEntry ? 16 : 24));
    book.scrollTo({ top, behavior: how === 'smooth' ? 'smooth' : 'instant' });
  }
  stuck = false;
}
