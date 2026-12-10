// Лента дневника (spec §3.1): титульный лист, месяцы, дни, записи от старых к новым — новые внизу, как в Telegram.
// Записи подряд в пределах 5 минут — одна группа: время только у первой.
// Та же лента в режиме страниц раскладывается по колонкам (src/ui/book.ts): месяц — с новой страницы,
// время записи не остаётся внизу страницы без текста, фото не разрезается.

import { useEffect, useMemo } from 'preact/hooks';
import { dayTitle, groupByMonthAndDay, startedLabel, startsGroup, timeLabel } from '../core/dates';
import { typography } from '../core/text';
import type { Entry, Id } from '../core/types';
import { entries, flashId, lastSent, photos } from '../state/diary';
import { hideKeyboard, menuAt, viewerPhoto } from '../state/ui';
import { reveal } from '../ui/book';

/** Отправленное появляется внизу; изменённое, возвращённое или найденное — показать и подсветить. */
export function useSettle(): void {
  const sent = lastSent.value;
  const flash = flashId.value;

  useEffect(() => {
    if (!sent) return;
    reveal('end', 'smooth');
    const t = setTimeout(() => (lastSent.value = null), 1200);
    return () => clearTimeout(t);
  }, [sent]);

  useEffect(() => {
    if (!flash) return;
    reveal({ id: flash }, 'smooth');
    const t = setTimeout(() => (flashId.value = null), 1900);
    return () => clearTimeout(t);
  }, [flash]);
}

export function Feed() {
  const list = entries.value;
  const months = useMemo(() => groupByMonthAndDay(list), [list]);
  useSettle();

  return (
    <>
      <div class="title-page">
        <div class="tp-name">Kisr’s Diary</div>
        <div class="tp-rule" />
        {list.length ? <div class="tp-sub">{startedLabel(list[0]!.createdAt)}</div> : <div class="tp-hint">Пока пусто. Пиши внизу.</div>}
      </div>
      {months.map((m) => (
        <section class="month" key={m.key} data-m={m.key}>
          <h2 class="month-h">
            <span class="m">{m.name}</span>
            <span class="y">{m.year}</span>
          </h2>
          {m.days.map((d) => (
            <div class="day" key={d.key}>
              <h3 class="day-h">{dayTitle(d.at)}</h3>
              {d.items.map((e, i) => (
                <EntryView key={e.id} e={e} cont={!startsGroup(d.items[i - 1]?.createdAt, e.createdAt)} />
              ))}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function EntryView({ e, cont }: { e: Entry; cont: boolean }) {
  const ph = photos.value;
  const cls = ['entry', cont && 'cont', lastSent.value === e.id && 'new', flashId.value === e.id && 'flash', menuAt.value?.id === e.id && 'held']
    .filter(Boolean)
    .join(' ');
  const meta = !cont && (
    <div class="meta">
      <time dateTime={new Date(e.createdAt).toISOString()}>{timeLabel(e.createdAt)}</time>
      {e.editedAt ? <span class="edited">изменено</span> : null}
    </div>
  );
  const shown = e.photoIds.filter((id) => ph.has(id));
  const [first, ...rest] = shown;
  return (
    <article class={cls} id={'e' + e.id} data-menu={'entry:' + e.id}>
      {/* Время и первое фото — вместе: на странице время не останется внизу одно. */}
      {meta && first ? (
        <div class="keep">
          {meta}
          <PhotoView id={first} />
        </div>
      ) : (
        <>
          {meta}
          {first && <PhotoView id={first} />}
        </>
      )}
      {rest.map((id) => (
        <PhotoView key={id} id={id} />
      ))}
      {e.text ? <div class="text">{typography(e.text)}</div> : null}
    </article>
  );
}

function PhotoView({ id }: { id: Id }) {
  const p = photos.value.get(id);
  if (!p) return null;
  return (
    <button
      class="photo"
      aria-label="Открыть фото"
      style={{ '--ar': (p.width / p.height).toFixed(4) }}
      onClick={() => {
        hideKeyboard();
        viewerPhoto.value = id;
      }}
    >
      <img src={p.url} width={p.width} height={p.height} alt="" decoding="async" />
    </button>
  );
}
