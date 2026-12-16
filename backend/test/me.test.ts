import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { SyncTeam } from '../../shared/sync'
import { api, newSocialUser, newUser, postJson } from './helpers'

const team = (id: string, deletedAt: number | null = null): SyncTeam =>
  ({ id, name: id, text: 'Garchomp', extra: '{}', updatedAt: 1000, deletedAt })
const push = (cookie: string, teams: SyncTeam[]) =>
  api('/sync', cookie, { method: 'POST', body: JSON.stringify({ teams, docs: [{ kind: 'lists', data: '{"a":1}', updatedAt: 1 }] }) })
const count = (table: string, userId: string, column = 'user_id') =>
  env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`).bind(userId).first<number>('n')
const code = async (response: Response) => ((await response.json()) as { code: string }).code

/** Tutto quello che appartiene all'utente è sparito? */
async function expectAllGone(userId: string) {
  expect(await count('user', userId, 'id')).toBe(0)
  expect(await count('session', userId, 'userId')).toBe(0)
  expect(await count('account', userId, 'userId')).toBe(0)
  expect(await count('teams', userId)).toBe(0)
  expect(await count('user_docs', userId)).toBe(0)
  expect(await count('sync_seq', userId)).toBe(0)
}

describe('i miei dati', () => {
  it('export contiene nome utente, email, team (anche lapidi) e documenti, niente di altri utenti', async () => {
    const other = await newUser()
    await push(other.cookie, [team('suo')])
    const { cookie, email } = await newUser('Export_Io')
    await push(cookie, [team('mio'), team('via', 1000)])
    const response = await api('/me/export', cookie)
    expect(response.status).toBe(200)
    const data = (await response.json()) as { user: Record<string, string>; teams: SyncTeam[]; docs: unknown[] }
    expect(data.user).toMatchObject({ username: 'export_io', displayUsername: 'Export_Io', email })
    expect(data.user.createdAt).toBeTruthy()
    expect(data.teams.map((t) => t.id).sort()).toEqual(['mio', 'via'])
    expect(data.docs).toEqual([{ kind: 'lists', data: '{"a":1}', updatedAt: 1 }])
  })

  it('senza sessione 401', async () => {
    expect((await api('/me/export', '')).status).toBe(401)
    expect((await api('/me/account', '')).status).toBe(401)
  })
})

describe('cancellare l\'account', () => {
  it('password sbagliata o mancante: niente cancellato', async () => {
    const { userId, cookie } = await newUser()
    const wrong = await postJson('/auth/delete-user', cookie, { password: 'sbagliata1' })
    expect(wrong.status).toBe(400)
    expect(await code(wrong)).toBe('INVALID_PASSWORD')
    const missing = await postJson('/auth/delete-user', cookie, {})
    expect(missing.status).toBe(400)
    expect(await code(missing)).toBe('PASSWORD_REQUIRED')
    expect(await count('user', userId, 'id')).toBe(1)
  })

  it('password giusta: utente, sessioni, team e documenti spariti; il vecchio cookie non vale più', async () => {
    const { userId, cookie, password } = await newUser()
    await push(cookie, [team('mio')])
    expect(await count('teams', userId)).toBe(1)
    const response = await postJson('/auth/delete-user', cookie, { password })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, message: 'User deleted' })
    await expectAllGone(userId)
    expect((await api('/sync?since=0', cookie)).status).toBe(401)
  })

  it('senza password (Google): con una sessione recente si cancella', async () => {
    const { userId, cookie } = await newSocialUser('Lillie')
    await push(cookie, [team('mio')])
    expect((await postJson('/auth/delete-user', cookie, {})).status).toBe(200)
    await expectAllGone(userId)
  })

  it('senza password (Google): sessione vecchia (più di un giorno) rifiutata', async () => {
    const { userId, cookie } = await newSocialUser('Gladion')
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
    const { createdAt } = (await env.DB.prepare('SELECT createdAt FROM session WHERE userId = ?').bind(userId).first<{ createdAt: unknown }>())!
    await env.DB.prepare('UPDATE session SET createdAt = ? WHERE userId = ?')
      .bind(typeof createdAt === 'number' ? old.getTime() : old.toISOString(), userId)
      .run()
    const response = await postJson('/auth/delete-user', cookie, {})
    expect(response.status).toBe(400)
    expect(await code(response)).toBe('SESSION_EXPIRED')
    expect(await count('user', userId, 'id')).toBe(1)
  })

  it('senza sessione 401', async () => {
    expect((await postJson('/auth/delete-user', '', { password: 'password1' })).status).toBe(401)
  })
})
