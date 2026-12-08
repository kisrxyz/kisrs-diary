// Синхронизация (spec §5, §10): что лежит в репозитории, как записи выглядят до шифрования,
// правила слияния и что отправлять. Чистая логика: без сети, IndexedDB и шифрования.
//
// Репозиторий:
//   README.md            что это за репозиторий
//   key.json             главный ключ, завёрнутый паролем (core/crypto)
//   entries/<bb>.enc     записи группы bb ┐
//   thoughts/<bb>.enc    мысли группы bb  │ base64 от «версия | IV | шифртекст»
//   photos/<id>.enc      фото             │
//   deleted.enc          метки удаления   ┘
//
// Группа bb — два hex-знака от хэша id: записей хоть тысячи (импорт из Telegram), а файлов не больше 256.
// Так второе устройство скачивает всё за 256 запросов (лимит GitHub — 5000 в час), а по числу файлов
// не видно, сколько записей. Шифртекст каждый раз разный, поэтому что отправлять, решаем по updatedAt.

import { concat, fromUtf8, hex, utf8 } from './bytes';
import type { Entry, Id, Note, Thought } from './types';

export type Tombstones = Record<string, number>;
export type ItemKind = 'entry' | 'thought' | 'photo';
export type BookKind = 'entry' | 'thought';

export const README_PATH = 'README.md';
export const KEY_PATH = 'key.json';
export const DELETED_PATH = 'deleted.enc';

const DIRS: Record<BookKind, string> = { entry: 'entries', thought: 'thoughts' };
const BUCKET_PATH = /^(entries|thoughts)\/([0-9a-f]{2})\.enc$/;
const PHOTO_PATH = /^photos\/([A-Za-z0-9-]{1,100})\.enc$/;

/** Группа id: FNV-1a по UTF-16 кодам, младший байт в hex. */
export function bucketOf(id: Id): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h ^ (h >>> 8) ^ (h >>> 16) ^ (h >>> 24)) & 0xff).toString(16).padStart(2, '0');
}

export const bucketPath = (kind: BookKind, id: Id): string => `${DIRS[kind]}/${bucketOf(id)}.enc`;
export const photoPath = (id: Id): string => `photos/${id}.enc`;
export const tombKey = (kind: ItemKind, id: Id): string => `${kind}:${id}`;

export type ParsedPath = { kind: BookKind; bucket: string } | { kind: 'photo'; id: Id };

export function parsePath(path: string): ParsedPath | null {
  const b = BUCKET_PATH.exec(path);
  if (b) return { kind: b[1] === 'entries' ? 'entry' : 'thought', bucket: b[2]! };
  const p = PHOTO_PATH.exec(path);
  return p ? { kind: 'photo', id: p[1]! } : null;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** JSON с ключами по алфавиту на всех уровнях: одинаковые данные — одинаковые байты. */
export function canonicalJson(v: unknown): string {
  return JSON.stringify(v, (_k, value: unknown) =>
    isRecord(value) ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]])) : value,
  );
}

/** sha блоба, как его считает git: SHA-1 от `"blob <длина>\0" + содержимое`. */
export async function gitBlobSha(text: string): Promise<string> {
  const body = utf8(text);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-1', concat(utf8(`blob ${body.length}\0`), body))));
}

export async function sha256Hex(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text))));
}

// ---------- содержимое файлов до шифрования ----------

const VERSION = 1;
const FORMAT = { entry: 'kisrs-diary-entries', thought: 'kisrs-diary-thoughts', deleted: 'kisrs-diary-deleted', photo: 'kisrs-diary-photo' } as const;
const PAD = 256;

/** JSON, добитый пробелами до кратного 256 байтам: по размеру файла не понять длину записи. */
function padded(text: string): Uint8Array<ArrayBuffer> {
  const b = utf8(text);
  const size = Math.ceil((b.length + 1) / PAD) * PAD;
  const out = new Uint8Array(size).fill(0x20);
  out.set(b);
  return out;
}

