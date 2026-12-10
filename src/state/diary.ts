// Обе книги: лента дневника, мысли с заметками и поле ввода. UI читает только эти сигналы и вызывает только эти действия.
// Правила — spec §3.1, §3.2, §3.5: черновик сохраняется сам и ждёт в поле ввода; «Готово» ставит запись в книгу
// со временем отправки; правка сохраняется по «Готово»; удаление — в корзину с «Вернуть».
//
// Поле ввода одно, но пишет в разные места (ctx): в дневник, в «Мысли» (с «откуда») или заметку к открытой мысли.
// У каждого места свой черновик: ушёл из дневника в мысли — недописанная запись ждёт в дневнике.

import { batch, computed, signal } from '@preact/signals';
import { compressPhoto } from '../core/photo';
import { cleanText } from '../core/text';
import type { Entry, Id, Note, Thought } from '../core/types';
import { notifyLocalChange } from '../db/changes';
import { openDiary, type DiaryDB } from '../db/db';
import {
  addNote, addPhoto, deleteNote, emptyOldTrash, finish, getDraft, getNoteDraft, getPhoto, listEntries, listThoughts, moveToTrash, newId, restore,
  restoreNote, saveEntry, saveThought, setNoteDraft, updateNote,
} from '../db/repo';
import { book, doneWriting, showBook, thoughtOpen, type BookName, type Target } from './reading';
import { showToast } from './toast';

let db: DiaryDB | null = null;

export const ready = signal(false);
export const loadError = signal<string | null>(null);
export const entries = signal<Entry[]>([]);
/** Мысли от старых к новым, с заметками. */
export const thoughts = signal<Thought[]>([]);

export interface PhotoRef {
  url: string;
  width: number;
  height: number;
}
/** Фото, которые уже можно показать: id → адрес картинки в памяти. */
export const photos = signal<ReadonlyMap<Id, PhotoRef>>(new Map());

/** Только что отправленная запись, мысль или заметка — для плавного появления. */
export const lastSent = signal<Id | null>(null);
/** Что показать и подсветить (после правки, «Вернуть» или поиска). */
export const flashId = signal<Id | null>(null);

/** Что можно править и удалять: запись дневника, мысль, заметка к мысли. */
export type ItemKind = 'entry' | 'thought' | 'note';

// ---------- поле ввода ----------

/** Куда пишет поле ввода. */
export type Ctx = { kind: 'entry' } | { kind: 'thought' } | { kind: 'note'; thoughtId: Id };
export const ctx = signal<Ctx>({ kind: 'entry' });

export const text = signal('');
/** «Откуда» у мысли. */
export const source = signal('');
export const composePhotos = signal<Id[]>([]);
/** Правка: added — фото, добавленные за эту правку (убрать их при «Отменить»). thoughtId — у заметки. */
export interface Editing {
  kind: ItemKind;
  id: Id;
  thoughtId?: Id;
  at: number;
  added: Id[];
}
export const editing = signal<Editing | null>(null);
/** Что сейчас в поле: правка мысли со страницы мысли показывает поле мысли, а не заметки. */
export const fieldKind = computed<ItemKind>(() => editing.value?.kind ?? ctx.value.kind);
/** Сколько фото ещё сжимается. */
export const busyPhotos = signal(0);

/** id черновика записи и мысли (заметки ждут в настройках устройства, по мысли). */
const draftIds = { entry: newId(), thought: newId() };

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

/**
 * С другого устройства что-то пришло: перечитать книги. Если правленое там удалили — текст остаётся в поле;
 * если удалили открытую мысль — возвращаемся к списку.
 */
export async function reloadFromSync(): Promise<void> {
  await reload();
  const open = thoughtOpen.value;
  if (open && !findThought(open)) {
    await closeThought();
    showToast('Эту мысль удалили на другом устройстве');
  }
  const ed = editing.value;
  if (ed && !findItem(ed.kind, ed.id, ed.thoughtId)) {
    editing.value = null;
    if (ctx.value.kind !== 'note') draftIds[ctx.value.kind] = newId();
    await saveDraftNow();
    showToast('Это удалили на другом устройстве — текст остался в поле');
  }
}

