import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { SyncPull } from '../../shared/sync'
import { api, newUser } from './helpers'

const team = (userId: string, id: string, seq: number, updatedAt = 1000, deletedAt: number | null = null) =>
  env.DB.prepare('INSERT INTO teams (id, user_id, name, text, extra, updated_at, deleted_at, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, userId, `team ${id}`, 'Garchomp', '{}', updatedAt, deletedAt, seq)
    .run()
const doc = (userId: string, kind: string, seq: number) =>
  env.DB.prepare('INSERT INTO user_docs (user_id, kind, data, updated_at, seq) VALUES (?, ?, ?, ?, ?)').bind(userId, kind, '{}', 1000, seq).run()
const counter = (userId: string, seq: number) =>
  env.DB.prepare('INSERT OR REPLACE INTO sync_seq (user_id, seq) VALUES (?, ?)').bind(userId, seq).run()
const pull = async (cookie: string, since: number) => (await (await api(`/sync?since=${since}`, cookie)).json()) as SyncPull

describe('GET /api/sync', () => {
  it('primo pull restituisce tutto', async () => {
    const { userId, cookie } = await newUser()
    await team(userId, 't1', 1)
    await team(userId, 't2', 2, 1000, 5000)
    await doc(userId, 'lists', 3)
    await counter(userId, 3)
    const result = await pull(cookie, 0)
    expect(result.seq).toBe(3)
    expect(result.teams.map((t) => t.id).sort()).toEqual(['t1', 't2'])
    expect(result.teams.find((t) => t.id === 't2')).toMatchObject({ deletedAt: 5000, name: 'team t2', updatedAt: 1000 })
    expect(result.docs).toEqual([{ kind: 'lists', data: '{}', updatedAt: 1000 }])
  })

  it('pull dopo since restituisce solo le righe nuove', async () => {
    const { userId, cookie } = await newUser()
    await team(userId, 'old', 1)
    await team(userId, 'new', 2)
    await counter(userId, 2)
    const result = await pull(cookie, 1)
    expect(result.teams.map((t) => t.id)).toEqual(['new'])
    expect(result.docs).toEqual([])
  })

  it('pull non perde modifiche con updatedAt nel passato', async () => {
    const { userId, cookie } = await newUser()
    await team(userId, 'a', 1, 9_000)
    await team(userId, 'b', 2, 10) // scritto dopo, da un dispositivo con l'orologio indietro
    await counter(userId, 2)
    expect((await pull(cookie, 1)).teams.map((t) => t.id)).toEqual(['b'])
  })

  it('non si vedono i dati di un altro utente', async () => {
    const other = await newUser()
    await team(other.userId, 'secret', 1)
    await counter(other.userId, 1)
    const { cookie } = await newUser()
    const result = await pull(cookie, 0)
    expect(result).toEqual({ seq: 0, teams: [], docs: [] })
  })

  it('senza sessione 401', async () => {
    expect((await api('/sync?since=0', '')).status).toBe(401)
  })
})
