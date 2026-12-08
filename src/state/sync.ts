// Синхронизация для экранов (spec §5, §10): состояние в сигналах, расписание проходов, подключение,
// смена пароля и отключение. Сам проход — sync/engine.ts, правила слияния — core/sync.ts.
//
// Расписание (как в Kisr Library, её spec §18.5): при запуске, при возврате в приложение, при появлении сети,
// через 3 с после правки и сразу при уходе из приложения, если что-то не отправлено. Один проход за раз.

import { signal } from '@preact/signals';
import { fromBase64, toBase64 } from '../core/bytes';
import { KDF_ITERATIONS, cryptoAvailable, importMaster, makeKeyFile, newKeyId, newMasterKey, parseKeyFile, unwrapMaster } from '../core/crypto';
import { dayMonthLabel, timeLabel } from '../core/dates';
import { KEY_PATH } from '../core/sync';
import { onLocalChange } from '../db/changes';
import type { DiaryDB } from '../db/db';
import { clearSync, getLastSyncAt, getSyncConfig, getSyncKey, setSyncConfig, setSyncKey, type SyncConfig } from '../db/sync';
import { KeyMismatch, runSync, type SyncResult, type Vault } from '../sync/engine';
import { GitHubError, getRepo, getUser, repoClient, type GitHubErrorKind } from '../sync/github';
import { showToast } from './toast';

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncView {
  phase: SyncPhase;
  /** `владелец/репозиторий`, если синхронизация включена. */
  repo: string | null;
  lastSyncAt: number | null;
  /** Текст ошибки для «Ещё»; у offline его нет. */
  error: string | null;
  /** Ключ доступа не подходит или без права записи: нужен новый. */
  needsToken: boolean;
  /** Ключа шифрования нет или в репозитории другой: отключить и подключить заново. */
  needsReconnect: boolean;
}

const OFF: SyncView = { phase: 'off', repo: null, lastSyncAt: null, error: null, needsToken: false, needsReconnect: false };

export const syncView = signal<SyncView>({ ...OFF });

export const DATA_DELAY_MS = 3000;
/** Повторы после временной ошибки: через минуту, потом каждые 5 минут. */
export const RETRY_MS = [60_000, 300_000] as const;
export const DEFAULT_REPO = 'kisrs-diary-data';
export const MIN_PASSWORD = 8;

const MESSAGES: Record<GitHubErrorKind | 'public' | 'key' | 'nokey', string> = {
  auth: 'Ключ доступа не подходит. Вставь новый',
  forbidden: 'У ключа доступа нет права записи. На GitHub открой ключ → «Edit» → Permissions → Contents: «Read and write»',
  notfound: 'Не вижу репозиторий. Проверь название и что ключ доступа к нему открыт',
  public: 'Репозиторий открытый. Записи в нём зашифрованы, но всё равно сделай его приватным',
  key: 'Пароль дневника в репозитории задали заново на другом устройстве. Отключи синхронизацию здесь и подключи снова с новым паролем',
  nokey: 'На этом устройстве нет ключа шифрования. Отключи синхронизацию и подключи снова',
  rate: 'GitHub просит подождать. Повторю позже',
  server: 'GitHub не отвечает. Повторю позже',
  conflict: 'Не получилось договориться с другим устройством. Повторю позже',
  bad: 'Не удалось синхронизировать. Повторю позже',
  offline: 'Нет сети — продолжу, когда появится',
};

/** Ошибки, после которых без человека никак: проходы останавливаются до правки в «Ещё». */
const STOPPING: GitHubErrorKind[] = ['auth', 'forbidden', 'notfound'];

type Deadline = 'data' | 'now' | 'retry';

let db: DiaryDB | null = null;
let onIncoming: (() => unknown) | undefined;
let config: SyncConfig | null = null;
let stopped = false;
let privacyChecked = false;
let retryStep = 0;
let deadlines: Partial<Record<Deadline, number>> = {};
let timer: ReturnType<typeof setTimeout> | undefined;
let active: Promise<SyncResult | null> | null = null;
let again = false;
let unsubscribe: (() => void)[] = [];
let fetchImpl: typeof fetch = (input, init) => fetch(input, init);
let iterations = KDF_ITERATIONS;

function setView(patch: Partial<SyncView>): void {
  syncView.value = { ...syncView.value, ...patch };
}

function arm(): void {
  clearTimeout(timer);
  timer = undefined;
  const due = Math.min(...Object.values(deadlines));
  if (!Number.isFinite(due)) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (active) again = true;
    else void syncNow();
  }, Math.max(0, due - Date.now()));
}

