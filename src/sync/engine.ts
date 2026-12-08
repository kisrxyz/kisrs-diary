// Один проход синхронизации (spec §10; движок перенесён из Kisr Library):
// забрать изменившиеся файлы и расшифровать → слить с базой одной транзакцией → зашифровать и отправить своё
// (записи, метки и ключ — одним коммитом, фото — порциями) → докачать фото с других устройств.
// Если кто-то успел закоммитить раньше — проход начинается заново (до 3 раз).

import { fromBase64, toBase64 } from '../core/bytes';
import { unseal, seal } from '../core/crypto';
import {
  DELETED_PATH, KEY_PATH, bucketPath, decodeBucket, decodeDeleted, decodePhoto, deletedHashOf, encodeBucket, encodeDeleted, encodePhoto,
  gitBlobSha, parsePath, photoPath, pickKeyFile, planPush, stampPath, tombKey, type Incoming, type RemoteState,
} from '../core/sync';
import type { DiaryDB } from '../db/db';
import { getPhoto } from '../db/repo';
import { applyIncoming, getRemoteState, readSyncSnapshot, savePhotoFromSync, setLastSyncAt, setRemoteState } from '../db/sync';
import { GitHubError, type RepoClient } from './github';

/** Чем шифровать: главный ключ и текст key.json, который должен лежать в репозитории. */
export interface Vault {
  key: CryptoKey;
  keyFile: string;
}

/** В репозитории другой главный ключ: его создали заново с другим паролем. Дальше без человека нельзя. */
export class KeyMismatch extends Error {
  constructor() {
    super('В репозитории другой ключ шифрования');
    this.name = 'KeyMismatch';
  }
}

export interface SyncResult {
  /** Записи и мысли с других устройств: новые, обновлённые, удалённые здесь. */
  added: number;
  updated: number;
  removed: number;
  /** Сколько файлов отправлено. */
  pushed: number;
  /** Сколько фото скачано. */
  photos: number;
}

export interface SyncOptions {
  now?: () => number;
  /** Сколько символов фото класть в один коммит: большой альбом уходит частями, каждая запоминается. */
  photoBatchChars?: number;
}

const ATTEMPTS = 3;
const PARALLEL_DOWNLOADS = 6;
const PARALLEL_PHOTOS = 3;
const PHOTO_BATCH_CHARS = 4_000_000;
const COMMIT_MESSAGE = 'Kisr’s Diary: синхронизация';
export const README = `# Kisr’s Diary — данные

Здесь приложение Kisr’s Diary хранит копию дневника, чтобы он был одинаковым на iPhone и Mac.

- Записи, мысли, фото и метки удаления зашифрованы паролем дневника. Без пароля их не открыть.
- В key.json лежит ключ шифрования, тоже закрытый паролем.
- Всё равно не делай этот репозиторий открытым.
- Файлы правит само приложение. Руками их лучше не трогать.
`;

/** `fn` для каждого элемента, не больше `limit` одновременно; порядок результатов — как у входа. */
async function mapLimit<T, R>(list: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
}

const copy = (r: RemoteState): RemoteState => ({ ...r, files: { ...r.files }, stamps: { ...r.stamps } });

async function open(v: Vault, text: string, path: string): Promise<Uint8Array | null> {
  try {
    return await unseal(v.key, fromBase64(text), path);
  } catch {
    return null;
  }
}

async function close(v: Vault, plain: Uint8Array<ArrayBuffer>, path: string): Promise<string> {
  return toBase64(await seal(v.key, plain, path));
}

const skip = (path: string) => console.warn('Синхронизация: пропускаю файл, который не открылся', path);

