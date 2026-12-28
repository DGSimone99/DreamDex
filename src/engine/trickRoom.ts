import type { EngineData } from './data';
import { battleSpecies } from './dex';
import { PIVOT_SLOW_BELOW } from './pivotBonus';
import type { TeamSet } from './sets';
import { outspeedShare, speedPool, speedStat } from './speed';
import { measuredSubRoles, primaryFamily } from './subRoles';

/**
 * Chi sfrutta Trick Room (2026-12-24, utente): gli attaccanti di ruolo che superano meno di metà dei rivali (la soglia
 * dei pivot lenti). Una regola sola per il voto, il Riassunto, lo stile del team, i filtri e i consigli: mai la Velocità
 * base, che prima contava fino a 50.
 */
export type SlowTest = (set: TeamSet) => boolean;

/** La regola per un membro del team o per un candidato che ci entra. */
export const slowIn = (team: TeamSet[], data: EngineData): SlowTest => {
  // La stessa domanda torna per ogni condizione e per ogni candidato: la risposta si tiene per oggetto
  const known = new WeakMap<TeamSet, boolean>();
  return set => {
    let slow = known.get(set);
    if (slow === undefined) known.set(set, slow = isSlowIn(set, team, data));
    return slow;
  };
};

function isSlowIn(set: TeamSet, team: TeamSet[], data: EngineData): boolean {
  if (!battleSpecies(set)) return false;
  // Prima la Velocità: costa poco e scarta quasi tutti
  if (outspeedShare(speedStat(set).value, speedPool(data), set.species) >= PIVOT_SLOW_BELOW) return false;
  return primaryFamily(set, measuredSubRoles(set, team.includes(set) ? team : [...team, set], data)) === 'attack';
}

/** La stessa regola coi numeri di un team già misurato. `attackers`: per ogni set, se il suo ruolo principale è l'attacco. */
export function slowAttackers(team: TeamSet[], speed: { members: { raw: number }[] }, attackers: boolean[]): Set<TeamSet> {
  const known = team.map((set, i) => ({ set, attacker: attackers[i] })).filter(x => battleSpecies(x.set) !== null);
  if (known.length !== speed.members.length) return new Set();
  return new Set(known.filter((x, k) => x.attacker && speed.members[k].raw < PIVOT_SLOW_BELOW).map(x => x.set));
}

/** Dal voto del team (il tipo di team mostrato accanto al voto, il Riassunto). */
export const slowRated = (team: TeamSet[], rating: { speed: { members: { raw: number }[] }; needs: { primary: (string | null)[] } }): SlowTest => {
  const slow = slowAttackers(team, rating.speed, rating.needs.primary.map(family => family === 'attack'));
  return set => slow.has(set);
};
