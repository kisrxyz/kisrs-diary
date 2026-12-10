import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { Composer } from './features/Composer';
import { Feed } from './features/Feed';
import { edgeAt, PagerBar, usePaging } from './features/Pages';
import { ThoughtPage, ThoughtsFeed } from './features/Thoughts';
import { cancelEdit, closeThought, editing, entries, loadError, openThought, photos, ready, thoughts } from './state/diary';
import { book as bookName, doneWriting, startWriting, takePending, thoughtOpen, view, writing } from './state/reading';
import { textSize } from './state/theme';
import { bookScrolled, closeOverlays, focusComposer, hideKeyboard, menuAt, openSearch } from './state/ui';
import { isStuck, layoutPages, leavePages, onBookScrolled, returnTo, reveal, setBook, spreadOn, toBottom } from './ui/book';
import { BookMenu, Header } from './ui/Header';
import { ItemMenu } from './ui/ItemMenu';
import { MoreSheet } from './ui/MoreSheet';
import { PhotoViewer } from './ui/PhotoViewer';
import { SearchPanel } from './ui/Search';
import { SyncPanel } from './ui/SyncPanel';
import { TocSheet } from './ui/TocSheet';
import { Toast } from './ui/Toast';
import { TrashPanel } from './ui/TrashPanel';

const LONG_PRESS_MS = 450;
const touchOnly = matchMedia('(hover: none)');

export function App() {
  if (loadError.value) return <div class="fatal">{loadError.value}</div>;
  if (!ready.value) return null;
  return <Diary />;
}

function Diary() {
  const shell = useRef<HTMLDivElement>(null);
  const book = useRef<HTMLElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const v = view.value;
  const spread = spreadOn.value;
  const open = thoughtOpen.value;
  const b = bookName.value;
  useFrame(shell, book, flow);
  useView(book);
  useItemMenu(book);
  usePaging(book);
  useShortcuts();
  const paging = v === 'pages';
  return (
    <>
      <div class={'shell' + (paging ? ' paging' : '') + (paging && spread ? ' spread' : '')} ref={shell}>
        <Header />
        <div class="stage">
          <main class={'book ' + v + (paging && spread ? ' spread' : '')} ref={book}>
            <div class="clip">
              <div class={'flow' + (open ? ' thread' : b === 'thoughts' ? ' thoughts' : '')} ref={flow}>
                {open ? <ThoughtPage id={open} /> : b === 'thoughts' ? <ThoughtsFeed /> : <Feed />}
                <div class="end" />
              </div>
            </div>
          </main>
          <Toast />
        </div>
        <Composer hidden={paging} />
        {paging && <PagerBar />}
      </div>
      <ItemMenu />
      <BookMenu />
      <TocSheet />
      <SearchPanel />
      <MoreSheet />
      <TrashPanel />
      <PhotoViewer />
      <SyncPanel />
    </>
  );
}

/**
 * Лента или страницы. После смены вида или книги, правки, синхронизации, нового фото или размера текста страницы
 * раскладываются заново, и книга остаётся на той же записи. Куда встать после смены, говорит state/reading (takePending).
 */
function useView(book: { current: HTMLElement | null }): void {
  const v = view.value;
  const list = entries.value;
  const ths = thoughts.value;
  const ph = photos.value;
  const b = bookName.value;
  const open = thoughtOpen.value;
  const size = textSize.value;
  useLayoutEffect(() => {
    const at = takePending();
    if (v === 'pages') {
      book.current!.scrollTop = 0;
      layoutPages(at);
    } else {
      leavePages();
      if (at) reveal(at, 'instant');
    }
  }, [v, list, ths, ph, b, open, size]);
}

/**
 * Рамка приложения на iPhone. Страница не прокручивается — только лента внутри рамки, поэтому прокрутка
 * ничего не пересчитывает. Когда открывается клавиатура, Safari сам сдвигает видимую область так, что низ
 * страницы встаёт на клавиатуру, — плавно, вместе с ней. Поэтому рамку не двигаем: поле ввода внизу рамки
 * поднимается с клавиатурой, шапка на это время уходит за верх экрана. Подправляем рамку, только если низ
 * видимой области оказался выше низа страницы (тогда поле спряталось бы под клавиатурой).
 */
function useFrame(shell: { current: HTMLDivElement | null }, book: { current: HTMLElement | null }, flow: { current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const frame = shell.current!;
    const list = book.current!;
    setBook(list, flow.current);
    if (view.peek() === 'scroll') toBottom();

    // Лента у низа остаётся у низа, когда рамка меняет высоту (клавиатура, поле ввода выросло).
    // Страницы раскладываются заново под новый размер (поворот, окно на Mac).
    const onScroll = () => {
      if (view.peek() !== 'scroll') return;
      onBookScrolled();
      bookScrolled.value = list.scrollTop > 4;
    };
    list.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(() => {
      if (view.peek() === 'pages') layoutPages();
      else if (isStuck()) toBottom();
    });
    ro.observe(list);

    const vv = window.visualViewport;
    let lastH = -1;
    const fit = () => {
      if (!vv || vv.scale > 1.01) return; // увеличение щипком — не клавиатура
      const full = document.documentElement.clientHeight;
      const kb = full - vv.height > 80;
      const bottom = Math.round(vv.offsetTop + vv.height);
      const h = kb && bottom < full - 1 ? bottom : 0;
      if (h !== lastH) {
        lastH = h;
        frame.style.height = h ? h + 'px' : '';
      }
      frame.classList.toggle('kb', kb);
    };
    fit();
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);

    // iOS при открытой клавиатуре даёт потянуть всю страницу за шапку или поле ввода — рамка бы ездила.
    // Тянуть можно только то, что само прокручивается: ленту, длинный текст в поле, ряд фото.
    const guard = (ev: TouchEvent) => {
      const t = ev.target as Element;
      if (t.closest('.book, .c-photos')) return;
      const ta = t.closest('textarea');
      if (ta && ta.scrollHeight > ta.clientHeight) return;
      if (ev.cancelable) ev.preventDefault();
    };
    frame.addEventListener('touchmove', guard, { passive: false });

    return () => {
      setBook(null, null);
      list.removeEventListener('scroll', onScroll);
      ro.disconnect();
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      frame.removeEventListener('touchmove', guard);
    };
  }, []);
}

