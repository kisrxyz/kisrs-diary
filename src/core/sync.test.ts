import { describe, expect, it } from 'vitest';
import { fromUtf8, utf8 } from './bytes';
import {
  EMPTY_REMOTE, bucketOf, bucketPath, canonicalJson, decodeBucket, decodeDeleted, decodePhoto, encodeBucket, encodeDeleted, encodePhoto,
  gitBlobSha, parsePath, photoPath, pickKeyFile, planPush, planSync, type RemoteState, type SyncSnapshot,
} from './sync';
import type { Entry, Thought } from './types';

const entry = (id: string, updatedAt: number, more: Partial<Entry> = {}): Entry => ({
  id, text: `запись ${id}`, photoIds: [], createdAt: 1000, updatedAt, ...more,
});
const thought = (id: string, updatedAt: number, more: Partial<Thought> = {}): Thought => ({
  id, text: `мысль ${id}`, createdAt: 1000, updatedAt, ...more,
});
const snap = (s: Partial<SyncSnapshot> = {}): SyncSnapshot => ({ entries: [], thoughts: [], deleted: {}, photoIds: [], ...s });
const remote = (r: Partial<RemoteState> = {}): RemoteState => ({ ...EMPTY_REMOTE, files: {}, stamps: {}, ...r });

describe('пути в репозитории', () => {
  it('записи и мысли лежат в 256 файлах по признаку id, фото — по одному', () => {
    expect(bucketOf('a1')).toMatch(/^[0-9a-f]{2}$/);
    expect(bucketOf('a1')).toBe(bucketOf('a1'));
    expect(bucketPath('entry', 'a1')).toBe(`entries/${bucketOf('a1')}.enc`);
    expect(bucketPath('thought', 'a1')).toBe(`thoughts/${bucketOf('a1')}.enc`);
    expect(photoPath('c3')).toBe('photos/c3.enc');
    expect(parsePath('entries/0f.enc')).toEqual({ kind: 'entry', bucket: '0f' });
    expect(parsePath('thoughts/a0.enc')).toEqual({ kind: 'thought', bucket: 'a0' });
    expect(parsePath('photos/c3.enc')).toEqual({ kind: 'photo', id: 'c3' });
    expect(parsePath('entries/abc.enc')).toBeNull();
    expect(parsePath('README.md')).toBeNull();
    expect(parsePath('photos/../x.enc')).toBeNull();
    expect(parsePath('photos/a/b.enc')).toBeNull();
  });

  it('id распределяются по файлам равномерно', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 4000; i++) seen.add(bucketOf(`id-${i}`));
    expect(seen.size).toBeGreaterThan(240);
  });
});

describe('содержимое файлов (до шифрования)', () => {
  it('записи туда и обратно, черновик не уезжает', () => {
    const e = entry('a', 5, { text: 'Привет\nмир', photoIds: ['p1'], editedAt: 5, deletedAt: 9, draft: true });
    const back = decodeBucket('entry', encodeBucket('entry', [e, entry('b', 1)]))!;
    expect(back.map((x) => x.id)).toEqual(['a', 'b']);
    expect(back[0]).toEqual({ ...e, draft: undefined });
    expect('draft' in back[0]!).toBe(false);
  });

  it('длина выровнена: по размеру файла не понять длину записи', () => {
    const short = encodeBucket('entry', [entry('a', 1, { text: 'да' })]);
    const longer = encodeBucket('entry', [entry('a', 1, { text: 'да, и ещё пара слов' })]);
    expect(short.length % 256).toBe(0);
    expect(short.length).toBe(longer.length);
  });

  it('мысль с заметками туда и обратно', () => {
    const t = thought('t', 7, { source: 'бабушка', notes: [{ id: 'n', text: 'согласен', createdAt: 2, updatedAt: 3 }] });
    expect(decodeBucket('thought', encodeBucket('thought', [t]))).toEqual([t]);
  });

  it('мусор и чужие форматы — null', () => {
    expect(decodeBucket('entry', utf8('{'))).toBeNull();
    expect(decodeBucket('entry', encodeBucket('thought', [thought('t', 1)]))).toBeNull();
    expect(decodeBucket('thought', encodeBucket('entry', [entry('a', 1)]))).toBeNull();
    expect(decodeBucket('entry', utf8(JSON.stringify({ format: 'kisrs-diary-entries', version: 1, items: [{ id: 'a', text: 5 }] })))).toBeNull();
    expect(decodeBucket('entry', new Uint8Array([0xff, 0xfe]))).toBeNull();
  });

  it('метки удаления туда и обратно', () => {
    expect(decodeDeleted(encodeDeleted({ 'entry:a': 5, 'photo:p': 6 }))).toEqual({ 'entry:a': 5, 'photo:p': 6 });
    expect(decodeDeleted(utf8('{"format":"kisrs-diary-deleted","version":1,"items":{"entry:a":"x"}}'))).toBeNull();
  });

  it('фото: размеры и байты', () => {
    const data = new Uint8Array([1, 2, 3, 250]);
    const box = encodePhoto({ id: 'p', width: 20, height: 10, createdAt: 3, type: 'image/jpeg' }, data);
    expect(decodePhoto(box)).toEqual({ meta: { id: 'p', width: 20, height: 10, createdAt: 3, type: 'image/jpeg' }, data });
    expect(decodePhoto(new Uint8Array([0, 0, 0, 99, 1]))).toBeNull();
  });
});

