import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

describe('server', () => {
  // Come un test con MockMvc: si chiama l'indirizzo e si controlla la risposta
  it('GET /api/health risponde ok', async () => {
    const response = await exports.default.fetch('https://dreamdex.dev/api/health')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it('un indirizzo che non esiste risponde 404', async () => {
    const response = await exports.default.fetch('https://dreamdex.dev/api/nope')
    expect(response.status).toBe(404)
  })
})

