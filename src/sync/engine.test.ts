import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fromBase64, fromUtf8 } from '../core/bytes';
import { importMaster, makeKeyFile, newKeyId, newMasterKey, unseal } from '../core/crypto';
import { bucketPath, decodeBucket, photoPath } from '../core/sync';
import { openDiary, type DiaryDB } from '../db/db';
import { addPhoto, finish, getPhoto, listEntries, moveToTrash, removeForever, saveEntry } from '../db/repo';
import { getLastSyncAt, getRemoteState, readSyncSnapshot } from '../db/sync';
import { KeyMismatch, runSync, type Vault } from './engine';
import { createFakeGitHub, type FakeGitHub } from './fakeGitHub';
import { GitHubError, repoClient, type RepoClient } from './github';

const CFG = { token: 'tok', owner: 'kisr', repo: 'kisrs-diary-data', branch: 'main' };
const FAST = 1000;

let gh: FakeGitHub;
let client: RepoClient;
let A: DiaryDB;
let B: DiaryDB;
let master: Uint8Array<ArrayBuffer>;
let keyFile: string;
let n = 0;

const vault = async (file = keyFile): Promise<Vault> => ({ key: await importMaster(master), keyFile: file });
const sync = async (db: DiaryDB, v?: Vault, opts = {}) => runSync(client, db, v ?? (await vault()), opts);

async function write(db: DiaryDB, id: string, text: string, at: number, photoIds: string[] = []) {
  await saveEntry(db, id, { text, photoIds }, at);
  await finish(db, 'entries', id, at, at);
}

const jpeg = (seed: number) => new Blob([new Uint8Array([0xff, 0xd8, seed, seed + 1, 0xff, 0xd9])], { type: 'image/jpeg' });
const bytesOf = async (b: Blob) => Array.from(new Uint8Array(await b.arrayBuffer()));

