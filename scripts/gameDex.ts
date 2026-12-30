import { Dex } from '@pkmn/dex';
import { toID } from '../src/engine/dex';
import { fetchCsv, parseCsv } from './pokeapi';

/** Pokédex regionali di PokeAPI per ogni gioco (pokedexes.csv): Scarlatto e Violetto = Paldea, Kitakami, Mirtillo. */
const GAME_POKEDEXES = { sv: [31, 32, 33] } as const;

/**
 * Specie dei Pokédex regionali indicati, con gli id di @pkmn, in ordine regionale: un Pokédex dopo l'altro (nell'ordine
 * dato), ognuno per numero; chi è già in un Pokédex precedente non si ripete.
 * Righe: pokemon_dex_numbers.csv (species_id, pokedex_id, pokedex_number) e pokemon_species.csv (id, identifier, …).
 */
export function buildGameDex(dexNumbersCsv: string[][], speciesCsv: string[][], pokedexIds: readonly number[]): string[] {
  const names = new Map(speciesCsv.slice(1).map(row => [row[0], row[1]]));
  const dex = Dex.forGen(9);
  const ids = new Set<string>();
  for (const pokedex of pokedexIds) {
    const rows = dexNumbersCsv.slice(1).filter(row => row[1] === String(pokedex)).sort((a, b) => Number(a[2]) - Number(b[2]));
    for (const row of rows) {
      const identifier = names.get(row[0]);
      const species = identifier ? dex.species.get(toID(identifier)) : null;
      if (!species?.exists) throw new Error(`Specie di PokeAPI sconosciuta a @pkmn: ${identifier ?? `id ${row[0]}`}`);
      ids.add(species.id);
    }
  }
  return [...ids];
}

/** Scarica i CSV di PokeAPI e costruisce il Pokédex di Scarlatto e Violetto. */
export async function fetchGameDex(): Promise<{ dex: string[] }> {
  const [dexNumbers, species] = await Promise.all(['pokemon_dex_numbers', 'pokemon_species'].map(async file => parseCsv(await fetchCsv(file))));
  return { dex: buildGameDex(dexNumbers, species, GAME_POKEDEXES.sv) };
}
