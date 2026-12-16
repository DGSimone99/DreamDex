import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mailer, type EmailMessage } from '../src/email'
import { usernameBase } from '../src/username'
import { cookieOf, newIp, newSocialUser, newUser, postJson } from './helpers'

type ErrorBody = { code?: string; error?: string }
const signUp = (body: Record<string, unknown>) => postJson('/auth/sign-up/email', '', { password: 'password1', ...body })
const userRow = (id: string) =>
  env.DB.prepare('SELECT username, displayUsername, email, emailVerified FROM user WHERE id = ?').bind(id).first<Record<string, unknown>>()

afterEach(() => vi.restoreAllMocks())

describe('nome utente', () => {
  it('iscrizione senza nome utente rifiutata', async () => {
    const response = await signUp({ email: 'nouser@b.it' })
    expect(response.status).toBe(400)
    expect(((await response.json()) as ErrorBody).code).toBe('USERNAME_REQUIRED')
  })

  it('nome utente troppo corto, troppo lungo o con caratteri strani rifiutato', async () => {
    const code = async (username: string, email: string) => ((await (await signUp({ email, username })).json()) as ErrorBody).code
    expect(await code('ab', 'n1@b.it')).toBe('USERNAME_TOO_SHORT')
    expect(await code('a'.repeat(21), 'n2@b.it')).toBe('USERNAME_TOO_LONG')
    expect(await code('ash.ketchum', 'n3@b.it')).toBe('INVALID_USERNAME')
    expect(await code('ash ketchum', 'n4@b.it')).toBe('INVALID_USERNAME')
  })

  it('unico senza maiuscole; quello mostrato resta come scritto', async () => {
    const { userId } = await newUser('Ash_Ketchum')
    expect(await userRow(userId)).toMatchObject({ username: 'ash_ketchum', displayUsername: 'Ash_Ketchum' })
    const response = await signUp({ email: 'altro@b.it', username: 'ASH_ketchum' })
    expect(response.status).toBe(400)
    expect(((await response.json()) as ErrorBody).code).toBe('USERNAME_IS_ALREADY_TAKEN')
  })

  it('email già usata rifiutata', async () => {
    const { email } = await newUser()
    const response = await signUp({ email, username: 'Altro_nome' })
    expect(response.status).toBe(422)
    expect(((await response.json()) as ErrorBody).code).toBe('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')
  })

  it("si entra con il nome utente (maiuscole indifferenti); sbagliato 401, all'undicesimo 429", async () => {
    const { username, password } = await newUser('Misty_99')
    const ok = await postJson('/auth/sign-in/username', '', { username: 'MISTY_99', password })
    expect(ok.status).toBe(200)
    expect(cookieOf(ok)).toContain('session_token')

    const ip = newIp()
    const wrong = () => postJson('/auth/sign-in/username', '', { username, password: 'sbagliata1' }, { 'cf-connecting-ip': ip })
    const first = await wrong()
    expect(first.status).toBe(401)
    expect(((await first.json()) as ErrorBody).code).toBe('INVALID_USERNAME_OR_PASSWORD')
    for (let i = 0; i < 9; i++) expect((await wrong()).status).toBe(401)
    expect((await wrong()).status).toBe(429)
  })

  it('cambio nome utente: preso rifiutato, libero accettato (anche quello mostrato)', async () => {
    await newUser('Brock_1')
    const { userId, cookie } = await newUser()
    const taken = await postJson('/auth/update-user', cookie, { username: 'brock_1' })
    expect(taken.status).toBe(400)
    expect(((await taken.json()) as ErrorBody).code).toBe('USERNAME_IS_ALREADY_TAKEN')

    const ok = await postJson('/auth/update-user', cookie, { username: 'Brock_2' })
    expect(ok.status).toBe(200)
    expect(await userRow(userId)).toMatchObject({ username: 'brock_2', displayUsername: 'Brock_2' })
    // Lo stesso nome con altre maiuscole: è ancora mio, va bene
    expect((await postJson('/auth/update-user', cookie, { username: 'BROCK_2' })).status).toBe(200)
  })
})

