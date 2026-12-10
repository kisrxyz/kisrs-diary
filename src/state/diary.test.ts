// @vitest-environment jsdom
// Поле ввода в обеих книгах: у дневника, «Мыслей» и каждой мысли свой черновик; правка, удаление и «Вернуть».

import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Diary = typeof import('./diary');
type Reading = typeof import('./reading');
type Toast = typeof import('./toast');

let d: Diary;
let r: Reading;
let toast: Toast;

beforeEach(async () => {
  // Каждый тест — с чистой базой и свежими модулями (сигналы — состояние модуля).
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  d = await import('./diary');
  r = await import('./reading');
  toast = await import('./toast');
  await d.init();
});

/** Подождать, пока поле ввода переключится (черновик читается из базы). */
const settle = () => new Promise((res) => setTimeout(res, 20));

async function type(text: string, source?: string) {
  d.setText(text);
  if (source !== undefined) d.setSource(source);
  await d.flushDraft();
}

describe('у каждой книги свой черновик', () => {
  it('дневник и «Мысли» не путают недописанное', async () => {
    await type('Сегодня в дневник');
    d.openBook('thoughts', null);
    await settle();
    expect(d.ctx.value.kind).toBe('thought');
    expect(d.text.value).toBe('');

    await type('Делай медленно', 'тренер');
    d.openBook('diary', null);
    await settle();
    expect(d.text.value).toBe('Сегодня в дневник');
    expect(d.source.value).toBe('');

    d.openBook('thoughts', null);
    await settle();
    expect([d.text.value, d.source.value]).toEqual(['Делай медленно', 'тренер']);
    expect(d.thoughts.value).toEqual([]); // черновик в книге не виден
  });

  it('мысль встаёт в «Мысли» с «откуда», дневник не трогает', async () => {
    d.openBook('thoughts', null);
    await settle();
    await type('Краткость — сестра таланта.', ' Чехов ');
    await d.send();
    expect(d.thoughts.value).toHaveLength(1);
    expect(d.thoughts.value[0]).toMatchObject({ text: 'Краткость — сестра таланта.', source: 'Чехов' });
    expect(d.thoughts.value[0]!.draft).toBeUndefined();
    expect(d.entries.value).toEqual([]);
    expect([d.text.value, d.source.value]).toEqual(['', '']);
  });
});

async function oneThought(text = 'Пока мы откладываем жизнь, она проходит.') {
  d.openBook('thoughts', null);
  await settle();
  await type(text, 'Сенека');
  await d.send();
  return d.thoughts.value.find((t) => t.text === text)!.id;
}

describe('страница мысли и заметки', () => {
  it('заметка пишется к открытой мысли; недописанная ждёт именно у неё', async () => {
    const a = await oneThought('Первая');
    const b = await oneThought('Вторая');

    d.openThought(a, null);
    await settle();
    expect(r.thoughtOpen.value).toBe(a);
    expect(d.ctx.value).toEqual({ kind: 'note', thoughtId: a });
    await type('Про первую, не дописал');

    await d.closeThought();
    expect(d.ctx.value.kind).toBe('thought');
    expect(d.text.value).toBe('');

    d.openThought(b, null);
    await settle();
    expect(d.text.value).toBe('');
    await type('О второй');
    await d.send();
    expect(d.findThought(b)!.notes!.map((n) => n.text)).toEqual(['О второй']);

    await d.closeThought();
    d.openThought(a, null);
    await settle();
    expect(d.text.value).toBe('Про первую, не дописал');
  });

  it('правка мысли с её страницы: поле мысли с «откуда», потом снова заметка', async () => {
    const a = await oneThought();
    d.openThought(a, null);
    await settle();
    await type('начал заметку');

    d.startEdit('thought', a);
    expect(d.fieldKind.value).toBe('thought');
    expect([d.text.value, d.source.value]).toEqual(['Пока мы откладываем жизнь, она проходит.', 'Сенека']);
    d.setText('Пока откладываем жизнь, она проходит.');
    d.setSource('Сенека, письма');
    await d.send();

    expect(d.findThought(a)).toMatchObject({ text: 'Пока откладываем жизнь, она проходит.', source: 'Сенека, письма' });
    expect(d.findThought(a)!.editedAt).toBeDefined();
    expect(d.editing.value).toBeNull();
    expect(d.fieldKind.value).toBe('note');
    expect(d.text.value).toBe('начал заметку');
  });

  it('правка заметки ставит «изменено»', async () => {
    const a = await oneThought();
    d.openThought(a, null);
    await settle();
    await type('черновая');
    await d.send();
    const n = d.findThought(a)!.notes![0]!;
    d.startEdit('note', n.id, a);
    d.setText('додумал');
    await d.send();
    expect(d.findThought(a)!.notes![0]).toMatchObject({ id: n.id, text: 'додумал' });
    expect(d.findThought(a)!.notes![0]!.editedAt).toBeDefined();
  });

  it('удалённую заметку возвращает тост', async () => {
    const a = await oneThought();
    d.openThought(a, null);
    await settle();
    await type('раз');
    await d.send();
    const n = d.findThought(a)!.notes![0]!;
    await d.removeNote(a, n.id);
    expect(d.findThought(a)!.notes).toEqual([]);
    expect(toast.toast.value?.text).toBe('Заметка удалена');
    toast.toast.value!.run!();
    await settle();
    expect(d.findThought(a)!.notes!.map((x) => x.text)).toEqual(['раз']);
  });
});

describe('удаление мысли', () => {
  it('с открытой страницы — в корзину, страница закрывается; «Вернуть» ставит обратно', async () => {
    const a = await oneThought();
    d.openThought(a, null);
    await settle();
    await d.trashThought(a);
    expect(r.thoughtOpen.value).toBeNull();
    expect(d.ctx.value.kind).toBe('thought');
    expect(d.thoughts.value).toEqual([]);
    expect(toast.toast.value?.text).toBe('Мысль в корзине');

    toast.toast.value!.run!();
    await settle();
    expect(d.thoughts.value.map((t) => t.id)).toEqual([a]);
  });

  it('вернул запись дневника, глядя в «Мысли», — открывается дневник', async () => {
    await type('запись');
    await d.send();
    const id = d.entries.value[0]!.id;
    await d.trashEntry(id);
    const undo = toast.toast.value!.run!;
    d.openBook('thoughts', null);
    await settle();
    undo();
    await settle();
    expect(r.book.value).toBe('diary');
    expect(d.entries.value.map((e) => e.id)).toEqual([id]);
    expect(d.flashId.value).toBe(id);
  });
});
