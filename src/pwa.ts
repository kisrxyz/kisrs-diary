// Service worker: приложение открывается без интернета. Новая версия не подменяет старую сама (страница не
// перезагрузится посреди записи): ждёт нажатия «Обновить» или следующего запуска. Записи в IndexedDB обновление не трогает.

import { registerSW } from 'virtual:pwa-register';
import { flushDraft } from './state/diary';
import { showToast } from './state/toast';

export function initPwa(): void {
  // По Wi-Fi без https service worker недоступен — тогда просто работаем без него.
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const update = registerSW({
    onNeedRefresh() {
      showToast(
        'Есть новая версия',
        'Обновить',
        () => void flushDraft().finally(() => void update(true).catch(() => location.reload())),
        15000,
      );
    },
    // Установленное приложение живёт днями: новую версию ищем, когда оно возвращается на экран.
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {});
      });
    },
    onRegisterError(error) {
      console.error('Service worker не зарегистрировался', error);
    },
  });
}