describe('канонический JSON и sha', () => {
  it('ключи по алфавиту на всех уровнях', () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
  });

  it('sha блоба как у git', async () => {
    // printf 'hello\n' | git hash-object --stdin
    expect(await gitBlobSha('hello\n')).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
    expect(fromUtf8(utf8('x'))).toBe('x');
  });
});

describe('слияние входящего', () => {
  it('новые записи с другого устройства добавляются', () => {
    const plan = planSync(snap(), { entries: [entry('a', 5)], thoughts: [thought('t', 5)] });
    expect(plan.putEntries.map((e) => e.id)).toEqual(['a']);
    expect(plan.putThoughts.map((t) => t.id)).toEqual(['t']);
    expect(plan.report).toEqual({ added: 2, updated: 0, removed: 0 });
  });

  it('побеждает более новая правка', () => {
    const local = snap({ entries: [entry('a', 10, { text: 'наше' }), entry('b', 10, { text: 'наше' })] });
    const plan = planSync(local, { entries: [entry('a', 20, { text: 'их' }), entry('b', 5, { text: 'их старое' })], thoughts: [] });
    expect(plan.putEntries).toEqual([entry('a', 20, { text: 'их' })]);
    expect(plan.report).toEqual({ added: 0, updated: 1, removed: 0 });
  });

  it('при равном времени оба устройства выбирают одно и то же', () => {
    const x = entry('a', 10, { text: 'один' });
    const y = entry('a', 10, { text: 'два' });
    const onX = planSync(snap({ entries: [x] }), { entries: [y], thoughts: [] }).putEntries[0] ?? x;
    const onY = planSync(snap({ entries: [y] }), { entries: [x], thoughts: [] }).putEntries[0] ?? y;
    expect(onX).toEqual(onY);
    expect(planSync(snap({ entries: [x] }), { entries: [x], thoughts: [] }).putEntries).toEqual([]);
  });

  it('метка удаления не раньше правки удаляет запись и её фото', () => {
    const local = snap({ entries: [entry('a', 10, { photoIds: ['p'] }), entry('b', 30)], photoIds: ['p'] });
    const plan = planSync(local, { entries: [], thoughts: [], deleted: { 'entry:a': 10, 'entry:b': 20 } });
    expect(plan.removeEntries).toEqual(['a']);
    expect(plan.removePhotos).toEqual(['p']);
    expect(plan.putDeleted).toEqual({ 'entry:a': 10, 'entry:b': 20, 'photo:p': 10 });
    expect(plan.report.removed).toBe(1);
  });

  it('удалённое здесь не воскресает с другого устройства', () => {
    const plan = planSync(snap({ deleted: { 'entry:a': 50 } }), { entries: [entry('a', 40)], thoughts: [] });
    expect(plan.putEntries).toEqual([]);
  });

  it('правка после удаления на другом устройстве запись сохраняет', () => {
    const plan = planSync(snap({ deleted: { 'entry:a': 50 } }), { entries: [entry('a', 60)], thoughts: [] });
    expect(plan.putEntries.map((e) => e.id)).toEqual(['a']);
  });

  it('метки объединяются: берётся более позднее время', () => {
    const plan = planSync(snap({ deleted: { 'entry:a': 5, 'entry:b': 9 } }), { entries: [], thoughts: [], deleted: { 'entry:a': 7, 'entry:b': 3, 'entry:c': 1 } });
    expect(plan.putDeleted).toEqual({ 'entry:a': 7, 'entry:c': 1 });
  });

  it('удалённое фото удаляется и здесь', () => {
    const plan = planSync(snap({ photoIds: ['p', 'q'] }), { entries: [], thoughts: [], deleted: { 'photo:p': 1 } });
    expect(plan.removePhotos).toEqual(['p']);
  });

  it('повторное слияние тех же данных — пустой план', () => {
    const local = snap({ entries: [entry('a', 5)], deleted: { 'entry:z': 3 } });
    const plan = planSync(local, { entries: [entry('a', 5)], thoughts: [], deleted: { 'entry:z': 3 } });
    expect(plan).toMatchObject({ putEntries: [], putThoughts: [], removeEntries: [], removeThoughts: [], removePhotos: [], putDeleted: {} });
  });

  it('мысли — по тем же правилам', () => {
    const local = snap({ thoughts: [thought('t', 10), thought('u', 10)] });
    const plan = planSync(local, { entries: [], thoughts: [thought('t', 11, { notes: [] })], deleted: { 'thought:u': 10 } });
    expect(plan.putThoughts.map((t) => t.id)).toEqual(['t']);
    expect(plan.removeThoughts).toEqual(['u']);
  });
});