describe('nome utente automatico per Google e Discord', () => {
  it('dal nome del profilo, senza accenti e spazi', () => {
    expect(usernameBase('José Pérez')).toBe('JosePerez')
    expect(usernameBase('Ab')).toBe('Allenatore')
    expect(usernameBase('李小龍')).toBe('Allenatore')
    expect(usernameBase(null)).toBe('Allenatore')
    expect(usernameBase('Un nome molto molto lungo davvero')).toBe('Unnomemoltomoltolung')
  })

  it('creato con il profilo; se preso, con un numero in fondo (sempre al massimo 20)', async () => {
    const first = await newSocialUser('Gary Oak')
    expect(await userRow(first.userId)).toMatchObject({ username: 'garyoak', displayUsername: 'GaryOak' })
    const second = await newSocialUser('Gary Oak')
    const row = await userRow(second.userId)
    expect(row!.displayUsername).toMatch(/^GaryOak\d+$/)
    expect(row!.username).toBe(String(row!.displayUsername).toLowerCase())

    const long = 'Professor Samuel Oak'
    await newSocialUser(long)
    const again = await userRow((await newSocialUser(long)).userId)
    expect(String(again!.username).length).toBeLessThanOrEqual(20)
    expect(again!.username).toMatch(/^professorsamuel\w*\d+$/)
  })
})

describe('password', () => {
  it('cambio password: quella attuale sbagliata rifiutata, giusta accettata', async () => {
    const { cookie, email, password } = await newUser()
    const wrong = await postJson('/auth/change-password', cookie, { currentPassword: 'sbagliata1', newPassword: 'nuovapass1' })
    expect(wrong.status).toBe(400)
    expect(((await wrong.json()) as ErrorBody).code).toBe('INVALID_PASSWORD')
    const short = await postJson('/auth/change-password', cookie, { currentPassword: password, newPassword: 'corta' })
    expect(short.status).toBe(400)
    expect(((await short.json()) as ErrorBody).code).toBe('PASSWORD_TOO_SHORT')

    const ok = await postJson('/auth/change-password', cookie, { currentPassword: password, newPassword: 'nuovapass1', revokeOtherSessions: true })
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { token: string }).token).toBeTruthy()
    // Le altre sessioni (qui il vecchio cookie) non valgono più
    expect((await postJson('/auth/update-user', cookie, { username: 'Nuovo_nome' })).status).toBe(401)
    expect((await postJson('/auth/sign-in/email', '', { email, password: 'nuovapass1' })).status).toBe(200)
  })

  it('chi entra con Google si crea una password, poi entra anche con email e password', async () => {
    const { cookie, email } = await newSocialUser('Serena')
    expect((await postJson('/me/set-password', cookie, { newPassword: 'corta' })).status).toBe(400)
    const ok = await postJson('/me/set-password', cookie, { newPassword: 'password1' })
    expect(ok.status).toBe(200)
    expect((await postJson('/auth/sign-in/email', '', { email, password: 'password1' })).status).toBe(200)
    // La seconda volta no: la password c'è già (si cambia con change-password)
    const again = await postJson('/me/set-password', cookie, { newPassword: 'password2' })
    expect(again.status).toBe(400)
    expect(((await again.json()) as ErrorBody).error).toBe('passwordAlreadySet')
  })

  it('chi ha già la password non può usare set-password; senza sessione 401', async () => {
    const { cookie } = await newUser()
    expect((await postJson('/me/set-password', cookie, { newPassword: 'password2' })).status).toBe(400)
    expect((await postJson('/me/set-password', '', { newPassword: 'password2' })).status).toBe(401)
  })
})

