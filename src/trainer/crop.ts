import { TRAINER_LIMITS } from '../../shared/trainer';

/** Il quadrato scelto, in pixel dell'immagine originale. */
export type CropBox = { x: number; y: number; size: number };

function draw(img: HTMLImageElement, box: CropBox, side: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.imageSmoothingQuality = 'high';
  // Fondo scuro sotto le immagini trasparenti (il JPEG non ha trasparenza)
  ctx.fillStyle = '#05060a';
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(img, box.x, box.y, box.size, box.size, 0, 0, side, side);
  return canvas;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('toBlob'))), type, quality));

/**
 * La parte scelta dell'immagine in due file: 256 px WebP per il sito (sotto i 200 KB: se serve si riprova più leggero, e
 * dove il browser non sa fare il WebP si passa al JPEG) e 512 px JPEG per le anteprime dei link (LinkedIn non legge il WebP).
 */
export async function cropToBlobs(img: HTMLImageElement, box: CropBox): Promise<{ site: Blob; preview: Blob }> {
  const small = draw(img, box, 256);
  let site = await toBlob(small, 'image/webp', 0.85);
  if (site.size > TRAINER_LIMITS.imageBytes) site = await toBlob(small, 'image/webp', 0.7);
  if (site.size > TRAINER_LIMITS.imageBytes || (site.type && site.type !== 'image/webp')) site = await toBlob(small, 'image/jpeg', 0.85);
  let preview = await toBlob(draw(img, box, 512), 'image/jpeg', 0.85);
  if (preview.size > TRAINER_LIMITS.imageBytes) preview = await toBlob(draw(img, box, 512), 'image/jpeg', 0.6);
  return { site, preview };
}
