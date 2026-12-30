import { TRAINER_LIMITS } from '../../../shared/trainer'
import { dropFiles, imageType, putFile } from '../files'
import { imageFiles } from './profile'

export { imageType }

/** I file attuali dell'immagine di un utente (nomi in R2). */
async function currentFiles(db: D1Database, userId: string): Promise<string[]> {
  const row = await db.prepare('SELECT image_key FROM trainer_profile WHERE user_id = ?').bind(userId).first<{ image_key: string | null }>()
  const { site, preview } = imageFiles(row?.image_key ?? null)
  return [site, preview].filter((f): f is string => !!f)
}

async function setKey(db: D1Database, userId: string, key: string | null): Promise<void> {
  const now = Date.now()
  await db
    .prepare('INSERT INTO trainer_profile (user_id, image_key, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET image_key = excluded.image_key, updated_at = excluded.updated_at')
    .bind(userId, key, now)
    .run()
}

/**
 * Salva l'immagine (già controllata): un nome nuovo a ogni cambio, così la cache del browser non mostra la vecchia.
 * `preview` = la copia per le anteprime dei link (null: le anteprime usano quella del sito). I file vecchi si cancellano.
 */
export async function storeImage(env: Env, userId: string, site: Uint8Array, preview: Uint8Array | null): Promise<void> {
  const old = await currentFiles(env.DB, userId)
  const base = `${userId}-${crypto.randomUUID()}`
  const siteFile = await putFile(env, base, site)
  const key = preview ? `${siteFile} ${await putFile(env, `${base}-og`, preview)}` : siteFile
  await setKey(env.DB, userId, key)
  await dropFiles(env, old)
}

/** Togli immagine: si torna all'iniziale, i file spariscono. */
export async function removeImage(env: Env, userId: string): Promise<void> {
  const old = await currentFiles(env.DB, userId)
  await dropFiles(env, old)
  // '' = tolta apposta (niente immagine, ma Google o Discord collegati dopo non la rimettono)
  await env.DB.prepare("UPDATE trainer_profile SET image_key = '', updated_at = ? WHERE user_id = ?").bind(Date.now(), userId).run()
}

/**
 * Copia in R2 l'immagine del profilo Google o Discord (solo https, entro 5 secondi, un'immagine vera entro il limite).
 * Così chi guarda la pagina non chiede niente a Google o Discord, e l'immagine non si rompe se là cambia.
 * Ogni problema → false e nessuna immagine: non deve mai bloccare l'accesso.
 */
/** Collegando Google o Discord più tardi, si copia la loro foto? Solo se l'utente non ha mai avuto un'immagine (né l'ha tolta apposta). */
export async function linkCopyWanted(db: D1Database, userId: string): Promise<boolean> {
  return !(await db.prepare('SELECT 1 FROM trainer_profile WHERE user_id = ? AND image_key IS NOT NULL').bind(userId).first())
}

/** Da dove si copia la foto del profilo: solo i server delle immagini di Google e Discord. */
const SOCIAL_HOSTS = new Set(['lh3.googleusercontent.com', 'cdn.discordapp.com'])

export async function copySocialImage(env: Env, userId: string, url: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const target = new URL(url)
    if (target.protocol !== 'https:' || !SOCIAL_HOSTS.has(target.hostname)) return false
    // Discord animato: la stessa immagine ferma in PNG (le GIF non si accettano)
    if (target.hostname === 'cdn.discordapp.com' && target.pathname.endsWith('.gif')) target.pathname = target.pathname.slice(0, -4) + '.png'
    const response = await fetcher(target.href, { signal: AbortSignal.timeout(5000), redirect: 'manual' })
    if (!response.ok) return false
    if (Number(response.headers.get('content-length') ?? 0) > TRAINER_LIMITS.imageBytes) return false
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > TRAINER_LIMITS.imageBytes || !imageType(bytes)) return false
    await storeImage(env, userId, bytes, null)
    return true
  } catch {
    return false
  }
}
