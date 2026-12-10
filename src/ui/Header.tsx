import { countLabel, ENTRY_FORMS, THOUGHT_FORMS } from '../core/dates';
import { closeThought, entries, openBook, thoughts } from '../state/diary';
import { book, readMode, setReadMode, doneWriting, thoughtOpen, view, writing, type BookName } from '../state/reading';
import { bookMenuAt, bookScrolled, hideKeyboard, moreOpen, openSearch, tocOpen } from '../state/ui';
import { anchor, currentMonth } from './book';
import { IconBack, IconChevronDown, IconFeed, IconMore, IconPages, IconSearch, IconToc } from './icons';

const NAMES: Record<BookName, string> = { diary: 'Дневник', thoughts: 'Мысли' };

/**
 * Вверху: название книги (по нему переключаешься на другую), оглавление (только у дневника), поиск,
 * «лента / страницы» и «Ещё» (spec §3.1). На странице мысли вместо названия — «‹ Мысли».
 */
export function Header() {
  const v = view.value;
  const inThought = !!thoughtOpen.value;
  const b = book.value;
  // Пишешь из режима страниц — кнопка возвращает к страницам.
  const toPages = v === 'scroll';
  return (
    <header class={'top' + (bookScrolled.value && v === 'scroll' ? ' lined' : '')}>
      {inThought ? (
        <button class="back" onClick={() => void closeThought()}>
          <IconBack />
          Мысли
        </button>
      ) : (
        <h1 class="book-title">
          <button
            class="book-switch"
            aria-haspopup="menu"
            aria-expanded={!!bookMenuAt.value}
            onClick={(ev) => {
              hideKeyboard();
              const r = ev.currentTarget.getBoundingClientRect();
              bookMenuAt.value = { x: r.left, y: r.bottom };
            }}
          >
            {NAMES[b]}
            <IconChevronDown />
          </button>
        </h1>
      )}
      <div class="spacer" />
      {b === 'diary' && (
        <button
          class="icon-btn"
          aria-label="Оглавление"
          aria-haspopup="dialog"
          onClick={() => {
            hideKeyboard();
            tocOpen.value = { current: currentMonth() };
          }}
        >
          <IconToc />
        </button>
      )}
      <button class="icon-btn" aria-label="Поиск" aria-haspopup="dialog" onClick={openSearch}>
        <IconSearch />
      </button>
      {!inThought && (
        <button
          class="icon-btn"
          aria-label={toPages ? 'Листать страницы' : 'Читать лентой'}
          onClick={() => {
            hideKeyboard();
            if (writing.value) doneWriting(null);
            else setReadMode(readMode.value === 'pages' ? 'scroll' : 'pages', anchor());
          }}
        >
          {toPages ? <IconPages /> : <IconFeed />}
        </button>
      )}
      <button
        class="icon-btn"
        aria-label="Ещё"
        aria-haspopup="dialog"
        onClick={() => {
          hideKeyboard();
          moreOpen.value = true;
        }}
      >
        <IconMore />
      </button>
    </header>
  );
}

/** Выбор книги: «Дневник · 14 записей», «Мысли · 5 мыслей». */
export function BookMenu() {
  const at = bookMenuAt.value;
  if (!at) return null;
  const close = () => (bookMenuAt.value = null);
  const go = (b: BookName) => {
    close();
    openBook(b, anchor());
  };
  const cur = book.value;
  return (
    <>
      <div class="scrim" onClick={close} />
      <div class="pop book-pop" role="menu" style={{ left: Math.max(8, at.x) + 'px', top: at.y + 4 + 'px' }}>
        <button role="menuitemradio" aria-checked={cur === 'diary'} onClick={() => go('diary')}>
          <span class="n">Дневник</span>
          <span class="c">{countLabel(entries.value.length, ENTRY_FORMS)}</span>
        </button>
        <button role="menuitemradio" aria-checked={cur === 'thoughts'} onClick={() => go('thoughts')}>
          <span class="n">Мысли</span>
          <span class="c">{countLabel(thoughts.value.length, THOUGHT_FORMS)}</span>
        </button>
      </div>
    </>
  );
}
