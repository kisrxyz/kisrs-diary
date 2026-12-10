import '@fontsource-variable/lora/wght.css';
import '@fontsource-variable/lora/wght-italic.css';
import './styles/app.css';
import { render } from 'preact';
import { App } from './app';
import { initPwa } from './pwa';
import { flushDraft, getDb, init, reloadFromSync } from './state/diary';
import { initMemories } from './state/memories';
import { initSync } from './state/sync';
import { initTheme } from './state/theme';

initTheme();
initMemories();
render(<App />, document.getElementById('app')!);

// Lora своя, с устройства: грузится за миллисекунды. Ждём её (не дольше секунды), чтобы текст не перескочил.
const font = Promise.race([
  document.fonts?.load('1em "Lora Variable"', 'Дневник').catch(() => undefined),
  new Promise((r) => setTimeout(r, 1000)),
]);
void init(font).then(() => {
  const db = getDb();
  // Синхронизация — после первого показа ленты: дневник открывается сразу, без сети тоже.
  if (db) void initSync(db, { onIncoming: reloadFromSync });
});

// Ушёл из приложения — недописанное сохраняется сразу, не дожидаясь паузы в наборе.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void flushDraft();
});
addEventListener('pagehide', () => void flushDraft());

if (import.meta.env.PROD) initPwa();