/** Запланировать проход. reset — отсчёт заново (тишина после последней правки), иначе — что раньше. */
function schedule(kind: Deadline, delayMs: number, reset: boolean): void {
  if (!config || stopped) return;
  const at = Date.now() + delayMs;
  const old = deadlines[kind];
  deadlines[kind] = reset || old === undefined ? at : Math.min(old, at);
  arm();
}

/** Пройти как можно скорее. Если синхронизация выключена или остановлена — ничего. */
export function requestSync(delayMs = 0): void {
  schedule('now', delayMs, false);
}

interface Env {
  doc?: EventTarget & { visibilityState: DocumentVisibilityState };
  win?: EventTarget;
  /** Что-то пришло с другого устройства: перечитать ленту. */
  onIncoming?: () => unknown;
}

function subscribe(env: Env): void {
  if (unsubscribe.length) return;
  unsubscribe.push(onLocalChange(() => schedule('data', DATA_DELAY_MS, true)));
  const doc = env.doc ?? (typeof document === 'undefined' ? undefined : document);
  const win = env.win ?? (typeof window === 'undefined' ? undefined : window);
  if (doc) {
    const onVisibility = () => {
      if (!config || stopped) return;
      if (doc.visibilityState === 'hidden') {
        // Уходим из приложения: отложенное отправляем сразу, пока страницу не заморозили
        if (deadlines.data !== undefined) void syncNow();
      } else requestSync();
    };
    doc.addEventListener('visibilitychange', onVisibility);
    unsubscribe.push(() => doc.removeEventListener('visibilitychange', onVisibility));
  }
  if (win) {
    const onOnline = () => requestSync();
    win.addEventListener('online', onOnline);
    unsubscribe.push(() => win.removeEventListener('online', onOnline));
  }
}

/** Запуск приложения (после открытия базы): настройка, подписки и первый проход. Не бросает. */
export async function initSync(database: DiaryDB, env: Env = {}): Promise<void> {
  db = database;
  onIncoming = env.onIncoming;
  subscribe(env);
  try {
    const [cfg, last] = await Promise.all([getSyncConfig(database), getLastSyncAt(database)]);
    config = cfg;
    syncView.value = cfg ? { ...OFF, phase: 'idle', repo: `${cfg.owner}/${cfg.repo}`, lastSyncAt: last } : { ...OFF };
    if (cfg) requestSync();
  } catch (error) {
    console.error('Не удалось прочитать настройку синхронизации', error);
  }
}

function stop(message: string, patch: Partial<SyncView> = {}): void {
  stopped = true;
  deadlines = {};
  arm();
  const repeated = syncView.value.phase === 'error' && syncView.value.error === message;
  setView({ phase: 'error', error: message, ...patch });
  if (!repeated) showToast(`Синхронизация остановилась: ${message.charAt(0).toLowerCase()}${message.slice(1)}`);
}

async function loadVault(d: DiaryDB): Promise<Vault | null> {
  const k = await getSyncKey(d);
  return k ? { key: await importMaster(fromBase64(k.master)), keyFile: k.file } : null;
}

async function doRun(d: DiaryDB, cfg: SyncConfig): Promise<SyncResult | null> {
  setView({ phase: 'syncing' });
  try {
    const vault = await loadVault(d);
    if (!vault) {
      stop(MESSAGES.nokey, { needsReconnect: true });
      return null;
    }
    if (!privacyChecked) {
      const info = await getRepo(cfg.token, cfg.owner, cfg.repo, fetchImpl);
      if (config !== cfg) return null;
      if (!info.private) {
        stop(MESSAGES.public);
        return null;
      }
      privacyChecked = true;
    }
    const before = (await getSyncKey(d))?.file;
    const result = await runSync(repoClient(cfg, fetchImpl), d, vault);
    if (config !== cfg) return result;
    // Пароль сменили на другом устройстве — запоминаем новый key.json (главный ключ тот же)
    if (vault.keyFile !== before) {
      const k = await getSyncKey(d);
      if (k && k.file !== vault.keyFile) await setSyncKey(d, { ...k, file: vault.keyFile });
    }
    retryStep = 0;
    setView({ phase: 'idle', lastSyncAt: Date.now(), error: null, needsToken: false, needsReconnect: false });
    if (result.added + result.updated + result.removed + result.photos > 0) await onIncoming?.();
    return result;
  } catch (error) {
    if (config !== cfg) return null;
    if (error instanceof KeyMismatch) {
      stop(MESSAGES.key, { needsReconnect: true });
      return null;
    }
    const kind: GitHubErrorKind = error instanceof GitHubError ? error.kind : 'bad';
    if (!(error instanceof GitHubError)) console.error('Синхронизация не удалась', error);
    if (STOPPING.includes(kind)) {
      stop(MESSAGES[kind], { needsToken: kind !== 'notfound' });
      return null;
    }
    setView({ phase: kind === 'offline' ? 'offline' : 'error', error: kind === 'offline' ? null : MESSAGES[kind] });
    deadlines.retry = Date.now() + RETRY_MS[Math.min(retryStep, RETRY_MS.length - 1)]!;
    retryStep++;
    arm();
    return null;
  }
}

