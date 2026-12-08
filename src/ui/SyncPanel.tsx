// Экран синхронизации (spec §5): подключение в два шага — ключ доступа к репозиторию, потом пароль дневника;
// и смена пароля на подключённом устройстве.

import { useEffect, useRef, useState } from 'preact/hooks';
import { countLabel, ENTRY_FORMS } from '../core/dates';
import { changePassword, checkRepo, connectSync, DEFAULT_REPO, MIN_PASSWORD, type RepoCheck } from '../state/sync';
import { showToast } from '../state/toast';
import { hideKeyboard, syncPanel } from '../state/ui';
import { IconX } from './icons';

/** Новый приватный репозиторий с нужным названием. */
const NEW_REPO_URL = `https://github.com/new?name=${DEFAULT_REPO}&visibility=private&description=${encodeURIComponent('Данные Kisr’s Diary (зашифрованы)')}`;
/** Новый ключ доступа: название, описание, бессрочный, право записи в содержимое. Репозиторий ссылкой не выбрать. */
const NEW_TOKEN_URL =
  `https://github.com/settings/personal-access-tokens/new?name=${encodeURIComponent('Kisr’s Diary')}` +
  `&description=${encodeURIComponent('Синхронизация Kisr’s Diary: только репозиторий с данными')}` +
  '&expires_in=none&contents=write';

const noAuto = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'none', spellcheck: false } as const;

/**
 * Кнопка не забирает фокус у поля. Иначе на iPhone первое нажатие только прячет клавиатуру: страница
 * съезжает обратно, кнопка уходит из-под пальца, и форма не отправляется. Клавиатуру прячем сами — после нажатия.
 */
const keep = { onPointerDown: (ev: Event) => ev.preventDefault(), onMouseDown: (ev: Event) => ev.preventDefault() };

export function SyncPanel() {
  const mode = syncPanel.value;
  if (!mode) return null;
  const close = () => (syncPanel.value = null);
  return (
    <section class="panel" role="dialog" aria-label="Синхронизация">
      <div class="panel-in">
        <header class="panel-head">
          <h2>{mode === 'password' ? 'Новый пароль' : 'Синхронизация'}</h2>
          <button class="c-btn" aria-label="Закрыть" onClick={close}>
            <IconX />
          </button>
        </header>
        {mode === 'password' ? <NewPassword onDone={close} /> : <Connect onDone={close} />}
      </div>
    </section>
  );
}

