import type { ReactNode } from 'react';
import { useT } from '../i18n/react';
import { entryName, type Entry } from './entries';
import { HallScene } from './HallScene';
import { Byline, Kind, TeamName, Vote } from './parts';
import type { MonProps } from './SetTip';

/** Carta grande: la Sala d'Onore del team, sotto nome, autore, tipo e voto. Senza `onOpen` (computer) non si apre: i Pokémon e i pulsanti sono sulla carta. */
export function TeamCard({ entry, selected, centre, onOpen, foot, note, mon, found, tools, text, by }: {
  entry: Entry; selected: boolean; centre: number; onOpen?: () => void;
  /** I Pokémon come pulsanti, col loro set (useSetTip). */
  mon?: MonProps;
  /** I Pokémon cercati (chiavi di `monKey`), da evidenziare. */
  found?: string[];
  /** I pulsanti del team (CardTools). */
  tools?: ReactNode;
  /** La nota del Trainer. */
  text?: ReactNode;
  /** Al posto dell'autore (nei profili: formato e data della copia). */
  by?: ReactNode;
  /** Accanto al tipo di team (i mi piace). */
  foot?: ReactNode;
  /** Al posto del tipo di team (es. quanti Pokémon in comune). */
  note?: string;
}) {
  const t = useT();
  return (
    <li className={`com-card${selected ? ' on' : ''}`}>
      <HallScene team={entry.team} centre={centre} mon={mon} found={found} />
      <div className="com-title">
        {onOpen ? <h3 className="com-h"><button type="button" className="com-open" aria-current={selected || undefined} onClick={onOpen}>{entryName(entry, t)}</button></h3>
          : <TeamName name={entryName(entry, t)} />}
        {by ?? <Byline entry={entry} />}
      </div>
      <Vote vote={entry.vote} areas={!onOpen} />
      {text}
      {tools}
      {(entry.vote !== undefined || foot) && <div className="com-side"><Kind vote={entry.vote} note={note} />{foot}</div>}
    </li>
  );
}
