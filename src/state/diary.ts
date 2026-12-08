// Дневник: лента и поле ввода. UI читает только эти сигналы и вызывает только эти действия.
// Правила — spec §3.1, §3.2: черновик сохраняется сам и ждёт в поле ввода; «Готово» ставит запись
// в ленту со временем отправки; правка сохраняется по «Готово»; удаление — в корзину с «Вернуть».

import { batch, signal } from '@preact/signals';
import { compressPhoto } from '../core/photo';
import { cleanText } from '../core/text';
import type { Entry, Id } from '../core/types';
import { notifyLocalChange } from '../db/changes';
import { openDiary, type DiaryDB } from '../db/db';
import { addPhoto, emptyOldTrash, finish, getDraft, getPhoto, listEntries, moveToTrash, newId, restore, saveEntry } from '../db/repo';
import { doneWriting } from './reading';
import { showToast } from './toast';

let db: DiaryDB | null = null;

export const ready = signal(false);
export const loadError = signal<string | null>(null);
export const entries = signal<Entry[]>([]);

export interface PhotoRef {
  url: string;
  width: number;
  height: number;
}
/** Фото, которые уже можно показать: id → адрес картинки в памяти. */
export const photos = signal<ReadonlyMap<Id, PhotoRef>>(new Map());

/** Только что отправленная запись — для плавного появления. */
export const lastSent = signal<Id | null>(null);
/** Запись, которую надо показать и подсветить (после правки или «Вернуть»). */
export const flashId = signal<Id | null>(null);

// ---------- поле ввода ----------

export const text = signal('');
export const composePhotos = signal<Id[]>([]);
/** Правка готовой записи: added — фото, добавленные за эту правку (убрать их при «Отменить»). */
export const editing = signal<{ id: Id; at: number; added: Id[] } | null>(null);
/** Сколько фото ещё сжимается. */
export const busyPhotos = signal(0);

let draftId: Id = newId();

// Все записи в базу из поля ввода идут по очереди: так автосохранение не обгонит «Готово».
let chain: Promise<unknown> = Promise.resolve();
function queue<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
}

/** База для синхронизации; null — ещё не открыта. */
export const getDb = (): DiaryDB | null => db;

const need = (): DiaryDB => {
  if (!db) throw new Error('База ещё не открыта');
  return db;
};

/** before — что ещё дождаться до первого показа (шрифт), чтобы лента не перерисовалась сразу после открытия. */
export async function init(before?: Promise<unknown>): Promise<void> {
  try {
    db = await openDiary();
    await emptyOldTrash(db, Date.now());
    await reload();
    await restoreDraft();
    await before;
    ready.value = true;
  } catch (e) {
    console.error(e);
    loadError.value = 'Не получилось открыть дневник на этом устройстве. Попробуй закрыть приложение и открыть снова.';
  }
}

/** С другого устройства что-то пришло: перечитать ленту. Если правленую запись там удалили — текст остаётся в поле. */
export async function reloadFromSync(): Promise<void> {
  await reload();
  const ed = editing.value;
  if (ed && !entries.value.some((e) => e.id === ed.id)) {
    editing.value = null;
    draftId = newId();
    await saveDraftNow();
    showToast('Эту запись удалили на другом устройстве — текст остался в поле');
  }
}

async function reload(): Promise<void> {
  const list = await listEntries(need());
  await loadPhotoRefs(list.flatMap((e) => e.photoIds));
  entries.value = list;
}

async function loadPhotoRefs(ids: Id[]): Promise<void> {
  const missing = ids.filter((id) => !photos.value.has(id));
  if (!missing.length) return;
  const next = new Map(photos.value);
  for (const id of missing) {
    const p = await getPhoto(need(), id);
    if (p) next.set(id, { url: URL.createObjectURL(p.blob), width: p.width, height: p.height });
  }
  photos.value = next;
}

function forgetPhotos(ids: Id[]): void {
  if (!ids.some((id) => photos.value.has(id))) return;
  const next = new Map(photos.value);
  for (const id of ids) {
    const p = next.get(id);
    if (p) URL.revokeObjectURL(p.url);
    next.delete(id);
  }
  photos.value = next;
}

/** Недописанное возвращается в поле ввода (в том числе после перезапуска). */
async function restoreDraft(): Promise<void> {
  const d = await getDraft(need(), 'entries');
  if (d) {
    draftId = d.id;
    await loadPhotoRefs(d.photoIds);
    batch(() => {
      text.value = d.text;
      composePhotos.value = d.photoIds;
    });
  } else {
    draftId = newId();
    batch(() => {
      text.value = '';
      composePhotos.value = [];
    });
  }
}

// ---------- черновик ----------

let saveTimer = 0;

export function setText(t: string): void {
  text.value = t;
  if (!editing.value) {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => void saveDraftNow(), 400);
  }
}

