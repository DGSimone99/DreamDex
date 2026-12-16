import { exports } from 'cloudflare:workers'
import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { requireUser, type AppEnv } from '../src/session'

// Un'app di prova con un solo indirizzo protetto
const app = new Hono<AppEnv>().get('/protetto', requireUser, (c) => c.json({ userId: c.get('userId') }))

describe('controllo di accesso', () => {
  it('senza sessione risponde 401', async () => {
    const response = await app.request('/protetto')
    expect(response.status).toBe(401)
  })

  it('con la sessione passa e sa chi sei', async () => {
    const signUp = await exports.default.fetch('https://dreamdex.dev/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://dreamdex.dev' },
      body: JSON.stringify({ email: 's@b.it', password: 'password1', username: 'utente_s' }),
    })
    const cookie = (signUp.headers.get('set-cookie') ?? '').split(';')[0]
    const response = await app.request('/protetto', { headers: { cookie } })
    expect(response.status).toBe(200)
    expect(((await response.json()) as { userId: string }).userId).toBeTruthy()
  })
})
