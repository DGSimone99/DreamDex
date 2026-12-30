import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';

/** Perché una finestra della Community non ha potuto mandare; se la sessione è finita, il pulsante per rientrare. */
export function FormError({ error, onSignIn, className = '' }: { error: MessageKey | null; onSignIn: () => void; className?: string }) {
  const t = useT();
  if (!error) return null;
  return <p className={`feedback-error${className}`} role="alert">{t(error)} {error === 'account.err.signedOut' && <button type="button" className="auth-link" onClick={onSignIn}>{t('account.tabSignIn')}</button>}</p>;
}