/** Забрать изменившееся: новое знание о репозитории и входящее. Если голова та же, ничего не скачивается. */
async function pull(client: RepoClient, v: Vault, remote: RemoteState, head: string) {
  const next = copy(remote);
  const incoming: Incoming = { entries: [], thoughts: [] };
  let keyFile: string | undefined;
  if (head === remote.head && remote.tree) return { next, incoming, keyFile };

  const { tree, files } = await client.getTree(head);
  for (const path of Object.keys(next.files)) if (!(path in files)) delete next.files[path];
  for (const key of Object.keys(next.stamps)) if (!((stampPath(key) ?? '') in files)) delete next.stamps[key];
  if (!(DELETED_PATH in files)) next.deletedHash = null;

  // Сначала ключ: если он чужой, ничего не трогаем
  const keySha = files[KEY_PATH];
  if (keySha && keySha !== next.files[KEY_PATH]) {
    const text = await client.getBlob(keySha);
    const verdict = pickKeyFile(v.keyFile, text);
    if (verdict === 'mismatch') throw new KeyMismatch();
    if (verdict === 'theirs') v.keyFile = keyFile = text;
    next.files[KEY_PATH] = keySha;
  }

  const changed = Object.entries(files).filter(([path, sha]) => path !== KEY_PATH && next.files[path] !== sha);
  const wanted = changed.filter(([path]) => path === DELETED_PATH || (parsePath(path) && parsePath(path)!.kind !== 'photo'));
  const texts = await mapLimit(wanted, PARALLEL_DOWNLOADS, ([, sha]) => client.getBlob(sha));
  // Фото тут не качаем: они большие и не меняются — докачиваются в конце прохода
  for (const [path, sha] of changed) next.files[path] = sha;

  for (let i = 0; i < wanted.length; i++) {
    const path = wanted[i]![0];
    const plain = await open(v, texts[i]!, path);
    if (path === DELETED_PATH) {
      const d = plain && decodeDeleted(plain);
      if (!d) skip(path);
      else {
        incoming.deleted = d;
        next.deletedHash = await deletedHashOf(d);
      }
      continue;
    }
    const kind = parsePath(path)!.kind as 'entry' | 'thought';
    const items = plain && decodeBucket(kind, plain);
    if (!items) {
      skip(path);
      continue;
    }
    for (const key of Object.keys(next.stamps)) if (stampPath(key) === path) delete next.stamps[key];
    for (const item of items) {
      if (bucketPath(kind, item.id) !== path) continue;
      (kind === 'entry' ? incoming.entries : incoming.thoughts).push(item as never);
      next.stamps[tombKey(kind, item.id)] = item.updatedAt;
    }
  }
  next.head = head;
  next.tree = tree;
  return { next, incoming, keyFile };
}

interface Change {
  path: string;
  content: string | null;
  /** Для файла группы — что в нём теперь лежит. */
  stamps?: Record<string, number>;
  deletedHash?: string;
}

