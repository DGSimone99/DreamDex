import { env, exports } from 'cloudflare:workers'
import { vi } from 'vitest'
import { mailer, type EmailMessage } from '../src/email'

let counter = 0

/** Un indirizzo IP nuovo: i limiti di Better Auth (iscrizioni, accessi, cambio password) sono per IP. */
export const newIp = () => `10.${(++counter >> 16) & 255}.${(counter >> 8) & 255}.${counter & 255}`

/** Nuovo utente iscritto: restituisce id, cookie della sessione, email, nome utente e password. */
export async function newUser(username = `u${counter + 1}_${Date.now() % 1e6}`) {
  const email = `u${++counter}-${Date.now()}@test.it`
  const password = 'password1'
  const response = await postJson('/auth/sign-up/email', '', { email, password, username })
  if (response.status !== 200) throw new Error(`Iscrizione fallita: ${response.status} ${await response.text()}`)
  const cookie = cookieOf(response)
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

/** L'email dell'utente come se avesse aperto il link di conferma. */
export const verifyEmail = (userId: string) => env.DB.prepare('UPDATE user SET emailVerified = 1 WHERE id = ?').bind(userId).run()

/** Un Trainer che può pubblicare (email confermata). */
export async function newTrainer() {
  const user = await newUser()
  await verifyEmail(user.userId)
  return user
}

/** Sei Pokémon legali in tutti i formati della Community, una mossa ciascuno. */
export const SIX: [string, string][] = [
  ['Great Tusk', 'Earthquake'], ['Gholdengo', 'Shadow Ball'], ['Kingambit', 'Sucker Punch'],
  ['Corviknight', 'Brave Bird'], ['Toxapex', 'Recover'], ['Zapdos', 'Hurricane'],
]
export const teamText = (mons: [string, string][] = SIX) => mons.map(([name, move]) => `${name}\n${move ? `- ${move}` : ''}`).join('\n\n')
export const publishBody = (changes: Record<string, unknown> = {}) => ({ savedId: 's1', name: 'Prova', note: '', format: 'gen9ou', text: teamText(), ...changes })

/** Mi piace, segnalazioni e scelte di chi gestisce, come le manda il sito. */
export const like = (code: string, cookie: string, method = 'PUT') => api(`/me/likes/${code}`, cookie, { method })
export const report = (code: string, cookie: string, body: unknown = { reason: 'spam', text: '' }) => postJson(`/me/reports/${code}`, cookie, body)
export const moderate = (code: string, cookie: string, action: string) => postJson(`/me/moderate/${code}`, cookie, { action })

/** Le email non partono davvero: si intercettano e si leggono. `only` = solo quelle a un indirizzo; `fail` = l'invio non riesce. */
export function catchEmails({ only, fail = false }: { only?: string; fail?: boolean } = {}): EmailMessage[] {
  const sent: EmailMessage[] = []
  vi.spyOn(mailer, 'send').mockImplementation(async (message) => {
    if (only && message.to !== only) return
    sent.push(message)
    if (fail) throw new Error('giù')
  })
  return sent
}

const image = (signature: number[]) => (size = 512) => { const bytes = new Uint8Array(size); bytes.set(signature); return bytes }
export const WEBP = image([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
export const PNG = image([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export const JPEG = image([0xff, 0xd8, 0xff, 0xe0])

/** PUT /api/me/image con i campi indicati (multipart, come il sito). */
export function uploadImage(cookie: string, fields: Record<string, Uint8Array | string>) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === 'string') form.append(key, value)
    else form.append(key, new Blob([value]), key)
  }
  return exports.default.fetch('https://dreamdex.dev/api/me/image', {
    method: 'PUT', body: form, headers: { origin: 'https://dreamdex.dev', 'cf-connecting-ip': newIp(), cookie },
  })
}

let seeded = 0
/** Un team già pubblicato, scritto direttamente nel database (i voti e le date che servono al test). */
export async function seedTeam(userId: string, row: { format?: string; mons?: string[]; overall?: number | null; likes?: number; at?: number; hidden?: number; text?: string; version?: string | null } = {}) {
  const code = `t${String(++seeded).padStart(7, '0')}`
  const overall = row.overall === undefined ? 80 : row.overall
  const vote = overall === null ? null : JSON.stringify({ overall, grade: 'A', areas: { strength: 1, defense: 2, speed: 3, meta: 4 }, teamType: 'balance', styles: [] })
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO community_team (code, user_id, saved_id, name, format, text, overall, vote, vote_version, likes, hidden, created_at, updated_at)
      VALUES (?, ?, 'salvato', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(code, userId, code, row.format ?? 'gen9ou', row.text ?? teamText(), overall, vote, row.version ?? null, row.likes ?? 0, row.hidden ?? 0, row.at ?? seeded, row.at ?? seeded),
    ...(row.mons ?? ['greattusk']).map((mon) => env.DB.prepare('INSERT INTO community_mon (code, mon) VALUES (?, ?)').bind(code, mon)),
  ])
  return code
}

/** L'id di chi gestisce il sito nei test (vitest.config.ts lo mette in ADMIN_IDS). */
export const ADMIN_ID = 'admin-dei-test'

/** Chi gestisce il sito: un utente col codice che i test mettono in ADMIN_IDS. */
export async function admin() {
  const user = await newTrainer()
  await env.DB.batch([
    env.DB.prepare('PRAGMA defer_foreign_keys = on'),
    env.DB.prepare('UPDATE session SET userId = ? WHERE userId = ?').bind(ADMIN_ID, user.userId),
    env.DB.prepare('UPDATE account SET userId = ? WHERE userId = ?').bind(ADMIN_ID, user.userId),
    env.DB.prepare('UPDATE user SET id = ? WHERE id = ?').bind(ADMIN_ID, user.userId),
  ])
  return user
}
