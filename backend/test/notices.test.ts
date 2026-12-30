import { env } from 'cloudflare:workers'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Notice } from '../../shared/notices'
import { mailer } from '../src/email'
import { admin, api, newTrainer, postJson, seedTeam } from './helpers'

const like = (code: string, cookie: string, method = 'PUT') => api(`/me/likes/${code}`, cookie, { method })
const report = (code: string, cookie: string) => postJson(`/me/reports/${code}`, cookie, { reason: 'spam', text: 'segreto' })
const moderate = (code: string, cookie: string, action: string) => postJson(`/me/moderate/${code}`, cookie, { action })
const read = async (cookie: string) => ((await (await api('/me/notices', cookie)).json()) as { notices: Notice[] }).notices
const seen = (cookie: string, at: unknown) => api('/me/notices/seen', cookie, { method: 'PUT', body: JSON.stringify({ at }) })
/** La data di un mi piace, per avere un ordine sicuro. */
const likedAt = (code: string, userId: string, at: number) => env.DB.prepare('UPDATE community_like SET created_at = ? WHERE code = ? AND user_id = ?').bind(at, code, userId).run()

beforeEach(() => { vi.spyOn(mailer, 'send').mockResolvedValue(undefined) })
afterEach(() => vi.restoreAllMocks())

describe('mi piace', () => {
  it('uno per team, con l\'ultimo che l\'ha messo e quanti sono; tolto, sparisce', async () => {
    const owner = await newTrainer(), a = await newTrainer(), b = await newTrainer()
    const code = await seedTeam(owner.userId)
    await like(code, a.cookie)
    await like(code, b.cookie)
    await likedAt(code, a.userId, 1000)
    await likedAt(code, b.userId, 2000)
    expect(await read(owner.cookie)).toEqual([{ kind: 'like', code, name: code, from: b.username, count: 2, at: 2000, fresh: true }])
    expect(await read(a.cookie)).toEqual([])
    await like(code, b.cookie, 'DELETE')
    expect(await read(owner.cookie)).toMatchObject([{ from: a.username, count: 1, at: 1000 }])
    await like(code, a.cookie, 'DELETE')
    expect(await read(owner.cookie)).toEqual([])
  })
  it('letti fino a una data: quello arrivato dopo resta nuovo, non si torna indietro né nel futuro', async () => {
    const owner = await newTrainer(), fan = await newTrainer()
    const one = await seedTeam(owner.userId), two = await seedTeam(owner.userId)
    await like(one, fan.cookie)
    await like(two, fan.cookie)
    await likedAt(one, fan.userId, 1000)
    await likedAt(two, fan.userId, 2000)
    expect((await seen(owner.cookie, 1000)).status).toBe(204)
    const state = async () => (await read(owner.cookie)).map((n) => [n.code, n.fresh])
    expect(await state()).toEqual([[two, true], [one, false]])
    await seen(owner.cookie, 10)
    expect(await state()).toEqual([[two, true], [one, false]])
    await seen(owner.cookie, Date.now() + 1e9)
    expect(await state()).toEqual([[two, false], [one, false]])
    await like(two, fan.cookie, 'DELETE')
    await new Promise((done) => setTimeout(done, 5))
    await like(two, fan.cookie)
    expect(await state()).toEqual([[two, true], [one, false]])
  })
})

describe('segnalazioni', () => {
  let boss: Awaited<ReturnType<typeof admin>>
  beforeAll(async () => { boss = await admin() })
  it('nascosto, rimesso, tolto: un avviso solo per team, l\'ultimo; mai chi ha segnalato', async () => {
    const owner = await newTrainer(), code = await seedTeam(owner.userId)
    const fans = await Promise.all([1, 2, 3].map(newTrainer))
    await report(code, fans[0].cookie)
    await report(code, fans[1].cookie)
    expect(await read(owner.cookie)).toEqual([])
    await report(code, fans[2].cookie)
    const [hidden, ...more] = await read(owner.cookie)
    expect([hidden, more]).toEqual([{ kind: 'hidden', code, name: code, at: expect.any(Number), fresh: true }, []])
    await moderate(code, boss.cookie, 'restore')
    expect(await read(owner.cookie)).toMatchObject([{ kind: 'restored' }])
    await moderate(code, boss.cookie, 'remove')
    expect(await read(owner.cookie)).toMatchObject([{ kind: 'removed', name: code }])
    const data = (await (await api('/me/export', owner.cookie)).json()) as { community: unknown }
    expect(data.community).toMatchObject({ notices: [{ code, kind: 'removed' }] })
  })
  it('rimettere un team che non era nascosto non avvisa; togliendolo da sé sparisce anche l\'avviso', async () => {
    const owner = await newTrainer(), code = await seedTeam(owner.userId)
    await moderate(code, boss.cookie, 'restore')
    expect(await read(owner.cookie)).toEqual([])
    for (let i = 0; i < 3; i++) await report(code, (await newTrainer()).cookie)
    expect(await read(owner.cookie)).toHaveLength(1)
    // Un altro non può toccarlo
    await api(`/me/teams/${code}`, (await newTrainer()).cookie, { method: 'DELETE' })
    expect(await read(owner.cookie)).toHaveLength(1)
    expect((await api(`/me/teams/${code}`, owner.cookie, { method: 'DELETE' })).status).toBe(204)
    expect(await read(owner.cookie)).toEqual([])
  })
})

it('senza account 401; data non valida 400; account eliminato, tutto via', async () => {
  const owner = await newTrainer()
  expect((await api('/me/notices', '')).status).toBe(401)
  expect((await seen(owner.cookie, 'ieri')).status).toBe(400)
  expect((await seen(owner.cookie, -1)).status).toBe(400)
  await seen(owner.cookie, 5)
  expect((await postJson('/auth/delete-user', owner.cookie, { password: owner.password })).status).toBe(200)
  expect(await env.DB.prepare('SELECT * FROM notice_seen WHERE user_id = ?').bind(owner.userId).first()).toBeNull()
})
