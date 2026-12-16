/**
 * Gli sprite da dietro per lo schermo di lotta della scheda Meta (2026-12-01). Showdown ha il retro pixel (gen5-back), ma
 * per i Pokémon nuovi è solo una copia del fronte (uguale o specchiata). Questo script trova i retro veri e, per gli
 * altri, salva fermo il primo fotogramma del retro 3D (ani-back) in public/sprites/back3d/<id>.png. Scrive
 * src/ui/spriteBacks.ts, che BackSprite usa per scegliere senza chiedere niente a Showdown.
 * Si rilancia solo quando arrivano Pokémon nuovi: npx tsx scripts/sprite-backs.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dex, toID } from '../src/engine/dex';
import { decodeGifFirstFrame, decodePng, type Image } from './spriteImage';

/** Ritaglia i bordi trasparenti. */
function crop(img: Image): Image | null {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.rgba[(y * img.w + x) * 4 + 3] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) rgba.set(img.rgba.subarray(((y0 + y) * img.w + x0) * 4, ((y0 + y) * img.w + x0 + w) * 4), y * w * 4);
  return { w, h, rgba };
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Buffer) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** Un PNG RGBA a 8 bit, filtro 0 su ogni riga. */
function encodePng(img: Image): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.w, 0); ihdr.writeUInt32BE(img.h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((img.w * 4 + 1) * img.h);
  for (let y = 0; y < img.h; y++) Buffer.from(img.rgba.subarray(y * img.w * 4, (y + 1) * img.w * 4)).copy(raw, y * (img.w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const same = (a: Image, b: Image, mirror: boolean) => {
  if (a.w !== b.w || a.h !== b.h) return false;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const p = (y * a.w + x) * 4, q = (y * a.w + (mirror ? a.w - 1 - x : x)) * 4;
    // Pixel trasparenti uguali a prescindere dal colore
    if (a.rgba[p + 3] === 0 && b.rgba[q + 3] === 0) continue;
    for (let k = 0; k < 4; k++) if (a.rgba[p + k] !== b.rgba[q + k]) return false;
  }
  return true;
};

const SPRITES = 'https://play.pokemonshowdown.com/sprites';
const get = async (url: string) => { const res = await fetch(url); return res.ok ? Buffer.from(await res.arrayBuffer()) : null; };
// Gli stessi id di Sprite.tsx (spriteId): "landorus-therian", "charizard-megay"
const ids = [...new Set(dex.species.all().filter(s => s.exists && s.num > 0)
  .map(s => (s.forme ? `${toID(s.baseSpecies)}-${toID(s.forme)}` : toID(s.baseSpecies))))].sort();

mkdirSync('public/sprites/back3d', { recursive: true });
const real: string[] = [], three: string[] = [];
let next = 0;
async function worker() {
  while (next < ids.length) {
    const id = ids[next++];
    const [frontBuf, backBuf] = await Promise.all([get(`${SPRITES}/gen5/${id}.png`), get(`${SPRITES}/gen5-back/${id}.png`)]);
    const front = frontBuf && decodePng(frontBuf), back = backBuf && decodePng(backBuf);
    if (back && !(front && (same(front, back, false) || same(front, back, true)))) { real.push(id); continue; }
    const gif = await get(`${SPRITES}/ani-back/${id}.gif`);
    const frame = gif && decodeGifFirstFrame(gif);
    const cut = frame && crop(frame);
    if (cut) { writeFileSync(`public/sprites/back3d/${id}.png`, encodePng(cut)); three.push(id); }
  }
}
await Promise.all(Array.from({ length: 12 }, worker));

const list = (xs: string[]) => xs.sort().map(x => JSON.stringify(x)).join(',');
writeFileSync('src/ui/spriteBacks.ts', `// Generato da scripts/sprite-backs.ts: non modificare a mano.
/** Gli sprite con un retro pixel vero su Showdown (gen5-back): per gli altri è una copia del fronte o manca. */
export const REAL_BACK: ReadonlySet<string> = new Set([${list(real)}]);
/** Gli sprite col retro 3D fermo salvato in public/sprites/back3d/<id>.png (primo fotogramma di ani-back). */
export const BACK_3D: ReadonlySet<string> = new Set([${list(three)}]);
`);
console.log(`${ids.length} id: ${real.length} retro veri, ${three.length} retro 3D, ${ids.length - real.length - three.length} col fronte girato`);
