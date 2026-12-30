import { useEffect, useState } from 'react';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import { AuthFailure } from './api';
import { recheckAccount, resendEmail, useAccount } from './store';

/** L'email ancora da confermare di chi è entrato (null = confermata, o fuori dall'account). */
export function useUnconfirmed(): string | null {
  const { phase, user } = useAccount();
  return phase === 'in' && user?.email && !user.emailVerified ? user.email : null;
}

/** L'avviso per chi non ha ancora confermato l'email: a cosa serve, e "Rimanda l'email". Sparisce da solo appena confermata. */
export function ConfirmEmail() {
  const t = useT();
  const email = useUnconfirmed();
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<MessageKey | null>(null);
  // Il link si apre di solito in un'altra scheda: tornando qui si richiede se è confermata
  useEffect(() => {
    if (!email) return;
    window.addEventListener('focus', recheckAccount);
    return () => window.removeEventListener('focus', recheckAccount);
  }, [email]);
  if (!email) return null;
  const send = async () => {
    if (state !== 'idle') return;
    setState('busy');
    setError(null);
    try {
      await resendEmail();
      setState('sent');
    } catch (failure) {
      setError(failure instanceof AuthFailure && failure.reason === 'limit' ? 'account.err.limitText' : 'community.failed');
      setState('idle');
    }
  };
  return (
    <div className="acc-warn confirm-email">
      <Icon name="mail" />
      <span>{t('account.confirm', { email })}<span role="status">{state === 'sent' && <small>{t('account.confirmSent')}</small>}{error && <small className="bad">{t(error)}</small>}</span></span>
      {state !== 'sent' && <button type="button" className="tr-btn" aria-busy={state === 'busy' || undefined} onClick={() => void send()}>{t('account.resend')}</button>}
    </div>
  );
}
