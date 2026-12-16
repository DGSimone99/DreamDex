import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

const BASE = 'https://dreamdex.dev/api/auth'

// Chiamata POST con corpo JSON, come farebbe il sito (Origin = il sito stesso)
function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return exports.default.fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://dreamdex.dev', ...headers },
    body: JSON.stringify(body),
  })
}

describe('account con email e password', () => {
  it('iscrizione con email e password crea la sessione', async () => {
    const signUp = await post('/sign-up/email', { email: 'a@b.it', password: 'password1', username: 'utente_a' })
    expect(signUp.status).toBe(200)

    // Il cookie della sessione: invisibile al JavaScript della pagina, solo su HTTPS, non mandato da altri siti
    const cookie = signUp.headers.get('set-cookie') ?? ''
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie.toLowerCase()).toContain('samesite=lax')

    // Con quel cookie il server sa chi sei
    const session = await exports.default.fetch(`${BASE}/get-session`, { headers: { cookie: cookie.split(';')[0] } })
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe('a@b.it')
  })

  it('password sotto 8 caratteri rifiutata', async () => {
    const response = await post('/sign-up/email', { email: 'c@d.it', password: 'corta12', username: 'utente_c' })
    expect(response.status).toBe(400)
  })

  it('undicesimo tentativo sbagliato bloccato', async () => {
    await post('/sign-up/email', { email: 'e@f.it', password: 'password1', username: 'utente_e' })
    const wrong = () => post('/sign-in/email', { email: 'e@f.it', password: 'sbagliata1' }, { 'cf-connecting-ip': '1.2.3.4' })

    for (let i = 0; i < 10; i++) expect((await wrong()).status).toBe(401)
    expect((await wrong()).status).toBe(429)
  })
})

describe('sito di sviluppo (localhost)', () => {
  const signUp = (url: string, n: number) => exports.default.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:5173', 'cf-connecting-ip': `10.99.0.${n}` },
    body: JSON.stringify({ email: `dev${n}@b.it`, password: 'password1', username: `dev_${n}` }),
  })

  it('online (dreamdex.dev) una richiesta da localhost è rifiutata', async () => {
    const response = await signUp(`${BASE}/sign-up/email`, 1)
    expect(response.status).toBe(403)
  })

  it('con il server sul PC (localhost) il sito di sviluppo è accettato', async () => {
    const response = await signUp('http://localhost:8788/api/auth/sign-up/email', 2)
    expect(response.status).toBe(200)
  })
})
