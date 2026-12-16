import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { TrainerProfile } from '../../shared/trainer'
import { copySocialImage, imageType, linkCopyWanted } from '../src/trainer/images'
import { api, newIp, newSocialUser, newUser } from './helpers'

const WEBP = (size = 1024) => { const b = new Uint8Array(size); b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]); return b }
const PNG = (size = 512) => { const b = new Uint8Array(size); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b }
const JPEG = (size = 2048) => { const b = new Uint8Array(size); b.set([0xff, 0xd8, 0xff, 0xe0]); return b }

/** PUT /api/me/image con i campi indicati (multipart, come il sito). */
function upload(cookie: string, fields: Record<string, Uint8Array | string>) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === 'string') form.append(key, value)
    else form.append(key, new Blob([value]), key)
  }
  return exports.default.fetch('https://dreamdex.dev/api/me/image', {
    method: 'PUT', body: form, headers: { origin: 'https://dreamdex.dev', 'cf-connecting-ip': newIp(), cookie },
  })
}
const filesOf = async (userId: string) => (await env.IMAGES.list({ prefix: userId })).objects.map((o) => o.key)

describe('riconoscere il tipo dai primi byte', () => {
  it('WebP, PNG, JPEG sì; exe, SVG, vuoto no', () => {
    expect(imageType(WEBP())).toBe('webp')
    expect(imageType(PNG())).toBe('png')
    expect(imageType(JPEG())).toBe('jpg')
    expect(imageType(new TextEncoder().encode('MZ\x90\x00 programma'))).toBeNull()
    expect(imageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(imageType(new Uint8Array())).toBeNull()
  })
})

describe('immagine del Trainer', () => {
  it('WebP + anteprima JPEG: indirizzi nuovi, serviti con cache lunga', async () => {
    const { cookie } = await newUser()
    const response = await upload(cookie, { image: WEBP(), preview: JPEG() })
    expect(response.status).toBe(200)
    const p = (await response.json()) as TrainerProfile
    expect(p.image).toMatch(/^\/api\/img\/.+\.webp$/)
    expect(p.preview).toMatch(/^\/api\/img\/.+\.jpg$/)
    const file = await api(p.image!.slice(4), '')
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('image/webp')
    expect(file.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect((await file.arrayBuffer()).byteLength).toBe(1024)
    expect((await api(p.preview!.slice(4), '')).headers.get('content-type')).toBe('image/jpeg')
  })

  it('un secondo caricamento cambia indirizzo e cancella i file vecchi', async () => {
    const { cookie, userId } = await newUser()
    const first = (await (await upload(cookie, { image: WEBP(), preview: JPEG() })).json()) as TrainerProfile
    const second = (await (await upload(cookie, { image: PNG() })).json()) as TrainerProfile
    expect(second.image).not.toBe(first.image)
    expect(second.preview).toBe(second.image)
    expect((await api(first.image!.slice(4), '')).status).toBe(404)
    expect((await api(first.preview!.slice(4), '')).status).toBe(404)
    expect(await filesOf(userId)).toHaveLength(1)
  })

  it('file non immagine, campo mancante, troppo grande: rifiutati e niente salvato', async () => {
    const { cookie, userId } = await newUser()
    const bad = async (fields: Record<string, Uint8Array | string>, status: number, error: string) => {
      const response = await upload(cookie, fields)
      expect(response.status).toBe(status)
      expect(await response.json()).toEqual({ error })
    }
    await bad({ image: new TextEncoder().encode('MZ programma') }, 400, 'badImage')
    await bad({ image: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>') }, 400, 'badImage')
    await bad({ preview: JPEG() }, 400, 'badImage')
    await bad({ image: 'testo' }, 400, 'badImage')
    await bad({ image: WEBP(), preview: new TextEncoder().encode('MZ') }, 400, 'badImage')
    await bad({ image: WEBP(204_801) }, 413, 'tooBig')
    await bad({ image: WEBP(), preview: JPEG(204_801) }, 413, 'tooBig')
    expect(await filesOf(userId)).toEqual([])
  })

  it('più di 10 cambi in un\'ora: 429', async () => {
    const { cookie } = await newUser()
    for (let i = 0; i < 10; i++) expect((await upload(cookie, { image: PNG() })).status).toBe(200)
    const response = await upload(cookie, { image: PNG() })
    expect(response.status).toBe(429)
    expect(await response.json()).toEqual({ error: 'limit' })
  })

  it('Togli immagine: torna l\'iniziale, file spariti', async () => {
    const { cookie, userId } = await newUser()
    await upload(cookie, { image: WEBP(), preview: JPEG() })
    const response = await api('/me/image', cookie, { method: 'DELETE' })
    expect(response.status).toBe(200)
    expect(((await response.json()) as TrainerProfile).image).toBeNull()
    expect(await filesOf(userId)).toEqual([])
  })

  it('file troppo grande: rifiutato prima di leggerlo tutto', async () => {
    const { cookie } = await newUser()
    const response = await exports.default.fetch('https://dreamdex.dev/api/me/image', {
      method: 'PUT', body: new Uint8Array(1_000_000),
      headers: { origin: 'https://dreamdex.dev', 'cf-connecting-ip': newIp(), cookie, 'content-type': 'multipart/form-data; boundary=x' },
    })
    expect(response.status).toBe(413)
  })

  it('immagine tolta apposta: collegando Google o Discord più tardi non torna', async () => {
    const { cookie, userId } = await newUser()
    expect(await linkCopyWanted(env.DB, userId)).toBe(true)
    await upload(cookie, { image: WEBP() })
    expect(await linkCopyWanted(env.DB, userId)).toBe(false)
    expect((await api('/me/image', cookie, { method: 'DELETE' })).status).toBe(200)
    expect(await linkCopyWanted(env.DB, userId)).toBe(false)
  })

  it('file che non esiste: 404; senza sessione non si carica', async () => {
    expect((await api('/img/niente.webp', '')).status).toBe(404)
    expect((await upload('', { image: WEBP() })).status).toBe(401)
  })
})

describe('immagine di Google o Discord copiata', () => {
  const fetcher = (body: BodyInit | null, init: ResponseInit = {}) => (async () => new Response(body, init)) as unknown as typeof fetch

  it('PNG scaricato: diventa l\'immagine del sito e dell\'anteprima', async () => {
    const { userId, user } = await newSocialUser('Copia Png')
    expect(await copySocialImage(env, userId, 'https://lh3.googleusercontent.com/a/abc=s96-c', fetcher(PNG(), { headers: { 'content-type': 'image/png' } }))).toBe(true)
    const p = (await (await api(`/trainer/${user.username}`, '')).json()) as TrainerProfile
    expect(p.image).toMatch(/\.png$/)
    expect(p.preview).toBe(p.image)
  })

  it('Discord animato (.gif): si chiede la versione ferma in PNG', async () => {
    const { userId } = await newSocialUser('Copia Gif')
    let asked = ''
    const ok = await copySocialImage(env, userId, 'https://cdn.discordapp.com/avatars/1/a_abc.gif', (async (u: string) => { asked = u; return new Response(PNG()) }) as unknown as typeof fetch)
    expect(ok).toBe(true)
    expect(asked).toBe('https://cdn.discordapp.com/avatars/1/a_abc.png')
  })

  it('404, pagina HTML, file enorme, rete giù: niente immagine, nessun errore', async () => {
    const { userId, user } = await newSocialUser('Copia Rotta')
    const url = 'https://cdn.discordapp.com/avatars/1/a.png'
    expect(await copySocialImage(env, userId, url, fetcher('no', { status: 404 }))).toBe(false)
    expect(await copySocialImage(env, userId, url, fetcher('<html></html>'))).toBe(false)
    expect(await copySocialImage(env, userId, url, fetcher(PNG(300_000)))).toBe(false)
    expect(await copySocialImage(env, userId, url, (async () => { throw new Error('giù') }) as unknown as typeof fetch)).toBe(false)
    expect(await copySocialImage(env, userId, 'http://non-sicuro.example/a.png', fetcher(PNG()))).toBe(false)
    // Solo Google e Discord; e un rimando verso un altro indirizzo non si segue
    expect(await copySocialImage(env, userId, 'https://evil.example/a.png', fetcher(PNG()))).toBe(false)
    expect(await copySocialImage(env, userId, 'https://lh3.googleusercontent.com.evil.example/a.png', fetcher(PNG()))).toBe(false)
    expect(await copySocialImage(env, userId, url, fetcher(null, { status: 302, headers: { location: 'https://evil.example/a.png' } }))).toBe(false)
    let asked: RequestInit | undefined
    await copySocialImage(env, userId, url, (async (_u: string, init: RequestInit) => { asked = init; return new Response('x', { status: 404 }) }) as unknown as typeof fetch)
    expect(asked?.redirect).toBe('manual')
    const p = (await (await api(`/trainer/${user.username}`, '')).json()) as TrainerProfile
    expect(p.image).toBeNull()
    expect(await filesOf(userId)).toEqual([])
  })
})
