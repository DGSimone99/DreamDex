import type { TeamSet } from './sets';
import { speedStat } from './speed';
import { speedOptions } from './speedArea';

/** Colpi per mandare KO con un danno medio `x` (frazione dei PS); Infinity se non fa danni. */
export const hitsToKO = (x: number): number => (x > 0 ? Math.ceil(1 / x - 1e-9) : Infinity);

/** Velocità del membro in campo col suo team: Sciarpa, natura ed EV, più meteo, campo, Booster Energy o Unburden col seme (non setup, Web, Tailwind). */
export function fieldSpeed(set: TeamSet, team: TeamSet[]): number {
  // Unburden solo se è attivo da subito (seme col suo campo): con Focus Sash, White Herb, bacche… scatta più tardi, se scatta (2026-12-09)
  const factor = Math.max(1, ...speedOptions(set, team).filter(o => o.condition === 'weather' || o.condition === 'booster' || (o.condition === 'unburden' && o.atOnce)).map(o => o.memberFactor));
  return Math.floor(speedStat(set).value * factor);
}
