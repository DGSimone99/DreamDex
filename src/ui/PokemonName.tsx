import { Icons } from '@pkmn/img';
import { getSpecies } from '../engine/dex';
import { typeName } from '../i18n/game';
import { useLang } from '../i18n/react';
import { TypeIcons } from './typeIcons';

/** Le icone dei tipi del Pokémon davanti al nome: una, o due sovrapposte per i doppi tipi. */
export function TypeDot({ name }: { name: string }) {
  const lang = useLang();
  const types = getSpecies(name)?.types;
  if (!types) return null;
  // Il nome dei tipi nel fumetto dell'app, non nel titolo del browser
  return <TypeIcons types={types} className="type-dot" bubble={types.map(type => typeName(type, lang)).join(' / ')} />;
}

/** Mini sprite "chibi" del Pokémon (40×30, le icone dei menu di Showdown). */
export function PokemonIcon({ name }: { name: string }) {
  if (!getSpecies(name)) return null;
  const { css } = Icons.getPokemon(name);
  return <span className="mon-icon" aria-hidden="true" style={css as React.CSSProperties} />;
}