/** Перечитать обе книги из базы. */
export async function reload(): Promise<void> {
  const [list, ths] = await Promise.all([listEntries(need()), listThoughts(need())]);
  await loadPhotoRefs(list.flatMap((e) => e.photoIds));
  batch(() => {
    entries.value = list;
    thoughts.value = ths;
  });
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

export function findThought(id: Id): Thought | undefined {
  return thoughts.value.find((t) => t.id === id);
}

/** Запись, мысль или заметка по id; у заметки — ещё её мысль. */
export function findItem(kind: ItemKind, id: Id, thoughtId?: Id): { item: Entry | Thought | Note; thought?: Thought } | null {
  if (kind === 'entry') {
    const e = entries.value.find((x) => x.id === id);
    return e ? { item: e } : null;
  }
  if (kind === 'thought') {
    const t = findThought(id);
    return t ? { item: t, thought: t } : null;
  }
  for (const t of thoughtId ? [findThought(thoughtId)] : thoughts.value) {
    const n = t?.notes?.find((x) => x.id === id);
    if (n) return { item: n, thought: t };
  }
  return null;
}

const sameCtx = (a: Ctx, b: Ctx) => a.kind === b.kind && (a.kind !== 'note' || a.thoughtId === (b as typeof a).thoughtId);

/** Недописанное возвращается в поле ввода (в том числе после перезапуска и при возврате в книгу). */
async function restoreDraft(): Promise<void> {
  const c = ctx.value;
  let t = '';
  let s = '';
  let ph: Id[] = [];
  if (c.kind === 'entry') {
    const d = await getDraft(need(), 'entries');
    draftIds.entry = d?.id ?? newId();
    if (d) {
      await loadPhotoRefs(d.photoIds);
      t = d.text;
      ph = d.photoIds;
    }
  } else if (c.kind === 'thought') {
    const d = await getDraft(need(), 'thoughts');
    draftIds.thought = d?.id ?? newId();
    if (d) {
      t = d.text;
      s = d.source ?? '';
    }
  } else t = await getNoteDraft(need(), c.thoughtId);
  // Пока читали базу, место сменилось или началась правка — не трогаем поле.
  if (ctx.value !== c || editing.value) return;
  batch(() => {
    text.value = t;
    source.value = s;
    composePhotos.value = ph;
  });
}

/** Поле ввода переходит в другое место: недописанное остаётся ждать там, где писал. Правка отменяется. */
async function switchCtx(next: Ctx): Promise<void> {
  if (sameCtx(ctx.value, next)) return;
  const ed = editing.value;
  if (ed) dropEdit(ed);
  else void saveDraftNow();
  batch(() => {
    editing.value = null;
    ctx.value = next;
    text.value = '';
    source.value = '';
    composePhotos.value = [];
  });
  await queue(restoreDraft);
}

// ---------- книги и страница мысли ----------

/** Где читал в каждой книге: вернёшься — откроется там же. */
const places: Record<BookName, Target | null> = { diary: null, thoughts: null };
/** Откуда открыл мысль: к этому месту списка вернёт «‹ Мысли». */
let listPlace: Target | null = null;

/** Перейти в другую книгу. here — где сейчас читаешь (ui/book anchor); at — куда встать вместо прежнего места. */
export function openBook(b: BookName, here: Target | null, at?: Target): void {
  // Уже здесь: показать at — дело подсветки (flashId), книга не перерисовывается.
  if (book.value === b && !thoughtOpen.value) return;
  if (!thoughtOpen.value) places[book.value] = here;
  showBook(b, null, at ?? places[b] ?? 'end');
  void switchCtx(b === 'diary' ? { kind: 'entry' } : { kind: 'thought' });
}

/** Страница мысли: цитата, «откуда», заметки и поле «Написать о ней…». back — куда вернуться в списке. */
export function openThought(id: Id, back: Target | null, at: Target = 'start'): void {
  if (!findThought(id)) return;
  if (!thoughtOpen.value) {
    if (book.value !== 'thoughts') places[book.value] = back;
    listPlace = book.value === 'thoughts' ? back : null;
  }
  showBook('thoughts', id, at);
  void switchCtx({ kind: 'note', thoughtId: id });
}

/** «‹ Мысли»: обратно к списку, туда, откуда открыл. at — куда встать вместо этого. */
export async function closeThought(at?: Target | null): Promise<void> {
  const id = thoughtOpen.value;
  if (!id) return;
  showBook('thoughts', null, at !== undefined ? at : (listPlace ?? { id }));
  listPlace = null;
  await switchCtx({ kind: 'thought' });
}

// ---------- черновик ----------

let saveTimer = 0;

export function setText(t: string): void {
  text.value = t;
  scheduleSave();
}

export function setSource(s: string): void {
  source.value = s;
  scheduleSave();
}

function scheduleSave(): void {
  if (editing.value) return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveDraftNow(), 400);
}

