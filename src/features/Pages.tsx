// Режим «страницы» (spec §3.1): листаешь свайпом или нажатием у края страницы, на Mac ещё стрелками, трекпадом
// и колесом. Внизу номер страницы и месяц, справа ручка: она на время открывает ленту с полем ввода.

import { useEffect } from 'preact/hooks';
import { swipeFlip, wheelFlipper } from '../core/pages';
import { startWriting, view } from '../state/reading';
import { anyOverlay, focusComposer } from '../state/ui';
import { dragBy, dragEnd, flip, geometry, goToPage, pageState } from '../ui/book';
import { IconPen } from '../ui/icons';

export function PagerBar() {
  const ps = pageState.value;
  return (
    <div class="pager-bar">
      <span class="pager" aria-live="polite">
        {ps?.label ?? ''}
      </span>
      <button
        class="pen"
        aria-label="Написать"
        onClick={() => {
          // Курсор в поле — сразу в обработчике нажатия: иначе iPhone не покажет клавиатуру.
          startWriting('end');
          focusComposer();
        }}
      >
        <IconPen />
      </button>
    </div>
  );
}

const finePointer = matchMedia('(hover: hover) and (pointer: fine)');

/**
 * Нажатие у края листает: на телефоне — левая и правая четверти страницы, на Mac — поля листа (по тексту можно
 * спокойно щёлкать и выделять). −1 — назад, 1 — вперёд, 0 — не у края (или сейчас не страницы).
 */
export function edgeAt(clientX: number, book: HTMLElement): -1 | 0 | 1 {
  const g = geometry();
  if (!g || view.peek() !== 'pages') return 0;
  const r = book.getBoundingClientRect();
  const x = clientX - r.left;
  const [left, right] = finePointer.matches ? [g.sheetLeft + g.padX, g.sheetLeft + g.sheetW - g.padX] : [r.width * 0.28, r.width * 0.72];
  return x < left ? -1 : x > right ? 1 : 0;
}

/** Жесты, клавиши и колесо в режиме страниц. В ленте ничего не делает. */
export function usePaging(ref: { current: HTMLElement | null }): void {
  useEffect(() => {
    const book = ref.current!;
    const paging = () => view.peek() === 'pages';
    const wheel = wheelFlipper();

    let sx = 0;
    let sy = 0;
    let st = 0;
    let decided = false;
    let dragging = false;
    let multi = false;

    const onStart = (ev: TouchEvent) => {
      if (!paging()) return;
      if (ev.touches.length > 1) {
        // Второй палец — это увеличение, не листание.
        multi = true;
        if (dragging) dragEnd(0);
        dragging = false;
        return;
      }
      const t = ev.touches[0]!;
      sx = t.clientX;
      sy = t.clientY;
      st = ev.timeStamp;
      decided = false;
      dragging = false;
      multi = false;
    };
    const onMove = (ev: TouchEvent) => {
      if (!paging() || multi || ev.touches.length > 1) return;
      // Страница не прокручивается и не тянется — только листается.
      if (ev.cancelable) ev.preventDefault();
      const t = ev.touches[0]!;
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (!decided) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        decided = true;
        dragging = Math.abs(dx) > Math.abs(dy);
      }
      if (dragging) dragBy(dx);
    };
    const onEnd = (ev: TouchEvent) => {
      if (!paging()) return;
      if (ev.touches.length === 0) multi = false;
      if (!dragging) return;
      dragging = false;
      const t = ev.changedTouches[0]!;
      dragEnd(swipeFlip(t.clientX - sx, t.clientY - sy, ev.timeStamp - st, book.clientWidth));
    };
    const onCancel = () => {
      if (dragging) dragEnd(0);
      dragging = false;
    };

    const onClick = (ev: MouseEvent) => {
      if (!paging() || ev.defaultPrevented) return;
      if ((ev.target as Element).closest('button, a')) return;
      if (String(getSelection() ?? '').length) return;
      const d = edgeAt(ev.clientX, book);
      if (d) flip(d);
    };

    const onWheel = (ev: WheelEvent) => {
      if (!paging() || ev.ctrlKey) return; // ctrl + колесо — увеличение щипком на трекпаде
      ev.preventDefault();
      const k = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1;
      const d = wheel(ev.deltaX * k, ev.deltaY * k, ev.timeStamp);
      if (d) flip(d);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (!paging() || ev.metaKey || ev.ctrlKey || ev.altKey || anyOverlay()) return;
      const target = ev.target as Element | null;
      if (target?.closest?.('input, textarea, [contenteditable]')) return;
      // Пробел на кнопке в фокусе нажимает кнопку, а не листает.
      if (ev.key === ' ' && target?.closest?.('button')) return;
      const ps = pageState.peek();
      let to: number | null = null;
      const k = ev.key;
      if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !ev.shiftKey)) to = (ps?.page ?? 0) + 1;
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && ev.shiftKey)) to = (ps?.page ?? 0) - 1;
      else if (k === 'Home') to = 0;
      else if (k === 'End') to = (ps?.count ?? 1) - 1;
      if (to === null) return;
      ev.preventDefault();
      goToPage(to);
    };

    book.addEventListener('touchstart', onStart, { passive: true });
    book.addEventListener('touchmove', onMove, { passive: false });
    book.addEventListener('touchend', onEnd, { passive: true });
    book.addEventListener('touchcancel', onCancel, { passive: true });
    book.addEventListener('click', onClick);
    book.addEventListener('wheel', onWheel, { passive: false });
    document.addEventListener('keydown', onKey);
    return () => {
      book.removeEventListener('touchstart', onStart);
      book.removeEventListener('touchmove', onMove);
      book.removeEventListener('touchend', onEnd);
      book.removeEventListener('touchcancel', onCancel);
      book.removeEventListener('click', onClick);
      book.removeEventListener('wheel', onWheel);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
}
