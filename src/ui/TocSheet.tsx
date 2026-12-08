// Оглавление (spec §3.3): месяцы и сколько в них записей; нажал — книга открывается с начала месяца.
// Месяц, который сейчас читаешь, подсвечен; в режиме страниц виден ещё номер страницы.

import { useLayoutEffect, useMemo, useRef } from 'preact/hooks';
import { countLabel, ENTRY_FORMS, monthsOf } from '../core/dates';
import { entries } from '../state/diary';
import { tocOpen } from '../state/ui';
import { pageState, reveal } from './book';

export function TocSheet() {
  const open = tocOpen.value;
  const list = entries.value;
  const months = useMemo(() => (open ? monthsOf(list) : []), [open, list]);
  const sheet = useRef<HTMLElement>(null);

  // Длинное оглавление открывается на текущем месяце.
  useLayoutEffect(() => {
    sheet.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  }, [open]);

  if (!open) return null;
  const close = () => (tocOpen.value = null);
  const pages = pageState.value?.monthPages;
  return (
    <>
      <div class="scrim" onClick={close} />
      <section class="sheet" role="dialog" aria-label="Оглавление" ref={sheet}>
        <div class="grab" />
        <h4>Оглавление</h4>
        {months.length === 0 ? (
          <p class="note">Пока пусто: месяцы появятся здесь с первой записью.</p>
        ) : (
          <nav class="toc">
            {months.map((m) => {
              const p = pages?.get(m.key);
              return (
                <button
                  key={m.key}
                  class="row"
                  aria-current={m.key === open.current ? 'true' : undefined}
                  onClick={() => {
                    close();
                    reveal({ month: m.key }, 'smooth');
                  }}
                >
                  <span class="n">
                    {m.name} {m.year}
                  </span>
                  <span class="c">
                    {countLabel(m.count, ENTRY_FORMS)}
                    {p ? ` · стр. ${p}` : ''}
                  </span>
                </button>
              );
            })}
          </nav>
        )}
      </section>
    </>
  );
}