describe('cambio email', () => {
  it('il link va alla nuova email; cambia solo quando lo si apre, poi torna al sito', async () => {
    const sent: EmailMessage[] = []
    const { userId, cookie, email, password } = await newUser()
    vi.spyOn(mailer, 'send').mockImplementation(async (message) => void sent.push(message))

    const response = await postJson('/auth/change-email', cookie, { newEmail: 'Nuova@B.it', password, callbackURL: 'https://dreamdex.dev/account' })
    expect(response.status).toBe(200)
    // Solo la nuova email riceve il link (quella di conferma dell'iscrizione può arrivare in ritardo, si ignora)
    await vi.waitFor(() => expect(sent.filter((m) => m.to === 'nuova@b.it')).toHaveLength(1))
    const mail = sent.find((m) => m.to === 'nuova@b.it')!
    expect(sent.some((m) => m.subject.includes('nuova email') && m.to !== 'nuova@b.it')).toBe(false)
    expect(mail.subject).toContain('nuova email')
    expect((await userRow(userId))!.email).toBe(email)

    const link = mail.text.match(/https:\/\/\S+/)![0]
    expect(link).toContain('/api/auth/verify-email?token=')
    const open = await exports.default.fetch(link, { redirect: 'manual' })
    expect(open.status).toBe(302)
    expect(open.headers.get('location')).toBe('https://dreamdex.dev/account')
    expect((await userRow(userId))!.email).toBe('nuova@b.it')
    // Aprire il link conferma anche il nuovo indirizzo (prima l'email non era confermata)
    expect(Number((await userRow(userId))!.emailVerified)).toBe(1)
  })

  it('serve la password: senza o sbagliata, rifiutato e nessuna email', async () => {
    const sent: EmailMessage[] = []
    const { userId, cookie, email } = await newUser()
    vi.spyOn(mailer, 'send').mockImplementation(async (message) => void sent.push(message))
    const without = await postJson('/auth/change-email', cookie, { newEmail: 'senza@b.it' })
    expect(without.status).toBe(400)
    expect(((await without.json()) as ErrorBody).code).toBe('PASSWORD_REQUIRED')
    const wrong = await postJson('/auth/change-email', cookie, { newEmail: 'senza@b.it', password: 'sbagliata1' })
    expect(wrong.status).toBe(400)
    expect(((await wrong.json()) as ErrorBody).code).toBe('INVALID_PASSWORD')
    await new Promise((r) => setTimeout(r, 50))
    expect(sent.filter((m) => m.to === 'senza@b.it')).toHaveLength(0)
    expect((await userRow(userId))!.email).toBe(email)
  })

  it('senza password (Google): basta un accesso recente', async () => {
    const { userId, cookie } = await newSocialUser('Brock')
    expect((await postJson('/auth/change-email', cookie, { newEmail: 'brock@b.it' })).status).toBe(200)
    // Accesso di due giorni fa: va rifatto
    await env.DB.prepare('UPDATE session SET createdAt = ? WHERE userId = ?').bind(Date.now() - 2 * 86400 * 1000, userId).run()
    const old = await postJson('/auth/change-email', cookie, { newEmail: 'brock2@b.it' })
    expect(old.status).toBe(400)
    expect(((await old.json()) as ErrorBody).code).toBe('SESSION_EXPIRED')
  })

  it('link non valido: torna al sito con ?error=', async () => {
    const callback = encodeURIComponent('https://dreamdex.dev/account')
    const open = await exports.default.fetch(`https://dreamdex.dev/api/auth/verify-email?token=rotto&callbackURL=${callback}`, { redirect: 'manual' })
    expect(open.status).toBe(302)
    expect(open.headers.get('location')).toBe('https://dreamdex.dev/account?error=INVALID_TOKEN')
  })
})

describe('pagina account', () => {
  it('utente con email e password', async () => {
    const { cookie, email } = await newUser('Dawn_Hikari')
    expect(await fetchAccount(cookie)).toEqual({
      username: 'dawn_hikari',
      displayUsername: 'Dawn_Hikari',
      email,
      emailVerified: false,
      providers: ['credential'],
      hasPassword: true,
    })
  })

  it('utente Google senza password', async () => {
    const { cookie, email } = await newSocialUser('Iris')
    expect(await fetchAccount(cookie)).toEqual({
      username: 'iris',
      displayUsername: 'Iris',
      email,
      emailVerified: true,
      providers: ['google'],
      hasPassword: false,
    })
  })
})

async function fetchAccount(cookie: string) {
  const response = await exports.default.fetch('https://dreamdex.dev/api/me/account', { headers: { cookie } })
  expect(response.status).toBe(200)
  return response.json()
}
