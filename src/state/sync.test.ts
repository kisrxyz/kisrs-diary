import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeKeyFile, newKeyId, newMasterKey } from '../core/crypto';
import { notifyLocalChange } from '../db/changes';
import { openDiary, type DiaryDB } from '../db/db';
import { finish, listEntries, saveEntry } from '../db/repo';
import { getSyncConfig, getSyncKey, setSyncConfig } from '../db/sync';
import { createFakeGitHub, type FakeGitHub } from '../sync/fakeGitHub';
import {
  DATA_DELAY_MS, RETRY_MS, __resetSyncForTests, __setFetchForTests, __setKdfIterationsForTests, __whenSyncIdleForTests, changePassword,
  checkRepo, connectSync, disconnectSync, initSync, parseRepoInput, requestSync, syncNow, syncStatus, syncView, type RepoCheck,
} from './sync';
import { toast } from './toast';

let gh: FakeGitHub;
let db: DiaryDB;
let n = 0;
const PASSWORD = 'вишнёвый сад';

/** Сколько проходов было: каждый начинается с чтения головы ветки. */
const passes = () => gh.requests().filter((r) => r.method === 'GET' && r.path.endsWith('/git/ref/heads/main')).length;

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await __whenSyncIdleForTests();
}

function fakeEnv() {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const win = new EventTarget();
  return { doc, win };
}

async function write(d: DiaryDB, id: string, text: string, at: number) {
  await saveEntry(d, id, { text }, at);
  await finish(d, 'entries', id, at, at);
}

