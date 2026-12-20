import { useId } from 'react';
import { signed } from '../i18n';
import { useT } from '../i18n/react';
import { FloatTip, HiddenText, useFloatAnchor } from './FloatTip';
import { signTone, TIP_NEUTRAL, TipHead, TipRow, TipRows, TipSec } from './TipHead';

/**
 * Quanto porta un membro all'Offesa o alla Difesa del team: solo il numero (`text`, i punti dei membri sommati fanno
 * l'area), raggiungibile con le frecce (data-nav, nel gruppo della tabella). Col mouse e col fuoco il tooltip: la sprite,
 * il totale e da dove viene (Coverage tipi); lo screen reader ha le stesse cose nella descrizione (`note` davanti).
 */
export function MemberShare({ who, points, text, label, sub, note }: { who: string; points: number; text: string; label: string; sub: string; note?: string }) {
  const t = useT();
  const tip = useFloatAnchor<true>();
  const id = useId();
  const part = t('detail.coverageTypes');
  return (
    <span className="og-share" data-nav="" role="img" aria-label={label} aria-describedby={id} {...tip.bind(true)}>
      <span className="def-num total og-share-num">{text}</span>
      <HiddenText id={id}>{`${note ? `${note}. ` : ''}${part} ${signed(points)}`}</HiddenText>
      {tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone={TIP_NEUTRAL} className="tip-w-s dsh-tip">
          <TipHead sprite={who} title={who} sub={sub} num={<span className={signTone(points)}>{signed(points)}</span>} />
          <TipSec>
            <TipRows className="dsh-rows">
              <TipRow className="dsh-row" lead={<i className="dsh-sw cover" />} title={part} value={signed(points)} tone={signTone(points)} />
            </TipRows>
          </TipSec>
        </FloatTip>
      )}
    </span>
  );
}