function parse(bytes: Uint8Array, format: string): unknown {
  try {
    const v: unknown = JSON.parse(fromUtf8(bytes));
    return isRecord(v) && v.format === format && v.version === VERSION ? v.item ?? v.items : undefined;
  } catch {
    return undefined;
  }
}

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const optNum = (x: unknown) => x === undefined || num(x);
const str = (x: unknown): x is string => typeof x === 'string';

function stripDraft<T extends { draft?: boolean }>(item: T): Omit<T, 'draft'> {
  const copy = { ...item };
  delete copy.draft;
  return copy;
}

const isEntry = (e: unknown): e is Entry =>
  isRecord(e) && str(e.id) && str(e.text) && Array.isArray(e.photoIds) && e.photoIds.every(str) &&
  num(e.createdAt) && num(e.updatedAt) && optNum(e.editedAt) && optNum(e.deletedAt);

const isNote = (n: unknown): n is Note =>
  isRecord(n) && str(n.id) && str(n.text) && num(n.createdAt) && num(n.updatedAt) && optNum(n.editedAt);

const isThought = (t: unknown): t is Thought =>
  isRecord(t) && str(t.id) && str(t.text) && (t.source === undefined || str(t.source)) &&
  (t.notes === undefined || (Array.isArray(t.notes) && t.notes.every(isNote))) &&
  num(t.createdAt) && num(t.updatedAt) && optNum(t.editedAt) && optNum(t.deletedAt);

type ItemOf<K extends BookKind> = K extends 'entry' ? Entry : Thought;

/** Файл группы: записи (или мысли) по id, без пометки черновика. */
export function encodeBucket<K extends BookKind>(kind: K, items: ItemOf<K>[]): Uint8Array<ArrayBuffer> {
  const sorted = items.map(stripDraft).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return padded(canonicalJson({ format: FORMAT[kind], version: VERSION, items: sorted }));
}

/** Файл группы из репозитория; мусор или чужой формат — null. */
export function decodeBucket<K extends BookKind>(kind: K, bytes: Uint8Array): ItemOf<K>[] | null {
  const items = parse(bytes, FORMAT[kind]);
  const check = kind === 'entry' ? isEntry : isThought;
  if (!Array.isArray(items) || !items.every(check)) return null;
  return items.map((x) => stripDraft(x as ItemOf<K>) as ItemOf<K>);
}

export function encodeDeleted(t: Tombstones): Uint8Array<ArrayBuffer> {
  return padded(canonicalJson({ format: FORMAT.deleted, version: VERSION, items: t }));
}

export function decodeDeleted(bytes: Uint8Array): Tombstones | null {
  const t = parse(bytes, FORMAT.deleted);
  return isRecord(t) && Object.values(t).every(num) ? (t as Tombstones) : null;
}

export interface PhotoMeta {
  id: Id;
  width: number;
  height: number;
  createdAt: number;
  type: string;
}

/** Фото: длина заголовка (4 байта) | заголовок JSON | байты картинки. */
export function encodePhoto(meta: PhotoMeta, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const head = utf8(canonicalJson({ format: FORMAT.photo, version: VERSION, item: meta }));
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, head.length);
  return concat(len, head, data);
}

export function decodePhoto(bytes: Uint8Array): { meta: PhotoMeta; data: Uint8Array } | null {
  if (bytes.length < 4) return null;
  const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (4 + len > bytes.length) return null;
  const m = parse(bytes.subarray(4, 4 + len), FORMAT.photo);
  if (!isRecord(m) || !str(m.id) || !num(m.width) || !num(m.height) || !num(m.createdAt) || !str(m.type)) return null;
  const meta: PhotoMeta = { id: m.id, width: m.width, height: m.height, createdAt: m.createdAt, type: m.type };
  return { meta, data: bytes.slice(4 + len) };
}

// ---------- слияние ----------

/** Всё, что синхронизация читает из базы устройства. */
export interface SyncSnapshot {
  /** Все записи, вместе с корзиной и черновиками. */
  entries: Entry[];
  thoughts: Thought[];
  deleted: Tombstones;
  /** Фото, которые есть на этом устройстве. */
  photoIds: Id[];
}

