// Поиск (spec §3.4): сразу по обеим книгам — по тексту записей, тексту мыслей, «откуда» и заметкам. Найденное — с датой,
// слово подсвечено. Нажал на результат — открывается это место (запись в дневнике или страница мысли), и оно мигает.

import { Fragment } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { countLabel, ENTRY_FORMS, fullStamp } from '../core/dates';
import { MIN_QUERY, searchEntries, searchThoughts, type ThoughtHit } from '../core/search';
import { foldForSearch, shorten, typography, type Snippet } from '../core/text';
import { entries, flashId, openBook, openThought, thoughts } from '../state/diary';
import { book, thoughtOpen } from '../state/reading';
import { closeSearch, hideKeyboard, searchOpen, setSearchEls } from '../state/ui';
import { anchor, reveal } from './book';

const LIMIT = 100;
const HIT_FORMS = ['совпадение', 'совпадения', 'совпадений'] as const;

export function SearchPanel() {
  const open = searchOpen.value;
  const panel = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const list = entries.value;
  const ths = thoughts.value;
  const res = useMemo(() => (open ? searchEntries(list, q, LIMIT) : null), [open, q, list]);
  const tres = useMemo(() => (open ? searchThoughts(ths, q, LIMIT) : null), [open, q, ths]);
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

  const flash = (id: string) => {
    // То же ещё мигает — сигнал не изменится, показываем сами.
    if (flashId.value === id) reveal({ id }, 'smooth');
    else flashId.value = id;
  };

  const goEntry = (id: string) => {
    closeSearch();
    if (book.value !== 'diary' || thoughtOpen.value) openBook('diary', anchor(), { id });
    flash(id);
  };

  const goThought = (h: ThoughtHit) => {
    closeSearch();
    if (thoughtOpen.value !== h.thoughtId) openThought(h.thoughtId, anchor(), h.kind === 'note' ? { id: h.id } : 'start');
    flash(h.id);
  };

  const none = !!res && !!tres && res.total === 0 && tres.total === 0;
  const diaryGroup = res && res.total > 0 && (
    <Fragment key="d">
      <h4 class="s-group">Дневник · {countLabel(res.total, ENTRY_FORMS)}</h4>
      {res.hits.map((h) => (
        <button key={h.id} class="res" onClick={() => goEntry(h.id)}>
          <span class="d">{fullStamp(h.at)}</span>
          <span class="s">
            <Marked s={h.snippet} />
          </span>
        </button>
      ))}
      {res.total > res.hits.length && (
        <p class="s-more">Показаны {countLabel(res.hits.length, ENTRY_FORMS)} из {res.total}, самые новые. Уточни запрос, чтобы найти остальные.</p>
      )}
    </Fragment>
  );
  const thoughtsGroup = tres && tres.total > 0 && (
    <Fragment key="t">
      <h4 class="s-group">Мысли и заметки · {countLabel(tres.total, HIT_FORMS)}</h4>
      {tres.hits.map((h) => (
        <button key={h.kind + h.id} class="res" onClick={() => goThought(h)}>
          <span class="d">{fullStamp(h.at)}</span>
          <span class={'s' + (h.kind === 'thought' ? ' q' : '')}>{h.snippet ? <Marked s={h.snippet} /> : typography(shorten(h.thoughtText, 120))}</span>
          {h.source && (
            <span class="from">
              — <Marked s={h.source} />
            </span>
          )}
          {h.kind === 'note' && <span class="from to">к мысли «{typography(shorten(h.thoughtText, 48))}»</span>}
        </button>
      ))}
      {tres.total > tres.hits.length && (
        <p class="s-more">Показаны {tres.hits.length} из {tres.total}, самые новые. Уточни запрос, чтобы найти остальные.</p>
      )}
    </Fragment>
  );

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
          {!res || !tres || short ? (
            <p class="s-empty">Ищу по дневнику, мыслям и заметкам</p>
          ) : none ? (
            <p class="s-empty">Ничего не нашлось</p>
          ) : (
            <>
              {/* Смотришь «Мысли» — они в результатах первыми. */}
              {book.value === 'thoughts' ? [thoughtsGroup, diaryGroup] : [diaryGroup, thoughtsGroup]}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Marked({ s }: { s: Snippet }) {
  return (
    <>
      {s.cutStart && '…'}
      {typography(s.before)}
      <mark>{s.match}</mark>
      {typography(s.after)}
      {s.cutEnd && '…'}
    </>
  );
}
