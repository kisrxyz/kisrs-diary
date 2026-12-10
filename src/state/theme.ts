// Тема этого устройства: «как в системе», светлая или ночная («Чёрная»), и размер текста книги. Хранятся
// в localStorage, чтобы index.html успел поставить их до первой отрисовки (без вспышки светлого экрана ночью
// и без перескока текста).

import { effect, signal } from '@preact/signals';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'kd-theme';
const COLORS = { light: '#F4EEE2', dark: '#000000' } as const;

function read(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

export const themePref = signal<ThemePref>(read());

const mq = matchMedia('(prefers-color-scheme: dark)');

function apply(): void {
  const dark = themePref.value === 'dark' || (themePref.value === 'system' && mq.matches);
  const t = dark ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[t]);
}

/** Размер текста книги, px (spec §3.6). Поле ввода не меняется: оно и так крупное, а меньше 16px нельзя. */
export const TEXT_SIZES = [16, 18, 20, 22] as const;
export const DEFAULT_SIZE = 18;
const SIZE_KEY = 'kd-size';

function readSize(): number {
  const n = Number(localStorage.getItem(SIZE_KEY));
  return (TEXT_SIZES as readonly number[]).includes(n) ? n : DEFAULT_SIZE;
}

export const textSize = signal<number>(readSize());

export function initTheme(): void {
  effect(() => {
    localStorage.setItem(KEY, themePref.value);
    apply();
  });
  mq.addEventListener('change', apply);
  effect(() => {
    const n = textSize.value;
    if (n === DEFAULT_SIZE) localStorage.removeItem(SIZE_KEY);
    else localStorage.setItem(SIZE_KEY, String(n));
    document.documentElement.style.setProperty('--size', n + 'px');
  });
}