/** Что пришло из репозитория за этот проход: только изменившиеся файлы. */
export interface Incoming {
  entries: Entry[];
  thoughts: Thought[];
  deleted?: Tombstones;
}

export interface SyncPlan {
  putEntries: Entry[];
  putThoughts: Thought[];
  removeEntries: Id[];
  removeThoughts: Id[];
  removePhotos: Id[];
  /** Новые и более поздние метки удаления. */
  putDeleted: Tombstones;
  report: { added: number; updated: number; removed: number };
}

/** Побеждает ли входящее: новее по времени, при равном — по тексту (оба устройства выберут одно и то же). */
function wins<T extends { updatedAt: number; draft?: boolean }>(incoming: T, ours: T): boolean {
  if (incoming.updatedAt !== ours.updatedAt) return incoming.updatedAt > ours.updatedAt;
  const a = canonicalJson(stripDraft(incoming));
  const b = canonicalJson(stripDraft(ours));
  return a !== b && a > b;
}

/**
 * Слияние входящего с базой устройства. Ничего не записывает — только говорит, что записать.
 * Побеждает более новый updatedAt; метка удаления, поставленная не раньше updatedAt, удаляет.
 */
export function planSync(local: SyncSnapshot, incoming: Incoming): SyncPlan {
  const deleted: Tombstones = { ...local.deleted };
  const putDeleted: Tombstones = {};
  const tomb = (key: string, at: number) => {
    if (deleted[key] === undefined || at > deleted[key]) {
      deleted[key] = at;
      putDeleted[key] = at;
    }
  };
  for (const [key, at] of Object.entries(incoming.deleted ?? {})) if (num(at)) tomb(key, at);
  const killed = (key: string, at: number) => deleted[key] !== undefined && deleted[key] >= at;

  const report = { added: 0, updated: 0, removed: 0 };
  const removePhotos = new Set<Id>();

  function merge<T extends Entry | Thought>(kind: 'entry' | 'thought', ours: T[], theirs: T[]) {
    const have = new Map(ours.map((x) => [x.id, x]));
    const put: T[] = [];
    for (const item of theirs) {
      if (killed(tombKey(kind, item.id), item.updatedAt)) continue;
      const mine = have.get(item.id);
      if (mine && !wins(item, mine)) continue;
      report[mine ? 'updated' : 'added']++;
      put.push(item);
      have.set(item.id, item);
    }
    const remove: Id[] = [];
    for (const item of ours) {
      if (have.get(item.id) !== item || !killed(tombKey(kind, item.id), item.updatedAt)) continue;
      remove.push(item.id);
      report.removed++;
      if (kind === 'entry') {
        const at = deleted[tombKey('entry', item.id)]!;
        for (const p of (item as Entry).photoIds) {
          removePhotos.add(p);
          tomb(tombKey('photo', p), at);
        }
      }
    }
    return { put, remove };
  }

  const e = merge('entry', local.entries, incoming.entries);
  const t = merge('thought', local.thoughts, incoming.thoughts);
  for (const p of local.photoIds) if (deleted[tombKey('photo', p)] !== undefined) removePhotos.add(p);

  return {
    putEntries: e.put,
    putThoughts: t.put,
    removeEntries: e.remove,
    removeThoughts: t.remove,
    removePhotos: [...removePhotos],
    putDeleted,
    report,
  };
}

// ---------- что отправить ----------

/** Что устройство знает о репозитории на коммите head. */
export interface RemoteState {
  head: string | null;
  tree: string | null;
  /** Путь → sha блоба. */
  files: Record<string, string>;
  /** `entry:<id>` / `thought:<id>` → updatedAt версии, что лежит в репозитории. Ровно то, что там есть. */
  stamps: Record<string, number>;
  /** sha256 канонического набора меток, что лежит в deleted.enc; файла нет — null. */
  deletedHash: string | null;
}

export const EMPTY_REMOTE: RemoteState = { head: null, tree: null, files: {}, stamps: {}, deletedHash: null };

export interface PushPlan {
  /** Файлы групп, которые переписать: id записей в них. Пусто — файл убрать. */
  buckets: { path: string; kind: BookKind; items: Id[] }[];
  photos: Id[];
  /** Файлы фото, удалённых навсегда. */
  remove: string[];
  deleted: boolean;
  key: boolean;
}

