// Поле ввода внизу, как в Telegram (spec §3.2). Mac: Enter — «Готово», Shift+Enter — новая строка.
// iPhone: клавиша ввода — новая строка, «Готово» — галочка (на экранной клавиатуре нет Shift+Enter).
// Пишет в дневник (с фото), в «Мысли» (когда начинаешь писать, над полем появляется строка «Откуда») или
// заметку к открытой мысли (spec §3.5).
// В режиме страниц поле на месте, но невидимо: ручка и «Изменить» ставят в него курсор прямо в обработчике
// нажатия — только так iPhone показывает клавиатуру. Следом книга переключается на ленту.

import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { editorStamp } from '../core/dates';
import {
  addPhotoFiles, busyPhotos, cancelEdit, composePhotos, editing, fieldKind, photos, removeComposePhoto, send, setSource, setText, source, text,
} from '../state/diary';
import { doneWriting } from '../state/reading';
import { focusComposer, setComposerInput } from '../state/ui';
import { IconCheck, IconPen, IconPhoto, IconX } from '../ui/icons';

const hardKeys = matchMedia('(hover: hover) and (pointer: fine)');

const PLACEHOLDER = { entry: 'Написать…', thought: 'Записать мысль…', note: 'Написать о ней…' } as const;
const LABEL = { entry: 'Новая запись', thought: 'Новая мысль', note: 'Заметка к мысли' } as const;
const EDIT_LABEL = { entry: 'Изменение записи', thought: 'Изменение мысли', note: 'Изменение заметки' } as const;

