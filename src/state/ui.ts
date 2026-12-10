import { signal } from '@preact/signals';
import type { Id } from '../core/types';

/** Меню записи, мысли или заметки у точки нажатия (долгое нажатие или правая кнопка). */
export const menuAt = signal<{ kind: 'entry' | 'thought' | 'note'; id: Id; x: number; y: number } | null>(null);
/** Выбор книги под её названием в шапке. */
export const bookMenuAt = signal<{ x: number; y: number } | null>(null);
/** Шторка «Ещё». */
export const moreOpen = signal(false);
/** Корзина. */
export const trashOpen = signal(false);
/** Экран синхронизации: подключение или новый пароль. */
export const syncPanel = signal<'connect' | 'password' | null>(null);
/** Фото на весь экран. */
export const viewerPhoto = signal<Id | null>(null);
/** Оглавление. current — месяц, который сейчас читаешь (подсвечен). */
export const tocOpen = signal<{ current: number | null } | null>(null);
/** Поиск. */
export const searchOpen = signal(false);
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

// Поиск открывается сразу в обработчике нажатия: панель всегда в DOM, иначе iPhone не покажет клавиатуру.
let searchPanel: HTMLElement | null = null;
let searchInput: HTMLInputElement | null = null;
export function setSearchEls(panel: HTMLElement | null, input: HTMLInputElement | null): void {
  searchPanel = panel;
  searchInput = input;
}
export function openSearch(): void {
  closeOverlays();
  if (searchPanel) searchPanel.hidden = false;
  if (searchInput) {
    searchInput.focus({ preventScroll: true });
    searchInput.select();
  }
  searchOpen.value = true;
}
export function closeSearch(): void {
  searchInput?.blur();
  searchOpen.value = false;
}

/** Открыто что-нибудь поверх книги. */
export function anyOverlay(): boolean {
  return !!(menuAt.value || bookMenuAt.value || moreOpen.value || trashOpen.value || viewerPhoto.value || syncPanel.value || tocOpen.value || searchOpen.value);
}

/** Закрыть всё открытое поверх ленты. true — если было что закрывать. */
export function closeOverlays(): boolean {
  const any = anyOverlay();
  if (syncPanel.value) {
    syncPanel.value = null;
    return true;
  }
  if (viewerPhoto.value) {
    viewerPhoto.value = null;
    return true;
  }
  if (trashOpen.value && !menuAt.value) {
    trashOpen.value = false;
    return true;
  }
  menuAt.value = null;
  bookMenuAt.value = null;
  moreOpen.value = false;
  tocOpen.value = null;
  if (searchOpen.value) closeSearch();
  return any;
}
