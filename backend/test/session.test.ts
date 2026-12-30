import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { requireUser, type AppEnv } from '../src/session'
import { newUser } from './helpers'

// Un'app di prova con un solo indirizzo protetto
const app = new Hono<AppEnv>().get('/protetto', requireUser, (c) => c.json({ userId: c.get('userId') }))

describe('controllo di accesso', () => {
  it('senza sessione risponde 401', async () => {
    const response = await app.request('/protetto')
    expect(response.status).toBe(401)
  })

  it('con la sessione passa e sa chi sei', async () => {
    const { userId, cookie } = await newUser()
    const response = await app.request('/protetto', { headers: { cookie } })
    expect(response.status).toBe(200)
    expect(((await response.json()) as { userId: string }).userId).toBe(userId)
  })
})