/** Проход сейчас. Если проход уже идёт — после него будет ещё один. null — выключена или не удалось (причина в syncView). */
export async function syncNow(): Promise<SyncResult | null> {
  if (!config || !db) return null;
  if (active) {
    again = true;
    return active;
  }
  deadlines = {};
  arm();
  const run = doRun(db, config);
  active = run;
  try {
    return await run;
  } finally {
    active = null;
    if (again) {
      again = false;
      if (config && !stopped) void syncNow();
    }
  }
}

/** Что ввели в поле «Репозиторий»: название, `владелец/название` или ссылка. Пусто — kisrs-diary-data. */
export function parseRepoInput(input: string, login: string): { owner: string; repo: string } | null {
  const NAME = /^[A-Za-z0-9_.-]+$/;
  let text = input.trim().replace(/\/+$/, '');
  if (!text) return { owner: login, repo: DEFAULT_REPO };
  const url = text.match(/github\.com\/(.+)$/i);
  if (url) text = url[1]!.replace(/\/+$/, '');
  text = text.replace(/\.git$/i, '');
  const parts = text.split('/');
  if (parts.length === 1 && NAME.test(parts[0]!)) return { owner: login, repo: parts[0]! };
  if (parts.length === 2 && NAME.test(parts[0]!) && NAME.test(parts[1]!)) return { owner: parts[0]!, repo: parts[1]! };
  return null;
}

function connectMessage(error: unknown): string {
  if (!(error instanceof GitHubError)) {
    console.error('Не удалось подключить синхронизацию', error);
    return 'Не получилось подключить. Попробуй ещё раз';
  }
  switch (error.kind) {
    case 'auth':
      return 'Ключ доступа не подходит. Проверь, что скопировал его целиком';
    case 'forbidden':
    case 'notfound':
      return MESSAGES[error.kind];
    case 'offline':
      return 'Нет сети. Подключись к интернету и попробуй ещё раз';
    default:
      return 'GitHub сейчас не отвечает. Попробуй чуть позже';
  }
}

const hiddenRepo = (owner: string, repo: string) => ({
  ok: false as const,
  message:
    `Ключ работает, но не видит ${owner}/${repo}. Проверь название. Если оно верное — на GitHub открой ключ → «Edit»: ` +
    `«Only select repositories» → ${repo}, в Permissions — Contents: «Read and write». Потом нажми «Дальше» ещё раз`,
});

/** Шаг 1: ключ доступа подходит, репозиторий найден и приватный. hasKey — пароль уже придуман на другом устройстве. */
export type RepoCheck =
  | { ok: true; token: string; config: SyncConfig; fullName: string; hasKey: boolean; keyFile: string | null }
  | { ok: false; message: string };

export async function checkRepo(token: string, repoInput: string): Promise<RepoCheck> {
  const key = token.trim();
  if (!key) return { ok: false, message: 'Вставь ключ доступа' };
  if (!cryptoAvailable()) return { ok: false, message: 'Здесь шифрование недоступно: открой дневник по настоящему адресу (https)' };
  try {
    const { login } = await getUser(key, fetchImpl);
    const target = parseRepoInput(repoInput, login);
    if (!target) return { ok: false, message: `Не понимаю название репозитория. Например: ${DEFAULT_REPO}` };
    const info = await getRepo(key, target.owner, target.repo, fetchImpl).catch((error: unknown) => {
      // Ключ уже признан (getUser прошёл), значит, 404 — это репозиторий не выбран в ключе или название с ошибкой
      if (error instanceof GitHubError && error.kind === 'notfound') return hiddenRepo(target.owner, target.repo);
      throw error;
    });
    if ('message' in info) return info;
    if (!info.private) return { ok: false, message: MESSAGES.public };
    const [owner, repo] = info.fullName.split('/') as [string, string];
    const cfg: SyncConfig = { token: key, owner, repo, branch: info.defaultBranch };
    const client = repoClient(cfg, fetchImpl);
    const head = await client.getHead();
    let keyFile: string | null = null;
    if (head) {
      const { files } = await client.getTree(head);
      if (files[KEY_PATH]) keyFile = await client.getBlob(files[KEY_PATH]);
      if (keyFile !== null && !parseKeyFile(keyFile)) return { ok: false, message: 'В репозитории испорченный key.json. Не трогай файлы руками — их правит приложение' };
    }
    return { ok: true, token: key, config: cfg, fullName: info.fullName, hasKey: keyFile !== null, keyFile };
  } catch (error) {
    return { ok: false, message: connectMessage(error) };
  }
}

