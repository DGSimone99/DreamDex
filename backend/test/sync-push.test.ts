import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { SYNC_LIMITS, type SyncDoc, type SyncPull, type SyncPushResult, type SyncTeam } from '../../shared/sync'
import { api, newUser } from './helpers'

const team = (id: string, updatedAt = 1000, extra: Partial<SyncTeam> = {}): SyncTeam =>
  ({ id, name: `team ${id}`, text: 'Garchomp @ Choice Scarf', extra: '{}', updatedAt, deletedAt: null, ...extra })

const push = async (cookie: string, body: { teams?: unknown[]; docs?: SyncDoc[] }) => {
  const response = await api('/sync', cookie, { method: 'POST', body: JSON.stringify({ teams: [], docs: [], ...body }) })
  return { status: response.status, result: (response.status === 200 ? await response.json() : null) as SyncPushResult }
}
const pull = async (cookie: string, since = 0) => (await (await api(`/sync?since=${since}`, cookie)).json()) as SyncPull

describe('POST /api/sync', () => {
  it('team nuovo salvato e restituito con seq', async () => {
    const { cookie } = await newUser()
    const { status, result } = await push(cookie, { teams: [team('a')] })
    expect(status).toBe(200)
    expect(result.seq).toBe(1)
    expect(result.teams).toEqual([team('a')])
    expect(result.rejected).toEqual([])
    expect(await pull(cookie)).toEqual({ seq: 1, teams: [team('a')], docs: [] })
  })

  it('una modifica più vecchia non sovrascrive', async () => {
    const { cookie } = await newUser()
    await push(cookie, { teams: [team('a', 2000, { name: 'nuovo' })] })
    const { result } = await push(cookie, { teams: [team('a', 1000, { name: 'vecchio' })] })
    expect(result.teams).toEqual([team('a', 2000, { name: 'nuovo' })])
    expect((await pull(cookie)).teams[0].name).toBe('nuovo')
  })

  it('una modifica più recente sostituisce e arriva a chi chiede dopo since', async () => {
    const { cookie } = await newUser()
    const first = await push(cookie, { teams: [team('a', 1000)] })
    await push(cookie, { teams: [team('a', 3000, { name: 'dopo' })] })
    expect((await pull(cookie, first.result.seq)).teams.map((t) => t.name)).toEqual(['dopo'])
  })

  it('lapide: deletedAt salvato, il team resta come riga', async () => {
    const { cookie } = await newUser()
    await push(cookie, { teams: [team('a', 1000)] })
    await push(cookie, { teams: [team('a', 2000, { deletedAt: 2000 })] })
    expect((await pull(cookie)).teams).toEqual([team('a', 2000, { deletedAt: 2000, name: '', text: '', extra: '{}' })])
  })

  it('team da più di 20 KB rifiutato, gli altri salvati', async () => {
    const { cookie } = await newUser()
    const { result } = await push(cookie, { teams: [team('big', 1000, { text: 'x'.repeat(20_001) }), team('ok')] })
    expect(result.rejected).toEqual([{ id: 'big', reason: 'tooBig' }])
    expect((await pull(cookie)).teams.map((t) => t.id)).toEqual(['ok'])
  })

  it('il 501° team rifiutato (le lapidi non contano)', async () => {
    const { cookie } = await newUser()
    const many = Array.from({ length: 500 }, (_, i) => team(`t${i}`))
    for (let i = 0; i < many.length; i += SYNC_LIMITS.pushTeams) await push(cookie, { teams: many.slice(i, i + SYNC_LIMITS.pushTeams) })
    await push(cookie, { teams: [team('gone', 1000, { deletedAt: 1000 })] })
    const { result } = await push(cookie, { teams: [team('t501')] })
    expect(result.rejected).toEqual([{ id: 't501', reason: 'tooMany' }])
    // Cancellarne uno libera un posto
    await push(cookie, { teams: [team('t0', 2000, { deletedAt: 2000 })] })
    expect((await push(cookie, { teams: [team('t501')] })).result.rejected).toEqual([])
  })

  it('troppi team in un invio: 400 (il sito li manda a pezzi)', async () => {
    const { cookie } = await newUser()
    const teams = Array.from({ length: SYNC_LIMITS.pushTeams + 1 }, (_, i) => team(`t${i}`))
    expect((await push(cookie, { teams })).status).toBe(400)
  })

  it('tanti team già salvati e più recenti: tornano tutti in una risposta', async () => {
    const { cookie } = await newUser()
    const teams = Array.from({ length: SYNC_LIMITS.pushTeams }, (_, i) => team(`t${i}`, 2000))
    await push(cookie, { teams })
    const { status, result } = await push(cookie, { teams: teams.map((t) => ({ ...t, updatedAt: 1000, name: 'vecchio' })) })
    expect(status).toBe(200)
    expect(result.teams.map((t) => t.id).sort()).toEqual(teams.map((t) => t.id).sort())
    expect(result.teams.every((t) => t.updatedAt === 2000 && t.name.startsWith('team'))).toBe(true)
  })

  it('lapide: niente contenuto salvato, anche se il browser lo manda', async () => {
    const { cookie } = await newUser()
    const { result } = await push(cookie, { teams: [team('a', 2000, { deletedAt: 2000, text: 'x'.repeat(19_000), extra: '{"a":1}' })] })
    expect(result.rejected).toEqual([])
    expect(result.teams).toEqual([team('a', 2000, { deletedAt: 2000, name: '', text: '', extra: '{}' })])
    expect((await pull(cookie)).teams).toEqual([team('a', 2000, { deletedAt: 2000, name: '', text: '', extra: '{}' })])
  })

  it('troppe lapidi: le più vecchie si tolgono', async () => {
    const { cookie, userId } = await newUser()
    const n = SYNC_LIMITS.tombstones
    await env.DB.batch(Array.from({ length: n }, (_, i) =>
      env.DB.prepare("INSERT INTO teams (id, user_id, name, text, extra, updated_at, deleted_at, seq) VALUES (?, ?, '', '', '{}', ?, ?, 0)")
        .bind(`old${i}`, userId, 1000 + i, 1000 + i)))
    await push(cookie, { teams: [team('live', 1000), team('new', 9000, { deletedAt: 9000 })] })
    const count = (sql: string) => env.DB.prepare(sql).bind(userId).first('n')
    expect(await count('SELECT COUNT(*) AS n FROM teams WHERE user_id = ? AND deleted_at IS NOT NULL')).toBe(n)
    expect(await count("SELECT COUNT(*) AS n FROM teams WHERE user_id = ? AND id IN ('old0', 'live', 'new')")).toBe(2)
  })

  it('team con la forma sbagliata rifiutato, gli altri salvati', async () => {
    const { cookie } = await newUser()
    const { result } = await push(cookie, { teams: [{ id: 'bad', name: 3 }, team('ok')] })
    expect(result.rejected).toEqual([{ id: 'bad', reason: 'badShape' }])
    expect(result.teams.map((t) => t.id)).toEqual(['ok'])
  })

  it('corpo senza elenchi: 400', async () => {
    const { cookie } = await newUser()
    const response = await api('/sync', cookie, { method: 'POST', body: JSON.stringify({ teams: 'no' }) })
    expect(response.status).toBe(400)
  })

  it('documento più recente sostituisce, più vecchio no', async () => {
    const { cookie } = await newUser()
    const lists = (data: string, updatedAt: number): SyncDoc => ({ kind: 'lists', data, updatedAt })
    await push(cookie, { docs: [lists('{"v":1}', 1000)] })
    await push(cookie, { docs: [lists('{"v":2}', 2000)] })
    const { result } = await push(cookie, { docs: [lists('{"v":0}', 500)] })
    expect(result.docs).toEqual([lists('{"v":2}', 2000)])
    expect((await pull(cookie)).docs).toEqual([lists('{"v":2}', 2000)])
  })

  it('documento da più di 200 KB rifiutato', async () => {
    const { cookie } = await newUser()
    const { result } = await push(cookie, { docs: [{ kind: 'mySets', data: 'x'.repeat(200_001), updatedAt: 1 }] })
    expect(result.rejected).toEqual([{ id: 'mySets', reason: 'tooBig' }])
  })

  it('un altro utente con lo stesso id di team non tocca il mio', async () => {
    const me = await newUser()
    const other = await newUser()
    await push(me.cookie, { teams: [team('same', 1000, { name: 'mio' })] })
    await push(other.cookie, { teams: [team('same', 9000, { name: 'suo' })] })
    expect((await pull(me.cookie)).teams[0].name).toBe('mio')
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM teams WHERE id = ?').bind('same').first('n')).toBe(2)
  })
})
