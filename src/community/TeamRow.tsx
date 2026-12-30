import type { ReactNode } from 'react';
import { battleName } from '../engine/dex';
import { monKey } from '../engine/monKey';
import { useT } from '../i18n/react';
import { MonName } from '../ui/MonName';
import { PokemonIcon } from '../ui/PokemonName';
import { entryName, type Entry } from './entries';
import { hallLight } from './HallScene';
import { Byline, Kind, TeamName, Vote } from './parts';
import type { MonProps } from './SetTip';

/** Carta piccola (solo su computer): nome e voto nella luce del primo Pokémon, i sei Pokémon coi nomi, in fondo i pulsanti. Come TeamCard. */
export function TeamRow({ entry, selected, foot, note, mon, found, tools, text }: {
  entry: Entry; selected: boolean; mon: MonProps; found?: string[]; tools?: ReactNode; text?: ReactNode; foot?: ReactNode; note?: string;
}) {
  const t = useT();
  return (
    <li className={`com-row${selected ? ' on' : ''}`} style={hallLight(entry.team[0])}>
      <div className="com-head">
        <div className="com-title">
          <TeamName name={entryName(entry, t)} />
          <div className="com-meta"><Byline entry={entry} /><Kind vote={entry.vote} note={note} /></div>
        </div>
        <Vote vote={entry.vote} areas />
      </div>
      <ul className="com-six">
        {entry.team.map((set, i) => (
          <li key={i}>
            <button className={`com-mon${found?.includes(monKey(set)) ? ' found' : ''}`} {...mon(set, i)}>
              <PokemonIcon name={battleName(set)} />
              <MonName name={battleName(set)} />
            </button>
          </li>
        ))}
      </ul>
      {text}
      <div className="com-row-foot">{tools}{foot}</div>
    </li>
  );
}
