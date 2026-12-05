import { useState } from 'react';
import { battleSpecies } from '../engine/dex';
import { spriteId } from './Sprite';
import { BACK_3D, REAL_BACK } from './spriteBacks';

const SPRITES = 'https://play.pokemonshowdown.com/sprites';

/**
 * Da dove prendere il Pokémon visto da dietro (regola dell'utente, 2026-12-01: pixel sempre, 3D solo come ripiego, mai
 * animato): il retro pixel di Showdown se è vero, se no il retro 3D fermo salvato da scripts/sprite-backs.ts, se no il
 * fronte pixel girato. `pixel`: va disegnato a pixel netti (classe sprite).
 */
/** Forme che hanno lo stesso aspetto della forma base, senza retro proprio su Showdown (2026-12-05, utente): usano quello della base. */
const SAME_BACK: Record<string, string> = { 'greninja-bond': 'greninja', 'rockruff-dusk': 'rockruff' };

export function backSource(id: string): { src: string; mirror: boolean; pixel: boolean } {
  id = SAME_BACK[id] ?? id;
  if (REAL_BACK.has(id)) return { src: `${SPRITES}/gen5-back/${id}.png`, mirror: false, pixel: true };
  if (BACK_3D.has(id)) return { src: `${import.meta.env.BASE_URL}sprites/back3d/${id}.png`, mirror: false, pixel: false };
  return { src: `${SPRITES}/gen5/${id}.png`, mirror: true, pixel: true };
}

/** Il Pokémon visto da dietro (la forma Mega se tiene la sua pietra), fermo. Se l'immagine manca, il fronte girato. */
export function BackSprite({ species, item = '', size = 128 }: { species: string; item?: string; size?: number }) {
  const id = spriteId(battleSpecies({ species, item })?.name ?? species);
  // Quante immagini sono mancate per questo id: la prima volta si passa al fronte girato, la seconda al segnaposto
  const [failed, setFailed] = useState<{ id: string; n: number } | null>(null);
  const misses = failed?.id === id ? failed.n : 0;
  if (!id || misses >= 2) return <span className="sprite missing" style={{ width: size, height: size }} aria-hidden="true" />;
  const source = misses === 1 ? { src: `${SPRITES}/gen5/${id}.png`, mirror: true, pixel: true } : backSource(id);
  return (
    <img className={`back-sprite${source.pixel ? ' sprite' : ''}`} src={source.src} alt="" width={size} height={size} draggable={false}
      style={{ objectFit: 'contain', objectPosition: 'center bottom', ...(source.mirror ? { transform: 'scaleX(-1)' } : null) }} onError={() => setFailed({ id, n: misses + 1 })} />
  );
}
