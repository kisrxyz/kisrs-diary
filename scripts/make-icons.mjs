/**
 * Иконки приложения: `npm run icons`. Источник — assets/icon.svg (бумажный фон #F4EEE2).
 * Результат коммитим (сборка его не пересоздаёт) — в public/icons/:
 *  - icon-192.png, icon-512.png — обычные;
 *  - icon-maskable-512.png — знак сжат, чтобы целиком лежать в безопасной зоне (круг 80% по центру);
 *  - apple-touch-icon.png — 180×180 без прозрачности (iOS сам скругляет углы).
 * И public/favicon.svg — тот же рисунок со скруглёнными углами для вкладки браузера.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const BACKGROUND = '#F4EEE2';
const MASKABLE_SCALE = 0.84;

const root = fileURLToPath(new URL('..', import.meta.url));
const source = readFileSync(join(root, 'assets', 'icon.svg'));
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });

async function render(size, scale = 1) {
  const inner = Math.round(size * scale);
  const mark = await sharp(source, { density: (72 * Math.max(inner, 64) * 2) / 512 }).resize(inner, inner).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background: BACKGROUND } })
    .composite([{ input: mark, gravity: 'centre' }])
    .flatten({ background: BACKGROUND })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

for (const [name, size, scale] of [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, MASKABLE_SCALE],
  ['apple-touch-icon.png', 180, 1],
]) {
  writeFileSync(join(outDir, name), await render(size, scale));
  console.log(`public/icons/${name}  ${size}×${size}`);
}

const favicon = source
  .toString('utf8')
  .replace(/<!--[\s\S]*?-->\s*/g, '')
  .replace(`<rect width="512" height="512" fill="${BACKGROUND}" />`, `<rect width="512" height="512" rx="112" fill="${BACKGROUND}" />`);
if (!favicon.includes('rx="112"')) throw new Error('В assets/icon.svg не нашёлся фон-квадрат для favicon');
writeFileSync(join(root, 'public', 'favicon.svg'), favicon);
console.log('public/favicon.svg');
