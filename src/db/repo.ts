// Действия с записями, мыслями и фото. Каждое изменение — одна транзакция (данные не теряем).
// Правила — spec §3.2, §3.5, §10:
// - поле ввода сохраняет новый текст само (черновик); новой записи в базе нет, пока в ней пусто;
// - черновик в ленте не виден: как в Telegram, он ждёт в поле ввода, в том числе после перезапуска;
// - «Готово»: пустой черновик исчезает, непустой встаёт в ленту;
// - правка после «Готово» ставит editedAt («изменено»);
// - удаление — в корзину на 30 дней; окончательное удаление оставляет метку для синхронизации.

import type { Entry, Id, Note, Photo, Thought, TombKey } from '../core/types';
import type { IDBPTransaction } from 'idb';
import type { DiaryDB, DiarySchema } from './db';

export const TRASH_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

export type Kind = 'entries' | 'thoughts';
const PREFIX = { entries: 'entry', thoughts: 'thought' } as const;

/** UUID v4. crypto.randomUUID есть только на https; на http (проверка по Wi-Fi) — то же из getRandomValues. */
export function newId(): Id {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function isBlankEntry(e: Pick<Entry, 'text' | 'photoIds'>): boolean {
  return !e.text.trim() && e.photoIds.length === 0;
}
export function isBlankThought(t: Pick<Thought, 'text'>): boolean {
  return !t.text.trim();
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Результат автосохранения. `kept-old` — пустой текст у готовой записи не сохраняем: старый текст на месте. */
export type SaveResult<T> = { status: 'created' | 'updated' | 'unchanged' | 'kept-old'; item: T } | { status: 'blank'; item: null };

// ---------- дневник ----------

export interface EntryPatch {
  text?: string;
  photoIds?: Id[];
}

export async function saveEntry(db: DiaryDB, id: Id, patch: EntryPatch, now: number, createdAt = now): Promise<SaveResult<Entry>> {
  const tx = db.transaction(['entries', 'photos', 'deleted'], 'readwrite');
  const store = tx.objectStore('entries');
  const old = await store.get(id);
  if (!old) {
    const entry: Entry = { id, text: patch.text ?? '', photoIds: patch.photoIds ?? [], createdAt, updatedAt: now, draft: true };
    if (isBlankEntry(entry)) {
      await tx.done;
      return { status: 'blank', item: null };
    }
    await store.put(entry);
    await tx.done;
    return { status: 'created', item: entry };
  }
  const next: Entry = { ...old, text: patch.text ?? old.text, photoIds: patch.photoIds ?? old.photoIds };
  if (next.text === old.text && sameIds(next.photoIds, old.photoIds)) {
    await tx.done;
    return { status: 'unchanged', item: old };
  }
  if (!old.draft && isBlankEntry(next)) {
    await tx.done;
    return { status: 'kept-old', item: old };
  }
  next.updatedAt = now;
  if (!old.draft) next.editedAt = now;
  const removed = old.photoIds.filter((p) => !next.photoIds.includes(p));
  for (const p of removed) {
    await tx.objectStore('photos').delete(p);
    await tx.objectStore('deleted').put({ key: `photo:${p}`, at: now });
  }
  await store.put(next);
  await tx.done;
  return { status: 'updated', item: next };
}

// ---------- мысли ----------

export interface ThoughtPatch {
  text?: string;
  source?: string;
}

export async function saveThought(db: DiaryDB, id: Id, patch: ThoughtPatch, now: number, createdAt = now): Promise<SaveResult<Thought>> {
  const tx = db.transaction('thoughts', 'readwrite');
  const store = tx.store;
  const old = await store.get(id);
  const source = (s: string | undefined) => (s && s.trim() ? s.trim() : undefined);
  if (!old) {
    const t: Thought = { id, text: patch.text ?? '', createdAt, updatedAt: now, draft: true };
    const src = source(patch.source);
    if (src) t.source = src;
    if (isBlankThought(t)) {
      await tx.done;
      return { status: 'blank', item: null };
    }
    await store.put(t);
    await tx.done;
    return { status: 'created', item: t };
  }
  const next: Thought = { ...old, text: patch.text ?? old.text };
  const src = patch.source !== undefined ? source(patch.source) : old.source;
  if (src) next.source = src; else delete next.source;
  if (next.text === old.text && next.source === old.source) {
    await tx.done;
    return { status: 'unchanged', item: old };
  }
  if (!old.draft && isBlankThought(next)) {
    await tx.done;
    return { status: 'kept-old', item: old };
  }
  next.updatedAt = now;
  if (!old.draft) next.editedAt = now;
  await store.put(next);
  await tx.done;
  return { status: 'updated', item: next };
}

// ---------- общее для записей и мыслей ----------

/**
 * «Готово»: пустой черновик исчезает, непустой встаёт в книгу.
 * stampAt — время отправки: как в Telegram, запись встаёт в ленту с ним, а не со временем, когда начал печатать.
 */
export async function finish(db: DiaryDB, kind: Kind, id: Id, now: number, stampAt?: number): Promise<'kept' | 'removed' | 'missing'> {
  const tx = db.transaction([kind, 'photos', 'deleted', 'settings'], 'readwrite');
  const item = await tx.objectStore(kind).get(id);
  if (!item) {
    await tx.done;
    return 'missing';
  }
  if (item.draft) {
    const blank = kind === 'entries' ? isBlankEntry(item as Entry) : isBlankThought(item as Thought);
    if (blank) {
      await removeInTx(tx, kind, item, now);
      await tx.done;
      return 'removed';
    }
    const done = { ...item };
    delete done.draft;
    if (stampAt !== undefined) {
      done.createdAt = stampAt;
      done.updatedAt = now;
    }
    await tx.objectStore(kind).put(done);
  }
  await tx.done;
  return 'kept';
}

/** Недописанное: при запуске возвращается в поле ввода. Если черновиков несколько — самый свежий. */
export async function getDraft(db: DiaryDB, kind: 'entries'): Promise<Entry | undefined>;
export async function getDraft(db: DiaryDB, kind: 'thoughts'): Promise<Thought | undefined>;
export async function getDraft(db: DiaryDB, kind: Kind): Promise<Entry | Thought | undefined> {
  const drafts = (await db.getAll(kind)).filter((x) => x.draft && x.deletedAt === undefined);
  return drafts.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** В корзину. */
export async function moveToTrash(db: DiaryDB, kind: Kind, id: Id, now: number): Promise<void> {
  const tx = db.transaction(kind, 'readwrite');
  const item = await tx.store.get(id);
  if (item && !item.deletedAt) {
    const next = { ...item, deletedAt: now, updatedAt: now };
    delete next.draft;
    await tx.store.put(next);
  }
  await tx.done;
}

/** Из корзины обратно в книгу, на прежнее место. */
export async function restore(db: DiaryDB, kind: Kind, id: Id, now: number): Promise<void> {
  const tx = db.transaction(kind, 'readwrite');
  const item = await tx.store.get(id);
  if (item && item.deletedAt) {
    const next = { ...item, updatedAt: now };
    delete next.deletedAt;
    await tx.store.put(next);
  }
  await tx.done;
}

/** Окончательно удаляет то, что пролежало в корзине дольше 30 дней. Возвращает, сколько удалено. */
export async function emptyOldTrash(db: DiaryDB, now: number, days = TRASH_DAYS): Promise<number> {
  let n = 0;
  for (const kind of ['entries', 'thoughts'] as const) {
    const tx = db.transaction([kind, 'photos', 'deleted', 'settings'], 'readwrite');
    const all = await tx.objectStore(kind).getAll();
    for (const item of all) {
      if (item.deletedAt !== undefined && now - item.deletedAt >= days * DAY) {
        await removeInTx(tx, kind, item, now);
        n++;
      }
    }
    await tx.done;
  }
  return n;
}

/** Удалить из корзины сразу («Удалить навсегда»). */
export async function removeForever(db: DiaryDB, kind: Kind, id: Id, now: number): Promise<void> {
  const tx = db.transaction([kind, 'photos', 'deleted', 'settings'], 'readwrite');
  const item = await tx.objectStore(kind).get(id);
  if (item) await removeInTx(tx, kind, item, now);
  await tx.done;
}

type RwTx = IDBPTransaction<DiarySchema, ('entries' | 'thoughts' | 'photos' | 'deleted' | 'settings')[], 'readwrite'>;

async function removeInTx(tx: RwTx, kind: Kind, item: Entry | Thought, now: number): Promise<void> {
  const deleted = tx.objectStore('deleted');
  await tx.objectStore(kind).delete(item.id);
  await deleted.put({ key: `${PREFIX[kind]}:${item.id}` as TombKey, at: now });
  if (kind === 'entries') {
    for (const p of (item as Entry).photoIds) {
      await tx.objectStore('photos').delete(p);
      await deleted.put({ key: `photo:${p}`, at: now });
    }
  } else await tx.objectStore('settings').delete(noteDraftKey(item.id));
}

// ---------- заметки к мыслям ----------
// Правка заметки сохраняется по «Готово»; удалённую заметку можно вернуть из тоста (метка не нужна:
// заметка живёт внутри мысли и уезжает вместе с ней).

export async function addNote(db: DiaryDB, thoughtId: Id, text: string, now: number): Promise<Note | null> {
  if (!text.trim()) return null;
  const tx = db.transaction('thoughts', 'readwrite');
  const t = await tx.store.get(thoughtId);
  if (!t) {
    await tx.done;
    return null;
  }
  const note: Note = { id: newId(), text: text.trim(), createdAt: now, updatedAt: now };
  await tx.store.put({ ...t, notes: [...(t.notes ?? []), note], updatedAt: now });
  await tx.done;
  return note;
}

export async function updateNote(db: DiaryDB, thoughtId: Id, noteId: Id, text: string, now: number): Promise<'updated' | 'unchanged' | 'kept-old' | 'missing'> {
  const tx = db.transaction('thoughts', 'readwrite');
  const t = await tx.store.get(thoughtId);
  const note = t?.notes?.find((n) => n.id === noteId);
  if (!t || !note) {
    await tx.done;
    return 'missing';
  }
  const next = text.trim();
  if (!next) {
    await tx.done;
    return 'kept-old';
  }
  if (next === note.text) {
    await tx.done;
    return 'unchanged';
  }
  const notes = t.notes!.map((n) => (n.id === noteId ? { ...n, text: next, updatedAt: now, editedAt: now } : n));
  await tx.store.put({ ...t, notes, updatedAt: now });
  await tx.done;
  return 'updated';
}

/** Убирает заметку и возвращает её, чтобы тост «Вернуть» мог положить её обратно. */
export async function deleteNote(db: DiaryDB, thoughtId: Id, noteId: Id, now: number): Promise<Note | null> {
  const tx = db.transaction('thoughts', 'readwrite');
  const t = await tx.store.get(thoughtId);
  const note = t?.notes?.find((n) => n.id === noteId) ?? null;
  if (t && note) await tx.store.put({ ...t, notes: t.notes!.filter((n) => n.id !== noteId), updatedAt: now });
  await tx.done;
  return note;
}

export async function restoreNote(db: DiaryDB, thoughtId: Id, note: Note, now: number): Promise<void> {
  const tx = db.transaction('thoughts', 'readwrite');
  const t = await tx.store.get(thoughtId);
  if (t && !t.notes?.some((n) => n.id === note.id)) {
    const notes = [...(t.notes ?? []), note].sort((a, b) => a.createdAt - b.createdAt);
    await tx.store.put({ ...t, notes, updatedAt: now });
  }
  await tx.done;
}

// Недописанная заметка ждёт в поле ввода, как черновик записи, но лежит в настройках этого устройства:
// в мысль она не попадает, поэтому и не синхронизируется (черновики остаются на своём устройстве).
const noteDraftKey = (thoughtId: Id) => `note-draft:${thoughtId}`;

export async function getNoteDraft(db: DiaryDB, thoughtId: Id): Promise<string> {
  const v = (await db.get('settings', noteDraftKey(thoughtId)))?.value;
  return typeof v === 'string' ? v : '';
}

export async function setNoteDraft(db: DiaryDB, thoughtId: Id, text: string): Promise<void> {
  if (text.trim()) await db.put('settings', { key: noteDraftKey(thoughtId), value: text });
  else await db.delete('settings', noteDraftKey(thoughtId));
}

// ---------- чтение ----------

/** Книга: всё, кроме корзины и черновиков, от старых к новым. */
export async function listEntries(db: DiaryDB): Promise<Entry[]> {
  return (await db.getAllFromIndex('entries', 'createdAt')).filter((e) => e.deletedAt === undefined && !e.draft);
}
export async function listThoughts(db: DiaryDB): Promise<Thought[]> {
  return (await db.getAllFromIndex('thoughts', 'createdAt')).filter((t) => t.deletedAt === undefined && !t.draft);
}

export type TrashItem = { kind: 'entries'; item: Entry } | { kind: 'thoughts'; item: Thought };

/** Корзина: сначала удалённое последним. */
export async function listTrash(db: DiaryDB): Promise<TrashItem[]> {
  const e = (await db.getAll('entries')).filter((x) => x.deletedAt !== undefined).map((item): TrashItem => ({ kind: 'entries', item }));
  const t = (await db.getAll('thoughts')).filter((x) => x.deletedAt !== undefined).map((item): TrashItem => ({ kind: 'thoughts', item }));
  return [...e, ...t].sort((a, b) => b.item.deletedAt! - a.item.deletedAt!);
}

// ---------- фото ----------

export async function addPhoto(db: DiaryDB, data: Pick<Photo, 'blob' | 'width' | 'height'>, now: number): Promise<Photo> {
  const photo: Photo = { id: newId(), blob: data.blob, width: data.width, height: data.height, createdAt: now };
  await db.put('photos', photo);
  return photo;
}

export function getPhoto(db: DiaryDB, id: Id): Promise<Photo | undefined> {
  return db.get('photos', id);
}

// ---------- настройки устройства ----------

export async function getSetting<T>(db: DiaryDB, key: string, fallback: T): Promise<T> {
  const row = await db.get('settings', key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(db: DiaryDB, key: string, value: unknown): Promise<void> {
  await db.put('settings', { key, value });
}