async function pass(client: RepoClient, db: DiaryDB, v: Vault, opts: Required<SyncOptions>): Promise<SyncResult> {
  const remote = await getRemoteState(db);
  const head = (await client.getHead()) ?? (await client.initRepo(README));
  const { next, incoming, keyFile } = await pull(client, v, remote, head);
  const plan = await applyIncoming(db, incoming, next, keyFile);

  const local = await readSyncSnapshot(db);
  const deletedHash = await deletedHashOf(local.deleted);
  const out = planPush(local, next, deletedHash, await gitBlobSha(v.keyFile));

  let state = next;
  let pushed = 0;
  const commit = async (changes: Change[]) => {
    if (!changes.length) return;
    const done = await client.commit({ head: state.head!, tree: state.tree! }, changes.map(({ path, content }) => ({ path, content })), COMMIT_MESSAGE);
    const after = copy(state);
    after.head = done.head;
    after.tree = done.tree;
    for (const c of changes) {
      if (c.content === null) delete after.files[c.path];
      else after.files[c.path] = await gitBlobSha(c.content);
      if (c.stamps) {
        for (const key of Object.keys(after.stamps)) if (stampPath(key) === c.path) delete after.stamps[key];
        Object.assign(after.stamps, c.stamps);
      }
      if (c.deletedHash) after.deletedHash = c.deletedHash;
    }
    state = after;
    pushed += changes.length;
    // Запоминаем после каждого коммита: если дальше что-то сорвётся, отправленное не уйдёт второй раз
    await setRemoteState(db, state);
  };

  // 1. Записи, мысли, удалённое, метки и ключ — одним коммитом
  const byId = { entry: new Map(local.entries.map((x) => [x.id, x])), thought: new Map(local.thoughts.map((x) => [x.id, x])) };
  const changes: Change[] = [];
  for (const b of out.buckets) {
    const items = b.items.map((id) => byId[b.kind].get(id)!);
    const stamps = Object.fromEntries(items.map((x) => [tombKey(b.kind, x.id), x.updatedAt]));
    if (items.length) changes.push({ path: b.path, content: await close(v, encodeBucket(b.kind, items as never[]), b.path), stamps });
    else if (b.path in state.files) changes.push({ path: b.path, content: null, stamps });
  }
  for (const path of out.remove) changes.push({ path, content: null });
  if (out.deleted) changes.push({ path: DELETED_PATH, content: await close(v, encodeDeleted(local.deleted), DELETED_PATH), deletedHash });
  if (out.key) changes.push({ path: KEY_PATH, content: v.keyFile });
  await commit(changes);

  // 2. Фото — порциями
  let part: Change[] = [];
  let size = 0;
  for (const id of out.photos) {
    const p = await getPhoto(db, id);
    if (!p) continue;
    const data = new Uint8Array(await p.blob.arrayBuffer());
    const meta = { id, width: p.width, height: p.height, createdAt: p.createdAt, type: p.blob.type || 'image/jpeg' };
    const content = await close(v, encodePhoto(meta, data), photoPath(id));
    if (part.length && size + content.length > opts.photoBatchChars) {
      await commit(part);
      part = [];
      size = 0;
    }
    part.push({ path: photoPath(id), content });
    size += content.length;
  }
  await commit(part);

  // 3. Фото с других устройств — каждое сохраняется, как только приехало
  const photos = await fetchPhotos(client, db, v, state);
  await setLastSyncAt(db, opts.now());
  return { ...plan.report, pushed, photos };
}

async function fetchPhotos(client: RepoClient, db: DiaryDB, v: Vault, state: RemoteState): Promise<number> {
  const local = await readSyncSnapshot(db);
  const have = new Set(local.photoIds);
  const want = [...new Set(local.entries.filter((e) => !e.draft).flatMap((e) => e.photoIds))].filter(
    (id) => !have.has(id) && photoPath(id) in state.files && local.deleted[tombKey('photo', id)] === undefined,
  );
  const got = await mapLimit(want, PARALLEL_PHOTOS, async (id) => {
    const path = photoPath(id);
    const plain = await open(v, await client.getBlob(state.files[path]!), path);
    const photo = plain && decodePhoto(plain);
    if (!photo || photo.meta.id !== id) {
      skip(path);
      return 0;
    }
    const { width, height, createdAt, type } = photo.meta;
    const blob = new Blob([photo.data as Uint8Array<ArrayBuffer>], { type });
    return (await savePhotoFromSync(db, { id, blob, width, height, createdAt })) ? 1 : 0;
  });
  return got.reduce((a: number, b) => a + b, 0);
}

/** Один проход синхронизации. Бросает GitHubError, KeyMismatch или ошибку базы. */
export async function runSync(client: RepoClient, db: DiaryDB, vault: Vault, options: SyncOptions = {}): Promise<SyncResult> {
  const opts: Required<SyncOptions> = { now: options.now ?? Date.now, photoBatchChars: options.photoBatchChars ?? PHOTO_BATCH_CHARS };
  for (let attempt = 1; ; attempt++) {
    try {
      return await pass(client, db, vault, opts);
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'conflict' && attempt < ATTEMPTS) continue;
      throw e;
    }
  }
}