/** Меню записи: долгое нажатие на iPhone, правая кнопка на Mac. После долгого нажатия «клик» не срабатывает. */
function useItemMenu(ref: { current: HTMLElement | null }): void {
  useEffect(() => {
    const book = ref.current!;
    let x = 0;
    let y = 0;
    let timer = 0;
    let fired = false;
    let suppressUntil = 0;
    const itemAt = (ev: Event) => (ev.target as Element | null)?.closest<HTMLElement>('[data-menu]') ?? null;
    // data-menu: «entry:<id>», «thought:<id>» или «note:<id>».
    const open = (el: HTMLElement, px: number, py: number) => {
      const [kind, id] = el.dataset.menu!.split(':') as ['entry' | 'thought' | 'note', string];
      menuAt.value = { kind, id, x: px, y: py };
    };

    // Набирал текст, когда коснулся ленты: к нажатию iOS уже уберёт фокус с поля, поэтому запоминаем сейчас.
    let typedAtTouch = false;
    const onStart = (ev: TouchEvent) => {
      typedAtTouch = !!document.activeElement?.closest('.composer');
      const t = ev.touches[0]!;
      x = t.clientX;
      y = t.clientY;
      clearTimeout(timer);
      fired = false;
      const it = itemAt(ev);
      if (it && ev.touches.length === 1)
        timer = window.setTimeout(() => {
          fired = true;
          open(it, x, y);
          navigator.vibrate?.(8);
        }, LONG_PRESS_MS);
    };
    const onMove = (ev: TouchEvent) => {
      const t = ev.touches[0]!;
      if (Math.abs(t.clientX - x) > 10 || Math.abs(t.clientY - y) > 10) clearTimeout(timer);
    };
    const onEnd = () => {
      clearTimeout(timer);
      if (fired) {
        fired = false;
        suppressUntil = Date.now() + LONG_PRESS_MS;
      }
    };
    const onCancel = () => clearTimeout(timer);
    const onContext = (ev: MouseEvent) => {
      const it = itemAt(ev);
      if (!it) return;
      ev.preventDefault();
      open(it, ev.clientX, ev.clientY);
    };
    const onClick = (ev: MouseEvent) => {
      if (Date.now() < suppressUntil) {
        ev.stopPropagation();
        ev.preventDefault();
      }
    };
    // Как в Telegram: нажатие на ленту прячет клавиатуру. Нажатие на мысль в списке открывает её страницу
    // (в режиме страниц — если не у края: там листание).
    const onBookClick = (ev: MouseEvent) => {
      const t = ev.target as Element;
      // На телефоне первое касание при открытой клавиатуре только прячет её — мысль под пальцем не открывается.
      const typing = touchOnly.matches && typedAtTouch;
      typedAtTouch = false;
      if (!t.closest('button')) hideKeyboard();
      if (typing) return;
      const card = t.closest<HTMLElement>('[data-open]');
      if (!card || ev.defaultPrevented || edgeAt(ev.clientX, book)) return;
      if (String(getSelection() ?? '').length) return; // на Mac выделял текст мысли
      openThought(card.dataset.open!, returnTo(card.dataset.open!));
    };

    book.addEventListener('touchstart', onStart, { passive: true });
    book.addEventListener('touchmove', onMove, { passive: true });
    book.addEventListener('touchend', onEnd, { passive: true });
    book.addEventListener('touchcancel', onCancel, { passive: true });
    book.addEventListener('contextmenu', onContext);
    book.addEventListener('click', onBookClick);
    document.addEventListener('click', onClick, true);
    return () => {
      clearTimeout(timer);
      book.removeEventListener('touchstart', onStart);
      book.removeEventListener('touchmove', onMove);
      book.removeEventListener('touchend', onEnd);
      book.removeEventListener('touchcancel', onCancel);
      book.removeEventListener('contextmenu', onContext);
      book.removeEventListener('click', onBookClick);
      document.removeEventListener('click', onClick, true);
    };
  }, []);
}

/** Mac: Esc — закрыть открытое, отменить правку или вернуться к страницам; ⌘N — писать; ⌘F — поиск. */
function useShortcuts(): void {
  useEffect(() => {
    const on = (ev: KeyboardEvent) => {
      const cmd = (ev.metaKey || ev.ctrlKey) && !ev.shiftKey && !ev.altKey;
      if (ev.key === 'Escape') {
        if (closeOverlays()) ev.preventDefault();
        else if (editing.value) {
          ev.preventDefault();
          const id = editing.value.id;
          void cancelEdit();
          doneWriting({ id });
        } else if (writing.value) {
          ev.preventDefault();
          doneWriting(null);
        } else if (thoughtOpen.value) {
          // На странице мысли: из поля — просто убрать фокус, иначе — обратно к списку.
          ev.preventDefault();
          if ((ev.target as Element | null)?.closest?.('input, textarea')) hideKeyboard();
          else void closeThought();
        }
      } else if (cmd && ev.key.toLowerCase() === 'n') {
        ev.preventDefault();
        closeOverlays();
        startWriting('end');
        focusComposer();
      } else if (cmd && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        openSearch();
      }
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);
}
