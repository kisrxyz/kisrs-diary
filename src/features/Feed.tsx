// Лента дневника (spec §3.1): титульный лист, месяцы, дни, записи от старых к новым — новые внизу, как в Telegram.
// Записи подряд в пределах 5 минут — одна группа: время только у первой.

import { useEffect, useMemo } from 'preact/hooks';
import { dayTitle, groupByMonthAndDay, startedLabel, startsGroup, timeLabel } from '../core/dates';
import { typography } from '../core/text';
import type { Entry } from '../core/types';
import { entries, flashId, lastSent, photos } from '../state/diary';
import { hideKeyboard, menuAt, viewerPhoto } from '../state/ui';
import { toBottom } from '../ui/scroll';

export function Feed() {
  const list = entries.value;
  const months = useMemo(() => groupByMonthAndDay(list), [list]);
  const sent = lastSent.value;
  const flash = flashId.value;

  // Отправленная запись появляется внизу.
  useEffect(() => {
    if (!sent) return;
    toBottom(true);
    const t = setTimeout(() => (lastSent.value = null), 1200);
    return () => clearTimeout(t);
  }, [sent]);

  // Изменённую или возвращённую из корзины — показать и подсветить.
  useEffect(() => {
    if (!flash) return;
    document.getElementById('e' + flash)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const t = setTimeout(() => (flashId.value = null), 1900);
    return () => clearTimeout(t);
  }, [flash]);

  return (
    <>
      <div class="title-page">
        <div class="tp-name">Kisr’s Diary</div>
        <div class="tp-rule" />
        {list.length ? <div class="tp-sub">{startedLabel(list[0]!.createdAt)}</div> : <div class="tp-hint">Пока пусто. Пиши внизу.</div>}
      </div>
      {months.map((m) => (
        <section class="month" key={m.key}>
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
  return (
    <article class={cls} id={'e' + e.id} data-menu={e.id}>
      {!cont && (
        <div class="meta">
          <time dateTime={new Date(e.createdAt).toISOString()}>{timeLabel(e.createdAt)}</time>
          {e.editedAt ? <span class="edited">изменено</span> : null}
        </div>
      )}
      {e.photoIds.map((id) => {
        const p = ph.get(id);
        return p ? (
          <button
            class="photo"
            key={id}
            aria-label="Открыть фото"
            onClick={() => {
              hideKeyboard();
              viewerPhoto.value = id;
            }}
          >
            <img src={p.url} width={p.width} height={p.height} alt="" decoding="async" />
          </button>
        ) : null;
      })}
      {e.text ? <div class="text">{typography(e.text)}</div> : null}
    </article>
  );
}
