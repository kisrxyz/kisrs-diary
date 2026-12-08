import { describe, expect, it } from 'vitest';
import { EMPTY_REMOTE } from '../core/sync';
import type { Entry } from '../core/types';
import { openDiary } from './db';
import { addPhoto, finish, getPhoto, saveEntry } from './repo';
import {
  applyIncoming, clearSync, getLastSyncAt, getRemoteState, getSyncConfig, getSyncKey, readSyncSnapshot, savePhotoFromSync, setLastSyncAt,
  setRemoteState, setSyncConfig, setSyncKey,
} from './sync';

let n = 0;
const fresh = () => openDiary(`sync-${Date.now()}-${n++}`);
const entry = (id: string, updatedAt: number, more: Partial<Entry> = {}): Entry => ({ id, text: `запись ${id}`, photoIds: [], createdAt: 1, updatedAt, ...more });
const blob = () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });

describe('настройка синхронизации на устройстве', () => {
  it('ключ доступа, главный ключ, знание о репозитории и время — и всё это забывается при отключении', async () => {
    const db = await fresh();
    expect(await getSyncConfig(db)).toBeNull();
    expect(await getSyncKey(db)).toBeNull();
    expect(await getRemoteState(db)).toEqual(EMPTY_REMOTE);

    await setSyncConfig(db, { token: 't', owner: 'o', repo: 'r', branch: 'main' });
    await setSyncKey(db, { keyId: 'k', master: 'AAAA', file: '{}' });
    await setRemoteState(db, { head: 'h', tree: 't', files: { a: 'b' }, stamps: { a: 1 }, deletedHash: 'x' });
    await setLastSyncAt(db, 42);
    expect(await getSyncConfig(db)).toEqual({ token: 't', owner: 'o', repo: 'r', branch: 'main' });
    expect(await getSyncKey(db)).toEqual({ keyId: 'k', master: 'AAAA', file: '{}' });
    expect((await getRemoteState(db)).head).toBe('h');
    expect(await getLastSyncAt(db)).toBe(42);

    await clearSync(db);
    expect(await getSyncConfig(db)).toBeNull();
    expect(await getSyncKey(db)).toBeNull();
    expect(await getRemoteState(db)).toEqual(EMPTY_REMOTE);
    expect(await getLastSyncAt(db)).toBeNull();
  });
});

describe('снимок для отправки', () => {
  it('записи вместе с черновиками, метки и какие фото есть', async () => {
    const db = await fresh();
    const p = await addPhoto(db, { blob: blob(), width: 2, height: 1 }, 1);
    await saveEntry(db, 'a', { text: 'готовая', photoIds: [p.id] }, 1);
    await finish(db, 'entries', 'a', 2);
    await saveEntry(db, 'b', { text: 'черновик' }, 3);
    await saveEntry(db, 'c', { text: 'на выброс' }, 3);
    await saveEntry(db, 'c', { text: '' }, 4);
    await finish(db, 'entries', 'c', 5);
    const s = await readSyncSnapshot(db);
    expect(s.entries.map((e) => [e.id, !!e.draft])).toEqual([['a', false], ['b', true]]);
    expect(s.photoIds).toEqual([p.id]);
    expect(s.deleted).toEqual({ 'entry:c': 5 });
  });
});

describe('входящее — одной транзакцией', () => {
  it('пишет записи, удаляет убитое вместе с фото, кладёт метки и новое знание о репозитории', async () => {
    const db = await fresh();
    const p = await addPhoto(db, { blob: blob(), width: 2, height: 1 }, 1);
    await saveEntry(db, 'old', { text: 'будет удалена', photoIds: [p.id] }, 10);
    await finish(db, 'entries', 'old', 10);
    const remote = { ...EMPTY_REMOTE, head: 'h2', tree: 't2', files: { 'entries/new.enc': 's' }, stamps: { 'entries/new.enc': 7 } };

    const plan = await applyIncoming(db, { entries: [entry('new', 7)], thoughts: [], deleted: { 'entry:old': 10 } }, remote);
    expect(plan.report).toEqual({ added: 1, updated: 0, removed: 1 });
    const s = await readSyncSnapshot(db);
    expect(s.entries.map((e) => e.id)).toEqual(['new']);
    expect(s.photoIds).toEqual([]);
    expect(s.deleted).toEqual({ 'entry:old': 10, [`photo:${p.id}`]: 10 });
    expect(await getRemoteState(db)).toEqual(remote);
  });

  it('может заменить key.json на более новый (пароль сменили на другом устройстве)', async () => {
    const db = await fresh();
    await setSyncKey(db, { keyId: 'k', master: 'AAAA', file: 'old' });
    await applyIncoming(db, { entries: [], thoughts: [] }, EMPTY_REMOTE, 'new');
    expect(await getSyncKey(db)).toEqual({ keyId: 'k', master: 'AAAA', file: 'new' });
  });
});

describe('фото с другого устройства', () => {
  it('сохраняется, если его не удалили, пока оно ехало', async () => {
    const db = await fresh();
    const photo = { id: 'p', blob: blob(), width: 3, height: 4, createdAt: 5 };
    expect(await savePhotoFromSync(db, photo)).toBe(true);
    expect((await getPhoto(db, 'p'))?.width).toBe(3);

    const db2 = await fresh();
    await applyIncoming(db2, { entries: [], thoughts: [], deleted: { 'photo:p': 1 } }, EMPTY_REMOTE);
    expect(await savePhotoFromSync(db2, photo)).toBe(false);
    expect(await getPhoto(db2, 'p')).toBeUndefined();
  });
});
