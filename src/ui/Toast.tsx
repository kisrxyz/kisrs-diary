import { hideToast, toast } from '../state/toast';

export function Toast() {
  const t = toast.value;
  return (
    <div aria-live="polite">
      {t && (
        <div class="toast" key={t.id} role="status">
          <span>{t.text}</span>
          {t.action && (
            <button
              onClick={() => {
                hideToast();
                t.run?.();
              }}
            >
              {t.action}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
