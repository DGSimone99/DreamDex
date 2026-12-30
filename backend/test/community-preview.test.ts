import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { previewPage } from '../src/preview'
import { newTrainer, seedTeam } from './helpers'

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
const page = (path: string, lang = 'it-IT', from: Env = env) =>
  previewPage(new Request(`https://dreamdex.dev${path}`, { headers: { 'accept-language': lang } }), from, origin)
const meta = (html: string, attr: string) => html.match(new RegExp(`<meta ${attr} content="([^"]*)"`))?.[1]

async function team(name: string, note = '', image: string | null = null, hidden = 0) {
  const { userId, username } = await newTrainer(), code = await seedTeam(userId, { hidden, text: 'Great Tusk @ Leftovers\nAbility: Protosynthesis\n- Earthquake\n\nIndeedee-F (F) @ Psychic Seed\n- Psychic\n\nZapdos\n- Hurricane' })
  await env.DB.prepare('UPDATE community_team SET name = ?, note = ?, image_key = ? WHERE code = ?').bind(name, note, image, code).run()
  return { code, username }
}

describe('anteprima del link /team/<codice>', () => {
  it('nome, Trainer, nota e immagine grande del team', async () => {
    const { code, username } = await team('Pioggia', 'Prima Zapdos', 'team-x.png')
    const response = await page(`/team/${code}`)
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain(`<title>Pioggia · team di ${username} su DreamDex</title>`)
    expect(meta(html, 'property="og:title"')).toBe(`Pioggia · team di ${username} su DreamDex`)
    expect(meta(html, 'property="og:description"')).toBe('Prima Zapdos')
    expect(meta(html, 'property="og:url"')).toBe(`https://dreamdex.dev/team/${code}`)
    expect(meta(html, 'property="og:image"')).toBe('https://dreamdex.dev/api/img/team-x.png')
    expect([meta(html, 'property="og:image:width"'), meta(html, 'property="og:image:height"')]).toEqual(['1200', '630'])
    expect(meta(html, 'name="twitter:card"')).toBe('summary_large_image')
    expect(html).toContain('<div id="root"></div>')
  })

  it('in inglese; senza nota i Pokémon; senza immagine quella del sito', async () => {
    const { code, username } = await team('Rain')
    const html = await (await page(`/team/${code}/`, 'en-GB')).text()
    expect(html).toContain(`<title>Rain · team by ${username} on DreamDex</title>`)
    expect(meta(html, 'name="description"')).toBe('Great Tusk, Indeedee-F, Zapdos')
    expect(meta(html, 'property="og:image"')).toBe('https://dreamdex.dev/og-image.png')
  })

  it('nome e nota con HTML: solo testo', async () => {
    const { code } = await team('"><script>alert(1)</script>', '"><img src=x>')
    const html = await (await page(`/team/${code}`)).text()
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
  })

  it('codice che non c\'è, strano, o team nascosto: 404 e "non indicizzare"', async () => {
    const { code } = await team('Nascosto', '', null, 1)
    for (const path of [`/team/${code}`, '/team/zzzzzzzz', '/team/%E0', '/team/']) {
      const response = await page(path)
      expect(response.status, path).toBe(404)
      const html = await response.text()
      expect(html).toContain('<meta name="robots" content="noindex">')
      expect(html).not.toContain('Nascosto')
    }
  })

  it('se il database non risponde: la pagina normale', async () => {
    const broken = { ...env, DB: { prepare: () => { throw new Error('giù') } } } as unknown as Env
    const response = await page('/team/abcdefgh', 'it', broken)
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('<title>DreamDex</title>')
  })
})
