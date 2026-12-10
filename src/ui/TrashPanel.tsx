// Корзина (spec §3.2, §3.6): удалённые записи и мысли, сначала удалённое последним. Лежат 30 дней, потом
// стираются сами. Отсюда можно вернуть на прежнее место или удалить сразу (второе нажатие подтверждает).

import { useEffect, useState } from 'preact/hooks';
import { countLabel, fullStamp, trashLeftLabel } from '../core/dates';
import { shorten, typography } from '../core/text';
import type { Entry, Thought } from '../core/types';
import type { TrashItem } from '../db/repo';
import { TRASH_DAYS } from '../db/repo';
import { flashId, openBook } from '../state/diary';
import { showToast } from '../state/toast';
import { deleteForever, loadTrash, restoreFromTrash, trashItems } from '../state/trash';
import { trashOpen } from '../state/ui';
import { anchor } from './book';
import { IconX } from './icons';
import { Toast } from './Toast';

export function TrashPanel() {
  const open = trashOpen.value;
  const items = trashItems.value;
  useEffect(() => {
    if (open) void loadTrash();
  }, [open]);
  if (!open) return null;
  const now = Date.now();
  return (
    <section class="panel" role="dialog" aria-label="Корзина">
      <div class="panel-in">
        <header class="panel-head">
          <h2>Корзина</h2>
          <button class="c-btn" aria-label="Закрыть" onClick={() => (trashOpen.value = false)}>
            <IconX />
          </button>
        </header>
        <p class="note">Удалённое лежит здесь {countLabel(TRASH_DAYS, ['день', 'дня', 'дней'])}, потом стирается само. Вернуть — на прежнее место в книге.</p>
        {items && items.length === 0 && <p class="s-empty">Корзина пуста</p>}
        {items?.map((it) => (
          <TrashRow key={it.item.id} it={it} now={now} />
        ))}
      </div>
      <div class="panel-toast">
        <Toast />
      </div>
    </section>
  );
}

function TrashRow({ it, now }: { it: TrashItem; now: number }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);
  const x = it.item;
  const isEntry = it.kind === 'entries';
  const nPhotos = isEntry ? (x as Entry).photoIds.length : 0;
  const notes = isEntry ? 0 : ((x as Thought).notes?.length ?? 0);
  const src = isEntry ? undefined : (x as Thought).source;
  const extra = [nPhotos ? `${nPhotos} фото` : '', notes ? countLabel(notes, ['заметка', 'заметки', 'заметок']) : ''].filter(Boolean).join(', ');
  return (
    <article class="trash-row">
      <div class="d">
        {isEntry ? 'Запись' : 'Мысль'} · {fullStamp(x.createdAt)}
      </div>
      <div class={'s' + (isEntry ? '' : ' q')}>{x.text ? typography(shorten(x.text, 160)) : <i>без текста</i>}</div>
      {src && <div class="from">— {typography(src)}</div>}
      <div class="meta-line">
        {extra && <span>{extra} · </span>}
        <span>{trashLeftLabel(x.deletedAt!, now, TRASH_DAYS)}</span>
      </div>
      <div class="sync-actions">
        <button
          class="btn ghost"
          onClick={async () => {
            await restoreFromTrash(it);
            showToast(isEntry ? 'Запись снова в дневнике' : 'Мысль снова в «Мыслях»', 'Показать', () => {
              trashOpen.value = false;
              openBook(isEntry ? 'diary' : 'thoughts', anchor(), { id: x.id });
              flashId.value = x.id;
            });
          }}
        >
          Вернуть
        </button>
        <button
          class="btn ghost danger"
          onClick={() => {
            if (!sure) return setSure(true);
            void deleteForever(it.kind, x.id);
          }}
        >
          {sure ? 'Точно удалить?' : 'Удалить навсегда'}
        </button>
      </div>
    </article>
  );
}
