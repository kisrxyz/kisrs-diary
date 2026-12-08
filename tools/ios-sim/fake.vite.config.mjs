// Сборка поддельного GitHub (src/sync/fakeGitHub.ts) в один файл для tools/ios-sim/fake-github.mjs.
import { fileURLToPath } from 'node:url';

export default {
  configFile: false,
  logLevel: 'silent',
  build: {
    lib: { entry: fileURLToPath(new URL('../../src/sync/fakeGitHub.ts', import.meta.url)), formats: ['es'], fileName: () => 'fake.js' },
    outDir: fileURLToPath(new URL('./.out/fake', import.meta.url)),
    emptyOutDir: true,
    minify: false,
  },
};
