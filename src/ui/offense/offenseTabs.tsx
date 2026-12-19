import type { ReactElement } from 'react';
import type { TeamRating } from '../../engine/rating';
import type { AreaContext, DetailTab, T } from '../AreaDetail';
import { OffenseGeneral } from './OffenseGeneral';
import { OffenseTypes } from './OffenseTypes';
import { OffenseGuide } from './OffenseGuide';

/**
 * Le schede dell'Offesa: Generale e Coverage tipi (il pacchetto dei tipi). Il meta è l'area Meta a sé (la Coverage meta
 * dell'Offesa è stata tolta, 2026-12-18).
 */
export function offenseTabs(rating: TeamRating, t: T, ctx: AreaContext): DetailTab[] {
  const offense = rating.offense;
  const value = rating.areas.find(a => a.key === 'strength')?.value ?? null;
  // Il valore della sottoscheda (detto ai lettori di schermo), come nella Generale: quanti tipi il team manda KO in due colpi, sul totale
  const typesKo = offense.types.rows.length - offense.types.holes.length;
  const guide = <OffenseGuide formatId={ctx.formatId} />;

  const tabs: { key: 'general' | 'types'; label: string; value: number | string | null; panel: ReactElement; effSide?: 'offense' }[] = [
    { key: 'general', label: t('detail.tab.general'), value, panel: <OffenseGeneral offense={offense} ctx={ctx} value={value} /> },
    { key: 'types', label: t('detail.coverageTypes'), value: `${typesKo}/${offense.types.rows.length}`, panel: <OffenseTypes offense={offense} ctx={ctx} />, effSide: 'offense' },
  ];
  // Le schede hanno le stesse regole: una pagina sola ("Come funziona"), che il "?" di tutte apre
  return tabs.map(tab => ({ ...tab, help: guide, guideLabel: t('guide.off.section'), ...(tab.key !== 'types' && { guideKey: 'types' }) }));
}
