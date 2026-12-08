import { readMode, setReadMode, doneWriting, view, writing } from '../state/reading';
import { bookScrolled, hideKeyboard, moreOpen, openSearch, tocOpen } from '../state/ui';
import { anchor, currentMonth } from './book';
import { IconFeed, IconMore, IconPages, IconSearch, IconToc } from './icons';

/** Вверху: название книги, оглавление, поиск, «лента / страницы» и «Ещё» (spec §3.1). */
export function Header() {
  const v = view.value;
  // Пишешь из режима страниц — кнопка возвращает к страницам.
  const toPages = v === 'scroll';
  return (
    <header class={'top' + (bookScrolled.value && v === 'scroll' ? ' lined' : '')}>
      <h1 class="top-title">Дневник</h1>
      <div class="spacer" />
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
      <button class="icon-btn" aria-label="Поиск" aria-haspopup="dialog" onClick={openSearch}>
        <IconSearch />
      </button>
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
