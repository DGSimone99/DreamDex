import type { CSSProperties } from 'react';
import { useT } from '../i18n/react';
import { Avatar as TrainerAvatar, avatarColors } from '../trainer/Avatar';
import { useOwnImage } from '../trainer/ownImage';
import { Icon } from '../ui/icons';
import { openTrainer, useTrainerRoute } from '../trainer/route';
import { shownName } from './api';
import { useAccount, type SaveState } from './store';

/** La classe del pallino: verde salvato, accento in corso, giallo errore o in parte, vuoto senza rete. */
export const SAVE_CLASS: Record<SaveState, string> = { ok: 'st-ok', busy: 'st-busy', err: 'st-err', partial: 'st-err', off: 'st-off' };

/** L'immagine del Trainer (o l'iniziale del nome su due colori) nel cerchio, col pallino dello stato. */
export function Avatar({ name, save }: { name: string; save: SaveState }) {
  const image = useOwnImage(name);
  const [av1, av2] = avatarColors(name);
  return (
    <span className={`acc-avatar ${SAVE_CLASS[save]}${image ? ' pic' : ' tinted'}`} aria-hidden="true"
      style={image ? undefined : { '--av1': av1, '--av2': av2 } as CSSProperties}>
      <TrainerAvatar name={name} image={image} size="rail" /><i className="acc-dot" />
    </span>
  );
}

/**
 * L'account nella barra: fuori "Accedi · Salva i team online", dentro il nome e come va il salvataggio. Sul telefono
 * solo l'icona (o l'iniziale col pallino), al posto delle lingue. Il clic apre Accedi, o la propria scheda Trainer se si è
 * dentro (acceso quando la scheda aperta è la propria).
 */
export function AccountButton({ compact, onSignIn }: { compact: boolean; onSignIn: () => void }) {
  const t = useT();
  const { phase, user, save } = useAccount();
  const open = useTrainerRoute();
  if (phase !== 'in' || !user) {
    return compact
      ? <button type="button" className="acc-phone" aria-label={t('account.signIn')} onClick={onSignIn}><Icon name="user" /></button>
      : (
        <button type="button" className="acc-rail" onClick={onSignIn} aria-busy={phase === 'loading' || undefined}>
          <span className="acc-ic"><Icon name="user" /></span>
          <span className="acc-txt"><span className="acc-main">{t('account.signIn')}</span></span>
        </button>
      );
  }
  const name = shownName(user);
  const status = t(`account.status.${save}`);
  const label = t('account.aria', { name, status });
  const here = open !== null && open.toLowerCase() === name.toLowerCase() ? ' tr-here' : '';
  const onOpen = () => openTrainer(name);
  return compact
    ? <button type="button" className={`acc-phone ${SAVE_CLASS[save]}${here}`} aria-current={here ? 'page' : undefined} aria-label={label} onClick={onOpen}><Avatar name={name} save={save} /></button>
    : (
      <button type="button" className={`acc-rail in ${SAVE_CLASS[save]}${here}`} aria-current={here ? 'page' : undefined} aria-label={label} onClick={onOpen}>
        <Avatar name={name} save={save} />
        <span className="acc-txt" aria-hidden="true"><span className="acc-main">{name}</span><span className="acc-sub">{status}</span></span>
      </button>
    );
}
