// Поле ввода внизу, как в Telegram (spec §3.2). Mac: Enter — «Готово», Shift+Enter — новая строка.
// iPhone: клавиша ввода — новая строка, «Готово» — галочка (на экранной клавиатуре нет Shift+Enter).
// В режиме страниц поле на месте, но невидимо: ручка и «Изменить» ставят в него курсор прямо в обработчике
// нажатия — только так iPhone показывает клавиатуру. Следом книга переключается на ленту.

import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { editorStamp } from '../core/dates';
import { addPhotoFiles, busyPhotos, cancelEdit, composePhotos, editing, photos, removeComposePhoto, send, setText, text } from '../state/diary';
import { doneWriting } from '../state/reading';
import { focusComposer, setComposerInput } from '../state/ui';
import { IconCheck, IconPen, IconPhoto, IconX } from '../ui/icons';

const hardKeys = matchMedia('(hover: hover) and (pointer: fine)');

export function Composer({ hidden = false }: { hidden?: boolean }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);

  const ed = editing.value;
  const value = text.value;
  const ph = composePhotos.value;
  const busy = busyPhotos.value;
  const all = photos.value;
  const can = (value.trim() !== '' || ph.length > 0) && busy === 0;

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

  function onPaste(ev: ClipboardEvent): void {
    const files = [...(ev.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    ev.preventDefault();
    void addPhotoFiles(files);
  }

  // Нажатие на кнопку не забирает фокус у поля: клавиатура не прячется, как в Telegram.
  const keepFocus = (ev: Event) => ev.preventDefault();

  return (
    <section class="composer" aria-label={ed ? 'Изменение записи' : 'Новая запись'} aria-hidden={hidden || undefined}>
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
        <div class="c-row">
          <button class="c-btn" aria-label="Добавить фото" tabIndex={hidden ? -1 : undefined} onClick={() => fileIn.current?.click()}>
            <IconPhoto />
          </button>
          <textarea
            ref={ta}
            class="c-text"
            rows={1}
            placeholder="Написать…"
            aria-label="Текст записи"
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
            onClick={() => void send()}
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
