import { formatRules, isOneType } from '../../engine/formatRules';
import type { ReactNode } from 'react';
import { OFFENSE_DEPTH, Z_TYPES } from '../../engine/offense';
import { LOW_PCT } from './lowPct';
import { DEFAULT_FORMAT, type FormatId } from '../../engine/format';
import { pokedexOf, teraAllowed } from '../../engine/formats';
import { useLang, useT } from '../../i18n/react';
import { Rows } from '../guideParts';
import { Ask, averageCols, TypeAverages, typeStatText } from './TargetsTip';

type Key = Parameters<ReturnType<typeof useT>>[0];

/** Profondità del pacchetto dei tipi (70/20/10): quella del motore, in percentuale. */
const scaleOf = (d: number[]) => ({ one: d[0], two: d[0] + d[1], three: d[0] + d[1] + d[2] });

/** Una barra di pesi (come quella della Difesa): ogni posizione larga quanto pesa; le scritte agli estremi sono facoltative. */
export function Bar({ label, weights, rank, from, to }: { label: string; weights: number[]; rank: (n: number) => string; from?: string; to?: string }) {
  return (
    <div className="guide-weights">
      <ol aria-label={label}>
        {weights.map((w, i) => <li key={i} style={{ flexGrow: w }}><span>{rank(i + 1)}</span><b>{w}%</b></li>)}
      </ol>
      {from && to && <div className="guide-weights-axis" aria-hidden="true"><span>{from}</span><span>{to}</span></div>}
    </div>
  );
}

/**
 * La guida all'Offesa: una pagina per le due Coverage. In alto i bersagli, l'unica differenza fra le due (col "?" il
 * dettaglio: le medie dei 18 tipi, le minacce del meta); poi le regole comuni (colpo, con sotto cosa conta meno; pesi).
 * Schematica e generica (niente valori del team).
 */
export function OffenseGuide({ formatId = DEFAULT_FORMAT.formatId }: {
  formatId?: FormatId;
}) {
  const t = useT();
  const lang = useLang();
  const g = (key: string, params?: Record<string, string | number>) => t(`guide.off.${key}` as Key, params);
  const lines = (items: ReactNode[]) => <ul className="guide-lines">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>;
  // Quello che conta meno, in una riga sola: Tera solo dove il formato lo ammette, mosse Z solo nel National Dex (in
  // Scarlatto/Violetto non esistono); il meteo del membro stesso conta pieno
  const format = { ...DEFAULT_FORMAT, formatId };
  const tera = teraAllowed(format);
  // Doppio: le mosse a più bersagli fanno meno danno (una riga in più sotto la regola del colpo)
  const doubles = isOneType(formatRules(formatId));
  const z = pokedexOf(format) === 'natdex';
  const oneUse = tera && z ? g('less.oneuse') : tera ? g('less.tera') : z ? g('less.z') : '';
  const depth = OFFENSE_DEPTH.map(w => Math.round(100 * w));
  return (
    <>
      <h4>{g('test.targets')}</h4>
      <Rows compact rows={[
        [t('detail.coverageTypes'), <>{g('targets.types')} <Ask label={g('targets.typesTitle')} describe={typeStatText(averageCols(formatId, t), lang)}><TypeAverages formatId={formatId} /></Ask></>],
      ]} />

      <h4>{g('test')}</h4>
      <Rows compact rows={[
        // Sotto la regola, a capo e senza titolo: quello che conta meno
        [g('power.hit'), <>{g('power.hit.rule')}<span className="guide-sub">{g('less.rule', { extra: oneUse })} {g(doubles ? 'field.doubles' : 'field.rule')}</span>{z && <span className="guide-sub">{g('z.rule', { n: Z_TYPES })}</span>}<span className="guide-sub">{g('power.wear.rule')}</span><span className="guide-sub">{g('pct.rule', { low: LOW_PCT })}</span>{doubles && <span className="guide-sub">{g('doubles.spread')}</span>}</>],
      ]} />

      <h4>{g('cov.depth')}</h4>
      <Bar label={g('cov.depth')} weights={depth} rank={n => g('cov.rank', { n })} />
      {lines([g('cov.scale', scaleOf(depth))])}
    </>
  );
}
