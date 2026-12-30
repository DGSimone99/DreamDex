import { getSpecies, toID } from './dex';
import type { TypeName } from './types';

/** Colori classici dei tipi. */
export const TYPE_COLORS: Record<TypeName, string> = {
  Normal: '#A8A878', Fire: '#F08030', Water: '#6890F0', Electric: '#F8D030', Grass: '#78C850', Ice: '#98D8D8',
  Fighting: '#C03028', Poison: '#A040A0', Ground: '#E0C068', Flying: '#A890F0', Psychic: '#F85888', Bug: '#A8B820',
  Rock: '#B8A038', Ghost: '#705898', Dragon: '#7038F8', Dark: '#705848', Steel: '#B8B8D0', Fairy: '#EE99AC',
};

export const typeColor = (type: string): string => TYPE_COLORS[type as TypeName] ?? '#8890b0';

/** Id degli sprite di Showdown: "landorus-therian", "charizard-megay". */
export function spriteId(name: string): string | null {
  const species = getSpecies(name);
  if (!species) return null;
  const base = toID(species.baseSpecies);
  return species.forme ? `${base}-${toID(species.forme)}` : base;
}
