import type { ReactNode } from 'react';
import { PokemonIcon } from './PokemonName';

/**
 * Una riga della scheda dal basso di Coverage e Meta: l'icona e il nome del membro, poi i suoi
 * valori; senza valori un trattino. `dim`: con "Solo superefficaci" la riga senza superefficace si attenua.
 */
export function SheetRow({ className, dim, name, children }: {
  className: string;
  dim?: boolean;
  name: string;
  children: ReactNode | null;
}) {
  return (
    <li className={`ct-sheet-row ${className}${dim ? ' eff-dim' : ''}`}>
      <PokemonIcon name={name} />
      <span className="ct-sheet-name">{name}</span>
      {children ?? <span className="ct-sheet-none">—</span>}
    </li>
  );
}
