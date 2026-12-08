// Поиск (spec §3.4): по тексту всех записей дневника; найденное — с датой, слово подсвечено.
// Нажал на результат — книга открывается на этом месте, запись мигает. Мыслей пока нет (этап 4) —
// когда появятся, здесь будет вторая группа.

import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { countLabel, ENTRY_FORMS, fullStamp } from '../core/dates';
import { MIN_QUERY, searchEntries } from '../core/search';
import { foldForSearch, typography } from '../core/text';
import { entries, flashId } from '../state/diary';
import { closeSearch, hideKeyboard, searchOpen, setSearchEls } from '../state/ui';
import { reveal } from './book';

const LIMIT = 100;

export function SearchPanel() {
  const open = searchOpen.value;
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const list = entries.value;
  const res = useMemo(() => (open ? searchEntries(list, q, LIMIT) : null), [open, q, list]);
  const short = foldForSearch(q.trim()).length < MIN_QUERY;

  useEffect(() => {
    setSearchEls(panel.current, input.current);
    return () => setSearchEls(null, null);
  }, []);

  // Клавиатура не закрывает конец списка: панель по высоте видимой части экрана.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = panel.current;
    if (!open || !vv || !el) return;
    const fit = () => {
      if (vv.scale > 1.01) return;
      el.style.height = Math.round(vv.height) + 'px';
      el.style.top = Math.round(vv.offsetTop) + 'px';
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
      el.style.height = '';
      el.style.top = '';
    };
  }, [open]);

  const go = (id: string) => {
    closeSearch();
    // Та же запись ещё мигает — сигнал не изменится, показываем сами.
    if (flashId.value === id) reveal({ id }, 'smooth');
    else flashId.value = id;
  };

  return (
    <section class="search" role="dialog" aria-label="Поиск" hidden={!open} ref={panel}>
      <form
        class="s-top"
        role="search"
        onSubmit={(ev) => {
          ev.preventDefault();
          hideKeyboard(); // «Найти» на клавиатуре iPhone — спрятать её и смотреть результаты
        }}
      >
        <input
          ref={input}
          class="s-in"
          type="search"
          placeholder="Слово или фраза"
          aria-label="Что найти"
          autocomplete="off"
          autocorrect="off"
          spellcheck={false}
          enterkeyhint="search"
          value={q}
          onInput={(ev) => setQ(ev.currentTarget.value)}
        />
        <button type="button" class="s-close" onClick={closeSearch}>
          Закрыть
        </button>
      </form>
      {/* Начал прокручивать результаты — клавиатура уходит, как в поиске на iPhone. */}
      <div class="s-list" onTouchMove={hideKeyboard}>
        <div class="s-inner">
          {!res || short ? (
            <p class="s-empty">Ищу по всем записям дневника</p>
          ) : res.total === 0 ? (
            <p class="s-empty">Ничего не нашлось</p>
          ) : (
            <>
              <h4 class="s-group">
                Дневник · {countLabel(res.total, ENTRY_FORMS)}
              </h4>
              {res.hits.map((h) => (
                <button key={h.id} class="res" onClick={() => go(h.id)}>
                  <span class="d">{fullStamp(h.at)}</span>
                  <span class="s">
                    {h.snippet.cutStart && '…'}
                    {typography(h.snippet.before)}
                    <mark>{h.snippet.match}</mark>
                    {typography(h.snippet.after)}
                    {h.snippet.cutEnd && '…'}
                  </span>
                </button>
              ))}
              {res.total > res.hits.length && (
                <p class="s-more">Показаны {countLabel(res.hits.length, ENTRY_FORMS)} из {res.total}, самые новые. Уточни запрос, чтобы найти остальные.</p>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
