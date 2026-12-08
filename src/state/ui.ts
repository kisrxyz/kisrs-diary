import { signal } from '@preact/signals';
import type { Id } from '../core/types';

/** Меню записи у точки нажатия (долгое нажатие или правая кнопка). */
export const menuAt = signal<{ id: Id; x: number; y: number } | null>(null);
/** Шторка «Ещё». */
export const moreOpen = signal(false);
/** Экран синхронизации: подключение или новый пароль. */
export const syncPanel = signal<'connect' | 'password' | null>(null);
/** Фото на весь экран. */
export const viewerPhoto = signal<Id | null>(null);
/** Лента прокручена от самого верха — под шапкой появляется линия. */
export const bookScrolled = signal(false);

/** Шторка, меню или фото поверх ленты — клавиатуру прячем, чтобы она не закрывала их. */
export function hideKeyboard(): void {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.blur();
}

/** Поле ввода — чтобы ⌘N и «Изменить» могли поставить в него курсор. */
let input: HTMLTextAreaElement | null = null;
export function setComposerInput(el: HTMLTextAreaElement | null): void {
  input = el;
}
export function focusComposer(): void {
  if (!input) return;
  input.focus({ preventScroll: true });
  const end = input.value.length;
  input.setSelectionRange(end, end);
}

/** Закрыть всё открытое поверх ленты. true — если было что закрывать. */
export function closeOverlays(): boolean {
  const any = !!(menuAt.value || moreOpen.value || viewerPhoto.value || syncPanel.value);
  if (syncPanel.value) {
    syncPanel.value = null;
    return true;
  }
  menuAt.value = null;
  moreOpen.value = false;
  viewerPhoto.value = null;
  return any;
}
