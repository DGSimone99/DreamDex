import { isOneType } from '../../engine/formatRules';
import type { TeamRating } from '../../engine/rating';
import type { AreaContext, DetailTab, T } from '../AreaDetail';
import { MetaGeneral } from './MetaGeneral';
import { MetaGuide } from './MetaGuide';
import { MetaView } from './MetaView';

/**
 * L'area Meta ha due sottoschede (2026-12-03, utente): la Generale (MetaGeneral, come quelle di Offesa e Difesa) e "In
 * dettaglio", la lista delle minacce della prova di sfondamento col dettaglio della scelta (MetaView, che legge
 * `ctx.focus` kind 'metaThreat'). La chiave di "Matchup" resta 'meta': i link a una minaccia portano lì.
 */
export function metaTabs(rating: TeamRating, t: T, ctx: AreaContext): DetailTab[] {
  const area = rating.areas.find(a => a.key === 'meta');
  const help = <MetaGuide doubles={isOneType(rating.needs.rules)} />;
  return [
    { key: 'general', label: t('detail.tab.general'), value: area?.value ?? null, panel: <MetaGeneral rating={rating} ctx={ctx} />, help, guideLabel: t('area.guide.general') },
    // Una guida sola per le due sottoschede: "Matchup" apre quella della Generale
    { key: 'meta', label: t('meta.tab.detail'), value: null, panel: <MetaView rating={rating} ctx={ctx} />, help, guideKey: 'general' },
  ];
}
