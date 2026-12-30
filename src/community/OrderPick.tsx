import { useId, useState } from 'react';
import { battleName, battleSpecies } from '../engine/dex';
import type { TeamSet } from '../engine/sets';
import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import { Sprite, typePair } from '../ui/Sprite';
import { useReorder } from '../ui/useReorder';

/**
 * L'ordine dei Pokémon nella Sala d'Onore (il primo sta al centro): si trascina, Alt+frecce, o si sceglie un Pokémon e lo si
 * sposta coi pulsanti. Per pubblicare un team e per i Team preferiti.
 */
export function OrderPick({ order, onChange }: { order: TeamSet[]; onChange: (order: TeamSet[]) => void }) {
  const t = useT();
  const id = useId();
  const [chosen, setChosen] = useState<TeamSet | null>(null);
  const at = Math.max(0, chosen ? order.indexOf(chosen) : 0);
  const { dragging, itemProps, move } = useReorder(order, onChange);
  const moveTo = (to: number) => { setChosen(order[at]); move(at, to); };
  return <>
    <div className="feedback-field">
      <span id={id}>{t('community.order')}</span>
      <p className="pick-note">{t('community.orderNote')}</p>
    </div>
    <ol className="com-pick com-order" aria-labelledby={id}>
      {order.map((set, i) => (
        <li key={battleName(set)}>
          <button type="button" aria-pressed={i === at} className={dragging === i ? 'dragging' : undefined} style={typePair(battleSpecies(set)?.types)}
            aria-label={t(i === 0 ? 'community.orderFirst' : 'community.orderAt', { name: battleName(set), n: i + 1 })} {...itemProps(i)} onClick={() => setChosen(set)}>
            <span className="pedana-disc" aria-hidden="true" /><Sprite species={set.species} item={set.item} size={64} />
          </button>
        </li>
      ))}
    </ol>
    <div className="com-acts">
      <button type="button" className="tr-btn" disabled={at === 0} aria-label={t('community.moveLeft')} onClick={() => moveTo(at - 1)}><Icon name="prev" /></button>
      <button type="button" className="tr-btn soft" disabled={at === 0} onClick={() => moveTo(0)}>{t('community.moveCentre')}</button>
      <button type="button" className="tr-btn" disabled={at === order.length - 1} aria-label={t('community.moveRight')} onClick={() => moveTo(at + 1)}><Icon name="next" /></button>
    </div>
  </>;
}
