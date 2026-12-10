// Корзина (spec §3.2, §3.6): удалённые записи и мысли лежат 30 дней, оттуда их можно вернуть на прежнее место
// или удалить сразу. Окончательное удаление оставляет метку, чтобы запись не вернулась с другого устройства.

import { signal } from '@preact/signals';
import type { Id } from '../core/types';
import { notifyLocalChange } from '../db/changes';
import { listTrash, removeForever, restore, type TrashItem } from '../db/repo';
import { getDb, reload } from './diary';

/** null — ещё не читали. */
export const trashItems = signal<TrashItem[] | null>(null);

export async function loadTrash(): Promise<void> {
  const db = getDb();
  if (db) trashItems.value = await listTrash(db);
}

export async function restoreFromTrash(item: TrashItem): Promise<void> {
  const db = getDb();
  if (!db) return;
  await restore(db, item.kind, item.item.id, Date.now());
  notifyLocalChange();
  await Promise.all([reload(), loadTrash()]);
}

export async function deleteForever(kind: TrashItem['kind'], id: Id): Promise<void> {
  const db = getDb();
  if (!db) return;
  await removeForever(db, kind, id, Date.now());
  notifyLocalChange();
  await loadTrash();
}
