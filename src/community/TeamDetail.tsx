import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { battleName, battleSpecies } from '../engine/dex';
import type { TeamSet } from '../engine/sets';
import { gameName, natureName, typeName } from '../i18n/game';
import { useLang, useT } from '../i18n/react';
import { evsText } from '../ui/evsText';
import { Icon } from '../ui/icons';
import { ItemIcon } from '../ui/ItemIcon';
import { MovePill } from '../ui/MovePill';
import { mySetIndex, useMySets } from '../ui/mySets';
import { Sprite, typePair } from '../ui/Sprite';
import { tabStep } from '../ui/tabStep';
import { TypeIcons } from '../ui/typeIcons';
import { entryName, type Entry } from './entries';
import { Areas, Byline, Kind, Vote } from './parts';
import { useTeamActions, type Note } from './teamActions';

/** Il set di un Pokémon del team: strumento, abilità, natura, EV, mosse e Salva set. */
function SetInfo({ set, name, onNote }: { set: TeamSet; name: string; onNote: Note }) {
  const t = useT();
  const lang = useLang();
  const mine = useMySets(set.species);
  const saved = mySetIndex(mine, set) >= 0;
  const { saveSet } = useTeamActions(onNote);
  return (
    <div className="com-set">
      <div className="com-info">
        <h3>{battleName(set)}<TypeIcons types={battleSpecies(set)?.types ?? []} hints /></h3>
        {set.item && <span className="com-item"><ItemIcon item={set.item} size={24} />{gameName('item', set.item, lang)}</span>}
        <span>{[gameName('ability', set.ability, lang), natureName(set.nature, lang)].filter(Boolean).join(' · ')}</span>
        <span className="com-evs">{evsText(set, lang)}</span>
        {set.teraType && <span className="com-evs">{t('editor.tera')}: {typeName(set.teraType, lang)}</span>}
      </div>
      <ul className="com-moves">{set.moves.filter(Boolean).map(move => <li key={move}><MovePill name={move} /></li>)}</ul>
      <button type="button" className="tr-btn com-save-set" disabled={saved} onClick={() => saveSet(set, name)}>
        <Icon name={saved ? 'check' : 'save'} />{t(saved ? 'editor.setSaved' : 'community.saveSet')}
      </button>
    </div>
  );
}

/** Il team aperto: i sei Pokémon, il set di quello scelto, la nota, le aree e cosa se ne può fare. */
export function TeamDetail({ entry, mon, onMon, onUse, onNote, scene, by, own = !!entry.published?.mine, tools, actions }: {
  entry: Entry; mon: number; onMon: (i: number) => void; onUse: () => void; onNote: Note;
  /** In cima (telefono e tablet, dove il dettaglio copre la carta): la Sala d'Onore. */
  scene?: ReactNode;
  /** Al posto dell'autore (nei profili: formato e data della copia). */
  by?: ReactNode;
  /** È già un proprio team: niente Salva team. */
  own?: boolean;
  /** In testa, sotto il nome (mi piace, link, segnala). */
  tools?: ReactNode;
  /** In fondo, dopo i pulsanti (Modifica e Togli sul proprio team; per chi gestisce il sito Rimetti e Togli). */
  actions?: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const name = entryName(entry, t);
  const { vote } = entry;
  const note = entry.published?.note;
  const onKey = (e: KeyboardEvent) => {
    const next = tabStep(e.key, mon, entry.team.length);
    if (next === null) return;
    e.preventDefault();
    tabs.current?.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
    onMon(next);
  };
  const { save, copy } = useTeamActions(onNote);
  return (
    <section className="com-detail" aria-label={name} tabIndex={-1}>
      {scene}
      <header className="com-detail-head">
        <div className="com-title"><h2>{name}</h2><div className="com-meta">{by ?? <Byline entry={entry} />}<Kind vote={vote} /></div>{tools && <div className="com-tools">{tools}</div>}</div>
        <Vote vote={vote} />
      </header>
      <div className="com-scroll">
        <div className="com-pick" role="tablist" aria-label={t('community.mons')} ref={tabs} onKeyDown={onKey}>
          {entry.team.map((set, i) => (
            <button key={i} type="button" role="tab" id={`${id}-t${i}`} aria-controls={`${id}-set`} aria-selected={i === mon} tabIndex={i === mon ? 0 : -1}
              aria-label={battleName(set)} style={typePair(battleSpecies(set)?.types)} onClick={() => onMon(i)}>
              <span className="pedana-disc" aria-hidden="true" /><Sprite species={set.species} item={set.item} size={64} />
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`${id}-set`} aria-labelledby={`${id}-t${mon}`}>
          <SetInfo key={`${entry.id}-${mon}`} set={entry.team[mon]} name={name} onNote={onNote} />
        </div>
        {entry.published?.hidden && <p className="com-note">{t(entry.published.mine ? 'community.hiddenText' : 'community.hiddenAdmin')}</p>}
        {note && <p className="com-note">{note}</p>}
        {vote ? <Areas vote={vote} /> : vote === null && <p className="com-note">{t('community.voteWaitingLong')}</p>}
      </div>
      <footer className="com-foot">
        <button type="button" className="tr-btn pri" onClick={onUse}>{t('trainer.teamUse')}</button>
        {!own && <button type="button" className="tr-btn" onClick={() => save(entry)}><Icon name="save" />{t('saved.save')}</button>}
        <button type="button" className="tr-btn" onClick={() => void copy(entry)}><Icon name="copy" />{t('trainer.teamCopy')}</button>
        {actions}
      </footer>
    </section>
  );
}