function saveDraftNow(): Promise<unknown> {
  clearTimeout(saveTimer);
  if (editing.value || !db) return Promise.resolve();
  const id = draftId;
  const t = text.value;
  const ph = composePhotos.value;
  return queue(() => saveEntry(need(), id, { text: t, photoIds: ph }, Date.now()));
}

/** При уходе из приложения — сохранить недописанное сразу. */
export function flushDraft(): Promise<unknown> {
  return saveDraftNow();
}

// ---------- фото в поле ввода ----------

export async function addPhotoFiles(files: File[]): Promise<void> {
  if (!db) return;
  for (const f of files) {
    busyPhotos.value += 1;
    try {
      const c = await compressPhoto(f);
      const p = await addPhoto(need(), c, Date.now());
      photos.value = new Map(photos.value).set(p.id, { url: URL.createObjectURL(p.blob), width: p.width, height: p.height });
      composePhotos.value = [...composePhotos.value, p.id];
      const ed = editing.value;
      if (ed) editing.value = { ...ed, added: [...ed.added, p.id] };
      else await saveDraftNow();
    } catch (e) {
      console.error(e);
      showToast('Не получилось добавить фото');
    } finally {
      busyPhotos.value -= 1;
    }
  }
}

export async function removeComposePhoto(id: Id): Promise<void> {
  composePhotos.value = composePhotos.value.filter((x) => x !== id);
  const ed = editing.value;
  if (ed) {
    // Фото самой записи удалится по «Готово»; добавленное за эту правку убираем сразу.
    if (ed.added.includes(id)) {
      await need().delete('photos', id);
      forgetPhotos([id]);
      editing.value = { ...ed, added: ed.added.filter((x) => x !== id) };
    }
  } else {
    await saveDraftNow(); // база удалит убранное фото вместе с меткой
    forgetPhotos([id]);
  }
}

// ---------- «Готово» ----------

export async function send(): Promise<void> {
  if (!db) return;
  if (editing.value) return commitEdit();
  const t = cleanText(text.value);
  const ph = composePhotos.value;
  if (!t && !ph.length) return;
  const id = draftId;
  const now = Date.now();
  clearTimeout(saveTimer);
  // Поле очищается сразу, как в Telegram; запись встаёт в ленту, как только база её сохранит.
  draftId = newId();
  batch(() => {
    text.value = '';
    composePhotos.value = [];
  });
  try {
    await queue(async () => {
      await saveEntry(need(), id, { text: t, photoIds: ph }, now);
      await finish(need(), 'entries', id, now, now);
    });
    await reload();
    lastSent.value = id;
    // Писал из режима страниц — книга возвращается на последнюю страницу, где уже стоит запись.
    doneWriting('end');
    notifyLocalChange();
  } catch (e) {
    console.error(e);
    // Ничего не теряем: текст возвращается в поле.
    draftId = id;
    batch(() => {
      text.value = t;
      composePhotos.value = ph;
    });
    showToast('Не получилось сохранить — текст остался в поле');
  }
}

// ---------- правка ----------

export function startEdit(id: Id): void {
  const e = entries.value.find((x) => x.id === id);
  if (!e) return;
  if (editing.value) void cancelEdit();
  void saveDraftNow();
  batch(() => {
    editing.value = { id, at: e.createdAt, added: [] };
    text.value = e.text;
    composePhotos.value = e.photoIds;
  });
}

export async function cancelEdit(): Promise<void> {
  const ed = editing.value;
  if (!ed) return;
  for (const p of ed.added) await need().delete('photos', p);
  forgetPhotos(ed.added);
  editing.value = null;
  await restoreDraft();
}

async function commitEdit(): Promise<void> {
  const ed = editing.value;
  if (!ed) return;
  const t = cleanText(text.value);
  const ph = composePhotos.value;
  if (!t && !ph.length) {
    showToast('Пустую запись не сохраняю — старый текст на месте');
    return;
  }
  const before = entries.value.find((x) => x.id === ed.id);
  await queue(() => saveEntry(need(), ed.id, { text: t, photoIds: ph }, Date.now()));
  if (before) forgetPhotos(before.photoIds.filter((p) => !ph.includes(p)));
  editing.value = null;
  notifyLocalChange();
  await reload();
  await restoreDraft();
  doneWriting({ id: ed.id });
  flashId.value = ed.id;
}

// ---------- удаление ----------

export async function trashEntry(id: Id): Promise<void> {
  if (editing.value?.id === id) await cancelEdit();
  await moveToTrash(need(), 'entries', id, Date.now());
  notifyLocalChange();
  await reload();
  showToast('Запись в корзине', 'Вернуть', () => void undoTrash(id));
}

async function undoTrash(id: Id): Promise<void> {
  await restore(need(), 'entries', id, Date.now());
  notifyLocalChange();
  await reload();
  flashId.value = id;
}
