// Книга в PDF (spec §8): весь дневник или один год. Собирается на устройстве и никуда не отправляется.
// На Mac готовый файл сразу скачивается; на iPhone — кнопка «Сохранить PDF» открывает «Поделиться»
// («Сохранить в Файлы», AirDrop): iPhone открывает это окно только по нажатию.

import { signal } from '@preact/signals';
import type { Id } from '../core/types';
import { getPhoto } from '../db/repo';
import { entries, getDb } from './diary';

export type PdfState =
  | { phase: 'idle' }
  | { phase: 'working' }
  | { phase: 'ready'; file: File; pages: number; downloaded: boolean }
  | { phase: 'error' };

export const pdfState = signal<PdfState>({ phase: 'idle' });
/** Какой год собрать; null — весь дневник. */
export const pdfYear = signal<number | null>(null);

const touch = () => matchMedia('(hover: none)').matches;

/** Годы, за которые есть записи, — от новых к старым. */
export function diaryYears(): number[] {
  return [...new Set(entries.value.map((e) => new Date(e.createdAt).getFullYear()))].sort((a, b) => b - a);
}

/** Какой год собрать на деле: выбранный, если за него ещё есть записи и лет больше одного; иначе весь дневник. */
export function pdfTarget(): number | null {
  const y = pdfYear.value;
  const years = diaryYears();
  return y !== null && years.length > 1 && years.includes(y) ? y : null;
}

/** Готовый файл устарел (новая запись, другой год) — начинаем заново. Пока собирается — не трогаем. */
export function resetPdf(): void {
  if (pdfState.value.phase !== 'working') pdfState.value = { phase: 'idle' };
}

export async function buildPdf(): Promise<void> {
  const db = getDb();
  if (!db || pdfState.value.phase === 'working') return;
  const year = pdfTarget();
  const list = entries.value.filter((e) => year === null || new Date(e.createdAt).getFullYear() === year);
  if (!list.length) return;
  pdfState.value = { phase: 'working' };
  try {
    const sizes = new Map<Id, { width: number; height: number }>();
    const blobs = new Map<Id, Blob>();
    for (const id of list.flatMap((e) => e.photoIds)) {
      const p = await getPhoto(db, id);
      if (!p) continue;
      sizes.set(id, { width: p.width, height: p.height });
      blobs.set(id, p.blob);
    }
    const { buildBook } = await import('../pdf');
    const { bytes, pages } = await buildBook({ entries: list, photos: sizes, title: 'Kisr’s Diary' }, async (id) => {
      const b = blobs.get(id);
      return b ? new Uint8Array(await b.arrayBuffer()) : null;
    });
    const file = new File([bytes as Uint8Array<ArrayBuffer>], year === null ? 'Kisr’s Diary.pdf' : `Kisr’s Diary ${year}.pdf`, { type: 'application/pdf' });
    const downloaded = !touch();
    if (downloaded) download(file);
    pdfState.value = { phase: 'ready', file, pages, downloaded };
  } catch (e) {
    console.error(e);
    pdfState.value = { phase: 'error' };
  }
}

/** iPhone: окно «Поделиться» с файлом. Вызывать прямо из нажатия. */
export async function savePdf(): Promise<void> {
  const s = pdfState.value;
  if (s.phase !== 'ready') return;
  if (navigator.canShare?.({ files: [s.file] })) {
    try {
      await navigator.share({ files: [s.file] });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') download(s.file);
    }
  } else download(s.file);
}

function download(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** «2,4 МБ», «380 КБ». */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`;
}
