// Лента дневника (spec §3.1): титульный лист, месяцы, дни, записи от старых к новым — новые внизу, как в Telegram.
// Записи подряд в пределах 5 минут — одна группа: время только у первой.
// Та же лента в режиме страниц раскладывается по колонкам (src/ui/book.ts): месяц — с новой страницы,
// время записи не остаётся внизу страницы без текста, фото не разрезается.
// В конце ленты — «В этот день»: что писал в этот день в прошлые годы. Это не часть книги: в страницах и в PDF её нет
// (иначе последней страницей книги стала бы карточка, а не последняя запись); видна в ленте и когда пишешь из страниц.

import { useEffect, useLayoutEffect, useMemo } from 'preact/hooks';
import { countLabel, dayMonthLabel, dayTitle, ENTRY_FORMS, groupByMonthAndDay, startedLabel, startsGroup, timeLabel } from '../core/dates';
import { yearsAgoLabel } from '../core/memories';
import { typography } from '../core/text';
import type { Entry, Id } from '../core/types';
import { entries, flashId, lastSent, photos } from '../state/diary';
import { hideMemories, memories } from '../state/memories';
import { view } from '../state/reading';
import { hideKeyboard, menuAt, viewerPhoto } from '../state/ui';
import { isStuck, reveal, toBottom } from '../ui/book';
import { IconX } from '../ui/icons';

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
      <OnThisDay />
    </>
  );
}

const PHOTO_FORMS = ['фото', 'фото', 'фото'] as const;

/** «В этот день»: по строке на каждый прошлый год. Нажал — книга открывается на той записи. */
function OnThisDay() {
  const list = memories.value;
  const ph = photos.value;
  const shown = list.length > 0 && view.value === 'scroll';
  // Карточка появилась, скрылась или изменилась, а лента была внизу — остаётся внизу, над полем ввода.
  // Новая запись сегодня карточку не меняет: её плавно показывает useSettle.
  const sig = shown ? list.map((m) => `${m.year}:${m.items.map((e) => e.id + e.updatedAt).join()}`).join('|') : '';
  useLayoutEffect(() => {
    if (isStuck()) toBottom();
  }, [sig]);
  if (!shown) return null;
  return (
    <aside class="otd" aria-label="В этот день">
      <div class="otd-top">
        <span>В этот день</span>
        <button class="otd-x" aria-label="Скрыть до завтра" onClick={hideMemories}>
          <IconX />
        </button>
      </div>
      {list.map((m) => {
        const first = m.items[0]!;
        const said = m.items.find((e) => e.text.trim());
        const shots = m.items.flatMap((e) => e.photoIds).filter((id) => ph.has(id));
        return (
          <button class="otd-row" key={m.year} onClick={() => (flashId.value = first.id)}>
            <span class="otd-body">
              <span class="otd-when">
                {yearsAgoLabel(m.yearsAgo)} · {dayMonthLabel(first.createdAt)} {m.year}
                {m.items.length > 1 ? ` · ${countLabel(m.items.length, ENTRY_FORMS)}` : ''}
              </span>
              <span class="otd-text">{said ? typography(said.text).replace(/\s*\n\s*/g, ' ') : shots.length ? countLabel(shots.length, PHOTO_FORMS) : 'Фото'}</span>
            </span>
            {shots[0] && <img class="otd-photo" src={ph.get(shots[0])!.url} alt="" decoding="async" />}
          </button>
        );
      })}
    </aside>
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