export function Composer({ hidden = false }: { hidden?: boolean }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLElement>(null);
  const [focused, setFocused] = useState(false);

  const ed = editing.value;
  const kind = fieldKind.value;
  const value = text.value;
  const src = source.value;
  const ph = kind === 'entry' ? composePhotos.value : [];
  const busy = kind === 'entry' ? busyPhotos.value : 0;
  const all = photos.value;
  const can = (value.trim() !== '' || ph.length > 0) && busy === 0;
  // «Откуда» — когда начинаешь писать мысль или правишь её.
  const withSource = kind === 'thought' && (!!ed || focused || value.trim() !== '' || src.trim() !== '');

  function grow(): void {
    const el = ta.current;
    if (!el) return;
    const vv = window.visualViewport;
    const max = Math.round((vv ? vv.height : innerHeight) * 0.42);
    el.style.height = 'auto';
    const h = Math.min(el.scrollHeight + 2, max);
    el.style.height = Math.max(44, h) + 'px';
    el.style.overflowY = el.scrollHeight + 2 > max ? 'auto' : 'hidden';
    el.style.borderRadius = h > 50 ? '18px' : '22px';
  }

  useEffect(() => {
    setComposerInput(ta.current);
    return () => setComposerInput(null);
  }, []);

  // Текст мог смениться не от набора: черновик, правка, отправка.
  useLayoutEffect(grow, [value]);

  // «Изменить» из меню — курсор в поле, в конец текста.
  useEffect(() => {
    if (ed) focusComposer();
  }, [ed?.id]);

  // Предел высоты поля зависит от места над клавиатурой: пересчитать, когда она открылась или закрылась.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let h = vv.height;
    const on = () => {
      if (Math.abs(vv.height - h) < 1) return;
      h = vv.height;
      grow();
    };
    vv.addEventListener('resize', on);
    return () => vv.removeEventListener('resize', on);
  }, []);

  function onKeyDown(ev: KeyboardEvent): void {
    if (ev.key !== 'Enter' || ev.isComposing || ev.keyCode === 229) return;
    if (ev.metaKey || ev.ctrlKey || (hardKeys.matches && !ev.shiftKey && !ev.altKey)) {
      ev.preventDefault();
      if (can) void send();
    }
  }

  // Enter в «Откуда»: на Mac — «Готово», если есть что отправить; иначе (и на iPhone) — к тексту мысли.
  function onSourceKey(ev: KeyboardEvent): void {
    if (ev.key !== 'Enter' || ev.isComposing || ev.keyCode === 229) return;
    ev.preventDefault();
    focusComposer();
    if (hardKeys.matches && can) void send();
  }

  // Строка «Откуда» видна, пока фокус в поле ввода. Фокус переходит между полями через миг без фокуса —
  // не прячем строку в этот миг, иначе нажатие на неё уйдёт мимо.
  function onFocusOut(): void {
    setTimeout(() => setFocused(!!box.current?.contains(document.activeElement)), 150);
  }

  function onPaste(ev: ClipboardEvent): void {
    if (kind !== 'entry') return;
    const files = [...(ev.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    ev.preventDefault();
    void addPhotoFiles(files);
  }

  // Нажатие на кнопку не забирает фокус у поля: клавиатура не прячется, как в Telegram.
  const keepFocus = (ev: Event) => ev.preventDefault();

  return (
    <section
      class="composer"
      ref={box}
      aria-label={ed ? EDIT_LABEL[kind] : LABEL[kind]}
      aria-hidden={hidden || undefined}
      onFocusIn={() => setFocused(true)}
      onFocusOut={onFocusOut}
    >
      <div class="c-inner">
        {ed && (
          <div class="c-bar">
            <IconPen />
            <span>
              Изменение · <b>{editorStamp(ed.at)}</b>
            </span>
            <button
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => {
                void cancelEdit();
                doneWriting({ id: ed.id });
              }}
            >
              Отменить
            </button>
          </div>
        )}
        {(ph.length > 0 || busy > 0) && (
          <div class="c-photos">
            {ph.map((id) => (
              <div class="c-photo" key={id}>
                {all.get(id) && <img src={all.get(id)!.url} alt="" />}
                <button class="x" aria-label="Убрать фото" onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => void removeComposePhoto(id)}>
                  <IconX />
                </button>
              </div>
            ))}
            {Array.from({ length: busy }, (_, i) => (
              <div class="c-photo busy" key={'busy' + i} aria-label="Фото сжимается" />
            ))}
          </div>
        )}
        {withSource && (
          <input
            class="c-src"
            placeholder="Откуда: человек, книга, место"
            aria-label="Откуда"
            autocomplete="off"
            autocapitalize="sentences"
            enterkeyhint={hardKeys.matches ? 'done' : 'next'}
            tabIndex={hidden ? -1 : undefined}
            value={src}
            onInput={(ev) => setSource(ev.currentTarget.value)}
            onKeyDown={onSourceKey}
          />
        )}
        <div class={'c-row' + (kind === 'entry' ? '' : ' no-photo')}>
          {kind === 'entry' && (
            <button class="c-btn" aria-label="Добавить фото" tabIndex={hidden ? -1 : undefined} onClick={() => fileIn.current?.click()}>
              <IconPhoto />
            </button>
          )}
          <textarea
            ref={ta}
            class="c-text"
            rows={1}
            placeholder={PLACEHOLDER[kind]}
            aria-label={kind === 'entry' ? 'Текст записи' : kind === 'thought' ? 'Текст мысли' : 'Текст заметки'}
            tabIndex={hidden ? -1 : undefined}
            autocapitalize="sentences"
            value={value}
            onInput={(ev) => setText(ev.currentTarget.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
          <button
            class="c-btn c-done"
            aria-label="Готово"
            tabIndex={hidden ? -1 : undefined}
            disabled={!can}
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            onClick={() => {
              // Отправил мысль из «Откуда» — курсор обратно в текст: следующая мысль начинается с него.
              if (document.activeElement?.classList.contains('c-src')) focusComposer();
              void send();
            }}
          >
            <IconCheck />
          </button>
        </div>
      </div>
      <input
        ref={fileIn}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(ev) => {
          const files = [...(ev.currentTarget.files ?? [])];
          ev.currentTarget.value = '';
          if (files.length) void addPhotoFiles(files);
        }}
      />
    </section>
  );
}