function saveDraftNow(): Promise<unknown> {
  clearTimeout(saveTimer);
  if (editing.value || !db) return Promise.resolve();
  const c = ctx.value;
  const t = text.value;
  if (c.kind === 'entry') {
    const id = draftIds.entry;
    const ph = composePhotos.value;
    return queue(() => saveEntry(need(), id, { text: t, photoIds: ph }, Date.now()));
  }
  if (c.kind === 'thought') {
    const id = draftIds.thought;
    const s = source.value;
    return queue(() => saveThought(need(), id, { text: t, source: s }, Date.now()));
  }
  return queue(() => setNoteDraft(need(), c.thoughtId, t));
}

/** При уходе из приложения — сохранить недописанное сразу. */
export function flushDraft(): Promise<unknown> {
  return saveDraftNow();
}

// ---------- фото в поле ввода (только дневник) ----------

export async function addPhotoFiles(files: File[]): Promise<void> {
  if (!db || fieldKind.value !== 'entry') return;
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
  const c = ctx.value;
  const t = cleanText(text.value);
  const s = source.value;
  const ph = c.kind === 'entry' ? composePhotos.value : [];
  if (!t && !ph.length) return;
  const now = Date.now();
  clearTimeout(saveTimer);
  const draft = c.kind === 'note' ? null : draftIds[c.kind];
  if (c.kind !== 'note') draftIds[c.kind] = newId();
  // Поле очищается сразу, как в Telegram; запись встаёт в книгу, как только база её сохранит.
  batch(() => {
    text.value = '';
    source.value = '';
    composePhotos.value = [];
  });
  try {
    const id = await queue(async (): Promise<Id | null> => {
      if (c.kind === 'entry') {
        await saveEntry(need(), draft!, { text: t, photoIds: ph }, now);
        await finish(need(), 'entries', draft!, now, now);
        return draft;
      }
      if (c.kind === 'thought') {
        await saveThought(need(), draft!, { text: t, source: s }, now);
        await finish(need(), 'thoughts', draft!, now, now);
        return draft;
      }
      const note = await addNote(need(), c.thoughtId, t, now);
      if (note) await setNoteDraft(need(), c.thoughtId, '');
      return note?.id ?? null;
    });
    if (!id) throw new Error('Мысли больше нет');
    await reload();
    lastSent.value = id;
    // Писал из режима страниц — книга возвращается на последнюю страницу, где уже стоит запись.
    doneWriting('end');
    notifyLocalChange();
  } catch (e) {
    console.error(e);
    // Ничего не теряем: текст возвращается в поле.
    if (draft && c.kind !== 'note') draftIds[c.kind] = draft;
    if (sameCtx(ctx.value, c))
      batch(() => {
        text.value = t;
        source.value = s;
        composePhotos.value = ph;
      });
    showToast('Не получилось сохранить — текст остался в поле');
  }
}

// ---------- правка ----------

export function startEdit(kind: ItemKind, id: Id, thoughtId?: Id): void {
  const found = findItem(kind, id, thoughtId);
  if (!found) return;
  const { item, thought } = found;
  const prev = editing.value;
  if (prev) dropEdit(prev);
  else void saveDraftNow();
  batch(() => {
    editing.value = { kind, id, thoughtId: kind === 'note' ? thought?.id : undefined, at: item.createdAt, added: [] };
    text.value = item.text;
    source.value = kind === 'thought' ? ((item as Thought).source ?? '') : '';
    composePhotos.value = kind === 'entry' ? (item as Entry).photoIds : [];
  });
}

