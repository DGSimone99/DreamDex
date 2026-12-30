import type { ButtonHTMLAttributes, KeyboardEvent } from 'react';
import { battleAbility, battleName, battleSpecies } from '../engine/dex';
import type { TeamSet } from '../engine/sets';
import { gameName } from '../i18n/game';
import { useLang, useT } from '../i18n/react';
import { FloatTip, useFloatAnchor } from '../ui/FloatTip';
import { Icon } from '../ui/icons';
import { MemberCard } from '../ui/MemberCard';
import { mySetIndex, useMySets } from '../ui/mySets';
import { typeColor } from '../ui/Sprite';
import { tabStep } from '../ui/tabStep';

/** Gli attributi del pulsante di un Pokémon sulla carta: passandoci sopra il suo set, col clic si salva. */
export type MonProps = (set: TeamSet, index: number) => ButtonHTMLAttributes<HTMLButtonElement>;

/** I sei Pokémon di una carta sono una fermata sola per il Tab: fra loro si va con le frecce. */
function moveAmong(e: KeyboardEvent<HTMLButtonElement>) {
  const all = [...e.currentTarget.closest('.hall, .com-six')?.querySelectorAll('button') ?? []];
  const next = tabStep(e.key, all.indexOf(e.currentTarget), all.length);
  if (next === null) return;
  e.preventDefault();
  all[next].focus();
}

/** Il piede del fumetto: cosa fa il clic, o che il set è già fra i propri. */
function SaveFoot({ set }: { set: TeamSet }) {
  const t = useT();
  const saved = mySetIndex(useMySets(set.species), set) >= 0;
  return <p className={`ftip-go com-save${saved ? ' done' : ''}`}><Icon name={saved ? 'check' : 'save'} />{t(saved ? 'editor.setSaved' : 'community.clickSaveSet')}</p>;
}

/** Il set di un Pokémon nel fumetto (la carta del Pokémon di tutto il sito): `mon` per i pulsanti, `tip` da rendere una volta. */
export function useSetTip(onSave: (set: TeamSet) => void) {
  const t = useT();
  const lang = useLang();
  const { anchor, bind, close } = useFloatAnchor<TeamSet>();
  const mon: MonProps = (set, index) => ({
    type: 'button',
    tabIndex: index ? -1 : 0,
    onKeyDown: moveAmong,
    'aria-label': t('community.saveSetOf', { name: battleName(set) }),
    'aria-description': [gameName('item', set.item, lang), gameName('ability', battleAbility(set) || set.ability, lang), ...set.moves.filter(Boolean).map(move => gameName('move', move, lang))].filter(Boolean).join(', '),
    ...bind(set),
    // L'avviso esce al centro: il fumetto non deve coprirlo
    onClick: () => { close(); onSave(set); },
  });
  const tip = anchor && (
    <FloatTip rect={anchor.rect} tone={typeColor(battleSpecies(anchor.key)?.types[0] ?? '')} className="member">
      <MemberCard set={anchor.key} />
      <SaveFoot set={anchor.key} />
    </FloatTip>
  );
  return { mon, tip };
}
