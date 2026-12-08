// Как читать (spec §3.1): лентой или страницами. Выбор запоминается на этом устройстве (localStorage — чтобы
// дневник сразу открылся в нужном виде, без перерисовки).
// Писать в режиме страниц: кнопка с ручкой на время показывает ленту с полем ввода, а после «Готово» книга
// возвращается к страницам — на последнюю, где уже стоит новая запись.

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

export const readMode = signal<ReadMode>(load());
/** Пишешь из режима страниц: на это время — лента с полем ввода. */
export const writing = signal(false);
/** Что сейчас на экране. */
export const view = computed<ReadMode>(() => (readMode.value === 'pages' && !writing.value ? 'pages' : 'scroll'));

/** Куда встать: запись, начало месяца или конец книги. null — туда, где был. */
export type Target = { id: Id } | { month: number } | 'end';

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
