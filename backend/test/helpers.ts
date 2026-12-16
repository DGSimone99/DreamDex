import { env, exports } from 'cloudflare:workers'

let counter = 0

/** Un indirizzo IP nuovo: i limiti di Better Auth (iscrizioni, accessi, cambio password) sono per IP. */
export const newIp = () => `10.${(++counter >> 16) & 255}.${(counter >> 8) & 255}.${counter & 255}`

/** Nuovo utente iscritto: restituisce id, cookie della sessione, email, nome utente e password. */
export async function newUser(username = `u${counter + 1}_${Date.now() % 1e6}`) {
  const ip = newIp()
  const email = `u${counter}-${Date.now()}@test.it`
  const password = 'password1'
  const response = await exports.default.fetch('https://dreamdex.dev/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://dreamdex.dev', 'cf-connecting-ip': ip },
    body: JSON.stringify({ email, password, username }),
  })
  if (response.status !== 200) throw new Error(`Iscrizione fallita: ${response.status} ${await response.text()}`)
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0]
  const row = await env.DB.prepare('SELECT id FROM user WHERE email = ?').bind(email).first<{ id: string }>()
  return { userId: row!.id, cookie, email, username, password }
}

/** Chiamata all'API con il cookie della sessione (ogni chiamata da un IP nuovo, se non è indicato). */
export function api(path: string, cookie: string, init: RequestInit = {}) {
  return exports.default.fetch(`https://dreamdex.dev/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', origin: 'https://dreamdex.dev', 'cf-connecting-ip': newIp(), cookie, ...init.headers },
  })
}

/** POST con corpo JSON. */
export const postJson = (path: string, cookie: string, body: unknown, headers: Record<string, string> = {}) =>
  api(path, cookie, { method: 'POST', body: JSON.stringify(body), headers })

/** Il cookie della sessione da una risposta (vuoto se non c'è). */
export const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]

/** Utente come se fosse entrato con Google: creato dalla libreria (passa dagli stessi controlli), senza password. */
export async function newSocialUser(name: string) {
  const { auth } = await import('../src/auth')
  const ctx = await auth.$context
  const email = `s${++counter}-${Date.now()}@gmail.test`
  const user = await ctx.internalAdapter.createUser({ email, name, emailVerified: true }, { method: 'oauth', oauth: { providerId: 'google' } })
  await ctx.internalAdapter.linkAccount({ userId: user.id, providerId: 'google', accountId: `g${counter}` })
  const session = await ctx.internalAdapter.createSession(user.id)
  // Il cookie firmato come lo fa Better Auth: token.firma (HMAC-SHA256 in base64)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(ctx.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(session.token)))))
  const cookie = `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(`${session.token}.${sig}`)}`
  return { userId: user.id, cookie, email, user: user as typeof user & { username: string; displayUsername: string } }
}