/** Хэш набора меток удаления: по нему видно, изменился ли набор с прошлой отправки. */
export const deletedHashOf = (t: Tombstones): Promise<string> => sha256Hex(canonicalJson(t));

/** Из `entry:<id>` — вид и id. */
function splitStamp(key: string): { kind: BookKind; id: Id } | null {
  const i = key.indexOf(':');
  const kind = key.slice(0, i);
  return kind === 'entry' || kind === 'thought' ? { kind, id: key.slice(i + 1) } : null;
}

/** Файл группы, где лежит запись с такой отметкой (`entry:<id>`); не запись — null. */
export function stampPath(key: string): string | null {
  const s = splitStamp(key);
  return s ? bucketPath(s.kind, s.id) : null;
}

/**
 * Что отправить: группы, где есть готовая запись новее репозитория (или которой там нет) или где лежит
 * удалённое навсегда; фото готовых записей, которых там ещё нет; убрать файлы удалённых фото;
 * метки — если их набор изменился; key.json — если он другой.
 */
export function planPush(local: SyncSnapshot, remote: RemoteState, deletedHash: string, keySha: string): PushPlan {
  const ready = { entry: local.entries.filter((x) => !x.draft), thought: local.thoughts.filter((x) => !x.draft) };
  const dirty = new Set<string>();
  for (const kind of ['entry', 'thought'] as const) {
    for (const x of ready[kind]) {
      const stamp = remote.stamps[tombKey(kind, x.id)];
      if (stamp === undefined || x.updatedAt > stamp) dirty.add(bucketPath(kind, x.id));
    }
  }
  const alive = { entry: new Set(ready.entry.map((x) => x.id)), thought: new Set(ready.thought.map((x) => x.id)) };
  for (const key of Object.keys(remote.stamps)) {
    const s = splitStamp(key);
    if (s && !alive[s.kind].has(s.id)) dirty.add(bucketPath(s.kind, s.id));
  }
  const buckets = [...dirty].sort().map((path) => {
    const kind: BookKind = path.startsWith('entries/') ? 'entry' : 'thought';
    return { path, kind, items: ready[kind].filter((x) => bucketPath(kind, x.id) === path).map((x) => x.id) };
  });

  const here = new Set(local.photoIds);
  const photos = new Set<Id>();
  for (const e of ready.entry) {
    for (const p of e.photoIds) {
      if (here.has(p) && !(photoPath(p) in remote.files) && local.deleted[tombKey('photo', p)] === undefined) photos.add(p);
    }
  }

  const remove = Object.keys(remote.files).filter((path) => {
    const p = parsePath(path);
    return p?.kind === 'photo' && local.deleted[tombKey('photo', p.id)] !== undefined;
  });

  return {
    buckets,
    photos: [...photos],
    remove,
    deleted: Object.keys(local.deleted).length > 0 && deletedHash !== remote.deletedHash,
    key: remote.files[KEY_PATH] !== keySha,
  };
}

/**
 * key.json в репозитории не такой, как у нас. Тот же главный ключ — побеждает пароль, заданный позже
 * (в одну миллисекунду — по тексту). Другой ключ или мусор — `mismatch`: дальше без человека нельзя.
 */
export function pickKeyFile(ours: string, theirs: string): 'ours' | 'theirs' | 'same' | 'mismatch' {
  if (ours === theirs) return 'same';
  const read = (text: string): { keyId?: unknown; createdAt?: unknown } | null => {
    try {
      const v: unknown = JSON.parse(text);
      return isRecord(v) && v.format === 'kisrs-diary-key' ? v : null;
    } catch {
      return null;
    }
  };
  const a = read(ours);
  const b = read(theirs);
  if (!a || !b || a.keyId !== b.keyId || !num(a.createdAt) || !num(b.createdAt)) return 'mismatch';
  if (a.createdAt !== b.createdAt) return b.createdAt > a.createdAt ? 'theirs' : 'ours';
  return theirs > ours ? 'theirs' : 'ours';
}
