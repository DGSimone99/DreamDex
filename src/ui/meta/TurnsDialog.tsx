import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../i18n/react';
import { ModalShell } from '../ModalShell';
import { useEscape } from '../useEscape';
import { elide } from './roleText';

/**
 * La finestra dei turni (singolo e doppio): il fuoco va sulla X, Esc la chiude (`nested`: sopra un'altra finestra).
 * Il contenuto si disegna dal fotogramma dopo l'apertura: la finestra si apre subito e ha già la sua altezza; prima
 * `wait` (se c'è).
 */
export function TurnsDialog({ title, nested = false, wait, onClose, children }: {
  title: string; nested?: boolean; wait?: ReactNode; onClose: () => void; children: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const close = useRef<HTMLButtonElement>(null);
  useEscape(onClose, { capture: nested });
  const [ready, setReady] = useState(false);
  useEffect(() => { close.current?.focus(); const raf = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(raf); }, []);
  return (
    <ModalShell className="ma-turns-dialog" titleId={`${id}-title`} title={elide(title)} closeLabel={t('help.close')} onClose={onClose} closeRef={close} contained>
      <div className="ma-turns">{ready ? children : wait}</div>
    </ModalShell>
  );
}
