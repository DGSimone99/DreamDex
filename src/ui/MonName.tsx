import { getSpecies } from '../engine/dex';

/** Il nome del Pokémon su due righe se ha una forma ("Zacian" + "CROWNED"), come nelle carte del team. */
export function MonName({ name }: { name: string }) {
  const species = getSpecies(name);
  const forme = species?.forme && species.baseSpecies !== species.name ? species.forme : '';
  return <span className="nm">{forme ? species!.baseSpecies : name}{forme && <small>{forme.replace(/-/g, ' ')}</small>}</span>;
}
