// «Мысли» (spec §3.5): услышанное и прочитанное. Список — карточки от старых к новым: дата, цитата, «— откуда»;
// нажал — открывается страница мысли: крупно цитата, ниже «откуда» и дата, ещё ниже заметки о ней, как ветка
// в Telegram, а внизу поле «Написать о ней…». Список, как и дневник, можно листать страницами.

import { countLabel, dayMonthLabel, editorStamp, NOTE_FORMS, startsGroup, thoughtDay } from '../core/dates';
import { typography } from '../core/text';
import type { Thought } from '../core/types';
import { findThought, flashId, lastSent, thoughts } from '../state/diary';
import { menuAt } from '../state/ui';
import { IconNote } from '../ui/icons';
import { useSettle } from './Feed';

const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

export function ThoughtsFeed() {
  const list = thoughts.value;
  useSettle();
  return (
    <>
      <div class="th-head">
        <div class="tp-name">Мысли</div>
        <div class="tp-rule" />
        <div class="tp-sub">услышанное и прочитанное</div>
        {!list.length && <div class="tp-hint">Пока пусто. Пиши внизу, что услышал или прочитал и что понравилось.</div>}
      </div>
      {list.map((t, i) => (
        <ThoughtCard key={t.id} t={t} first={i === 0} />
      ))}
    </>
  );
}

function ThoughtCard({ t, first }: { t: Thought; first: boolean }) {
  const n = t.notes?.length ?? 0;
  // «***» — вместе с мыслью: на странице разделитель не останется внизу один.
  return (
    <div class="th-item">
      {!first && (
        <div class="stars" aria-hidden="true">
          ***
        </div>
      )}
      <article
        class={cls('thought', lastSent.value === t.id && 'new', flashId.value === t.id && 'flash', menuAt.value?.id === t.id && 'held')}
        id={'e' + t.id}
        data-menu={'thought:' + t.id}
        data-open={t.id}
      >
        <div class="meta">
          <time dateTime={new Date(t.createdAt).toISOString()}>{thoughtDay(t.createdAt)}</time>
          {n > 0 && (
            <span class="nc">
              · <IconNote />
              {countLabel(n, NOTE_FORMS)}
            </span>
          )}
          {t.editedAt ? <span class="edited">изменено</span> : null}
        </div>
        <p class="q">{typography(t.text)}</p>
        {t.source && <div class="src">— {typography(t.source)}</div>}
      </article>
    </div>
  );
}

export function ThoughtPage({ id }: { id: string }) {
  const t = findThought(id);
  useSettle();
  if (!t) return null;
  const notes = t.notes ?? [];
  return (
    <>
      <article class={cls('t-head', flashId.value === t.id && 'flash', menuAt.value?.id === t.id && 'held')} id={'e' + t.id} data-menu={'thought:' + t.id}>
        <p class="t-quote">{typography(t.text)}</p>
        {t.source && <div class="t-src">— {typography(t.source)}</div>}
        <div class="meta t-meta">
          <time dateTime={new Date(t.createdAt).toISOString()}>
            {dayMonthLabel(t.createdAt)} {new Date(t.createdAt).getFullYear()}
          </time>
          {t.editedAt ? <span class="edited">изменено</span> : null}
        </div>
      </article>
      <div class="t-sep">{notes.length ? countLabel(notes.length, NOTE_FORMS) : 'заметки'}</div>
      {!notes.length && <p class="t-hint">Напиши, что ты об этом думаешь: где услышал, с чем согласен, с чем нет.</p>}
      {notes.map((n, i) => {
        const cont = !startsGroup(notes[i - 1]?.createdAt, n.createdAt);
        return (
          <article
            key={n.id}
            class={cls('entry', cont && 'cont', lastSent.value === n.id && 'new', flashId.value === n.id && 'flash', menuAt.value?.id === n.id && 'held')}
            id={'e' + n.id}
            data-menu={'note:' + n.id}
          >
            {!cont && (
              <div class="meta">
                <time dateTime={new Date(n.createdAt).toISOString()}>{editorStamp(n.createdAt)}</time>
                {n.editedAt ? <span class="edited">изменено</span> : null}
              </div>
            )}
            <div class="text">{typography(n.text)}</div>
          </article>
        );
      })}
    </>
  );
}
