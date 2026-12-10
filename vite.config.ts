import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// Версия приложения из package.json: показывается в «Ещё».
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

const PAPER = '#F4EEE2';

// На GitHub Pages приложение живёт в подпапке: в CI задаётся BASE_PATH=/kisrs-diary/.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [
    preact(),
    // spec §6: работает без интернета. Новая версия ждёт «Обновить» (src/pwa.ts) — запись не прервётся.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      workbox: {
        // ttf — Lora для книги в PDF (src/pdf): собирается и без сети.
        globPatterns: ['**/*.{js,css,html,woff2,ttf,png,svg,webmanifest}'],
        // Вьетнамский набор Lora русскому дневнику не нужен; такие буквы, если встретятся, нарисует системный шрифт.
        globIgnores: ['**/*-vietnamese-*.woff2'],
        cleanupOutdatedCaches: true,
      },
      manifest: {
        name: 'Kisr’s Diary',
        short_name: 'Kisr’s Diary',
        description: 'Личный дневник.',
        lang: 'ru',
        start_url: './',
        scope: './',
        display: 'standalone',
        theme_color: PAPER,
        background_color: PAPER,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(version) },
  // Код книги в PDF (pdf-lib, шрифты, переносы) — отдельный файл ~1,2 МБ: грузится только по «Собрать PDF».
  build: { chunkSizeWarningLimit: 1300 },
});
