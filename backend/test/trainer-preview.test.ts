import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { previewPage } from '../src/trainer/preview'
import { api, newIp, newUser } from './helpers'

/** La index.html del sito, ridotta alle parti che l'anteprima riscrive. */
const INDEX = `<!doctype html><html><head>
<meta name="description" content="Team grade, weak spots." />
<meta property="og:title" content="DreamDex: build and rate your Pokémon team" />
<meta property="og:description" content="Team grade, weak spots." />
<meta property="og:url" content="https://dreamdex.dev/" />
<meta property="og:image" content="https://dreamdex.dev/og-image.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="DreamDex team" />
<meta name="twitter:card" content="summary_large_image" />
<title>DreamDex</title></head><body><div id="root"></div></body></html>`

const origin = async () => new Response(INDEX, { headers: { 'content-type': 'text/html; charset=utf-8' } })
const page = (path: string, lang = 'it-IT', from = origin) =>
  previewPage(new Request(`https://dreamdex.dev${path}`, { headers: { 'accept-language': lang } }), env, from)
const meta = (html: string, attr: string) => html.match(new RegExp(`<meta ${attr} content="([^"]*)"`))?.[1]

async function trainer(bio: string, withImage: boolean) {
  const user = await newUser()
  await api('/me/profile', user.cookie, { method: 'PATCH', body: JSON.stringify({ bio }) })
  if (withImage) {
    const png = new Uint8Array(64); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const jpg = new Uint8Array(64); jpg.set([0xff, 0xd8, 0xff, 0xe0])
    const form = new FormData(); form.append('image', new Blob([png]), 'a'); form.append('preview', new Blob([jpg]), 'b')
    await exports.default.fetch('https://dreamdex.dev/api/me/image', { method: 'PUT', body: form, headers: { origin: 'https://dreamdex.dev', 'cf-connecting-ip': newIp(), cookie: user.cookie } })
  }
  return user
}

describe('anteprima del link /trainer/<nome>', () => {
  it('con descrizione e immagine: titolo, descrizione, immagine del Trainer', async () => {
    const { username } = await trainer('Gioco NatDex OU.', true)
    const response = await page(`/trainer/${username}`)
    expect(response.status).toBe(200)
    // Come il resto del sito: si ricontrolla a ogni visita (dopo un rilascio i file vecchi non ci sono più)
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(response.headers.get('vary')).toMatch(/accept-language/i)
    const html = await response.text()
    expect(html).toContain(`<title>${username} · Trainer su DreamDex</title>`)
    expect(meta(html, 'property="og:title"')).toBe(`${username} · Trainer su DreamDex`)
    expect(meta(html, 'name="description"')).toBe('Gioco NatDex OU.')
    expect(meta(html, 'property="og:description"')).toBe('Gioco NatDex OU.')
    expect(meta(html, 'property="og:image"')).toMatch(/^https:\/\/dreamdex\.dev\/api\/img\/.+-og\.jpg$/)
    expect(meta(html, 'property="og:image:width"')).toBe('512')
    expect(meta(html, 'name="twitter:card"')).toBe('summary')
    expect(meta(html, 'property="og:url"')).toBe(`https://dreamdex.dev/trainer/${username}`)
    expect(html).toContain('<div id="root"></div>')
  })

  it('senza descrizione né immagine: frase fissa e immagine del sito', async () => {
    const { username } = await trainer('', false)
    const html = await (await page(`/trainer/${username}`)).text()
    expect(meta(html, 'property="og:description"')).toBe(`Guarda i Pokémon e i team preferiti di ${username} su DreamDex.`)
    expect(meta(html, 'property="og:image"')).toBe('https://dreamdex.dev/og-image.png')
    expect(meta(html, 'property="og:image:width"')).toBe('1200')
  })

  it('in inglese se il browser non è italiano', async () => {
    const { username } = await trainer('', false)
    const html = await (await page(`/trainer/${username}`, 'en-GB,en;q=0.9')).text()
    expect(html).toContain(`<title>${username} · Trainer on DreamDex</title>`)
    expect(meta(html, 'property="og:description"')).toBe(`See ${username}'s favourite Pokémon and teams on DreamDex.`)
  })

  it('descrizione con HTML e virgolette: solo testo, mai codice', async () => {
    const { username } = await trainer('<script>alert(1)</script> "ciao" & co', false)
    const html = await (await page(`/trainer/${username}`)).text()
    expect(html).not.toContain('<script>alert(1)')
    expect(meta(html, 'property="og:description"')).toBe('&lt;script&gt;alert(1)&lt;/script&gt; &quot;ciao&quot; &amp; co')
  })

  it('Trainer che non esiste: 404, non indicizzare, la pagina del sito c\'è', async () => {
    const response = await page('/trainer/nessuno_qui_xy')
    expect(response.status).toBe(404)
    const html = await response.text()
    expect(html).toContain('<meta name="robots" content="noindex">')
    expect(html).toContain('<div id="root"></div>')
    expect((await page('/trainer/nome%20con%20spazi')).status).toBe(404)
    // Un link rotto (codifica non valida): la pagina "non trovato" del sito, non un errore del server
    expect((await page('/trainer/%E0')).status).toBe(404)
  })

  it('se il profilo non si legge: la pagina normale; se anche il sito non risponde: 502', async () => {
    const broken = { ...env, DB: { prepare: () => { throw new Error('giù') } } } as unknown as Env
    const ok = await previewPage(new Request('https://dreamdex.dev/trainer/rosso'), broken, origin)
    expect(ok.status).toBe(200)
    expect(await ok.text()).toContain('<title>DreamDex</title>')
    const down = await previewPage(new Request('https://dreamdex.dev/trainer/rosso'), env, async () => { throw new Error('giù') })
    expect(down.status).toBe(502)
  })
})
