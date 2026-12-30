/** I file delle immagini nel magazzino R2 (immagini dei Trainer e dei team pubblicati), serviti da /api/img/<file>. */

export type ImageType = 'webp' | 'png' | 'jpg'

export const CONTENT_TYPE: Record<ImageType, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' }

const starts = (bytes: Uint8Array, sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b)

/** Il tipo dell'immagine dai primi byte (mai dal nome o da quello che dice chi la manda); null = non accettata. */
export function imageType(bytes: Uint8Array): ImageType | null {
  if (starts(bytes, [0x52, 0x49, 0x46, 0x46]) && starts(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'webp'
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  if (starts(bytes, [0xff, 0xd8, 0xff])) return 'jpg'
  return null
}

/** Salva un'immagine (già controllata) col nome `base` e l'estensione giusta: restituisce il nome del file. */
export async function putFile(env: Env, base: string, bytes: Uint8Array): Promise<string> {
  const type = imageType(bytes)!
  const file = `${base}.${type}`
  await env.IMAGES.put(file, bytes, { httpMetadata: { contentType: CONTENT_TYPE[type] } })
  return file
}

export async function dropFiles(env: Env, names: (string | null)[]): Promise<void> {
  const files = names.filter((name): name is string => !!name)
  if (files.length) await env.IMAGES.delete(files)
}
