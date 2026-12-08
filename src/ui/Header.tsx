import { bookScrolled, hideKeyboard, moreOpen } from '../state/ui';
import { IconMore } from './icons';

export function Header() {
  return (
    <header class={'top' + (bookScrolled.value ? ' lined' : '')}>
      <h1 class="top-title">Дневник</h1>
      <div class="spacer" />
      <button class="icon-btn" aria-label="Ещё" aria-haspopup="dialog" onClick={() => {
          hideKeyboard();
          moreOpen.value = true;
        }}>
        <IconMore />
      </button>
    </header>
  );
}
