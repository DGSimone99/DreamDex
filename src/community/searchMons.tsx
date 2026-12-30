import { getSpecies } from '../engine/dex';
import type { ComboOption } from '../ui/Combobox';
import { PokemonIcon } from '../ui/PokemonName';

/** Un Pokémon cercato: la chiave (`monKey`) e il nome da mostrare. */
export interface SearchMon { key: string; name: string }

export const toMon = (key: string): SearchMon => ({ key, name: getSpecies(key)?.name ?? key });

/** Le voci della ricerca per questi Pokémon (chiavi), in ordine alfabetico. */
export const monOptions = (keys: Iterable<string>): ComboOption[] =>
  [...new Set(keys)].map(toMon).sort((a, b) => a.name.localeCompare(b.name))
    .map(({ key, name }) => ({ value: key, label: name, icon: <PokemonIcon name={name} /> }));
