import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { canLinkAccount } from '../src/linking'
import { newTrainer, newUser, postJson } from './helpers'

const post = (path: string, body: unknown) => postJson(`/auth${path}`, '', body)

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
  it('email non confermata: niente collegamento', async () => {
    const { userId } = await newUser()
    expect(await canLinkAccount(env.DB, { userId, providerId: 'google' })).toBe(false)
  })

  it('email confermata: collegamento permesso', async () => {
    const { userId } = await newTrainer()
    expect(await canLinkAccount(env.DB, { userId, providerId: 'google' })).toBe(true)
  })

  it('la password di un nuovo utente si crea sempre', async () => {
    expect(await canLinkAccount(env.DB, { userId: 'nuovo', providerId: 'credential' })).toBe(true)
  })
})
