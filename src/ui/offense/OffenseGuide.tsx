import { formatRules, isOneType } from '../../engine/formatRules';
import { Z_TYPES } from '../../engine/offense';
import { LOW_PCT } from './lowPct';
import { DEFAULT_FORMAT, type FormatId } from '../../engine/format';
import { pokedexOf, teraAllowed } from '../../engine/formats';
import { useLang, useT } from '../../i18n/react';
import { DEPTH_SUMS, DepthBar, fieldRule, GuideLines, Rows } from '../guideParts';
import { Ask, averageCols, TypeAverages, typeStatText } from './TargetsTip';

type Key = Parameters<ReturnType<typeof useT>>[0];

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
  // Quello che conta meno, in una riga sola: Tera solo dove il formato lo ammette, mosse Z solo nel National Dex (in
  // Scarlatto/Violetto non esistono); il meteo del membro stesso conta pieno
  const format = { ...DEFAULT_FORMAT, formatId };
  const tera = teraAllowed(format);
  // Doppio: le mosse a più bersagli fanno meno danno (una riga in più sotto la regola del colpo)
  const doubles = isOneType(formatRules(formatId));
  const z = pokedexOf(format) === 'natdex';
  const oneUse = tera && z ? g('less.oneuse') : tera ? g('less.tera') : z ? g('less.z') : '';
  return (
    <>
      <h4>{g('test.targets')}</h4>
      <Rows rows={[
        [t('detail.coverageTypes'), <>{g('targets.types')} <Ask label={g('targets.typesTitle')} describe={typeStatText(averageCols(formatId, t), lang)}><TypeAverages formatId={formatId} /></Ask></>],
      ]} />

      <h4>{g('test')}</h4>
      <Rows rows={[
        // Sotto la regola, a capo e senza titolo: quello che conta meno
        [g('power.hit'), <>{g('power.hit.rule')}<span className="guide-sub">{g('less.rule', { extra: oneUse })} {t(fieldRule(formatId))} {t('guide.off.screens')}</span>{z && <span className="guide-sub">{g('z.rule', { n: Z_TYPES })}</span>}<span className="guide-sub">{g('power.wear.rule')}</span><span className="guide-sub">{g('pct.rule', { low: LOW_PCT })}</span>{doubles && <span className="guide-sub">{g('doubles.spread')}</span>}</>],
      ]} />

      <h4>{g('cov.depth')}</h4>
      <DepthBar label={g('cov.depth')} />
      <GuideLines items={[g('cov.scale', DEPTH_SUMS)]} />
    </>
  );
}
