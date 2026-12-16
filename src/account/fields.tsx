import { useId, useState, type ReactNode, type Ref } from 'react';
import { useT } from '../i18n/react';
import type { MessageKey } from '../i18n';
import { Icon } from '../ui/icons';
import type { AuthError } from './api';

/** Un campo delle finestre dell'account: etichetta (con qualcosa a destra, es. Password dimenticata?), campo, errore, aiuto. */
export function Field({ label, aside, type = 'text', value, onChange, error, hint, autoComplete, placeholder, inputRef, name }: {
  label: string;
  aside?: ReactNode;
  type?: 'text' | 'email' | 'password';
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  hint?: string;
  autoComplete?: string;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
  name?: string;
}) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const password = type === 'password';
  const id = useId();
  const note = error || hint ? `${id}-note` : undefined;
  return (
    <div className={`auth-field${error ? ' bad' : ''}`}>
      <span className="auth-label"><label htmlFor={id}>{label}</label>{aside}</span>
      <span className="auth-input">
        <input ref={inputRef} id={id} name={name} type={password && shown ? 'text' : type} value={value} placeholder={placeholder} autoComplete={autoComplete}
          spellCheck={false} autoCapitalize="off" aria-invalid={error ? true : undefined} aria-describedby={note} onChange={e => onChange(e.target.value)} />
        {password && (
          <button type="button" className="eye" aria-label={t(shown ? 'account.hidePassword' : 'account.showPassword')} aria-pressed={shown}
            onClick={() => setShown(s => !s)}><Icon name={shown ? 'eyeOff' : 'eye'} /></button>
        )}
      </span>
      {error && <span id={note} className="auth-err" role="alert"><Icon name="alert" /><span>{error}</span></span>}
      {hint && !error && <span id={note} className="auth-hint">{hint}</span>}
    </div>
  );
}

/** Il testo di un errore (troppi tentativi e server spento hanno il riquadro, vedi Banner). */
export const errorKey = (reason: AuthError): MessageKey => `account.err.${reason}` as MessageKey;

/** Il riquadro in cima per troppi tentativi o server spento. */
export function Banner({ reason }: { reason: 'limit' | 'down' }) {
  const t = useT();
  return (
    <div className={`auth-banner ${reason === 'limit' ? 'warn' : 'down'}`} role="alert">
      <Icon name={reason === 'limit' ? 'warning' : 'cloudOff'} />
      <span><b>{t(reason === 'limit' ? 'account.err.limitTitle' : 'account.err.downTitle')}</b> {t(reason === 'limit' ? 'account.err.limitText' : 'account.err.downText')}</span>
    </div>
  );
}