describe('что отправить', () => {
  const KEY = 'k-sha';
  const B = (kind: 'entry' | 'thought', ...ids: string[]) => ({ path: bucketPath(kind, ids[0]!), kind, items: ids });

  it('пустой репозиторий: все готовые записи, их фото, метки и ключ; черновики — нет', () => {
    const local = snap({
      entries: [entry('a', 5, { photoIds: ['p'] }), entry('d', 6, { draft: true, photoIds: ['q'] }), entry('t', 7, { deletedAt: 7 })],
      thoughts: [thought('m', 5)],
      deleted: { 'entry:x': 1 },
      photoIds: ['p', 'q'],
    });
    const out = planPush(local, remote(), 'h1', KEY);
    const buckets = [B('entry', 'a'), B('entry', 't'), B('thought', 'm')].sort((x, y) => (x.path < y.path ? -1 : 1));
    expect(bucketOf('a')).not.toBe(bucketOf('t'));
    expect(out).toEqual({ buckets, photos: ['p'], remove: [], deleted: true, key: true });
  });

  it('в файле — все записи его группы, даже если изменилась одна', () => {
    // подбираем два id из одной группы
    const ids: string[] = [];
    for (let i = 0; ids.length < 2; i++) if (bucketOf(`e${i}`) === bucketOf('e0')) ids.push(`e${i}`);
    const [x, y] = ids as [string, string];
    const local = snap({ entries: [entry(x, 5), entry(y, 9)] });
    const r = remote({ files: { 'key.json': KEY, [bucketPath('entry', x)]: 's' }, stamps: { [`entry:${x}`]: 5, [`entry:${y}`]: 8 } });
    expect(planPush(local, r, 'h', KEY)).toEqual({ buckets: [{ path: bucketPath('entry', x), kind: 'entry', items: [x, y] }], photos: [], remove: [], deleted: false, key: false });
  });

  it('уже отправленное и не изменённое не уходит снова', () => {
    const local = snap({ entries: [entry('a', 5)], thoughts: [thought('m', 3)] });
    const r = remote({ files: { 'key.json': KEY }, stamps: { 'entry:a': 5, 'thought:m': 3 } });
    expect(planPush(local, r, 'h', KEY)).toEqual({ buckets: [], photos: [], remove: [], deleted: false, key: false });
  });

  it('удалённое навсегда: файл группы переписывается без него, последний в группе — файл убирается', () => {
    const local = snap({ deleted: { 'entry:a': 9, 'photo:p': 9 } });
    const path = bucketPath('entry', 'a');
    const r = remote({ files: { [path]: 's', 'photos/p.enc': 's', 'photos/other.enc': 's' }, stamps: { 'entry:a': 5 }, deletedHash: 'h' });
    const out = planPush(local, r, 'h', KEY);
    expect(out.buckets).toEqual([{ path, kind: 'entry', items: [] }]);
    expect(out.remove).toEqual(['photos/p.enc']);
  });

  it('метки уходят, только если их набор изменился', () => {
    const local = snap({ deleted: { 'entry:a': 1 } });
    expect(planPush(local, remote({ deletedHash: 'h' }), 'h', KEY).deleted).toBe(false);
    expect(planPush(local, remote({ deletedHash: 'h' }), 'h2', KEY).deleted).toBe(true);
    expect(planPush(snap(), remote(), 'empty', KEY).deleted).toBe(false);
  });

  it('фото, которое уже в репозитории или чьей записи здесь нет, не отправляется', () => {
    const local = snap({ entries: [entry('a', 1, { photoIds: ['p', 'missing'] })], photoIds: ['p', 'loose'] });
    const r = remote({ files: { 'photos/p.enc': 's' }, stamps: { 'entry:a': 1 } });
    expect(planPush(local, r, 'h', KEY).photos).toEqual([]);
  });
});

describe('ключ: чей key.json главнее', () => {
  const file = (keyId: string, createdAt: number, salt = 's') => JSON.stringify({
    format: 'kisrs-diary-key', version: 1, keyId, kdf: 'PBKDF2-SHA256', iterations: 1, salt, wrappedKey: 'w', createdAt,
  });

  it('тот же ключ: побеждает пароль, заданный позже', () => {
    expect(pickKeyFile(file('k', 5), file('k', 9))).toBe('theirs');
    expect(pickKeyFile(file('k', 9), file('k', 5))).toBe('ours');
    // в одну и ту же миллисекунду — оба устройства выбирают один и тот же файл
    const a = pickKeyFile(file('k', 5, 'a'), file('k', 5, 'b'));
    const b = pickKeyFile(file('k', 5, 'b'), file('k', 5, 'a'));
    expect([a, b].sort()).toEqual(['ours', 'theirs']);
    expect(pickKeyFile(file('k', 5), file('k', 5))).toBe('same');
  });

  it('другой ключ или мусор — несовпадение', () => {
    expect(pickKeyFile(file('k', 5), file('other', 9))).toBe('mismatch');
    expect(pickKeyFile(file('k', 5), '{')).toBe('mismatch');
  });
});
