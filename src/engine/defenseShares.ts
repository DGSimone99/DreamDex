import type { TeamDefense } from './defense';
import { depthShares, roundToTotal } from './depth';

/**
 * Quanto porta ogni membro alla Difesa del team (ordine di `defense.members`), come il "+N" dell'Offesa: per ogni tipo e lato la
 * parte del membro nei pesi 70/20/10, riportata al valore della Difesa. I punti sommati fanno la Difesa del team.
 */
export function defenseShares(defense: TeamDefense): number[] {
  const parts = defense.members.map(() => 0);
  for (let i = 0; i < (defense.typed[0]?.credits.length ?? 0); i++) {
    depthShares(defense.typed.map(t => t.credits[i])).forEach((x, k) => { parts[k] += x; });
  }
  const sum = parts.reduce((a, b) => a + b, 0);
  return roundToTotal(parts.map(x => (sum > 0 ? (x / sum) * defense.value : 0)), defense.value);
}