/** Правку бросили: фото, добавленные за неё, не нужны. */
function dropEdit(ed: Editing): void {
  if (!ed.added.length) return;
  forgetPhotos(ed.added);
  void queue(async () => {
    for (const p of ed.added) await need().delete('photos', p);
  });
}

export async function cancelEdit(): Promise<void> {
  const ed = editing.value;
  if (!ed) return;
  dropEdit(ed);
  editing.value = null;
  await queue(restoreDraft);
}

async function commitEdit(): Promise<void> {
  const ed = editing.value;
  if (!ed) return;
  const t = cleanText(text.value);
  const ph = ed.kind === 'entry' ? composePhotos.value : [];
  if (!t && !ph.length) {
    showToast(ed.kind === 'entry' ? 'Пустую запись не сохраняю — старый текст на месте' : 'Пустое не сохраняю — старый текст на месте');
    return;
  }
  const now = Date.now();
  if (ed.kind === 'entry') {
    const before = entries.value.find((x) => x.id === ed.id);
    await queue(() => saveEntry(need(), ed.id, { text: t, photoIds: ph }, now));
    if (before) forgetPhotos(before.photoIds.filter((p) => !ph.includes(p)));
  } else if (ed.kind === 'thought') {
    const s = source.value;
    await queue(() => saveThought(need(), ed.id, { text: t, source: s }, now));
  } else {
    await queue(() => updateNote(need(), ed.thoughtId!, ed.id, t, now));
  }
  editing.value = null;
  notifyLocalChange();
  await reload();
  await queue(restoreDraft);
  doneWriting({ id: ed.id });
  flashId.value = ed.id;
}

// ---------- удаление ----------

export async function trashEntry(id: Id): Promise<void> {
  if (editing.value?.id === id) await cancelEdit();
  await moveToTrash(need(), 'entries', id, Date.now());
  notifyLocalChange();
  await reload();
  showToast('Запись в корзине', 'Вернуть', () => void undoTrash('entries', id));
}

/** Мысль — в корзину вместе с заметками. Если открыта её страница — обратно к списку. */
export async function trashThought(id: Id): Promise<void> {
  const ed = editing.value;
  if (ed && (ed.id === id || ed.thoughtId === id)) await cancelEdit();
  const t = findThought(id);
  const next = thoughts.value[thoughts.value.findIndex((x) => x.id === id) + 1] ?? thoughts.value[thoughts.value.length - 2];
  if (thoughtOpen.value === id) await closeThought(next ? { id: next.id } : 'end');
  await moveToTrash(need(), 'thoughts', id, Date.now());
  notifyLocalChange();
  await reload();
  if (t) showToast('Мысль в корзине', 'Вернуть', () => void undoTrash('thoughts', id));
}

async function undoTrash(kind: 'entries' | 'thoughts', id: Id): Promise<void> {
  await restore(need(), kind, id, Date.now());
  notifyLocalChange();
  await reload();
  // Вернулась мысль, а смотришь дневник — откроем «Мысли» (и наоборот), иначе подсвечивать нечего.
  const b: BookName = kind === 'entries' ? 'diary' : 'thoughts';
  if (book.value !== b || thoughtOpen.value) openBook(b, null, { id });
  flashId.value = id;
}

/** Заметку можно вернуть, пока виден тост (spec §3.5): в корзину она не идёт. */
export async function removeNote(thoughtId: Id, noteId: Id): Promise<void> {
  if (editing.value?.id === noteId) await cancelEdit();
  const gone = await deleteNote(need(), thoughtId, noteId, Date.now());
  notifyLocalChange();
  await reload();
  if (gone) showToast('Заметка удалена', 'Вернуть', () => void undoNote(thoughtId, gone));
}

async function undoNote(thoughtId: Id, note: Note): Promise<void> {
  await restoreNote(need(), thoughtId, note, Date.now());
  notifyLocalChange();
  await reload();
  if (thoughtOpen.value === thoughtId) flashId.value = note.id;
}
