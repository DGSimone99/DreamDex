import { useEffect, useId, useRef } from 'react';
import { useT } from '../i18n/react';
import { ModalShell } from './ModalShell';
import { useEscape } from './useEscape';

/**
 * Finestra di conferma per un'azione che cambia molte cose insieme (es. Migliora i set su tutto il team):
 * titolo, una frase che dice cosa succede, Annulla e il pulsante dell'azione. Esc, Annulla o un clic fuori chiudono
 * senza fare niente; il focus parte dal pulsante dell'azione.
 */
export function ConfirmDialog({ title, text, confirm, danger = false, busy = false, error, onConfirm, onCancel }: {
  title: string;
  text: string;
  confirm: string;
  /** Toglie qualcosa che non torna: pulsante rosso, e il fuoco parte da Annulla. */
  danger?: boolean;
  /** Sta lavorando: il pulsante lo dice (la frase in `confirm`) e un altro clic non fa niente. */
  busy?: boolean;
  /** Non è andata: si può riprovare. */
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const id = useId();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  useEscape(onCancel, { capture: true });
  return (
    <ModalShell className="confirm-dialog" role="alertdialog" titleId={`${id}-title`} describedBy={`${id}-text`} title={title}
      closeLabel={t('help.close')} onClose={onCancel}>
        <p id={`${id}-text`} className="confirm-text">{text}</p>
        {error && <p className="feedback-error confirm-text" role="alert">{error}</p>}
        <div className="confirm-actions">
          <button type="button" ref={danger ? first : undefined} onClick={onCancel}>{t('confirm.cancel')}</button>
          <button type="button" className={danger ? 'kill' : 'apply'} ref={danger ? undefined : first} aria-busy={busy || undefined} onClick={() => { if (!busy) onConfirm(); }}>{confirm}</button>
        </div>
    </ModalShell>
  );
}
