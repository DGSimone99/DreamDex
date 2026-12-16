/**
 * Leggere gli sprite di Showdown negli script (sprite-backs, sprite-feet): un PNG o il primo fotogramma di una GIF in
 * RGBA, senza librerie.
 */
import { inflateSync } from 'node:zlib';

export interface Image { w: number; h: number; rgba: Uint8Array }

/** Un PNG non interlacciato in RGBA (palette, grigi, RGB, con o senza alfa; 8 bit o meno per la palette). */
export function decodePng(buf: Buffer): Image | null {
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
export function decodeGifFirstFrame(buf: Buffer): Image | null {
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
