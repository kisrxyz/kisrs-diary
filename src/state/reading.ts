// Что на экране: какая книга («Дневник» или «Мысли»), открыта ли страница мысли и как читать — лентой или
// страницами (spec §3.1, §3.5). Выбор «лента / страницы» запоминается на этом устройстве (localStorage — чтобы
// дневник сразу открылся в нужном виде, без перерисовки). При запуске всегда открывается дневник.
// Писать в режиме страниц: кнопка с ручкой на время показывает ленту с полем ввода, а после «Готово» книга
// возвращается к страницам — на последнюю, где уже стоит новая запись. Страница мысли — всегда лента.

import { batch, computed, signal } from '@preact/signals';
import type { Id } from '../core/types';
import { hideKeyboard } from './ui';

export type ReadMode = 'scroll' | 'pages';
const KEY = 'kd-read';

function load(): ReadMode {
  try {
    return localStorage.getItem(KEY) === 'pages' ? 'pages' : 'scroll';
  } catch {
    return 'scroll';
  }
}

export type BookName = 'diary' | 'thoughts';
/** Открытая книга. */
export const book = signal<BookName>('diary');
/** Открыта страница этой мысли (поверх списка мыслей). */
export const thoughtOpen = signal<Id | null>(null);

export const readMode = signal<ReadMode>(load());
/** Пишешь из режима страниц: на это время — лента с полем ввода. */
export const writing = signal(false);
/** Что сейчас на экране. */
export const view = computed<ReadMode>(() => (readMode.value === 'pages' && !writing.value && !thoughtOpen.value ? 'pages' : 'scroll'));

/**
 * Куда встать: запись (мысль, заметка), начало месяца, начало или конец книги. null — туда, где был.
 * top — точная прокрутка ленты, чтобы вернуться ровно туда, где был (из страницы мысли к списку).
 */
export type Target = { id: Id; top?: number } | { month: number } | 'start' | 'end';

let pending: Target | null = null;
/** Куда встать после смены вида; забирает книга, когда новый вид уже нарисован. */
export function takePending(): Target | null {
  const t = pending;
  pending = null;
  return t;
}

export function setReadMode(mode: ReadMode, at: Target | null): void {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* приватный режим Safari — просто не запомним */
  }
  pending = at;
  batch(() => {
    writing.value = false;
    readMode.value = mode;
  });
}

/** Куда встать, когда книга нарисуется заново (сменился размер текста). */
export function keepPlace(at: Target | null): void {
  pending = at;
}

/** Открыть книгу или страницу мысли (thought) и встать на at. Писать из страниц при этом заканчиваем. */
export function showBook(b: BookName, thought: Id | null, at: Target | null): void {
  hideKeyboard();
  pending = at;
  batch(() => {
    writing.value = false;
    book.value = b;
    thoughtOpen.value = thought;
  });
}

/** Ручка или «Изменить» в режиме страниц: на время — лента с полем ввода. */
export function startWriting(at: Target): void {
  if (view.value !== 'pages') return;
  pending = at;
  writing.value = true;
}

/** «Готово», «Отменить» или Esc: обратно к страницам. at — что показать; null — где был до ручки. */
export function doneWriting(at: Target | null): void {
  if (!writing.value) return;
  hideKeyboard();
  pending = at;
  writing.value = false;
}
