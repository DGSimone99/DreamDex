import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ShowcaseTeam } from '../../shared/trainer';
import { importShowdown } from '../engine/sets';
import { useLang, useT } from '../i18n/react';
import { loadSavedTeams, type SavedTeam } from '../storage';
import { choiceName } from '../ui/formatName';
import { Icon } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { Sprite } from '../ui/Sprite';
import { useEscape } from '../ui/useEscape';

/** Testo da confrontare nella ricerca: minuscolo, senza accenti. */
const plain = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Scegli un team dai Team salvati per i Team preferiti: si salva una copia ferma. Quelli già nel profilo (stesso nome e
 * stesso testo) restano in lista, spenti, con "Già nel profilo".
 */
export function PickTeamDialog({ taken, onPick, onClose }: { taken: ShowcaseTeam[]; onPick: (team: SavedTeam) => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const teams = useMemo(() => loadSavedTeams(), []);
  useEscape(onClose);
  useEffect(() => { close.current?.focus(); }, []);
  const shown = teams.filter(team => plain(team.name).includes(plain(query.trim())));
  const isTaken = (team: SavedTeam) => taken.some(x => x.name === team.name && x.text === team.text);
  const date = (ms: number | undefined) => (ms ? new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }).format(new Date(ms)) : '');
  return (
    <ModalShell className="tr-dlg" titleId={titleId} title={t('trainer.teamsAdd')} closeLabel={t('settings.close')} onClose={onClose} closeRef={close}>
      <div className="body">
        <p className="pick-note"><Icon name="help" /><span>{t('trainer.pickNote')}</span></p>
        {teams.length === 0 ? (
          <p className="pick-empty">{t('trainer.pickNone')}</p>
        ) : (
          <>
            {teams.length > 4 && (
              <label className="pick-search">
                <Icon name="search" />
                <input type="search" value={query} placeholder={t('trainer.pickSearch')} aria-label={t('trainer.pickSearch')}
                  onChange={e => setQuery(e.target.value)} />
              </label>
            )}
            <ul className="pick-list">
              {shown.map(team => {
                const already = isTaken(team);
                const members = importShowdown(team.text).sets.slice(0, 6);
                return (
                  <li key={team.id ?? team.name} className={already ? 'in' : undefined}>
                    <span className="ttl">
                      <b>{team.name}</b>
                      <span>{team.choice && <span className="tr-chip">{choiceName(team.choice, t)}</span>}{team.updatedAt ? t('trainer.pickSaved', { date: date(team.updatedAt) }) : ''}</span>
                    </span>
                    <span className="icons" aria-hidden="true">{members.map((set, i) => <Sprite key={i} species={set.species} item={set.item} size={40} />)}</span>
                    {already
                      ? <span className="tr-btn done"><Icon name="check" />{t('trainer.pickTaken')}</span>
                      : <button type="button" className="tr-btn" aria-label={t('trainer.pickAdd', { name: team.name })} onClick={() => onPick(team)}><Icon name="plus" />{t('trainer.pickAddShort')}</button>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </ModalShell>
  );
}
