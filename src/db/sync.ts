// Синхронизация на стороне базы (spec §10): настройка, главный ключ и знание о репозитории в хранилище `sync`,
// снимок для отправки и слияние входящего одной транзакцией.

import { EMPTY_REMOTE, planSync, type Incoming, type RemoteState, type SyncPlan, type SyncSnapshot, type Tombstones } from '../core/sync';
import type { Photo, TombKey } from '../core/types';
import type { DiaryDB } from './db';

export interface SyncConfig {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

/** Главный ключ этого устройства. С ним можно задать новый пароль, не зная старого. */
export interface SyncKey {
  keyId: string;
  /** 32 байта, base64. */
  master: string;
  /** Текст key.json, который должен лежать в репозитории. */
  file: string;
}

const CONFIG = 'config';
const KEY = 'key';
const REMOTE = 'remote';
const STATUS = 'status';

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const strings = (v: Record<string, unknown>, keys: string[]) => keys.every((k) => typeof v[k] === 'string');

async function getRow(db: DiaryDB, key: string): Promise<unknown> {
  return (await db.get('sync', key))?.value;
}

export async function getSyncConfig(db: DiaryDB): Promise<SyncConfig | null> {
  const v = await getRow(db, CONFIG);
  return isRecord(v) && strings(v, ['token', 'owner', 'repo', 'branch']) ? (v as unknown as SyncConfig) : null;
}

export async function setSyncConfig(db: DiaryDB, c: SyncConfig): Promise<void> {
  await db.put('sync', { key: CONFIG, value: { token: c.token, owner: c.owner, repo: c.repo, branch: c.branch } });
}

export async function getSyncKey(db: DiaryDB): Promise<SyncKey | null> {
  const v = await getRow(db, KEY);
  return isRecord(v) && strings(v, ['keyId', 'master', 'file']) ? (v as unknown as SyncKey) : null;
}

export async function setSyncKey(db: DiaryDB, k: SyncKey): Promise<void> {
  await db.put('sync', { key: KEY, value: { keyId: k.keyId, master: k.master, file: k.file } });
}

function toRemote(v: unknown): RemoteState {
  if (!isRecord(v) || !isRecord(v.files) || !isRecord(v.stamps)) return { ...EMPTY_REMOTE, files: {}, stamps: {} };
  return {
    head: typeof v.head === 'string' ? v.head : null,
    tree: typeof v.tree === 'string' ? v.tree : null,
    files: v.files as Record<string, string>,
    stamps: v.stamps as Record<string, number>,
    deletedHash: typeof v.deletedHash === 'string' ? v.deletedHash : null,
  };
}

export async function getRemoteState(db: DiaryDB): Promise<RemoteState> {
  return toRemote(await getRow(db, REMOTE));
}

export async function setRemoteState(db: DiaryDB, r: RemoteState): Promise<void> {
  await db.put('sync', { key: REMOTE, value: r });
}

export async function getLastSyncAt(db: DiaryDB): Promise<number | null> {
  const v = await getRow(db, STATUS);
  return isRecord(v) && typeof v.lastSyncAt === 'number' ? v.lastSyncAt : null;
}

export async function setLastSyncAt(db: DiaryDB, at: number): Promise<void> {
  await db.put('sync', { key: STATUS, value: { lastSyncAt: at } });
}

/** Отключить на этом устройстве: ключ доступа, главный ключ и знание о репозитории — прочь. Записи и метки остаются. */
export async function clearSync(db: DiaryDB): Promise<void> {
  const tx = db.transaction('sync', 'readwrite');
  await Promise.all([CONFIG, KEY, REMOTE, STATUS].map((k) => tx.store.delete(k)));
  await tx.done;
}

const tombstones = (rows: { key: string; at: number }[]): Tombstones => Object.fromEntries(rows.map((r) => [r.key, r.at]));

/** Всё, что нужно синхронизации, одним согласованным снимком. */
export async function readSyncSnapshot(db: DiaryDB): Promise<SyncSnapshot> {
  const tx = db.transaction(['entries', 'thoughts', 'photos', 'deleted'], 'readonly');
  const [entries, thoughts, photoIds, deleted] = await Promise.all([
    tx.objectStore('entries').index('createdAt').getAll(),
    tx.objectStore('thoughts').index('createdAt').getAll(),
    tx.objectStore('photos').getAllKeys(),
    tx.objectStore('deleted').getAll(),
  ]);
  await tx.done;
  return { entries, thoughts, photoIds, deleted: tombstones(deleted) };
}

/**
 * Входящее с базой: чтение, слияние и запись — одной транзакцией вместе с новым знанием о репозитории.
 * Правка, сделанная во время синхронизации, встаёт после неё и не затирается.
 * keyFile — новый key.json из репозитория (пароль сменили на другом устройстве).
 */
export async function applyIncoming(db: DiaryDB, incoming: Incoming, remote: RemoteState, keyFile?: string): Promise<SyncPlan> {
  const tx = db.transaction(['entries', 'thoughts', 'photos', 'deleted', 'sync'], 'readwrite');
  try {
    const entries = tx.objectStore('entries');
    const thoughts = tx.objectStore('thoughts');
    const photos = tx.objectStore('photos');
    const deleted = tx.objectStore('deleted');
    const sync = tx.objectStore('sync');
    const [e, t, p, d] = await Promise.all([entries.getAll(), thoughts.getAll(), photos.getAllKeys(), deleted.getAll()]);
    const plan = planSync({ entries: e, thoughts: t, photoIds: p, deleted: tombstones(d) }, incoming);

    const writes: Promise<unknown>[] = [
      ...plan.putEntries.map((x) => entries.put(x)),
      ...plan.putThoughts.map((x) => thoughts.put(x)),
      ...plan.removeEntries.map((id) => entries.delete(id)),
      ...plan.removeThoughts.map((id) => thoughts.delete(id)),
      ...plan.removePhotos.map((id) => photos.delete(id)),
      ...Object.entries(plan.putDeleted).map(([key, at]) => deleted.put({ key: key as TombKey, at })),
      sync.put({ key: REMOTE, value: remote }),
    ];
    if (keyFile !== undefined) {
      const row = await sync.get(KEY);
      if (row && isRecord(row.value)) writes.push(sync.put({ key: KEY, value: { ...row.value, file: keyFile } }));
    }
    await Promise.all(writes);
    await tx.done;
    return plan;
  } catch (err) {
    try {
      tx.abort();
    } catch {
      // транзакция уже завершена
    }
    await tx.done.catch(() => {});
    throw err;
  }
}

/** Фото с другого устройства. Если его успели удалить, пока оно ехало, — не сохраняется (false). */
export async function savePhotoFromSync(db: DiaryDB, photo: Photo): Promise<boolean> {
  const tx = db.transaction(['photos', 'deleted'], 'readwrite');
  const dead = await tx.objectStore('deleted').get(`photo:${photo.id}`);
  if (!dead) await tx.objectStore('photos').put(photo);
  await tx.done;
  return !dead;
}
