import { battleSpecies } from '../../engine/dex';

/** Il primo tipo della minaccia: dà il colore al tooltip. */
export function firstType(species: string): string {
  return battleSpecies({ species, item: '' })?.types[0] ?? '';
}
