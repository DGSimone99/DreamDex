import { useEffect, useId, useRef, useState } from 'react';
import type { ShowcaseTeam } from '../../shared/trainer';
import { HallScene } from '../community/HallScene';
import { OrderPick } from '../community/OrderPick';
import { exportShowdown, importShowdown } from '../engine/sets';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { ModalShell } from '../ui/ModalShell';
import { useEscape } from '../ui/useEscape';

/** La posizione dei Pokémon di un Team preferito, con l'anteprima della scena. Cambia solo la copia nel profilo. */
export function OrderDialog({ team, onSave, onClose }: { team: ShowcaseTeam; onSave: (text: string) => Promise<MessageKey | null>; onClose: () => void }) {
  const t = useT();
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  const [order, setOrder] = useState(() => importShowdown(team.text).sets);
  const [busy, setBusy] = useState(false);
  useEscape(onClose);
  useEffect(() => { close.current?.focus(); }, []);
  const [error, setError] = useState<MessageKey | null>(null);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const failed = await onSave(exportShowdown(order));
    if (!failed) { onClose(); return; }
    setError(failed);
    setBusy(false);
  };
  return (
    <ModalShell className="tr-dlg" titleId={titleId} title={t('trainer.teamOrderTitle', { name: team.name })} closeLabel={t('settings.close')} onClose={onClose} closeRef={close}>
      <div className="body">
        <HallScene team={order} centre={0} />
        <OrderPick order={order} onChange={setOrder} />
      </div>
      {error && <p className="feedback-error com-error" role="alert">{t(error)}</p>}
      <div className="confirm-actions">
        <button type="button" className="tr-btn" onClick={onClose}>{t('trainer.cancel')}</button>
        <button type="button" className="tr-btn pri" aria-busy={busy || undefined} onClick={() => void save()}>{t('community.save')}</button>
      </div>
    </ModalShell>
  );
}
