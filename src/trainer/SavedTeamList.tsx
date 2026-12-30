import { useState, type ReactNode } from 'react';
import { importShowdown } from '../engine/sets';
import { useLang, useT } from '../i18n/react';
import type { SavedTeam } from '../storage';
import { choiceName } from '../ui/formatName';
import { Icon } from '../ui/icons';
import { plainText } from '../ui/plainText';
import { Sprite } from '../ui/Sprite';

/** I Team salvati fra cui sceglierne uno (Team preferiti del Trainer, Pubblica un team). `action` = cosa c'è a destra di ognuno. */
export function SavedTeamList({ teams, tag, empty, off, action }: {
  teams: SavedTeam[];
  /** Un'etichetta accanto al nome (es. il team che si sta usando). */
  tag?: (team: SavedTeam) => string | null;
  /** Cosa c'è quando non ce n'è nessuno. */
  empty?: ReactNode;
  /** Non si può scegliere: resta in lista, spento. */
  off: (team: SavedTeam) => boolean;
  action: (team: SavedTeam) => ReactNode;
}) {
  const t = useT();
  const lang = useLang();
  const [query, setQuery] = useState('');
  if (teams.length === 0) return empty ?? <p className="pick-empty">{t('trainer.pickNone')}</p>;
  const shown = teams.filter(team => plainText(team.name).includes(plainText(query.trim())));
  const date = (ms: number) => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }).format(new Date(ms));
  return (
    <>
      {teams.length > 4 && (
        <label className="pick-search">
          <Icon name="search" />
          <input type="search" value={query} placeholder={t('trainer.pickSearch')} aria-label={t('trainer.pickSearch')}
            onChange={e => setQuery(e.target.value)} />
        </label>
      )}
      <ul className="pick-list">
        {shown.map(team => (
          <li key={team.id ?? team.name} className={off(team) ? 'in' : undefined}>
            <span className="ttl">
              <b>{team.name}{tag?.(team) && <span className="tr-chip">{tag(team)}</span>}</b>
              <span>{team.choice && <span className="tr-chip">{choiceName(team.choice, t)}</span>}{team.updatedAt ? t('trainer.pickSaved', { date: date(team.updatedAt) }) : ''}</span>
            </span>
            <span className="icons" aria-hidden="true">
              {importShowdown(team.text).sets.slice(0, 6).map((set, i) => <Sprite key={i} species={set.species} item={set.item} size={40} />)}
            </span>
            {action(team)}
          </li>
        ))}
      </ul>
    </>
  );
}
