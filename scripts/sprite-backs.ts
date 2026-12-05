/**
 * Gli sprite da dietro per lo schermo di lotta della scheda Meta (2026-12-01). Showdown ha il retro pixel (gen5-back), ma
 * per i Pokémon nuovi è solo una copia del fronte (uguale o specchiata). Questo script trova i retro veri e, per gli
 * altri, salva fermo il primo fotogramma del retro 3D (ani-back) in public/sprites/back3d/<id>.png. Scrive
 * src/ui/spriteBacks.ts, che BackSprite usa per scegliere senza chiedere niente a Showdown.
 * Si rilancia solo quando arrivano Pokémon nuovi: npx tsx scripts/sprite-backs.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { dex, toID } from '../src/engine/dex';

interface Image { w: number; h: number; rgba: Uint8Array }

/** Un PNG non interlacciato in RGBA (palette, grigi, RGB, con o senza alfa; 8 bit o meno per la palette). */
function decodePng(buf: Buffer): Image | null {
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  let p = 8, w = 0, h = 0, depth = 8, ct = 6, interlace = 0;
  let plte: Buffer | null = null, trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; ct = d[9]; interlace = d[12]; }
    else if (type === 'PLTE') plte = d;
    else if (type === 'tRNS') trns = d;
    else if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  if (interlace || (depth !== 8 && ct !== 3)) return null;
  const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[ct];
  const bpp = Math.max(1, (ch * depth) >> 3), stride = Math.ceil((w * ch * depth) / 8);
  const raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[o - stride + x] : 0, c = y && x >= bpp ? out[o - stride + x - bpp] : 0;
      let v = raw[y * (stride + 1) + 1 + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[o + x] = v & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = (y * w + x) * 4, o = y * stride;
    if (ct === 6) rgba.set(out.subarray(o + x * 4, o + x * 4 + 4), q);
    else if (ct === 2) { rgba.set(out.subarray(o + x * 3, o + x * 3 + 3), q); rgba[q + 3] = 255; }
    else if (ct === 4) { rgba[q] = rgba[q + 1] = rgba[q + 2] = out[o + x * 2]; rgba[q + 3] = out[o + x * 2 + 1]; }
    else if (ct === 0) { rgba[q] = rgba[q + 1] = rgba[q + 2] = out[o + x]; rgba[q + 3] = 255; }
    else {
      const bit = x * depth, idx = (out[o + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
      rgba[q] = plte![idx * 3]; rgba[q + 1] = plte![idx * 3 + 1]; rgba[q + 2] = plte![idx * 3 + 2];
      rgba[q + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }
  return { w, h, rgba };
}

/** Il primo fotogramma di una GIF in RGBA, sulla tela intera della GIF. */
function decodeGifFirstFrame(buf: Buffer): Image | null {
  if (buf.toString('ascii', 0, 3) !== 'GIF') return null;
  const w = buf.readUInt16LE(6), h = buf.readUInt16LE(8), flags = buf[10];
  let p = 13;
  const global = flags & 0x80 ? buf.subarray(p, p + 3 * (1 << ((flags & 7) + 1))) : null;
  if (global) p += global.length;
  let transparent = -1;
  while (p < buf.length) {
    const block = buf[p];
    if (block === 0x21) {
      if (buf[p + 1] === 0xf9 && buf[p + 3] & 1) transparent = buf[p + 6];
      p += 2;
      while (buf[p]) p += buf[p] + 1;
      p++;
    } else if (block === 0x2c) {
      const fx = buf.readUInt16LE(p + 1), fy = buf.readUInt16LE(p + 3), fw = buf.readUInt16LE(p + 5), fh = buf.readUInt16LE(p + 7), ff = buf[p + 9];
      if (ff & 0x40) return null;
      p += 10;
      const local = ff & 0x80 ? buf.subarray(p, p + 3 * (1 << ((ff & 7) + 1))) : null;
      if (local) p += local.length;
      const table = local ?? global;
      if (!table) return null;
      const minCode = buf[p++];
      const parts: Buffer[] = [];
      while (buf[p]) { parts.push(buf.subarray(p + 1, p + 1 + buf[p])); p += buf[p] + 1; }
      const data = Buffer.concat(parts);
      const clear = 1 << minCode, end = clear + 1;
      const idx = new Uint8Array(fw * fh);
      let size = minCode + 1, dict: number[][] = [], prev: number[] | null = null, o = 0, bit = 0;
      const reset = () => { dict = Array.from({ length: clear }, (_, i) => [i]); dict.push([], []); size = minCode + 1; prev = null; };
      reset();
      while (o < idx.length && bit + size <= data.length * 8) {
        let code = 0;
        for (let i = 0; i < size; i++, bit++) code |= ((data[bit >> 3] >> (bit & 7)) & 1) << i;
        if (code === clear) { reset(); continue; }
        if (code === end) break;
        const entry: number[] = code < dict.length ? dict[code] : prev ? [...prev, prev[0]] : [];
        for (const v of entry) if (o < idx.length) idx[o++] = v;
        if (prev) dict.push([...prev, entry[0]]);
        prev = entry;
        if (dict.length === 1 << size && size < 12) size++;
      }
      const rgba = new Uint8Array(w * h * 4);
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
        const v = idx[y * fw + x];
        if (v === transparent || fx + x >= w || fy + y >= h) continue;
        const q = ((fy + y) * w + fx + x) * 4;
        rgba[q] = table[v * 3]; rgba[q + 1] = table[v * 3 + 1]; rgba[q + 2] = table[v * 3 + 2]; rgba[q + 3] = 255;
      }
      return { w, h, rgba };
    } else return null;
  }
  return null;
}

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
