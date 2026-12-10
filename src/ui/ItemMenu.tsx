// Меню записи, мысли или заметки у точки нажатия, как в Telegram: долгое нажатие (iPhone) или правая кнопка (Mac).

import { useLayoutEffect, useRef } from 'preact/hooks';
import type { Thought } from '../core/types';
import { findItem, removeNote, startEdit, trashEntry, trashThought } from '../state/diary';
import { startWriting, thoughtOpen } from '../state/reading';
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
  const found = findItem(m.kind, m.id, m.kind === 'note' ? (thoughtOpen.value ?? undefined) : undefined);
  if (!found) return null;
  const { item, thought } = found;
  const close = () => (menuAt.value = null);
  // Мысль копируется вместе с «откуда».
  const src = m.kind === 'thought' ? (item as Thought).source : undefined;
  const copy = item.text + (src ? `\n— ${src}` : '');

  return (
    <>
      <div class="scrim" onClick={close} onContextMenu={(ev) => (ev.preventDefault(), close())} />
      <div class="pop" role="menu" ref={pop} style={{ left: 0, top: 0 }}>
        {/* Курсор в поле — сразу в обработчике нажатия: иначе iPhone не покажет клавиатуру. В режиме страниц
            книга на время правки переходит в ленту, на эту запись. */}
        <button
          role="menuitem"
          onClick={() => {
            close();
            startEdit(m.kind, m.id, thought?.id);
            startWriting({ id: m.id });
            focusComposer();
          }}
        >
          Изменить
        </button>
        {item.text && (
          <button
            role="menuitem"
            onClick={() => {
              close();
              copyText(copy).then(
                () => showToast('Скопировано'),
                () => showToast('Не получилось скопировать'),
              );
            }}
          >
            Копировать
          </button>
        )}
        <button
          role="menuitem"
          class="danger"
          onClick={() => {
            close();
            if (m.kind === 'entry') void trashEntry(m.id);
            else if (m.kind === 'thought') void trashThought(m.id);
            else if (thought) void removeNote(thought.id, m.id);
          }}
        >
          Удалить
        </button>
      </div>
    </>
  );
}
