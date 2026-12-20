import type { TeamDefense } from '../../engine/defense';
import { DefenseGeneral } from './DefenseGeneral';
import { DefenseTypes } from './DefenseTypes';
import { DefenseGuideSection } from './DefenseGuide';
import type { AreaContext, DetailTab, T } from '../AreaDetail';

/** Le schede della Difesa: Generale e Coverage tipi, con la stessa guida (una pagina sola, la apre il "?" di tutte e due). */
export function defenseTabs(defense: TeamDefense, t: T, ctx: AreaContext): DetailTab[] {
  const help = <DefenseGuideSection formatId={ctx.formatId} />;
  return [
    { key: 'general', label: t('detail.tab.general'), value: defense.value, panel: <DefenseGeneral defense={defense} ctx={ctx} />, help, guideLabel: t('guide.off.section') },
    { key: 'coverageTypes', label: t('detail.coverageTypes'), value: defense.coverageTypes.value, panel: <DefenseTypes defense={defense} ctx={ctx} />, effSide: 'defense', help, guideKey: 'general' },
  ];
}
