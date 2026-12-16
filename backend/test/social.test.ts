import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { canLinkAccount } from '../src/linking'

const post = (path: string, body: unknown) =>
  exports.default.fetch(`https://dreamdex.dev/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://dreamdex.dev' },
    body: JSON.stringify(body),
  })

describe('Google e Discord', () => {
  it('Google porta alla pagina di Google', async () => {
    const response = await post('/sign-in/social', { provider: 'google', callbackURL: '/' })
    expect(((await response.json()) as { url: string }).url).toMatch(/^https:\/\/accounts\.google\.com\//)
  })

  it('Discord porta alla pagina di Discord', async () => {
    const response = await post('/sign-in/social', { provider: 'discord', callbackURL: '/' })
    expect(((await response.json()) as { url: string }).url).toMatch(/^https:\/\/discord\.com\//)
  })
})

describe('collegare Google o Discord a un account esistente', () => {
  const userId = async (email: string) =>
    ((await env.DB.prepare('SELECT id FROM user WHERE email = ?').bind(email).first()) as { id: string }).id

  it('email non confermata: niente collegamento', async () => {
    await post('/sign-up/email', { email: 'l1@b.it', password: 'password1', username: 'utente_l1' })
    expect(await canLinkAccount(env.DB, { userId: await userId('l1@b.it'), providerId: 'google' })).toBe(false)
  })

  it('email confermata: collegamento permesso', async () => {
    await post('/sign-up/email', { email: 'l2@b.it', password: 'password1', username: 'utente_l2' })
    await env.DB.prepare('UPDATE user SET emailVerified = 1 WHERE email = ?').bind('l2@b.it').run()
    expect(await canLinkAccount(env.DB, { userId: await userId('l2@b.it'), providerId: 'google' })).toBe(true)
  })

  it('la password di un nuovo utente si crea sempre', async () => {
    expect(await canLinkAccount(env.DB, { userId: 'nuovo', providerId: 'credential' })).toBe(true)
  })
})
