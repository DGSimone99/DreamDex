import { STANDARD_POWER } from '../../engine/damage';
import { DEFAULT_FORMAT, type FormatId } from '../../engine/format';
import { formatRules, isOneType } from '../../engine/formatRules';
import { useLang, useT } from '../../i18n/react';
import { DEPTH_EACH, DepthBar, fieldRule, GuideLines, Rows } from '../guideParts';
import { Ask, typeStatText } from '../offense/TargetsTip';
import { attackerCols, TypeAttackers } from './HoldBars';

type Key = Parameters<ReturnType<typeof useT>>[0];

/**
 * La guida alla Difesa, come quella dell'Offesa: una pagina sola per Generale e Coverage tipi (i bersagli col
 * "?" per il dettaglio, il test, quanti lo reggono). Schematica e generica (niente valori del team).
 */
export function DefenseGuideSection({ formatId = DEFAULT_FORMAT.formatId }: { formatId?: FormatId }) {
  const t = useT();
  const lang = useLang();
  const g = (key: string, params?: Record<string, string | number>) => t(`guide.def.${key}` as Key, params);

  return (
    <>
      <h4>{t('guide.off.test.targets')}</h4>
      <Rows rows={[
        [t('detail.coverageTypes'), <>{g('how.targets.types', { power: STANDARD_POWER })} <Ask label={t('hold.attackersTitle')} describe={typeStatText(attackerCols(formatId, t), lang)}><TypeAttackers formatId={formatId} /></Ask></>],
      ]} />

      <h4>{t('guide.off.test')}</h4>
      <Rows rows={[
        [t('guide.off.power.hit'), g('how.hit.rule')],
        [g('how.heal'), g('how.hit.heal')],
        [t('guide.off.field'), t(fieldRule(formatId))],
        [g('how.screens'), g(isOneType(formatRules(formatId)) ? 'how.hit.screens.doubles' : 'how.hit.screens')],
      ]} />

      <h4>{g('how.depth')}</h4>
      <DepthBar label={g('how.depth')} />
      <GuideLines items={[g('how.scale', DEPTH_EACH)]} />
    </>
  );
}
