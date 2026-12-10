import { describe, expect, it } from 'vitest';
import { openDiary } from './db';
import {
  addNote, addPhoto, deleteNote, emptyOldTrash, finish, getDraft, getNoteDraft, getPhoto, getSetting, listEntries, listThoughts, listTrash, moveToTrash,
  newId, removeForever, restore, restoreNote, saveEntry, saveThought, setNoteDraft, setSetting, updateNote,
} from './repo';

let n = 0;
const fresh = () => openDiary(`test-${Date.now()}-${n++}`);
const DAY = 24 * 60 * 60 * 1000;
const blob = () => new Blob(['x'], { type: 'image/jpeg' });

describe('запись дневника', () => {
  it('пока в окне пусто, в базе ничего нет', async () => {
    const db = await fresh();
    const r = await saveEntry(db, newId(), { text: '   ' }, 1000);
    expect(r.status).toBe('blank');
    expect(await listEntries(db)).toEqual([]);
  });

  it('автосохранение создаёт черновик, «Готово» ставит его в ленту', async () => {
    const db = await fresh();
    const id = newId();
    expect((await saveEntry(db, id, { text: 'Ну что, начинаю.' }, 1000)).status).toBe('created');
    expect((await saveEntry(db, id, { text: 'Ну что, начинаю. Раньше писал в канал.' }, 2000)).status).toBe('updated');
    expect(await listEntries(db)).toEqual([]);
    const draft = await getDraft(db, 'entries');
    expect(draft).toMatchObject({ id, draft: true, createdAt: 1000, updatedAt: 2000 });
    expect(draft!.editedAt).toBeUndefined();

    expect(await finish(db, 'entries', id, 3000)).toBe('kept');
    const [e] = await listEntries(db);
    expect(e!.draft).toBeUndefined();
    expect(e!.editedAt).toBeUndefined();
  });

  it('время записи — момент отправки, а не начала набора', async () => {
    const db = await fresh();
    await saveEntry(db, 'x', { text: 'начал в 23:50' }, 1000);
    await saveEntry(db, 'x', { text: 'начал в 23:50, отправил в 00:10' }, 1500);
    await finish(db, 'entries', 'x', 2000, 2000);
    expect((await listEntries(db))[0]).toMatchObject({ createdAt: 2000, updatedAt: 2000 });
  });

  it('правка после «Готово» ставит «изменено»', async () => {
    const db = await fresh();
    const id = newId();
    await saveEntry(db, id, { text: 'Утро.' }, 1000);
    await finish(db, 'entries', id, 1100);
    expect((await saveEntry(db, id, { text: 'Утро.' }, 5000)).status).toBe('unchanged');
    await saveEntry(db, id, { text: 'Утро. Кофе.' }, 6000);
    const [e] = await listEntries(db);
    expect(e).toMatchObject({ text: 'Утро. Кофе.', editedAt: 6000, updatedAt: 6000, createdAt: 1000 });
  });

  it('стёр весь текст у готовой записи — старый текст на месте', async () => {
    const db = await fresh();
    const id = newId();
    await saveEntry(db, id, { text: 'Важное.' }, 1000);
    await finish(db, 'entries', id, 1100);
    const r = await saveEntry(db, id, { text: '' }, 2000);
    expect(r.status).toBe('kept-old');
    expect((await listEntries(db))[0]!.text).toBe('Важное.');
  });

  it('пустой черновик после «Готово» исчезает и оставляет метку удаления', async () => {
    const db = await fresh();
    const id = newId();
    await saveEntry(db, id, { text: 'а' }, 1000);
    await saveEntry(db, id, { text: '' }, 1100);
    expect(await finish(db, 'entries', id, 1200)).toBe('removed');
    expect(await listEntries(db)).toEqual([]);
    expect(await db.get('deleted', `entry:${id}`)).toEqual({ key: `entry:${id}`, at: 1200 });
  });

  it('запись только с фото — не пустая', async () => {
    const db = await fresh();
    const p = await addPhoto(db, { blob: blob(), width: 10, height: 10 }, 1000);
    const id = newId();
    expect((await saveEntry(db, id, { photoIds: [p.id] }, 1000)).status).toBe('created');
    expect(await finish(db, 'entries', id, 1100)).toBe('kept');
  });

  it('убранное из записи фото удаляется вместе с меткой', async () => {
    const db = await fresh();
    const a = await addPhoto(db, { blob: blob(), width: 10, height: 10 }, 1000);
    const b = await addPhoto(db, { blob: blob(), width: 10, height: 10 }, 1000);
    const id = newId();
    await saveEntry(db, id, { text: 'Снег.', photoIds: [a.id, b.id] }, 1000);
    await saveEntry(db, id, { photoIds: [b.id] }, 2000);
    expect(await getPhoto(db, a.id)).toBeUndefined();
    expect(await getPhoto(db, b.id)).toBeDefined();
    expect(await db.get('deleted', `photo:${a.id}`)).toEqual({ key: `photo:${a.id}`, at: 2000 });
  });

  it('лента идёт от старых к новым', async () => {
    const db = await fresh();
    await saveEntry(db, 'b', { text: 'второе' }, 2000);
    await saveEntry(db, 'a', { text: 'первое' }, 1000);
    await saveEntry(db, 'c', { text: 'задним числом' }, 3000, 500);
    for (const id of ['a', 'b', 'c']) await finish(db, 'entries', id, 4000);
    expect((await listEntries(db)).map((e) => e.id)).toEqual(['c', 'a', 'b']);
  });

  it('недописанное ждёт в поле ввода, а не в ленте; берётся самый свежий черновик', async () => {
    const db = await fresh();
    await saveEntry(db, 'old', { text: 'старый черновик' }, 1000);
    await saveEntry(db, 'x', { text: 'не нажал «Готово»' }, 2000);
    expect(await listEntries(db)).toEqual([]);
    expect((await getDraft(db, 'entries'))!.text).toBe('не нажал «Готово»');
    await finish(db, 'entries', 'x', 3000);
    expect((await listEntries(db)).map((e) => e.text)).toEqual(['не нажал «Готово»']);
  });
});

