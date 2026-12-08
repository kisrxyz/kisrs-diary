/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  /** Версия из package.json; подставляется через define в vite.config.ts. */
  readonly APP_VERSION: string;
  /** Только проверочная сборка: адрес поддельного GitHub. В настоящей сборке пусто — api.github.com. */
  readonly VITE_GITHUB_API?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