function Connect({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState('');
  const [repo, setRepo] = useState('');
  const [check, setCheck] = useState<Extract<RepoCheck, { ok: true }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const next = async (ev: Event) => {
    ev.preventDefault();
    if (busy) return;
    hideKeyboard();
    setBusy(true);
    setError(null);
    const r = await checkRepo(token, repo);
    setBusy(false);
    if (r.ok) setCheck(r);
    else setError(r.message);
  };

  if (check) return <Password check={check} onBack={() => setCheck(null)} onDone={onDone} />;

  return (
    <form onSubmit={next}>
      <p class="lead">
        Дневник будет одинаковым на iPhone и Mac. Общая копия лежит в твоём приватном репозитории на GitHub, и всё в ней
        зашифровано паролем, который ты придумаешь.
      </p>
      <ol class="steps">
        <li>
          <b>Создай приватный репозиторий</b> <span class="nowrap">{DEFAULT_REPO}</span>.{' '}
          <a href={NEW_REPO_URL} target="_blank" rel="noopener noreferrer">
            Создать репозиторий
          </a>
          <span class="note">На втором устройстве он уже есть — этот шаг пропусти.</span>
        </li>
        <li>
          <b>Создай ключ доступа.</b>{' '}
          <a href={NEW_TOKEN_URL} target="_blank" rel="noopener noreferrer">
            Создать ключ
          </a>
          <span class="note">
            В «Repository access» выбери «Only select repositories» → <span class="nowrap">{DEFAULT_REPO}</span>. Ниже, в Permissions, должно
            быть Contents: «Read and write». Нажми «Generate token» и скопируй ключ. Для каждого устройства — свой ключ.
          </span>
        </li>
        <li>
          <b>Вставь ключ сюда.</b>
        </li>
      </ol>
      <label class="field">
        <span>Ключ доступа</span>
        {/* Не type=password и без точек: иначе Safari предложит сохранить ключ как пароль и потом подставит его вместо пароля дневника */}
        <input type="text" name="token" value={token} onInput={(e) => setToken(e.currentTarget.value)} placeholder="github_pat_…" {...noAuto} />
      </label>
      <label class="field">
        <span>Репозиторий</span>
        <input type="text" name="repo" value={repo} onInput={(e) => setRepo(e.currentTarget.value)} placeholder={DEFAULT_REPO} {...noAuto} />
      </label>
      {error && (
        <p class="err" role="alert">
          {error}
        </p>
      )}
      <button class="btn" type="submit" {...keep} disabled={busy || !token.trim()}>
        {busy ? 'Проверяю…' : 'Дальше'}
      </button>
    </form>
  );
}

function Password({ check, onBack, onDone }: { check: Extract<RepoCheck, { ok: true }>; onBack: () => void; onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const fresh = !check.hasKey;

  useEffect(() => first.current?.focus({ preventScroll: true }), []);

  const submit = async (ev: Event) => {
    ev.preventDefault();
    if (busy) return;
    hideKeyboard();
    if (fresh && pw !== again) return setError('Пароли не совпадают');
    setBusy(true);
    setError(null);
    const r = await connectSync(check, pw);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
    const got = r.result ? r.result.added : 0;
    showToast(got ? `Синхронизация включена: ${countLabel(got, ENTRY_FORMS)} с другого устройства` : 'Синхронизация включена');
  };

  return (
    <form onSubmit={submit}>
      {/* Для «Паролей» в Safari: под каким именем сохранить пароль */}
      <input class="sr-only" type="text" name="username" autoComplete="username" value={check.fullName} readOnly tabIndex={-1} aria-hidden="true" />
      <p class="repo-ok">
        Репозиторий <b>{check.fullName}</b> найден.{' '}
        <button type="button" class="link" {...keep} onClick={onBack}>
          Другой
        </button>
      </p>
      {fresh ? (
        <>
          <p class="lead">
            <b>Придумай пароль дневника.</b> Им шифруются записи и фото, прежде чем уйти в GitHub. На втором устройстве введёшь
            его же. Safari предложит сохранить его в «Пароли».
          </p>
          <label class="field">
            <span>Пароль — не меньше {MIN_PASSWORD} знаков</span>
            <input ref={first} type="password" name="password" autoComplete="new-password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>Ещё раз</span>
            <input type="password" name="password-again" autoComplete="new-password" value={again} onInput={(e) => setAgain(e.currentTarget.value)} />
          </label>
          <p class="note warn">
            Если забудешь пароль, ничего не пропадёт, пока подключено хоть одно устройство: на нём можно задать новый. Копию в
            GitHub нельзя будет открыть, только если пароль забыт и подключённых устройств не осталось.
          </p>
        </>
      ) : (
        <>
          <p class="lead">
            <b>Введи пароль дневника</b> — тот, что придумал на первом устройстве.
          </p>
          <label class="field">
            <span>Пароль</span>
            <input ref={first} type="password" name="password" autoComplete="current-password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} />
          </label>
        </>
      )}
      {error && (
        <p class="err" role="alert">
          {error}
        </p>
      )}
      <button class="btn" type="submit" {...keep} disabled={busy || !pw || (fresh && !again)}>
        {busy ? 'Подключаю…' : 'Подключить'}
      </button>
    </form>
  );
}

function NewPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (ev: Event) => {
    ev.preventDefault();
    if (busy) return;
    hideKeyboard();
    if (pw !== again) return setError('Пароли не совпадают');
    setBusy(true);
    setError(null);
    const r = await changePassword(pw);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone();
    showToast('Пароль сменён');
  };

  return (
    <form onSubmit={submit}>
      <p class="lead">
        Старый пароль не нужен: это устройство уже подключено. Другим подключённым устройствам ничего вводить не придётся, а
        новое подключишь уже с новым паролем.
      </p>
      <label class="field">
        <span>Новый пароль — не меньше {MIN_PASSWORD} знаков</span>
        <input type="password" name="password" autoComplete="new-password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} />
      </label>
      <label class="field">
        <span>Ещё раз</span>
        <input type="password" name="password-again" autoComplete="new-password" value={again} onInput={(e) => setAgain(e.currentTarget.value)} />
      </label>
      {error && (
        <p class="err" role="alert">
          {error}
        </p>
      )}
      <button class="btn" type="submit" {...keep} disabled={busy || !pw || !again}>
        {busy ? 'Меняю…' : 'Сменить пароль'}
      </button>
    </form>
  );
}
