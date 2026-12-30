import { env } from 'cloudflare:workers'
import { waitOnExecutionContext, createExecutionContext } from 'cloudflare:test'
import { decode, encode } from 'fast-png'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HALL_PLACES } from '../../shared/community'
import { drawHall } from '../src/community/hall'
import { drawTeam, sprites } from '../src/community/picture'
import worker from '../src/index'
import { api, newTrainer, postJson, publishBody, seedTeam, SIX, teamText } from './helpers'

/** Uno sprite finto: un quadrato pieno di un colore su fondo trasparente, 96×96. */
const square = (r: number, g: number, b: number) => {
  const data = new Uint8Array(96 * 96 * 4)
  for (let y = 20; y < 86; y++) for (let x = 20; x < 76; x++) data.set([r, g, b, 255], (y * 96 + x) * 4)
  return encode({ width: 96, height: 96, data, channels: 4 })
}
const RED = square(255, 0, 0), BLUE = square(0, 0, 255)
const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((sprite) => ({ sprite, color: '#78C850' }))
const pixel = (png: Uint8Array, x: number, y: number) => {
  const image = decode(png)
  const at = (Math.round(y * image.height) * image.width + Math.round(x * image.width)) * image.channels
  return [...image.data.slice(at, at + 3)]
}
const load = async (id: string) => (id === 'a' ? RED : BLUE)
const keyOf = async (code: string) => (await env.DB.prepare('SELECT image_key k FROM community_team WHERE code = ?').bind(code).first<{ k: string | null }>())?.k ?? null
const exists = async (file: string) => (await env.IMAGES.head(file)) !== null
afterEach(() => vi.restoreAllMocks())

describe('il disegno', () => {
  it('1200×630, leggero, il primo Pokémon al centro', async () => {
    const png = await drawHall(six, load)
    const image = decode(png)
    expect([image.width, image.height]).toEqual([1200, 630])
    expect(png.byteLength).toBeLessThan(200_000)
    expect(pixel(png, HALL_PLACES[0].x, 0.6)).toEqual([255, 0, 0])
    const other = await drawHall([six[1], six[0], ...six.slice(2)], load)
    expect(pixel(other, HALL_PLACES[0].x, 0.6)).toEqual([0, 0, 255])
  })
  it('uno sprite che manca o rotto: disegna gli altri; nessuno: errore', async () => {
    const png = await drawHall(six, async (id) => (id === 'b' ? null : id === 'c' ? new Uint8Array([1, 2]) : RED))
    expect(pixel(png, HALL_PLACES[0].x, 0.6)).toEqual([255, 0, 0])
    await expect(drawHall(six, async () => null)).rejects.toThrow()
  })
})

describe('l\'immagine del team', () => {
  it('pubblicando nasce dopo la risposta; modificando cambia; togliendo sparisce', async () => {
    const asked = vi.spyOn(sprites, 'load').mockResolvedValue(RED)
    const { cookie } = await newTrainer()
    const send = async (method: string, path: string, body?: unknown) => {
      const ctx = createExecutionContext()
      const response = await worker.fetch(new Request(`https://dreamdex.dev/api/me/teams${path}`, { method, headers: { cookie, 'content-type': 'application/json', origin: 'https://dreamdex.dev' }, body: body ? JSON.stringify(body) : undefined }), env, ctx)
      await waitOnExecutionContext(ctx)
      return response
    }
    const { code } = (await (await send('POST', '', publishBody())).json()) as { code: string }
    const first = (await keyOf(code))!
    expect(first).toMatch(/\.png$/)
    expect(asked.mock.calls.map(([, id]) => id).sort()).toEqual(['corviknight', 'gholdengo', 'greattusk', 'kingambit', 'toxapex', 'zapdos'])
    const shown = await api(`/img/${first}`, '')
    expect(shown.headers.get('content-type')).toBe('image/png')
    await send('PUT', `/${code}`, publishBody({ name: 'Solo il nome' }))
    expect(await keyOf(code)).toBe(first)
    await send('PUT', `/${code}`, publishBody({ text: teamText([...SIX].reverse()) }))
    const second = (await keyOf(code))!
    expect(second).not.toBe(first)
    expect([await exists(first), await exists(second)]).toEqual([false, true])
    await send('DELETE', `/${code}`)
    expect(await exists(second)).toBe(false)
  }, 60_000)

  it('sprite che non arrivano: resta senza immagine, con un tentativo in più', async () => {
    vi.spyOn(sprites, 'load').mockResolvedValue(null)
    const { userId } = await newTrainer(), code = await seedTeam(userId)
    expect(await drawTeam(env, code)).toBe(false)
    expect(await env.DB.prepare('SELECT image_key, image_tries FROM community_team WHERE code = ?').bind(code).first()).toEqual({ image_key: null, image_tries: 1 })
  }, 30_000)

  it('uno sprite che non arriva adesso: niente immagine a metà, si riprova; se non esiste si disegnano gli altri', async () => {
    const missing = new Set<string>()
    const reply = (status: number) => vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const id = String(url)
      if (missing.size === 0) missing.add(id)
      return missing.has(id) ? new Response('', { status }) : new Response(RED, { status: 200 })
    })
    reply(503)
    const seen: string[] = []
    const load = (id: string) => { seen.push(id); return sprites.load(env, id) }
    await expect(drawHall(six, load)).rejects.toThrow()
    reply(404)
    expect((await drawHall(six, load)).length).toBeGreaterThan(1000)
    // Una risposta che non è un'immagine non si tiene
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>', { status: 200 }))
    await expect(sprites.load(env, 'pagina')).rejects.toThrow()
    expect(await env.IMAGES.head('sprites/pagina.png')).toBeNull()
  })
  it('chi elimina l\'account porta via anche le immagini dei suoi team', async () => {
    vi.spyOn(sprites, 'load').mockResolvedValue(RED)
    const { userId, cookie, password } = await newTrainer(), code = await seedTeam(userId)
    expect(await drawTeam(env, code)).toBe(true)
    const file = (await keyOf(code))!
    expect(await exists(file)).toBe(true)
    expect((await postJson('/auth/delete-user', cookie, { password })).status).toBe(200)
    expect(await exists(file)).toBe(false)
  }, 30_000)
})