describe('корзина', () => {
  it('удалённое пропадает из ленты, лежит в корзине и возвращается на место', async () => {
    const db = await fresh();
    await saveEntry(db, 'a', { text: 'раз' }, 1000);
    await saveEntry(db, 'b', { text: 'два' }, 2000);
    await finish(db, 'entries', 'a', 1000);
    await finish(db, 'entries', 'b', 2000);
    await moveToTrash(db, 'entries', 'a', 5000);
    expect((await listEntries(db)).map((e) => e.id)).toEqual(['b']);
    const trash = await listTrash(db);
    expect(trash.map((t) => t.item.id)).toEqual(['a']);
    expect(trash[0]!.item).toMatchObject({ deletedAt: 5000, updatedAt: 5000 });

    await restore(db, 'entries', 'a', 6000);
    expect((await listEntries(db)).map((e) => e.id)).toEqual(['a', 'b']);
    expect(await listTrash(db)).toEqual([]);
  });

  it('через 30 дней корзина очищается вместе с фото, метки остаются', async () => {
    const db = await fresh();
    const p = await addPhoto(db, { blob: blob(), width: 10, height: 10 }, 0);
    await saveEntry(db, 'old', { text: 'старое', photoIds: [p.id] }, 0);
    await saveEntry(db, 'new', { text: 'недавнее' }, 0);
    await moveToTrash(db, 'entries', 'old', 1000);
    await moveToTrash(db, 'entries', 'new', 20 * DAY);

    expect(await emptyOldTrash(db, 1000 + 30 * DAY)).toBe(1);
    expect((await listTrash(db)).map((t) => t.item.id)).toEqual(['new']);
    expect(await getPhoto(db, p.id)).toBeUndefined();
    expect(await db.get('deleted', 'entry:old')).toBeDefined();
    expect(await db.get('deleted', `photo:${p.id}`)).toBeDefined();
  });

  it('«удалить навсегда» из корзины', async () => {
    const db = await fresh();
    await saveThought(db, 't', { text: 'мысль' }, 1000);
    await finish(db, 'thoughts', 't', 1000);
    await moveToTrash(db, 'thoughts', 't', 2000);
    await removeForever(db, 'thoughts', 't', 3000);
    expect(await listTrash(db)).toEqual([]);
    expect(await db.get('deleted', 'thought:t')).toEqual({ key: 'thought:t', at: 3000 });
  });
});

describe('мысли', () => {
  it('текст и «откуда»; пустое «откуда» не хранится', async () => {
    const db = await fresh();
    await saveThought(db, 't', { text: 'Краткость — сестра таланта.', source: '  Чехов  ' }, 1000);
    await finish(db, 'thoughts', 't', 1000);
    expect((await listThoughts(db))[0]).toMatchObject({ text: 'Краткость — сестра таланта.', source: 'Чехов' });

    await saveThought(db, 't', { source: '' }, 2000);
    const t = (await listThoughts(db))[0]!;
    expect(t.source).toBeUndefined();
    expect(t.editedAt).toBe(2000);
  });

  it('одно «откуда» без текста — не мысль', async () => {
    const db = await fresh();
    expect((await saveThought(db, 't', { text: '', source: 'Сенека' }, 1000)).status).toBe('blank');
  });
});

