import { signal } from '@preact/signals';

export interface ToastState {
  id: number;
  text: string;
  action?: string;
  run?: () => void;
}

export const toast = signal<ToastState | null>(null);

let n = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Тост с действием живёт 6 с — столько есть, чтобы нажать «Вернуть». ms — своё время показа. */
export function showToast(text: string, action?: string, run?: () => void, ms?: number): void {
  clearTimeout(timer);
  toast.value = { id: ++n, text, action, run };
  timer = setTimeout(() => (toast.value = null), ms ?? (action ? 6000 : 3200));
}

export function hideToast(): void {
  clearTimeout(timer);
  toast.value = null;
}
