// Поддельный GitHub для проверки синхронизации в браузере и симуляторе: тот же, что в юнит-тестах
// (src/sync/fakeGitHub.ts), только по HTTP. Ключ доступа — test-token, репозиторий kisr/kisrs-diary-data.
//   node tools/ios-sim/fake-github.mjs [порт]
// GET /__files — что сейчас лежит в репозитории (путь → текст), чтобы проверить, что всё зашифровано.
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const out = path.join(here, '.out', 'fake');
const port = Number(process.argv[2] || 4176);

// fakeGitHub.ts → один JS-файл (сборщиком из проекта)
execFileSync('npx', ['vite', 'build', '--config', path.join(here, 'fake.vite.config.mjs')], { cwd: root, stdio: 'ignore' });
const { createFakeGitHub } = await import(pathToFileURL(path.join(out, 'fake.js')).href);
const gh = createFakeGitHub({ login: 'kisr', token: 'test-token' });

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, x-github-api-version',
};

http
  .createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end();
    if (req.url === '/__files') return res.writeHead(200, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify(gh.files(), null, 1));
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined;
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([, v]) => typeof v === 'string'));
    // Чуть медленнее настоящего — чтобы видеть «Синхронизирую…»
    await new Promise((r) => setTimeout(r, 120));
    const r = await gh.fetch('https://api.github.com' + req.url, { method: req.method, headers, body, cache: 'no-store' });
    res.writeHead(r.status, { ...CORS, 'content-type': r.headers.get('content-type') || 'text/plain' });
    res.end(Buffer.from(await r.arrayBuffer()));
  })
  .listen(port, '127.0.0.1', () => console.log(`поддельный GitHub: http://127.0.0.1:${port}`));
