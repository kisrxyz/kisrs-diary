import { useEffect, useState } from 'preact/hooks';
import { cryptoAvailable } from '../core/crypto';
import { disconnectSync, syncNow, syncStatus, syncView } from '../state/sync';
import { themePref, type ThemePref } from '../state/theme';
import { moreOpen, syncPanel } from '../state/ui';

const THEMES: [ThemePref, string][] = [
  ['system', 'Как в системе'],
  ['light', 'Светлая'],
  ['dark', 'Ночная'],
];

export function MoreSheet() {
  if (!moreOpen.value) return null;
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
        <h4>Синхронизация</h4>
        <SyncSection />
        <p class="note">Удалённое 30 дней лежит в корзине, потом стирается само.</p>
        <p class="note">Версия {import.meta.env.APP_VERSION}</p>
      </section>
    </>
  );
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
