// IndexedDB `kisrs-diary` — spec §10.

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Entry, Photo, Thought, Tombstone } from '../core/types';

export interface KeyValue {
  key: string;
  value: unknown;
}

export interface DiarySchema extends DBSchema {
  entries: { key: string; value: Entry; indexes: { createdAt: number } };
  thoughts: { key: string; value: Thought; indexes: { createdAt: number } };
  photos: { key: string; value: Photo };
  /** Метки удаления. Пишутся всегда, даже без синхронизации, в той же транзакции, что и удаление. */
  deleted: { key: string; value: Tombstone };
  /** Настройки этого устройства (тема, способ чтения, шрифт). Не синхронизируются. */
  settings: { key: string; value: KeyValue };
  /** Ключ GitHub, главный ключ шифрования, состояние репозитория (этап 2). */
  sync: { key: string; value: KeyValue };
}

export type DiaryDB = IDBPDatabase<DiarySchema>;

export const DB_NAME = 'kisrs-diary';
export const DB_VERSION = 1;

export function openDiary(name = DB_NAME): Promise<DiaryDB> {
  return openDB<DiarySchema>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('entries', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
        db.createObjectStore('thoughts', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
        db.createObjectStore('photos', { keyPath: 'id' });
        db.createObjectStore('deleted', { keyPath: 'key' });
        db.createObjectStore('settings', { keyPath: 'key' });
        db.createObjectStore('sync', { keyPath: 'key' });
      }
    },
  });
}
