import type { CSSProperties } from 'react';

/** Coppie di colori scuri per l'iniziale (testo bianco leggibile su tutte). */
const PAIRS: [string, string][] = [
  ['#c23a6b', '#6a1c3b'], ['#2a6a86', '#154257'], ['#7d4bd1', '#3d1f78'], ['#2f8a5b', '#17482f'],
  ['#b5552b', '#5e2a12'], ['#3f58c4', '#1e2b6b'], ['#8a3fa0', '#46195a'], ['#a3412f', '#4f1c14'],
];

/** I due colori dell'iniziale di un nome: sempre gli stessi per quel nome (maiuscole o no). */
export function avatarColors(name: string): [string, string] {
  let hash = 0;
  for (const char of name.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PAIRS[hash % PAIRS.length];
}

/**
 * L'immagine del Trainer, o la sua iniziale su due colori: grande nella tessera (`head`), piccola nelle Impostazioni
 * (`mini`) e tonda nella barra (`rail`, dentro il cerchio di `acc-avatar`). Sempre decorativa: il nome è scritto accanto.
 */
export function Avatar({ name, image, size }: { name: string; image: string | null; size: 'rail' | 'head' | 'mini' }) {
  const [av1, av2] = avatarColors(name);
  const colors = { '--av1': av1, '--av2': av2 } as CSSProperties;
  const initial = name.slice(0, 1).toUpperCase();
  if (size === 'rail') {
    return image
      ? <span className="face" aria-hidden="true"><img src={image} alt="" /></span>
      : <>{initial}</>;
  }
  const cls = size === 'head' ? 'tr-av' : 'mini';
  return image
    ? <div className={cls} aria-hidden="true"><img src={image} alt="" /></div>
    : <div className={`${cls} initial`} style={colors} aria-hidden="true">{initial}</div>;
}
