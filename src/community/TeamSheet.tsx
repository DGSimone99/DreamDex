import { useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import { DETAIL_SHEET, useBackClose } from '../ui/useBackClose';
import { useMediaQuery } from '../ui/useMediaQuery';
import { useLeavingSheet, useSheet } from '../ui/useSheet';
import type { Entry } from './entries';
import { HallScene } from './HallScene';
import { TeamDetail } from './TeamDetail';
import { useSpin } from './useSpin';

const PARTS = '.sheet-scrim, .sheet-back, .com-detail';

/** Telefono e tablet: il team aperto sopra la pagina, come il dettaglio della lista Pokémon (phone.css); `back` = il pulsante in alto. */
export function TeamSheet({ closing, onClose, back, ...detail }: Omit<ComponentProps<typeof TeamDetail>, 'scene'> & { closing: boolean; onClose: () => void; back: MessageKey }) {
  const t = useT();
  const { entry, mon } = detail;
  const box = useRef<HTMLDivElement>(null);
  useSheet(true, box, PARTS, onClose);
  const centre = useSpin(mon, entry.team.length || 1, entry.id);
  return (
    <div ref={box} className={`com-body com-sheet sheet-open${closing ? ' sheet-closing' : ''}`}>
      <div className="sheet-scrim" aria-hidden="true" onClick={onClose} />
      <button type="button" className="sheet-back" onClick={onClose}><Icon name="prev" />{t(back)}</button>
      <TeamDetail {...detail} scene={<HallScene team={entry.team} centre={centre} />} />
    </div>
  );
}

type Extra = Pick<ComponentProps<typeof TeamDetail>, 'by' | 'own' | 'tools' | 'actions'>;

/** Nella pagina di un Trainer: il team toccato si apre sopra e, chiudendolo, si resta sul profilo. `entries` = i team a schermo, aggiornati. */
export function useProfileSheet({ entries, extraOf, onUse, onNote }: {
  entries: Entry[]; extraOf: (entry: Entry) => Extra; onUse: (entry: Entry) => void; onNote: ComponentProps<typeof TeamDetail>['onNote'];
}) {
  const small = useMediaQuery(DETAIL_SHEET);
  const [mon, setMon] = useState(0);
  const sheet = useLeavingSheet<Entry>();
  const close = useBackClose(sheet.value !== null, sheet.close, DETAIL_SHEET);
  const opened = sheet.value;
  const entry = useMemo(() => opened && (entries.find(({ id }) => id === opened.id) ?? opened), [entries, opened]);
  const node: ReactNode = small && entry && (
    <TeamSheet entry={entry} mon={mon} onMon={setMon} closing={sheet.closing} onClose={close} back="trainer.backToProfile"
      onUse={() => onUse(entry)} onNote={onNote} {...extraOf(entry)} />
  );
  return { open: (next: Entry) => { setMon(0); sheet.open(next); }, node };
}