const tooShort = (p: string) => [...p].length < MIN_PASSWORD;
const SHORT = `Пароль нужен хотя бы из ${MIN_PASSWORD} знаков`;

/**
 * Шаг 2: пароль. Есть key.json — пароль должен его открыть; нет — новый главный ключ, завёрнутый этим паролем.
 * Потом настройка сохраняется и идёт первый проход (его итог — result; null — причина в syncView).
 */
export async function connectSync(
  check: Extract<RepoCheck, { ok: true }>,
  password: string,
): Promise<{ ok: true; result: SyncResult | null } | { ok: false; message: string }> {
  if (!db) return { ok: false, message: 'Дневник ещё не открылся' };
  const d = db;
  let key: { keyId: string; master: string; file: string };
  if (check.keyFile) {
    const file = parseKeyFile(check.keyFile)!;
    const master = await unwrapMaster(file, password);
    if (!master) return { ok: false, message: 'Пароль не подходит. Нужен тот, что ты придумал на первом устройстве' };
    key = { keyId: file.keyId, master: toBase64(master), file: check.keyFile };
  } else {
    if (tooShort(password)) return { ok: false, message: SHORT };
    const master = newMasterKey();
    const keyId = newKeyId();
    key = { keyId, master: toBase64(master), file: await makeKeyFile(master, keyId, password, Date.now(), iterations) };
  }
  await active?.catch(() => null);
  const old = await getSyncConfig(d);
  // Другой репозиторий — знание о прежнем больше не годится
  if (!old || old.owner !== check.config.owner || old.repo !== check.config.repo) await clearSync(d);
  await setSyncConfig(d, check.config);
  await setSyncKey(d, key);
  config = check.config;
  stopped = false;
  privacyChecked = true;
  retryStep = 0;
  syncView.value = { ...OFF, phase: 'idle', repo: check.fullName, lastSyncAt: await getLastSyncAt(d) };
  return { ok: true, result: await syncNow() };
}

/** Новый пароль: главный ключ тот же, в репозиторий уходит заново завёрнутый key.json. Старый пароль не нужен. */
export async function changePassword(password: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!db) return { ok: false, message: 'Дневник ещё не открылся' };
  if (tooShort(password)) return { ok: false, message: SHORT };
  const k = await getSyncKey(db);
  if (!k) return { ok: false, message: MESSAGES.nokey };
  await active?.catch(() => null);
  const file = await makeKeyFile(fromBase64(k.master), k.keyId, password, Date.now(), iterations);
  await setSyncKey(db, { ...k, file });
  requestSync();
  return { ok: true };
}

/** Отключить на этом устройстве: записи остаются здесь и в репозитории, ключи забываются. */
export async function disconnectSync(): Promise<void> {
  config = null;
  stopped = false;
  privacyChecked = false;
  deadlines = {};
  arm();
  await active?.catch(() => null);
  if (db) await clearSync(db);
  syncView.value = { ...OFF };
}

/** Строка состояния для «Ещё». */
export function syncStatus(v: SyncView, now = Date.now()): string {
  if (v.phase === 'syncing') return 'Синхронизирую…';
  if (v.phase === 'offline') return MESSAGES.offline;
  if (v.phase === 'error') return v.error ?? MESSAGES.bad;
  if (v.lastSyncAt === null) return 'Ещё не синхронизировано';
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(v.lastSyncAt)) / 86_400_000);
  const when = days === 0 ? 'сегодня' : days === 1 ? 'вчера' : dayMonthLabel(v.lastSyncAt);
  return `Синхронизировано ${when} в ${timeLabel(v.lastSyncAt)}`;
}

/** Только для тестов. */
export function __setFetchForTests(f: typeof fetch): void {
  fetchImpl = f;
}
export function __setKdfIterationsForTests(n: number): void {
  iterations = n;
}
export async function __whenSyncIdleForTests(): Promise<void> {
  while (active) {
    await active.catch(() => null);
    await Promise.resolve();
  }
}
export function __resetSyncForTests(): void {
  for (const off of unsubscribe) off();
  unsubscribe = [];
  db = null;
  onIncoming = undefined;
  config = null;
  stopped = false;
  privacyChecked = false;
  retryStep = 0;
  deadlines = {};
  clearTimeout(timer);
  timer = undefined;
  active = null;
  again = false;
  syncView.value = { ...OFF };
}