/** Подключить устройство целиком: проверка репозитория и пароль. */
async function connect(d: DiaryDB, password = PASSWORD, onIncoming?: () => void) {
  await initSync(d, { ...fakeEnv(), onIncoming });
  const check = await checkRepo('right', '');
  if (!check.ok) throw new Error(check.message);
  return connectSync(check, password);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  __resetSyncForTests();
  __setKdfIterationsForTests(1000);
  gh = createFakeGitHub({ token: 'right' });
  __setFetchForTests(gh.fetch);
  db = await openDiary(`state-sync-${n++}`);
  toast.value = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  await __whenSyncIdleForTests();
  __resetSyncForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('parseRepoInput', () => {
  it('название, владелец/название, ссылка; пусто — kisrs-diary-data', () => {
    expect(parseRepoInput('kisrs-diary-data', 'kisr')).toEqual({ owner: 'kisr', repo: 'kisrs-diary-data' });
    expect(parseRepoInput('  ', 'kisr')).toEqual({ owner: 'kisr', repo: 'kisrs-diary-data' });
    expect(parseRepoInput('other/notes', 'kisr')).toEqual({ owner: 'other', repo: 'notes' });
    expect(parseRepoInput('https://github.com/kisr/kisrs-diary-data.git/', 'x')).toEqual({ owner: 'kisr', repo: 'kisrs-diary-data' });
    expect(parseRepoInput('не репозиторий', 'kisr')).toBeNull();
    expect(parseRepoInput('a/b/c', 'kisr')).toBeNull();
  });
});

describe('подключение', () => {
  it('неверный ключ доступа, открытый репозиторий, нет репозитория — понятный отказ', async () => {
    await initSync(db, fakeEnv());
    expect(await checkRepo('wrong', '')).toEqual({ ok: false, message: expect.stringContaining('Ключ доступа не подходит') });
    const hidden = (await checkRepo('right', 'no-such-repo')) as Extract<RepoCheck, { ok: false }>;
    expect(hidden.ok).toBe(false);
    // Ключ настоящий, но репозиторий ему не виден: так бывает, если в ключе не выбран репозиторий
    expect(hidden.message).toContain('Ключ работает, но не видит kisr/no-such-repo');
    expect(hidden.message).toContain('«Only select repositories» → no-such-repo');
    expect(hidden.message).toContain('Contents');
    expect(await checkRepo('', '')).toEqual({ ok: false, message: 'Вставь ключ доступа' });
    gh = createFakeGitHub({ token: 'right', private: false });
    __setFetchForTests(gh.fetch);
    expect(await checkRepo('right', '')).toEqual({ ok: false, message: expect.stringContaining('открытый') });
    expect(gh.files()).toEqual({});
  });

  it('первое устройство: пустой репозиторий — придумать пароль; короткий не годится', async () => {
    await initSync(db, fakeEnv());
    const check = (await checkRepo(' right ', '')) as Extract<RepoCheck, { ok: true }>;
    expect(check).toMatchObject({ ok: true, fullName: 'kisr/kisrs-diary-data', hasKey: false });
    expect(await connectSync(check, 'коротко')).toEqual({ ok: false, message: expect.stringContaining('8') });
    expect(await getSyncConfig(db)).toBeNull();
  });

  it('первое устройство: настройка и ключ сохранены, записи ушли зашифрованными', async () => {
    await write(db, 'a', 'Первая запись дневника', 1000);
    const r = await connect(db);
    expect(r.ok).toBe(true);
    expect(await getSyncConfig(db)).toEqual({ token: 'right', owner: 'kisr', repo: 'kisrs-diary-data', branch: 'main' });
    expect((await getSyncKey(db))?.file).toBe(gh.files()['key.json']);
    expect(Object.values(gh.files()).join()).not.toContain('Первая');
    expect(syncView.value).toMatchObject({ phase: 'idle', repo: 'kisr/kisrs-diary-data', error: null });
    expect(syncView.value.lastSyncAt).not.toBeNull();
  });

  it('второе устройство: нужен тот же пароль; с ним записи приезжают и лента перечитывается', async () => {
    await write(db, 'a', 'с Mac', 1000);
    await connect(db);
    __resetSyncForTests();

    const phone = await openDiary(`state-sync-${n++}`);
    const onIncoming = vi.fn();
    await initSync(phone, { ...fakeEnv(), onIncoming });
    const check = (await checkRepo('right', 'kisrs-diary-data')) as Extract<RepoCheck, { ok: true }>;
    expect(check.hasKey).toBe(true);
    expect(await connectSync(check, 'не тот')).toEqual({ ok: false, message: expect.stringContaining('Пароль не подходит') });
    expect(await getSyncConfig(phone)).toBeNull();
    expect((await connectSync(check, PASSWORD)).ok).toBe(true);
    expect((await listEntries(phone)).map((e) => e.text)).toEqual(['с Mac']);
    expect(onIncoming).toHaveBeenCalled();
  });

  it('смена пароля: новый key.json в репозитории, второе устройство открывается новым паролем', async () => {
    await connect(db);
    expect(await changePassword('коротко')).toEqual({ ok: false, message: expect.stringContaining('8') });
    expect(await changePassword('новый длинный пароль')).toEqual({ ok: true });
    await advance(0);
    __resetSyncForTests();
    const other = await openDiary(`state-sync-${n++}`);
    await initSync(other, fakeEnv());
    const check = (await checkRepo('right', '')) as Extract<RepoCheck, { ok: true }>;
    expect((await connectSync(check, PASSWORD)).ok).toBe(false);
    expect((await connectSync(check, 'новый длинный пароль')).ok).toBe(true);
  });
});

describe('расписание', () => {
  beforeEach(async () => {
    await connect(db);
  });

  it('правка — проход через 3 с', async () => {
    const before = passes();
    notifyLocalChange();
    await advance(DATA_DELAY_MS - 1);
    expect(passes()).toBe(before);
    await advance(1);
    expect(passes()).toBe(before + 1);
  });

  it('запрос во время прохода — ещё один проход после него', async () => {
    const before = passes();
    const first = syncNow();
    requestSync();
    await first;
    await advance(0);
    expect(passes()).toBe(before + 2);
  });

  it('нет сети — фаза offline и повтор через минуту', async () => {
    let offline = true;
    __setFetchForTests(((...a: Parameters<typeof fetch>) => (offline ? Promise.reject(new TypeError('Failed to fetch')) : gh.fetch(...a))) as typeof fetch);
    await syncNow();
    expect(syncView.value.phase).toBe('offline');
    offline = false;
    const before = passes();
    await advance(RETRY_MS[0]);
    expect(passes()).toBe(before + 1);
    expect(syncView.value.phase).toBe('idle');
  });

  it('ключ доступа протух — ошибка, один тост, без повторов', async () => {
    gh.failNext(401);
    await syncNow();
    expect(syncView.value).toMatchObject({ phase: 'error', needsToken: true, error: expect.stringContaining('Ключ доступа не подходит') });
    expect(toast.value?.text).toContain('Синхронизация остановилась');
    const before = passes();
    notifyLocalChange();
    await advance(30 * 60_000);
    expect(passes()).toBe(before);
  });

  it('в репозитории другой ключ шифрования — остановка, нужно подключиться заново', async () => {
    const m = newMasterKey();
    await gh.advance('key.json', await makeKeyFile(m, newKeyId(), 'чужой', 99, 1000));
    await syncNow();
    expect(syncView.value).toMatchObject({ phase: 'error', needsReconnect: true });
  });

  it('отключение: фаза off, правки больше не синхронизируются, записи на месте', async () => {
    await write(db, 'a', 'остаётся', 5);
    await disconnectSync();
    expect(syncView.value.phase).toBe('off');
    expect(await getSyncConfig(db)).toBeNull();
    expect(await getSyncKey(db)).toBeNull();
    expect(await listEntries(db)).toHaveLength(1);
    const before = gh.requests().length;
    notifyLocalChange();
    await advance(60_000);
    expect(gh.requests().length).toBe(before);
  });
});

describe('initSync', () => {
  it('при запуске — проход; уход из приложения отправляет отложенное сразу; возврат и сеть — проход', async () => {
    await connect(db);
    __resetSyncForTests();
    const { doc, win } = fakeEnv();
    await initSync(db, { doc, win });
    await advance(0);
    const start = passes();
    expect(syncView.value.phase).toBe('idle');

    notifyLocalChange();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await advance(0);
    expect(passes()).toBe(start + 1);

    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    await advance(0);
    expect(passes()).toBe(start + 2);

    win.dispatchEvent(new Event('online'));
    await advance(0);
    expect(passes()).toBe(start + 3);
  });

  it('выключена — ничего не делает', async () => {
    await initSync(db, fakeEnv());
    await advance(0);
    expect(syncView.value.phase).toBe('off');
    expect(gh.requests()).toEqual([]);
  });

  it('настройка есть, а ключа шифрования нет — просит подключиться заново', async () => {
    await setSyncConfig(db, { token: 'right', owner: 'kisr', repo: 'kisrs-diary-data', branch: 'main' });
    await initSync(db, fakeEnv());
    await advance(0);
    expect(syncView.value).toMatchObject({ phase: 'error', needsReconnect: true });
  });
});

describe('строка состояния', () => {
  const at = new Date(2026, 11, 8, 14, 5).getTime();
  const base = { repo: 'kisr/kisrs-diary-data', error: null, needsToken: false, needsReconnect: false };
  it('по-человечески', () => {
    expect(syncStatus({ ...base, phase: 'idle', lastSyncAt: at }, at + 60_000)).toBe('Синхронизировано сегодня в 14:05');
    expect(syncStatus({ ...base, phase: 'idle', lastSyncAt: at }, at + 24 * 3600_000)).toBe('Синхронизировано вчера в 14:05');
    expect(syncStatus({ ...base, phase: 'idle', lastSyncAt: at }, at + 5 * 24 * 3600_000)).toBe('Синхронизировано 8 декабря в 14:05');
    expect(syncStatus({ ...base, phase: 'syncing', lastSyncAt: at }, at)).toBe('Синхронизирую…');
    expect(syncStatus({ ...base, phase: 'offline', lastSyncAt: at }, at)).toBe('Нет сети — продолжу, когда появится');
    expect(syncStatus({ ...base, phase: 'error', lastSyncAt: at, error: 'Беда' }, at)).toBe('Беда');
  });
});
