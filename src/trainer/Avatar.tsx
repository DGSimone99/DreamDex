import type { CSSProperties, ReactNode } from 'react';

/** Coppie di colori scuri per l'iniziale (testo bianco leggibile su tutte). */
const PAIRS: [string, string][] = [
  ['#c23a6b', '#6a1c3b'], ['#2a6a86', '#154257'], ['#7d4bd1', '#3d1f78'], ['#2f8a5b', '#17482f'],
  ['#b5552b', '#5e2a12'], ['#3f58c4', '#1e2b6b'], ['#8a3fa0', '#46195a'], ['#a3412f', '#4f1c14'],
];

/** I due colori dell'iniziale di un nome: sempre gli stessi per quel nome (maiuscole o no). */
export function avatarColors(name: string): CSSProperties {
  let hash = 0;
  for (const char of name.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const [av1, av2] = PAIRS[hash % PAIRS.length];
  return { '--av1': av1, '--av2': av2 } as CSSProperties;
}

const initialOf = (name: string) => name.slice(0, 1).toUpperCase();

/** L'immagine del Trainer sulla sua tessera, o la sua iniziale su due colori. Sempre decorativa: il nome è scritto accanto. */
export function Avatar({ name, image }: { name: string; image: string | null }) {
  return image
    ? <div className="tr-av" aria-hidden="true"><img src={image} alt="" /></div>
    : <div className="tr-av initial" style={avatarColors(name)} aria-hidden="true">{initialOf(name)}</div>;
}

/** La stessa, piccola e tonda (barra, Impostazioni, carte della Community). `children`: sopra, il pallino dello stato. */
export function RoundAvatar({ name, image, className = '', children }: { name: string; image: string | null; className?: string; children?: ReactNode }) {
  return (
    <span className={`acc-avatar${className} ${image ? 'pic' : 'tinted'}`} aria-hidden="true" style={image ? undefined : avatarColors(name)}>
      {image ? <span className="face"><img src={image} alt="" /></span> : initialOf(name)}
      {children}
    </span>
  );
}