beforeEach(async () => {
  gh = createFakeGitHub();
  client = repoClient(CFG, gh.fetch);
  A = await openDiary(`A-${n}`);
  B = await openDiary(`B-${n++}`);
  master = newMasterKey();
  keyFile = await makeKeyFile(master, newKeyId(), 'пароль дневника', 1, FAST);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('runSync', () => {
  it('первая синхронизация: README, key.json, записи, фото — и ничего в открытом виде', async () => {
    const p = await addPhoto(A, { blob: jpeg(1), width: 4, height: 3 }, 5);
    await write(A, 'a', 'Сегодня было тихо и хорошо.', 10, [p.id]);
    await write(A, 'b', 'Вторая запись.', 20);
    await saveEntry(A, 'draft', { text: 'недописанное' }, 30);

    const r = await sync(A);
    const files = gh.files();
    const paths = Object.keys(files).sort();
    expect(paths).toContain('README.md');
    expect(paths).toContain('key.json');
    expect(paths).toContain(photoPath(p.id));
    expect(paths).toContain(bucketPath('entry', 'a'));
    expect(r).toMatchObject({ added: 0, removed: 0, photos: 0 });
    expect(r.pushed).toBe(paths.length - 1);
    expect(await getLastSyncAt(A)).not.toBeNull();

    const all = Object.values(files).join('\n');
    for (const secret of ['Сегодня', 'тихо', 'Вторая', 'недописанное', 'пароль']) expect(all).not.toContain(secret);
    // внутри — именно записи, и открываются они только главным ключом
    const box = fromBase64(files[bucketPath('entry', 'a')]!);
    const items = decodeBucket('entry', await unseal(await importMaster(master), box, bucketPath('entry', 'a')))!;
    expect(items.map((e) => e.id)).toContain('a');
    expect(items.map((e) => e.id)).not.toContain('draft');
  });

  it('второе устройство получает записи и фото', async () => {
    const p = await addPhoto(A, { blob: jpeg(7), width: 4, height: 3 }, 5);
    await write(A, 'a', 'с фото', 10, [p.id]);
    await write(A, 'b', 'без фото', 20);
    await sync(A);

    const r = await sync(B);
    expect(r).toMatchObject({ added: 2, updated: 0, removed: 0, pushed: 0, photos: 1 });
    expect((await listEntries(B)).map((e) => [e.id, e.text])).toEqual([['a', 'с фото'], ['b', 'без фото']]);
    const got = await getPhoto(B, p.id);
    expect(got).toMatchObject({ id: p.id, width: 4, height: 3, createdAt: 5 });
    expect(await bytesOf(got!.blob)).toEqual(await bytesOf(jpeg(7)));
    expect(got!.blob.type).toBe('image/jpeg');
  });

  it('повторные проходы без правок ничего не отправляют и не скачивают', async () => {
    await write(A, 'a', 'раз', 10);
    await sync(A);
    await sync(B);
    const commits = gh.commits();
    const before = gh.requests().length;
    expect(await sync(A)).toMatchObject({ pushed: 0, added: 0, updated: 0 });
    expect(await sync(B)).toMatchObject({ pushed: 0, added: 0, updated: 0 });
    expect(gh.commits()).toBe(commits);
    // голова не менялась — только по запросу головы на устройство
    expect(gh.requests().length - before).toBe(2);
  });

  it('правка на одном устройстве доезжает до другого; черновики остаются дома', async () => {
    await write(A, 'a', 'первая версия', 10);
    await sync(A);
    await sync(B);
    await saveEntry(B, 'a', { text: 'исправил на телефоне' }, 50);
    await saveEntry(B, 'd', { text: 'пишу…' }, 60);
    expect(await sync(B)).toMatchObject({ pushed: 1 });
    expect(await sync(A)).toMatchObject({ updated: 1 });
    const [a] = await listEntries(A);
    expect(a).toMatchObject({ text: 'исправил на телефоне', editedAt: 50 });
    expect((await readSyncSnapshot(A)).entries.map((e) => e.id)).toEqual(['a']);
  });

  it('корзина синхронизируется, удаление навсегда убирает запись и фото везде', async () => {
    const p = await addPhoto(A, { blob: jpeg(3), width: 1, height: 1 }, 5);
    await write(A, 'a', 'с фото', 10, [p.id]);
    await write(A, 'b', 'останется', 11);
    await sync(A);
    await sync(B);

    await moveToTrash(A, 'entries', 'a', 100);
    await sync(A);
    await sync(B);
    expect((await listEntries(B)).map((e) => e.id)).toEqual(['b']);
    expect((await readSyncSnapshot(B)).entries.find((e) => e.id === 'a')?.deletedAt).toBe(100);

    await removeForever(B, 'entries', 'a', 200);
    await sync(B);
    expect(gh.files()[photoPath(p.id)]).toBeUndefined();
    const r = await sync(A);
    expect(r.removed).toBe(1);
    const s = await readSyncSnapshot(A);
    expect(s.entries.map((e) => e.id)).toEqual(['b']);
    expect(s.photoIds).toEqual([]);
    expect(s.deleted).toMatchObject({ 'entry:a': 200, [`photo:${p.id}`]: 200 });
  });

  it('если другое устройство успело раньше — проход начинается заново, ничего не теряется', async () => {
    await write(A, 'a', 'от A', 10);
    await sync(A);
    await sync(B);
    await write(A, 'a2', 'ещё от A', 20);
    await write(B, 'b', 'от B', 30);
    // A отправляет между чтением головы и коммитом B
    const real = client.commit.bind(client);
    let once = true;
    const racing: RepoClient = {
      ...client,
      async commit(base, changes, message) {
        if (once) {
          once = false;
          await sync(A);
        }
        return real(base, changes, message);
      },
    };
    await runSync(racing, B, await vault());
    await sync(A);
    for (const db of [A, B]) expect((await listEntries(db)).map((e) => e.id).sort()).toEqual(['a', 'a2', 'b']);
  });

  it('в репозитории другой главный ключ — KeyMismatch, ничего не отправлено', async () => {
    await write(A, 'a', 'тайна', 10);
    await sync(A);
    const otherMaster = newMasterKey();
    const other: Vault = { key: await importMaster(otherMaster), keyFile: await makeKeyFile(otherMaster, newKeyId(), 'другой', 1, FAST) };
    await write(B, 'b', 'не должна уехать', 20);
    const commits = gh.commits();
    await expect(runSync(client, B, other)).rejects.toBeInstanceOf(KeyMismatch);
    expect(gh.commits()).toBe(commits);
    expect(await listEntries(B)).toHaveLength(1);
  });

  it('пароль сменили на A — B берёт новый key.json себе и не спорит', async () => {
    await write(A, 'a', 'x', 10);
    await sync(A);
    await sync(B);
    const newer = await makeKeyFile(master, JSON.parse(keyFile).keyId, 'новый пароль', 99, FAST);
    await sync(A, await vault(newer));
    expect(gh.files()['key.json']).toBe(newer);
    const vb = await vault();
    const commits = gh.commits();
    await runSync(client, B, vb);
    expect(vb.keyFile).toBe(newer);
    expect(gh.commits()).toBe(commits);
  });

  it('испорченный файл пропускается, остальное доезжает', async () => {
    await write(A, 'a', 'целая', 10);
    await sync(A);
    await gh.advance(bucketPath('thought', 'zzz'), 'это не шифр');
    const r = await sync(B);
    expect(r.added).toBe(1);
    expect(console.warn).toHaveBeenCalled();
  });

  it('много фото — несколько коммитов, каждый запоминается', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await addPhoto(A, { blob: jpeg(i), width: 1, height: 1 }, i)).id);
    await write(A, 'a', 'альбом', 10, ids);
    const commits = gh.commits();
    await sync(A, undefined, { photoBatchChars: 100 });
    expect(gh.commits() - commits).toBeGreaterThanOrEqual(5);
    for (const id of ids) expect((await getRemoteState(A)).files[photoPath(id)]).toBeDefined();
  });

  it('ошибки GitHub пробрасываются как есть', async () => {
    gh.failNext(401);
    await expect(sync(A)).rejects.toBeInstanceOf(GitHubError);
    expect(fromUtf8(new Uint8Array())).toBe('');
  });
});
