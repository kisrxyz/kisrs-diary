// Шифрование для синхронизации (spec §5, §10). Только WebCrypto.
// - Файлы шифрует случайный главный ключ AES-GCM-256.
// - Из пароля через PBKDF2-SHA256 получается ключ, которым главный ключ «завёрнут» в key.json.
// - Формат зашифрованного: версия (1 байт) | IV (12 байт) | шифртекст с тегом.
// - Путь файла входит в проверку (AAD): файл, переложенный под чужое имя, не откроется.

import { concat, fromBase64, hex, toBase64, utf8 } from './bytes';

export const FILE_VERSION = 1;
export const KDF_ITERATIONS = 600_000;
const MAX_ITERATIONS = 10_000_000;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Файл не открылся: не тот ключ, испорчен или из будущей версии приложения. */
export class CryptoFailed extends Error {
  constructor() {
    super('Не получилось расшифровать');
    this.name = 'CryptoFailed';
  }
}

/** Есть ли WebCrypto: только на https (и localhost). На http по Wi-Fi синхронизация недоступна. */
export const cryptoAvailable = (): boolean => typeof crypto !== 'undefined' && !!crypto.subtle;

export function newMasterKey(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(32));
}

/** Метка главного ключа: по ней устройство видит, что в репозитории ключ тот же (пароль мог смениться). */
export function newKeyId(): string {
  return hex(crypto.getRandomValues(new Uint8Array(8)));
}

export function importMaster(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function seal(key: CryptoKey, plain: Uint8Array<ArrayBuffer>, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(aad) }, key, plain);
  return concat(new Uint8Array([FILE_VERSION]), iv, new Uint8Array(ct));
}

export async function unseal(key: CryptoKey, box: Uint8Array<ArrayBuffer>, aad: string): Promise<Uint8Array<ArrayBuffer>> {
  if (box.length < 1 + IV_BYTES + TAG_BYTES || box[0] !== FILE_VERSION) throw new CryptoFailed();
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: box.subarray(1, 1 + IV_BYTES), additionalData: utf8(aad) },
      key,
      box.subarray(1 + IV_BYTES),
    );
    return new Uint8Array(pt);
  } catch {
    throw new CryptoFailed();
  }
}

// ---------- key.json ----------

export interface KeyFile {
  format: 'kisrs-diary-key';
  version: 1;
  keyId: string;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  /** Главный ключ, зашифрованный ключом из пароля (формат как у файлов). */
  wrappedKey: string;
  /** Когда задан пароль: при смене пароля на двух устройствах побеждает более новый. */
  createdAt: number;
}

const keyAad = (keyId: string) => `key.json:${keyId}`;

async function passwordKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  // NFC: на iPhone и Mac одна и та же буква может прийти разными кодами («й» одним знаком или двумя).
  const base = await crypto.subtle.importKey('raw', utf8(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/** Текст key.json: главный ключ, завёрнутый паролем. Соль каждый раз новая. */
export async function makeKeyFile(
  master: Uint8Array<ArrayBuffer>,
  keyId: string,
  password: string,
  createdAt: number,
  iterations = KDF_ITERATIONS,
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const kek = await passwordKey(password, salt, iterations);
  const file: KeyFile = {
    format: 'kisrs-diary-key',
    version: 1,
    keyId,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: toBase64(salt),
    wrappedKey: toBase64(await seal(kek, master, keyAad(keyId))),
    createdAt,
  };
  return JSON.stringify(file, null, 2) + '\n';
}

export function parseKeyFile(text: string): KeyFile | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const f = v as Record<string, unknown>;
  const ok =
    f.format === 'kisrs-diary-key' &&
    f.version === 1 &&
    f.kdf === 'PBKDF2-SHA256' &&
    typeof f.keyId === 'string' &&
    typeof f.salt === 'string' &&
    typeof f.wrappedKey === 'string' &&
    typeof f.createdAt === 'number' &&
    Number.isInteger(f.iterations) &&
    (f.iterations as number) >= 1 &&
    (f.iterations as number) <= MAX_ITERATIONS;
  return ok ? (f as unknown as KeyFile) : null;
}

/** Главный ключ по паролю; пароль не подходит (или файл испорчен) — null. */
export async function unwrapMaster(file: KeyFile, password: string): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const kek = await passwordKey(password, fromBase64(file.salt), file.iterations);
    const master = await unseal(kek, fromBase64(file.wrappedKey), keyAad(file.keyId));
    return master.length === 32 ? master : null;
  } catch {
    return null;
  }
}
