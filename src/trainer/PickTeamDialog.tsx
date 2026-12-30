import { useEffect, useId, useMemo, useRef } from 'react';
import type { ShowcaseTeam } from '../../shared/trainer';
import { exportShowdown, importShowdown } from '../engine/sets';
import { useT } from '../i18n/react';
import { loadSavedTeams, type SavedTeam } from '../storage';
import { Icon } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { useEscape } from '../ui/useEscape';
import { SavedTeamList } from './SavedTeamList';

/** Gli stessi set, anche in un'altra posizione (nel profilo si può cambiare). */
const sameTeam = (a: string, b: string) => {
  const sets = (text: string) => importShowdown(text).sets.map(set => exportShowdown([set]).trim()).sort().join('\n\n');
  return a === b || sets(a) === sets(b);
};

/**
 * Scegli un team dai Team salvati per i Team preferiti: si salva una copia ferma. Quelli già nel profilo (stesso nome e
 * stesso testo) restano in lista, spenti, con "Già nel profilo".
 */
export function PickTeamDialog({ taken, onPick, onClose }: { taken: ShowcaseTeam[]; onPick: (team: SavedTeam) => void; onClose: () => void }) {
  const t = useT();
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  const teams = useMemo(() => loadSavedTeams(), []);
  useEscape(onClose);
  useEffect(() => { close.current?.focus(); }, []);
  const isTaken = (team: SavedTeam) => taken.some(x => x.name === team.name && sameTeam(x.text, team.text));
  return (
    <ModalShell className="tr-dlg" titleId={titleId} title={t('trainer.teamsAdd')} closeLabel={t('settings.close')} onClose={onClose} closeRef={close}>
      <div className="body">
        <p className="pick-note"><Icon name="help" /><span>{t('trainer.pickNote')}</span></p>
        <SavedTeamList teams={teams} off={isTaken} action={team => (isTaken(team)
          ? <span className="tr-btn done"><Icon name="check" />{t('trainer.pickTaken')}</span>
          : <button type="button" className="tr-btn" aria-label={t('trainer.pickAdd', { name: team.name })} onClick={() => onPick(team)}><Icon name="plus" />{t('trainer.pickAddShort')}</button>)} />
      </div>
    </ModalShell>
  );
}
