import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import { shownName } from './api';
import { useAccount, type SaveState } from './store';

/** La classe del pallino: verde salvato, accento in corso, giallo errore o in parte, vuoto senza rete. */
export const SAVE_CLASS: Record<SaveState, string> = { ok: 'st-ok', busy: 'st-busy', err: 'st-err', partial: 'st-err', off: 'st-off' };

/** L'iniziale del nome nel cerchio, col pallino dello stato. */
export function Avatar({ name, save }: { name: string; save: SaveState }) {
  return <span className={`acc-avatar ${SAVE_CLASS[save]}`} aria-hidden="true">{name.slice(0, 1).toUpperCase()}<i className="acc-dot" /></span>;
}

/**
 * L'account nella barra: fuori "Accedi · Salva i team online", dentro il nome e come va il salvataggio. Sul telefono
 * solo l'icona (o l'iniziale col pallino), al posto delle lingue. Il clic apre Accedi, o le Impostazioni se si è dentro.
 */
export function AccountButton({ compact, onSignIn, onOpen }: { compact: boolean; onSignIn: () => void; onOpen: () => void }) {
  const t = useT();
  const { phase, user, save } = useAccount();
  if (phase !== 'in' || !user) {
    return compact
      ? <button type="button" className="acc-phone" aria-label={t('account.signIn')} onClick={onSignIn}><Icon name="user" /></button>
      : (
        <button type="button" className="acc-rail" onClick={onSignIn} aria-busy={phase === 'loading' || undefined}>
          <span className="acc-ic"><Icon name="user" /></span>
          <span className="acc-txt"><span className="acc-main">{t('account.signIn')}</span><span className="acc-sub">{t('account.signInSub')}</span></span>
        </button>
      );
  }
  const name = shownName(user);
  const status = t(`account.status.${save}`);
  const label = t('account.aria', { name, status });
  return compact
    ? <button type="button" className={`acc-phone ${SAVE_CLASS[save]}`} aria-label={label} onClick={onOpen}><Avatar name={name} save={save} /></button>
    : (
      <button type="button" className={`acc-rail in ${SAVE_CLASS[save]}`} aria-label={label} onClick={onOpen}>
        <Avatar name={name} save={save} />
        <span className="acc-txt" aria-hidden="true"><span className="acc-main">{name}</span><span className="acc-sub">{status}</span></span>
      </button>
    );
}
