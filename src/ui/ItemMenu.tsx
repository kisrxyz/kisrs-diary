// Меню записи у точки нажатия, как в Telegram: долгое нажатие (iPhone) или правая кнопка (Mac).

import { useLayoutEffect, useRef } from 'preact/hooks';
import { entries, startEdit, trashEntry } from '../state/diary';
import { startWriting } from '../state/reading';
import { showToast } from '../state/toast';
import { focusComposer, menuAt } from '../state/ui';
import { copyText } from './clipboard';

export function ItemMenu() {
  const m = menuAt.value;
  const pop = useRef<HTMLDivElement>(null);

  // Координаты нажатия считаются от видимой части экрана, а меню (position: fixed) — от страницы. Пока открыта
  // клавиатура, Safari сдвигает видимую часть вниз по странице — прибавляем этот сдвиг. Меню не выходит за видимую часть.
  useLayoutEffect(() => {
    const el = pop.current;
    if (!m || !el) return;
    const vv = window.visualViewport;
    const ox = vv?.offsetLeft ?? 0;
    const oy = vv?.offsetTop ?? 0;
    const w = vv?.width ?? innerWidth;
    const h = vv?.height ?? innerHeight;
    const r = el.getBoundingClientRect();
    const left = Math.min(Math.max(8, m.x - r.width / 2), w - r.width - 8);
    let top = m.y + 14;
    if (top + r.height > h - 12) top = Math.max(8, m.y - r.height - 14);
    el.style.left = Math.round(ox + left) + 'px';
    el.style.top = Math.round(oy + top) + 'px';
  }, [m]);

  if (!m) return null;
  const e = entries.value.find((x) => x.id === m.id);
  if (!e) return null;
  const close = () => (menuAt.value = null);

  return (
    <>
      <div class="scrim" onClick={close} onContextMenu={(ev) => (ev.preventDefault(), close())} />
      <div class="pop" role="menu" ref={pop} style={{ left: 0, top: 0 }}>
        {/* Курсор в поле — сразу в обработчике нажатия: иначе iPhone не покажет клавиатуру. В режиме страниц
            книга на время правки переходит в ленту, на эту запись. */}
        <button role="menuitem" onClick={() => (close(), startEdit(e.id), startWriting({ id: e.id }), focusComposer())}>
          Изменить
        </button>
        {e.text && (
          <button
            role="menuitem"
            onClick={() => {
              close();
              copyText(e.text).then(
                () => showToast('Скопировано'),
                () => showToast('Не получилось скопировать'),
              );
            }}
          >
            Копировать
          </button>
        )}
        <button role="menuitem" class="danger" onClick={() => (close(), void trashEntry(e.id))}>
          Удалить
        </button>
      </div>
    </>
  );
}
