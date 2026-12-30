import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { previewPage } from '../src/preview'
import { api, JPEG, newUser, PNG, uploadImage } from './helpers'
import { meta, page } from './previewPage'

async function trainer(bio: string, withImage: boolean) {
  const user = await newUser()
  await api('/me/profile', user.cookie, { method: 'PATCH', body: JSON.stringify({ bio }) })
  if (withImage) await uploadImage(user.cookie, { image: PNG(), preview: JPEG() })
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
    const ok = await page('/trainer/rosso', undefined, broken)
    expect(ok.status).toBe(200)
    expect(await ok.text()).toContain('<title>DreamDex</title>')
    const down = await previewPage(new Request('https://dreamdex.dev/trainer/rosso'), env, async () => { throw new Error('giù') })
    expect(down.status).toBe(502)
  })
})
