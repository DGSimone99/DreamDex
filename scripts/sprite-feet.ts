/**
 * Misura dove stanno i piedi di ogni sprite statico di Showdown (gen5, 96×96): la riga più in basso con un pixel non
 * trasparente, e il centro orizzontale del corpo; della GIF animata (se c'è) le misure e il primo fotogramma, per
 * appoggiarla proprio dove stava lo statico. Gli sprite non hanno i piedi tutti alla stessa altezza (Joltik a 63, Kingambit a 90), quindi sulla pedana
 * i più piccoli sembravano fluttuare, e molti sono spostati a destra o a sinistra. Scrive src/ui/spriteFeet.ts, che Sprite usa per appoggiarli tutti allo stesso punto.
 * Si rilancia solo quando arrivano Pokémon nuovi: npx tsx scripts/sprite-feet.ts
 */
import { writeFileSync } from 'node:fs';
import { dex, toID } from '../src/engine/dex';
import { decodeGifFirstFrame, decodePng, type Image } from './spriteImage';

/** I pixel visibili di un'immagine: alfa oltre `min`. */
const visible = (img: Image, min: number) => (x: number, y: number) => img.rgba[(y * img.w + x) * 4 + 3] > min;

/**
 * I piedi di un PNG non interlacciato: la riga più in basso con un pixel visibile (alfa > 40) e il centro orizzontale di
 * tutti i pixel visibili (il "peso" del corpo: i soli piedi sbagliano con chi tocca terra con una zampa o con la coda,
 * come Metagross e Regieleki).
 */
function feetOf(buf: Buffer): { row: number; x: number } | null {
  const img = decodePng(buf);
  if (!img) throw new Error('PNG non leggibile (interlacciato?)');
  const on = visible(img, 40);
  let row = -1;
  for (let y = img.h - 1; y >= 0 && row < 0; y--) for (let x = 0; x < img.w; x++) if (on(x, y)) { row = y; break; }
  if (row < 0) return null;
  let sum = 0, n = 0;
  for (let y = 0; y <= row; y++) for (let x = 0; x < img.w; x++) if (on(x, y)) { sum += x + 0.5; n++; }
  return { row, x: Math.round((sum / n) * 10) / 10 };
}

/**
 * Il primo fotogramma di una GIF (quello che si vede quando prende il posto dello statico): larghezza e altezza della GIF,
 * centro orizzontale del corpo nel fotogramma e quante righe vuote restano sotto i piedi. null se non si legge.
 */
function gifFirstFrame(buf: Buffer): { w: number; h: number; x: number; gap: number } | null {
  const img = decodeGifFirstFrame(buf);
  if (!img) return null;
  const on = visible(img, 0);
  let sum = 0, n = 0, low = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (on(x, y)) { sum += x + 0.5; n++; low = y; }
  if (!n) return null;
  return { w: img.w, h: img.h, x: Math.round((sum / n) * 10) / 10, gap: img.h - 1 - low };
}

// Gli stessi id di Sprite.tsx (spriteId): "landorus-therian", "charizard-megay"
const ids = [...new Set(dex.species.all().filter(s => s.exists && s.num > 0)
  .map(s => (s.forme ? `${toID(s.baseSpecies)}-${toID(s.forme)}` : toID(s.baseSpecies))))].sort();

const feet: Record<string, { row: number; x: number }> = {};
/** La GIF animata (gen5ani): altezza, di quanto spostarla di lato e quanto sotto i piedi, o niente se Showdown non ce l'ha */
const ani: Record<string, { h: number; dx: number; gap: number }> = {};
async function gifOf(id: string): Promise<{ h: number; dx: number; gap: number } | undefined> {
  const res = await fetch(`https://play.pokemonshowdown.com/sprites/gen5ani/${id}.gif`);
  if (!res.ok) return undefined;
  const g = gifFirstFrame(Buffer.from(await res.arrayBuffer()));
  // Centrata sul suo riquadro (largo g.w): quanto spostarla perché il corpo del primo fotogramma stia al centro
  return g ? { h: g.h, dx: Math.round((g.w / 2 - g.x) * 10) / 10, gap: g.gap } : undefined;
}
let missing = 0, next = 0;
async function worker() {
  while (next < ids.length) {
    const id = ids[next++];
    const res = await fetch(`https://play.pokemonshowdown.com/sprites/gen5/${id}.png`);
    if (!res.ok) { missing++; continue; }
    const f = feetOf(Buffer.from(await res.arrayBuffer()));
    if (f) { feet[id] = f; const a = await gifOf(id); if (a) ani[id] = a; }
  }
}
await Promise.all(Array.from({ length: 12 }, worker));

// Il punto di riferimento: piedi alla riga FEET_ROW, corpo al centro FEET_X
const FEET_ROW = 86, FEET_X = 48;
const entries = Object.keys(feet).sort().map(id => `${JSON.stringify(id)}:[${feet[id].row},${feet[id].x}${ani[id] ? `,${ani[id].h},${ani[id].dx},${ani[id].gap}` : ''}]`);
writeFileSync('src/ui/spriteFeet.ts', `// Generato da scripts/sprite-feet.ts: non modificare a mano.
/** Il punto dei piedi a cui la pedana è tarata, nello sprite statico di 96 px: riga e colonna (il centro). */
export const FEET_ROW = ${FEET_ROW};
export const FEET_X = ${FEET_X};
/**
 * Per ogni sprite statico (gen5, 96 px): [riga più in basso, centro orizzontale del corpo] e, se Showdown ha la GIF
 * animata (gen5ani), [altezza della GIF, di quanto spostarla di lato perché il corpo del suo primo fotogramma stia al
 * centro, righe vuote sotto i piedi in quel fotogramma] (px dello sprite di 96).
 */
export const SPRITE_FEET: Record<string, [number, number] | [number, number, number, number, number]> = {${entries.join(',')}};
`);
console.log(`${Object.keys(feet).length} sprite misurati, ${Object.keys(feet).filter(id => !ani[id]).length} senza GIF, ${missing} senza sprite`);
