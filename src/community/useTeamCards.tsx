import { useState, type ReactElement } from 'react';
import type { PublishedTeam } from '../../shared/community';
import { useT } from '../i18n/react';
import { loadTeamCards, saveTeamCards, type CardsPlace, type TeamCards } from '../storage';
import { CardNote, CardTools, type MenuItem } from './CardTools';
import { entryName, type Entry } from './entries';
import { Like } from './parts';
import { useSetTip } from './SetTip';
import type { useTeamActions } from './teamActions';
import { TeamCard } from './TeamCard';
import { TeamRow } from './TeamRow';

/**
 * Le carte dei team, uguali nella Community e nella pagina di un Trainer. Su computer si sceglie se grandi o piccole (`place`: dove
 * si ricorda la scelta) e tutto sta sulla carta; su telefono e tablet (`small`) sono grandi e un tocco apre il team.
 */
export function useTeamCards({ small, place, entries, found, actions, menuOf, onUse, onOpen, onLike }: {
  small: boolean; place: CardsPlace;
  /** I team a schermo: dicono di chi è il set che si salva. */
  entries: Entry[];
  /** I Pokémon cercati (chiavi di `monKey`). */
  found: string[];
  actions: ReturnType<typeof useTeamActions>;
  /** Le voci del menu ⋯ di un team pubblicato; quelli da torneo non ne hanno. */
  menuOf: (team: PublishedTeam) => MenuItem[];
  onUse: (entry: Entry) => void; onOpen: (entry: Entry) => void; onLike: (team: PublishedTeam) => void;
}) {
  const t = useT();
  const [size, setSize] = useState<TeamCards>(() => loadTeamCards(place));
  const { mon, tip } = useSetTip(set => {
    const owner = entries.find(entry => entry.team.includes(set));
    actions.saveSet(set, owner ? entryName(owner, t) : '');
  });
  const card = (entry: Entry, { selected = false, centre = 0, note }: { selected?: boolean; centre?: number; note?: string } = {}): ReactElement => {
    const team = entry.published;
    const props = { entry, selected, note, found, foot: team && <Like team={team} onLike={() => onLike(team)} /> };
    if (small) return <TeamCard key={entry.id} {...props} centre={centre} onOpen={() => onOpen(entry)} />;
    const more = {
      ...props, mon,
      text: team?.hidden ? <p className="com-card-note why">{t(team.mine ? 'community.hiddenText' : 'community.hiddenAdmin')}</p> : team?.note && <CardNote text={team.note} />,
      tools: <CardTools name={entryName(entry, t)} onUse={() => onUse(entry)} onSave={team?.mine ? undefined : () => actions.save(entry)} onCopy={() => void actions.copy(entry)} menu={team && menuOf(team)} />,
    };
    return size === 'big' ? <TeamCard key={entry.id} {...more} centre={centre} /> : <TeamRow key={entry.id} {...more} />;
  };
  return {
    card,
    /** Le classi della lista. */
    list: `com-list ${small ? 'big' : size}`,
    /** Il fumetto del set, da rendere una volta. */
    tip: !small && tip,
    /** La scelta fra grandi e piccole, per la barra. */
    bar: small ? {} : { cards: size, onCards: (next: TeamCards) => { setSize(next); saveTeamCards(next, place); } },
  };
}