describe('заметки к мысли', () => {
  async function withThought() {
    const db = await fresh();
    await saveThought(db, 't', { text: 'Пока мы откладываем жизнь, она проходит.', source: 'Сенека' }, 1000);
    await finish(db, 'thoughts', 't', 1000);
    return db;
  }

  it('заметки добавляются по порядку, мысль не помечается «изменено»', async () => {
    const db = await withThought();
    expect(await addNote(db, 't', '   ', 2000)).toBeNull();
    await addNote(db, 't', 'Перечитал сегодня.', 2000);
    await addNote(db, 't', 'Это не про спешку.\nА про то, чтобы не ждать.', 3000);
    const t = (await listThoughts(db))[0]!;
    expect(t.notes!.map((n) => n.text)).toEqual(['Перечитал сегодня.', 'Это не про спешку.\nА про то, чтобы не ждать.']);
    expect(t.updatedAt).toBe(3000);
    expect(t.editedAt).toBeUndefined();
  });

  it('правка заметки ставит «изменено»; пустой текст не сохраняется', async () => {
    const db = await withThought();
    const n = (await addNote(db, 't', 'черновая мысль', 2000))!;
    expect(await updateNote(db, 't', n.id, '', 3000)).toBe('kept-old');
    expect(await updateNote(db, 't', n.id, 'черновая мысль', 3000)).toBe('unchanged');
    expect(await updateNote(db, 't', n.id, 'додумал', 4000)).toBe('updated');
    expect((await listThoughts(db))[0]!.notes![0]).toMatchObject({ text: 'додумал', editedAt: 4000, createdAt: 2000 });
  });

  it('удалённую заметку можно вернуть на прежнее место', async () => {
    const db = await withThought();
    const a = (await addNote(db, 't', 'раз', 2000))!;
    await addNote(db, 't', 'два', 3000);
    const gone = (await deleteNote(db, 't', a.id, 4000))!;
    expect((await listThoughts(db))[0]!.notes!.map((n) => n.text)).toEqual(['два']);
    await restoreNote(db, 't', gone, 5000);
    expect((await listThoughts(db))[0]!.notes!.map((n) => n.text)).toEqual(['раз', 'два']);
  });

  it('недописанная заметка ждёт на этом устройстве, у каждой мысли своя', async () => {
    const db = await withThought();
    expect(await getNoteDraft(db, 't')).toBe('');
    await setNoteDraft(db, 't', 'начал писать');
    await setNoteDraft(db, 'other', 'про другую');
    expect(await getNoteDraft(db, 't')).toBe('начал писать');
    expect(await getNoteDraft(db, 'other')).toBe('про другую');
    // В мысль черновик не попадает — синхронизация его не увидит.
    expect((await listThoughts(db))[0]!.notes).toBeUndefined();
    await setNoteDraft(db, 't', '  ');
    expect(await getNoteDraft(db, 't')).toBe('');
    expect(await db.get('settings', 'note-draft:t')).toBeUndefined();
  });

  it('мысль ушла из корзины насовсем — её недописанная заметка тоже', async () => {
    const db = await withThought();
    await setNoteDraft(db, 't', 'начал писать');
    await moveToTrash(db, 'thoughts', 't', 2000);
    expect(await getNoteDraft(db, 't')).toBe('начал писать');
    await removeForever(db, 'thoughts', 't', 3000);
    expect(await getNoteDraft(db, 't')).toBe('');
  });

  it('правка самой мысли не теряет заметки', async () => {
    const db = await withThought();
    await addNote(db, 't', 'заметка', 2000);
    await saveThought(db, 't', { source: 'Сенека, «Письма к Луцилию»' }, 3000);
    expect((await listThoughts(db))[0]!.notes).toHaveLength(1);
  });
});

describe('настройки устройства', () => {
  it('значение по умолчанию и сохранение', async () => {
    const db = await fresh();
    expect(await getSetting(db, 'mode', 'scroll')).toBe('scroll');
    await setSetting(db, 'mode', 'pages');
    expect(await getSetting(db, 'mode', 'scroll')).toBe('pages');
  });
});

describe('новые id', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('id — UUID v4 и не повторяются', () => {
    const a = newId();
    expect(a).toMatch(UUID);
    expect(newId()).not.toBe(a);
  });

  it('работают и без crypto.randomUUID (по Wi-Fi без https его нет)', () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true, writable: true });
    try {
      const ids = new Set(Array.from({ length: 50 }, () => newId()));
      expect(ids.size).toBe(50);
      for (const id of ids) expect(id).toMatch(UUID);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true, writable: true });
    }
  });
});
