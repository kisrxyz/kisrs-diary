import { describe, expect, it } from 'vitest';
import { utf8, fromUtf8 } from './bytes';
import {
  CryptoFailed, KDF_ITERATIONS, importMaster, makeKeyFile, newKeyId, newMasterKey, parseKeyFile, seal, unseal, unwrapMaster,
} from './crypto';

const FAST = 1000; // в тестах ключ из пароля считается быстро; в приложении — KDF_ITERATIONS

describe('шифрование файла', () => {
  it('открывается тем же ключом и для того же пути', async () => {
    const key = await importMaster(newMasterKey());
    const box = await seal(key, utf8('Сегодня было хорошо.'), 'entries/a.enc');
    expect(box[0]).toBe(1); // версия
    expect(box.length).toBe(1 + 12 + utf8('Сегодня было хорошо.').length + 16);
    expect(fromUtf8(await unseal(key, box, 'entries/a.enc'))).toBe('Сегодня было хорошо.');
  });

  it('каждый раз — другой шум', async () => {
    const key = await importMaster(newMasterKey());
    const a = await seal(key, utf8('одно и то же'), 'p');
    const b = await seal(key, utf8('одно и то же'), 'p');
    expect(a).not.toEqual(b);
  });

  it('чужой ключ, чужой путь, испорченный байт, неизвестная версия — не открывается', async () => {
    const key = await importMaster(newMasterKey());
    const other = await importMaster(newMasterKey());
    const box = await seal(key, utf8('тайна'), 'entries/a.enc');
    await expect(unseal(other, box, 'entries/a.enc')).rejects.toBeInstanceOf(CryptoFailed);
    await expect(unseal(key, box, 'entries/b.enc')).rejects.toBeInstanceOf(CryptoFailed);
    const broken = box.slice();
    broken[20]! ^= 1;
    await expect(unseal(key, broken, 'entries/a.enc')).rejects.toBeInstanceOf(CryptoFailed);
    const future = box.slice();
    future[0] = 2;
    await expect(unseal(key, future, 'entries/a.enc')).rejects.toBeInstanceOf(CryptoFailed);
    await expect(unseal(key, new Uint8Array(5), 'entries/a.enc')).rejects.toBeInstanceOf(CryptoFailed);
  });
});

describe('ключ в репозитории (key.json)', () => {
  it('по умолчанию не меньше 600 000 итераций', () => {
    expect(KDF_ITERATIONS).toBeGreaterThanOrEqual(600_000);
  });

  it('пароль открывает главный ключ; в файле нет ни ключа, ни пароля', async () => {
    const master = newMasterKey();
    const keyId = newKeyId();
    const text = await makeKeyFile(master, keyId, 'вишнёвый сад 1904', 5000, FAST);
    const file = parseKeyFile(text)!;
    expect(file).toMatchObject({ format: 'kisrs-diary-key', version: 1, keyId, kdf: 'PBKDF2-SHA256', iterations: FAST, createdAt: 5000 });
    expect(text).not.toContain('вишнёвый');
    expect(text).not.toContain(Buffer.from(master).toString('base64'));
    expect(await unwrapMaster(file, 'вишнёвый сад 1904')).toEqual(master);
  });

  it('неверный пароль — null', async () => {
    const file = parseKeyFile(await makeKeyFile(newMasterKey(), newKeyId(), 'верный', 1, FAST))!;
    expect(await unwrapMaster(file, 'неверный')).toBeNull();
    expect(await unwrapMaster(file, 'верный ')).toBeNull();
  });

  it('буквы, набранные по-разному (й из двух знаков на другой клавиатуре), — тот же пароль', async () => {
    const master = newMasterKey();
    const file = parseKeyFile(await makeKeyFile(master, newKeyId(), 'чайка', 1, FAST))!;
    expect(await unwrapMaster(file, 'чайка'.normalize('NFD'))).toEqual(master);
  });

  it('новый пароль — новая соль, тот же главный ключ', async () => {
    const master = newMasterKey();
    const id = newKeyId();
    const a = parseKeyFile(await makeKeyFile(master, id, 'один', 1, FAST))!;
    const b = parseKeyFile(await makeKeyFile(master, id, 'два', 2, FAST))!;
    expect(a.salt).not.toBe(b.salt);
    expect(await unwrapMaster(b, 'два')).toEqual(master);
    expect(await unwrapMaster(b, 'один')).toBeNull();
  });

  it('мусор и чужие форматы не принимаются', () => {
    expect(parseKeyFile('{')).toBeNull();
    expect(parseKeyFile('{"format":"kisr-library-book"}')).toBeNull();
    expect(parseKeyFile(JSON.stringify({ format: 'kisrs-diary-key', version: 2 }))).toBeNull();
    expect(
      parseKeyFile(
        JSON.stringify({ format: 'kisrs-diary-key', version: 1, keyId: 'k', kdf: 'PBKDF2-SHA256', iterations: 1e9, salt: 'AA==', wrappedKey: 'AA==', createdAt: 1 }),
      ),
    ).toBeNull();
  });
});
