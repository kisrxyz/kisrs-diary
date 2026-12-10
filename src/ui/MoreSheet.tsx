import { useEffect, useState } from 'preact/hooks';
import { cryptoAvailable } from '../core/crypto';
import { countLabel, ENTRY_FORMS, THOUGHT_FORMS } from '../core/dates';
import { entries } from '../state/diary';
import { buildPdf, diaryYears, pdfState, pdfTarget, pdfYear, resetPdf, savePdf, sizeLabel } from '../state/pdf';
import { keepPlace } from '../state/reading';
import { disconnectSync, syncNow, syncStatus, syncView } from '../state/sync';
import { textSize, TEXT_SIZES, themePref, type ThemePref } from '../state/theme';
import { loadTrash, trashItems } from '../state/trash';
import { moreOpen, syncPanel, trashOpen } from '../state/ui';
import { anchor } from './book';

const THEMES: [ThemePref, string][] = [
  ['system', 'Как в системе'],
  ['light', 'Светлая'],
  ['dark', 'Ночная'],
];

const SIZE_NAMES = ['Мелкий', 'Обычный', 'Крупный', 'Очень крупный'];

export function MoreSheet() {
  const open = moreOpen.value;
  useEffect(() => {
    if (!open) return;
    void loadTrash();
    resetPdf();
  }, [open]);
  if (!open) return null;
  const close = () => (moreOpen.value = false);
  return (
    <>
      <div class="scrim" onClick={close} />
      <section class="sheet" role="dialog" aria-label="Ещё">
        <div class="grab" />
        <h4>Тема</h4>
        <div class="seg">
          {THEMES.map(([v, label]) => (
            <button key={v} aria-pressed={themePref.value === v} onClick={() => (themePref.value = v)}>
              {label}
            </button>
          ))}
        </div>
        <h4>Размер текста</h4>
        <div class="seg sizes">
          {TEXT_SIZES.map((n, i) => (
            <button
              key={n}
              aria-pressed={textSize.value === n}
              aria-label={SIZE_NAMES[i]}
              style={{ fontSize: n - 1 + 'px' }}
              onClick={() => {
                if (textSize.value === n) return;
                // Книга после смены размера остаётся на той же записи.
                keepPlace(anchor());
                textSize.value = n;
              }}
            >
              Аа
            </button>
          ))}
        </div>
        <h4>Синхронизация</h4>
        <SyncSection />
        <h4>Книга в PDF</h4>
        <PdfSection />
        <h4>Корзина</h4>
        <button
          class="row trash-link"
          onClick={() => {
            close();
            trashOpen.value = true;
          }}
        >
          <span class="n">Открыть корзину</span>
          <span class="c">{trashLabel()}</span>
        </button>
        <p class="note version">Версия {import.meta.env.APP_VERSION}</p>
      </section>
    </>
  );
}

const PAGE_FORMS = ['страница', 'страницы', 'страниц'] as const;

/**
 * Дневник одной книгой в PDF: весь или за год. На Mac файл сразу скачивается, на iPhone — «Сохранить PDF»
 * открывает «Поделиться» (окно открывается только по нажатию, поэтому кнопка вторая).
 */
function PdfSection() {
  const s = pdfState.value;
  const year = pdfTarget();
  if (!entries.value.length) return <p class="note pdf">Книга появится с первой записью.</p>;
  const years = diaryYears();
  const working = s.phase === 'working';
  return (
    <div class="pdf">
      <p class="note">
        Дневник как настоящая книга: титульный лист, оглавление, месяцы — главы, фото на своих местах. Собирается здесь, на
        устройстве, и никуда не отправляется.
      </p>
      {years.length > 1 && (
        <div class="seg">
          {[null, ...years].map((y) => (
            <button
              key={y ?? 'all'}
              aria-pressed={year === y}
              disabled={working}
              onClick={() => {
                pdfYear.value = y;
                resetPdf();
              }}
            >
              {y ?? 'Весь дневник'}
            </button>
          ))}
        </div>
      )}
      {s.phase === 'ready' && !s.downloaded ? (
        <button class="btn" onClick={() => void savePdf()}>
          Сохранить PDF
        </button>
      ) : (
        <button class="btn" disabled={working} onClick={() => void buildPdf()}>
          {working ? 'Собираю…' : 'Собрать PDF'}
        </button>
      )}
      {s.phase === 'ready' && (
        <p class="note pdf-done" aria-live="polite">
          {countLabel(s.pages, PAGE_FORMS)} · {sizeLabel(s.file.size)}
          {s.downloaded ? ' · файл в «Загрузках»' : ''}
        </p>
      )}
      {s.phase === 'error' && <p class="note sync-err pdf-done">Не получилось собрать PDF. Попробуй ещё раз.</p>}
    </div>
  );
}

/** «2 записи, 1 мысль» или «пусто». */
function trashLabel(): string {
  const items = trashItems.value;
  if (!items) return '';
  const e = items.filter((x) => x.kind === 'entries').length;
  const t = items.length - e;
  if (!e && !t) return 'пусто';
  return [e ? countLabel(e, ENTRY_FORMS) : '', t ? countLabel(t, THOUGHT_FORMS) : ''].filter(Boolean).join(', ');
}

function SyncSection() {
  const v = syncView.value;
  const [sure, setSure] = useState(false);
  // Тик раз в минуту: «сегодня в 14:05» не должно застыть, пока шторка открыта
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);

  const open = (mode: 'connect' | 'password') => {
    moreOpen.value = false;
    syncPanel.value = mode;
  };

  if (!cryptoAvailable()) {
    return (
      <p class="note sync-note">
        Здесь синхронизация не работает: это проверочный адрес без https. На настоящем адресе дневника она будет.
      </p>
    );
  }

  if (v.phase === 'off') {
    return (
      <div class="sync">
        <p class="note">
          Записи пока только на этом устройстве. Включи синхронизацию — и дневник будет одинаковым на iPhone и Mac. В GitHub
          записи уходят только зашифрованными.
        </p>
        <button class="btn" onClick={() => open('connect')}>
          Настроить
        </button>
      </div>
    );
  }

  return (
    <div class="sync">
      <p class="sync-on">
        <b>Включена</b> · {v.repo}
      </p>
      <p class={v.phase === 'error' ? 'note sync-err' : 'note'} aria-live="polite">
        {syncStatus(v)}
      </p>
      <div class="sync-actions">
        {v.needsToken ? (
          <button class="btn" onClick={() => open('connect')}>
            Вставить новый ключ
          </button>
        ) : v.needsReconnect ? (
          <button
            class="btn"
            onClick={async () => {
              await disconnectSync();
              open('connect');
            }}
          >
            Подключить заново
          </button>
        ) : (
          <button class="btn ghost" disabled={v.phase === 'syncing'} onClick={() => void syncNow()}>
            Синхронизировать сейчас
          </button>
        )}
        {!v.needsReconnect && (
          <button class="btn ghost" onClick={() => open('password')}>
            Сменить пароль
          </button>
        )}
        <button
          class="btn ghost danger"
          onClick={() => {
            if (!sure) return setSure(true);
            setSure(false);
            void disconnectSync();
          }}
        >
          {sure ? 'Точно отключить?' : 'Отключить на этом устройстве'}
        </button>
      </div>
      {sure && <p class="note">Записи останутся и здесь, и в репозитории. Пароль и ключ доступа это устройство забудет.</p>}
    </div>
  );
}
