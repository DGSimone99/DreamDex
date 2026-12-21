import { DEFAULT_FORMAT, type FormatId } from '../../engine/format';
import { formatRules, isOneType } from '../../engine/formatRules';
import { useLang, useT } from '../../i18n/react';
import { DEPTH_EACH, DepthBar, fieldRule, GuideLines, Rows } from '../guideParts';
import { Ask, typeStatText } from '../offense/TargetsTip';
import { attackerCols, TypeAttackers } from './HoldBars';

type Key = Parameters<ReturnType<typeof useT>>[0];

/**
 * La guida alla Difesa, come quella dell'Offesa: una pagina sola per Generale e Coverage tipi (i bersagli col
 * "?" per il dettaglio, il test, quanto vale, quanti lo reggono). Schematica e generica (niente valori del team).
 */
export function DefenseGuideSection({ formatId = DEFAULT_FORMAT.formatId }: { formatId?: FormatId }) {
  const t = useT();
  const lang = useLang();
  const g = (key: string, params?: Record<string, string | number>) => t(`guide.def.${key}` as Key, params);

  return (
    <>
      <h4>{t('guide.off.test.targets')}</h4>
      <Rows rows={[
        [t('detail.coverageTypes'), <>{g('how.targets.types')} <Ask label={t('hold.attackersTitle')} describe={typeStatText(attackerCols(formatId, t), lang)}><TypeAttackers formatId={formatId} /></Ask></>],
      ]} />

      <h4>{t('guide.off.test')}</h4>
      <Rows rows={[
        // Sotto la regola, a capo e senza titolo: le cure, quello che vale una volta, il meteo del team
        [t('guide.off.power.hit'), <>{g('how.hit.rule')}<span className="guide-sub">{g('how.hit.heal')}</span><span className="guide-sub">{g('how.hit.once')} {t(fieldRule(formatId))}</span><span className="guide-sub">{g(isOneType(formatRules(formatId)) ? 'how.hit.screens.doubles' : 'how.hit.screens')}</span></>],
      ]} />

      <h4>{g('how.value')}</h4>
      <GuideLines items={[g('how.value.rule'), g('how.pct')]} />

      <h4>{g('how.depth')}</h4>
      <DepthBar label={g('how.depth')} />
      <GuideLines items={[g('how.scale', DEPTH_EACH)]} />
    </>
  );
}
