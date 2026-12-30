import { battleSpecies } from '../../../src/engine/dex'
import { importShowdown } from '../../../src/engine/sets'
import { spriteId, typeColor } from '../../../src/engine/spriteInfo'
import { dropFiles, imageType, putFile } from '../files'
import { drawHall } from './hall'

/** Gli sprite di Showdown: chiesti una volta, poi dal nostro magazzino. null = non esiste; se non arriva adesso, errore. Un oggetto così i test possono dare i loro. */
export const sprites = {
  async load(env: Env, id: string): Promise<Uint8Array | null> {
    const kept = await env.IMAGES.get(`sprites/${id}.png`)
    if (kept) return new Uint8Array(await kept.arrayBuffer())
    const response = await fetch(`https://play.pokemonshowdown.com/sprites/gen5/${id}.png`, { signal: AbortSignal.timeout(5000) })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Sprite ${id}: ${response.status}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (imageType(bytes) !== 'png') throw new Error(`Sprite ${id}: non è un PNG`)
    await env.IMAGES.put(`sprites/${id}.png`, bytes, { httpMetadata: { contentType: 'image/png' } })
    return bytes
  },
}

/**
 * Disegna e salva l'immagine del link di un team che non ce l'ha. Se non riesce (sprite che non arrivano) resta senza, con
 * un tentativo in più: il link usa l'immagine del sito e ci riprova il lavoro programmato.
 */
export async function drawTeam(env: Env, code: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT text FROM community_team WHERE code = ? AND image_key IS NULL').bind(code).first<{ text: string }>()
  if (!row) return false
  // Contato prima di disegnare: vale anche se Cloudflare ferma il lavoro a metà
  await env.DB.prepare('UPDATE community_team SET image_tries = image_tries + 1 WHERE code = ?').bind(code).run()
  try {
    const mons = importShowdown(row.text, 'en').sets.map((set) => {
      const species = battleSpecies(set)
      return { sprite: spriteId(species?.name ?? set.species) ?? '', color: typeColor(species?.types[0] ?? '') }
    })
    const file = await putFile(env, `team-${code}-${crypto.randomUUID()}`, await drawHall(mons, (id) => sprites.load(env, id)))
    // Nel frattempo il team può essere cambiato, sparito o disegnato da un altro giro: allora questo file non serve
    const saved = await env.DB.prepare('UPDATE community_team SET image_key = ?, image_tries = 0 WHERE code = ? AND text = ? AND image_key IS NULL').bind(file, code, row.text).run()
    if (!saved.meta.changes) await dropFiles(env, [file])
    return saved.meta.changes > 0
  } catch (error) {
    console.error(`Immagine del team ${code} non riuscita`, error)
    return false
  }
}
