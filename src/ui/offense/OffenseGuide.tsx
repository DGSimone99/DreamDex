import { formatRules, isOneType } from '../../engine/formatRules';
import { Z_TYPES } from '../../engine/offense';
import { SPREAD_SHARE } from '../../engine/damage';
import { formatOf, DEFAULT_FORMAT, type FormatId } from '../../engine/format';
import { pokedexOf } from '../../engine/formats';
import { useLang, useT } from '../../i18n/react';
import { DEPTH_SUMS, DepthBar, fieldRule, GuideLines, Rows } from '../guideParts';
import { Ask, averageCols, TypeAverages, typeStatText } from './TargetsTip';

type Key = Parameters<ReturnType<typeof useT>>[0];

/**
 * La guida all'Offesa: una pagina per le due Coverage. In alto i bersagli, l'unica differenza fra le due (col "?" il
 * dettaglio: le medie dei 18 tipi, le minacce del meta); poi le regole comuni (colpo, strumenti Scelta, campo,
 * mossa Z, mosse a più bersagli; pesi).
 * Schematica e generica (niente valori del team).
 */
export function OffenseGuide({ formatId = DEFAULT_FORMAT.formatId }: {
  formatId?: FormatId;
}) {
  const t = useT();
  const lang = useLang();
  const g = (key: string, params?: Record<string, string | number>) => t(`guide.off.${key}` as Key, params);
  const doubles = isOneType(formatRules(formatId));
  // Le mosse Z esistono solo nel National Dex
  const z = pokedexOf(formatOf(formatId)) === 'natdex';
  return (
    <>
      <h4>{g('test.targets')}</h4>
      <Rows rows={[
        [t('detail.coverageTypes'), <>{g('targets.types')} <Ask label={g('targets.typesTitle')} describe={typeStatText(averageCols(formatId, t), lang)}><TypeAverages formatId={formatId} /></Ask></>],
      ]} />

      <h4>{g('test')}</h4>
      <Rows rows={[
        [g('power.hit'), g('power.hit.rule')],
        [g('choice'), g('choice.rule')],
        [g('field'), t(fieldRule(formatId))],
        ...(z ? [[g('z'), g('z.rule', { n: Z_TYPES })] as [string, string]] : []),
        ...(doubles ? [[g('spread'), g('doubles.spread', { pct: Math.round(100 * SPREAD_SHARE) })] as [string, string]] : []),
      ]} />

      <h4>{g('cov.depth')}</h4>
      <DepthBar label={g('cov.depth')} />
      <GuideLines items={[g('cov.scale', DEPTH_SUMS)]} />
    </>
  );
}
