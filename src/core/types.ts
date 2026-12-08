// Модель данных — spec §10 «База kisrs-diary».

export type Id = string;

/** Запись дневника. */
export interface Entry {
  id: Id;
  text: string;
  photoIds: Id[];
  /** Задаёт место в ленте. */
  createdAt: number;
  /** Любая правка; по нему работает синхронизация. */
  updatedAt: number;
  /** Правка после первого «Готово» — по нему показывается «изменено». */
  editedAt?: number;
  /** Запись в корзине. */
  deletedAt?: number;
  /** Запись ещё пишется: текст в поле ввода, «Готово» не нажато. В ленте не показывается. */
  draft?: boolean;
}

/** Заметка к мысли: что ты думаешь о ней. Мысль хранится вместе со своими заметками. */
export interface Note {
  id: Id;
  text: string;
  createdAt: number;
  updatedAt: number;
  editedAt?: number;
}

/** Мысль: услышанное или прочитанное. */
export interface Thought {
  id: Id;
  text: string;
  /** «Откуда»: человек, книга, место. Необязательно. */
  source?: string;
  /** Заметки от старых к новым. */
  notes?: Note[];
  createdAt: number;
  updatedAt: number;
  editedAt?: number;
  deletedAt?: number;
  draft?: boolean;
}

/** Фото хранится отдельно от записи и не меняется. */
export interface Photo {
  id: Id;
  blob: Blob;
  width: number;
  height: number;
  createdAt: number;
}

export type TombKey = `entry:${string}` | `thought:${string}` | `photo:${string}`;

/** Метка удаления: нужна, чтобы удалённое не «воскресло» с другого устройства. */
export interface Tombstone {
  key: TombKey;
  at: number;
}
