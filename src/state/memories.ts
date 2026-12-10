// «В этот день» (spec §8): что писал в этот же день в прошлые годы. Карточка стоит в конце ленты дневника, над
// полем ввода (в режиме страниц её нет — она видна, когда пишешь). Её можно скрыть до завтра (запоминается на этом
// устройстве). День сменяется в полночь и когда возвращаешься в приложение на следующий день.

import { computed, signal } from '@preact/signals';
import { dayKey } from '../core/dates';
import { onThisDay } from '../core/memories';
import { entries } from './diary';

const KEY = 'kd-otd-hidden';

function load(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Сейчас: меняется, когда наступает новый день. */
const today = signal(Date.now());
/** День, в который карточку скрыли. */
const hiddenOn = signal(load());

export const memories = computed(() => (hiddenOn.value === dayKey(today.value) ? [] : onThisDay(entries.value, today.value)));

export function hideMemories(): void {
  const k = dayKey(today.value);
  hiddenOn.value = k;
  try {
    localStorage.setItem(KEY, k);
  } catch {
    /* приватный режим Safari — скроется до перезапуска */
  }
}

export function initMemories(): void {
  let timer = 0;
  const check = () => {
    if (dayKey(Date.now()) !== dayKey(today.value)) today.value = Date.now();
    clearTimeout(timer);
    const d = new Date();
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 5).getTime();
    timer = window.setTimeout(check, midnight - Date.now());
  };
  check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
}
