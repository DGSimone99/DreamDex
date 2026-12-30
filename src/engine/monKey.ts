import { battleName, battleSpecies, getSpecies, toID } from './dex';
import type { TeamSet } from './sets';

/**
 * Lo stesso Pokémon ha la stessa chiave: per chi cambia forma in battaglia (Mega, Primal, forme da pietra o da lotta) la
 * specie da cui parte, per gli altri la forma esatta. Charizard combacia con Charizard-Mega-Y, ma Rotom-Wash non con
 * Rotom-Heat né Ninetales con Ninetales-Alola.
 */
export function monKey(set: Pick<TeamSet, 'species' | 'item'>): string {
  const battle = battleSpecies(set);
  const changes = !!battle && (!!battle.battleOnly || battle.name !== getSpecies(set.species)?.name || !!battle.isMega);
  const from = battle && (typeof battle.battleOnly === 'string' ? battle.battleOnly : battle.baseSpecies);
  return toID(changes && from ? from : battleName(set));
}
