import type { ReactNode } from 'react';
import { DEPTH } from '../engine/depth';
import type { FormatId } from '../engine/format';
import { formatRules, isOneType } from '../engine/formatRules';
import { useT } from '../i18n/react';

/** Righe termine / regola della guida. */
export function Rows({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="guide-rows compact">
      {rows.map(([term, rule], i) => <div key={i}><dt>{term}</dt><dd>{rule}</dd></div>)}
    </dl>
  );
}

/** Un elenco di frasi della guida. */
export const GuideLines = ({ items }: { items: ReactNode[] }) => <ul className="guide-lines">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>;

/** I pesi 70/20/10 in percentuale, e quanto fanno il primo, i primi due e i primi tre insieme. */
const WEIGHTS = DEPTH.map(w => Math.round(100 * w));
export const DEPTH_SUMS = { one: WEIGHTS[0], two: WEIGHTS[0] + WEIGHTS[1], three: WEIGHTS[0] + WEIGHTS[1] + WEIGHTS[2] };
/** I tre pesi uno per uno: il primo, il secondo, il terzo. */
export const DEPTH_EACH = { first: WEIGHTS[0], second: WEIGHTS[1], third: WEIGHTS[2] };

/** La barra dei pesi dei membri su un tipo: ogni posizione larga quanto pesa. */
export function DepthBar({ label }: { label: string }) {
  const t = useT();
  return (
    <div className="guide-weights">
      <ol aria-label={label}>
        {WEIGHTS.map((w, i) => <li key={i} style={{ flexGrow: w }}><span>{t('guide.off.cov.rank', { n: i + 1 })}</span><b>{w}%</b></li>)}
      </ol>
    </div>
  );
}

/** La frase sul meteo e il terreno di un compagno (turnFields): in doppio valgono in tutti i turni. */
export const fieldRule = (formatId: FormatId) => (isOneType(formatRules(formatId)) ? 'guide.off.field.doublesRule' as const : 'guide.off.field.singlesRule' as const);
