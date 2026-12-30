import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mailer, type EmailMessage } from '../src/email'
import { admin, api, newTrainer, newUser, postJson, seedTeam } from './helpers'

const like = (code: string, cookie: string, method = 'PUT') => api(`/me/likes/${code}`, cookie, { method })
const report = (code: string, cookie: string, body: unknown = { reason: 'spam', text: '' }) => postJson(`/me/reports/${code}`, cookie, body)
const moderate = (code: string, cookie: string, action: string) => postJson(`/me/moderate/${code}`, cookie, { action })
const team = (code: string) => env.DB.prepare('SELECT likes, hidden FROM community_team WHERE code = ?').bind(code).first<{ likes: number; hidden: number }>()
function catchEmails(fail = false) {
  const sent: EmailMessage[] = []
  vi.spyOn(mailer, 'send').mockImplementation(async (message) => {
    if (message.to !== 'feedback@dreamdex.dev') return // le conferme dell'iscrizione
    sent.push(message)
    if (fail) throw new Error('giù')
  })
  return sent
}
afterEach(() => vi.restoreAllMocks())

describe('mi piace', () => {
  it('uno per Trainer, anche ripetuto o insieme; tolto torna 0', async () => {
    const owner = await newTrainer(), fan = await newTrainer()
    const code = await seedTeam(owner.userId)
    await Promise.all([like(code, fan.cookie), like(code, fan.cookie), like(code, fan.cookie)])
    expect(await (await like(code, fan.cookie)).json()).toEqual({ likes: 1, liked: true })
    expect(await (await api(`/community/${code}`, fan.cookie)).json()).toMatchObject({ likes: 1, liked: true })
    expect(await (await like(code, fan.cookie, 'DELETE')).json()).toEqual({ likes: 0, liked: false })
    expect(await (await like(code, fan.cookie, 'DELETE')).json()).toEqual({ likes: 0, liked: false })
  })
  it('senza account 401, email non confermata 403, sul proprio team no, team tolto o nascosto 404', async () => {
    const owner = await newTrainer(), fan = await newTrainer(), fresh = await newUser()
    const code = await seedTeam(owner.userId), hidden = await seedTeam(owner.userId, { hidden: 1 })
    expect((await like(code, '')).status).toBe(401)
    expect((await like(code, fresh.cookie)).status).toBe(403)
    const own = await like(code, owner.cookie)
    expect([own.status, await own.json()]).toEqual([403, { error: 'own' }])
    expect((await like('nonesist', fan.cookie)).status).toBe(404)
    expect((await like(hidden, fan.cookie)).status).toBe(404)
    expect(await team(code)).toMatchObject({ likes: 0 })
  })
  it('i miei mi piace: solo i miei, di ogni formato, coi filtri; mai quelli nascosti; senza account 401', async () => {
    const owner = await newTrainer(), fan = await newTrainer(), other = await newTrainer()
    const a = await seedTeam(owner.userId, { format: 'ou' }), b = await seedTeam(owner.userId, { format: 'gen9doublesou' })
    const c = await seedTeam(owner.userId), hidden = await seedTeam(owner.userId)
    for (const code of [a, b, hidden]) await like(code, fan.cookie)
    await like(c, other.cookie)
    await env.DB.prepare('UPDATE community_team SET hidden = 1 WHERE code = ?').bind(hidden).run()
    const mine = async (query: string) => ((await (await api(`/community?${query}`, fan.cookie)).json()) as { teams: { code: string }[]; total: number })
    expect(await mine('liked=1')).toMatchObject({ total: 2, teams: [{ code: b, liked: true }, { code: a, liked: true }] })
    expect((await mine('liked=1&format=ou')).teams.map((t) => t.code)).toEqual([a])
    await like(b, fan.cookie, 'DELETE')
    expect((await mine('liked=1')).teams.map((t) => t.code)).toEqual([a])
    expect((await api('/community?liked=1', '')).status).toBe(401)
  })
  it('chi elimina l\'account toglie anche i suoi mi piace dal conto', async () => {
    const owner = await newTrainer(), a = await newTrainer(), b = await newTrainer()
    const code = await seedTeam(owner.userId)
    await like(code, a.cookie)
    await like(code, b.cookie)
    expect((await postJson('/auth/delete-user', a.cookie, { password: a.password })).status).toBe(200)
    expect(await team(code)).toMatchObject({ likes: 1 })
  })
})

describe('segnalazioni', () => {
  it('tre Trainer diversi nascondono il team e arriva una sola email', async () => {
    const sent = catchEmails()
    const owner = await newTrainer(), fans = await Promise.all([1, 2, 3, 4].map(newTrainer))
    const code = await seedTeam(owner.userId)
    for (let i = 0; i < 3; i++) expect((await report(code, fans[0].cookie)).status).toBe(204)
    await report(code, fans[1].cookie, { reason: 'offensive', text: 'nome <b>brutto</b>' })
    expect(await team(code)).toMatchObject({ hidden: 0 })
    expect(sent).toHaveLength(0)
    await report(code, fans[2].cookie)
    expect(await team(code)).toMatchObject({ hidden: 1 })
    expect((await api(`/community/${code}`, fans[3].cookie)).status).toBe(404)
    expect((await report(code, fans[3].cookie)).status).toBe(404)
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe('feedback@dreamdex.dev')
    expect(sent[0].text).toContain(`https://dreamdex.dev/team/${code}`)
    expect(sent[0].text).toContain('nome <b>brutto</b>')
    expect(sent[0].html).not.toContain('<b>brutto')
    expect(sent[0].text).not.toContain(owner.email)
  })
  it('email che non parte: il team resta nascosto', async () => {
    catchEmails(true)
    const owner = await newTrainer(), code = await seedTeam(owner.userId)
    for (let i = 0; i < 3; i++) expect((await report(code, (await newTrainer()).cookie)).status).toBe(204)
    expect(await team(code)).toMatchObject({ hidden: 1 })
  })
  it('motivo sconosciuto o testo lungo 400; il proprio team 403', async () => {
    const owner = await newTrainer(), fan = await newTrainer(), code = await seedTeam(owner.userId)
    expect((await report(code, fan.cookie, { reason: 'boh', text: '' })).status).toBe(400)
    expect((await report(code, fan.cookie, { reason: 'spam', text: 'x'.repeat(301) })).status).toBe(400)
    expect((await report(code, owner.cookie)).status).toBe(403)
  })
})

describe('chi gestisce il sito', () => {
  it('rimette un team: le segnalazioni vecchie non contano più, tre nuove sì; oppure lo toglie', async () => {
    catchEmails()
    const boss = await admin(), owner = await newTrainer(), code = await seedTeam(owner.userId)
    for (let i = 0; i < 3; i++) await report(code, (await newTrainer()).cookie)
    expect(await (await api(`/community/${code}`, boss.cookie)).json()).toMatchObject({ hidden: true, mine: false, savedId: null })
    expect(await (await api('/me/account', boss.cookie)).json()).toMatchObject({ admin: true })
    expect((await moderate(code, boss.cookie, 'restore')).status).toBe(204)
    expect(await team(code)).toMatchObject({ hidden: 0 })
    for (let i = 0; i < 2; i++) await report(code, (await newTrainer()).cookie)
    expect(await team(code)).toMatchObject({ hidden: 0 })
    await report(code, (await newTrainer()).cookie)
    expect(await team(code)).toMatchObject({ hidden: 1 })
    expect((await moderate(code, boss.cookie, 'remove')).status).toBe(204)
    expect(await team(code)).toBeNull()
    expect((await moderate(code, boss.cookie, 'restore')).status).toBe(404)
  })
  it('gli altri no', async () => {
    const owner = await newTrainer(), code = await seedTeam(owner.userId, { hidden: 1 })
    expect((await moderate(code, owner.cookie, 'restore')).status).toBe(403)
    expect(await team(code)).toMatchObject({ hidden: 1 })
    expect(await (await api('/me/account', owner.cookie)).json()).toMatchObject({ admin: false })
  })
})

it('scarica i miei dati: team pubblicati, mi piace e segnalazioni fatte', async () => {
  const me = await newTrainer(), other = await newTrainer()
  const mine = await seedTeam(me.userId), code = await seedTeam(other.userId)
  await like(code, me.cookie)
  await report(code, me.cookie, { reason: 'other', text: 'boh' })
  const data = (await (await api('/me/export', me.cookie)).json()) as { community: unknown }
  expect(data.community).toMatchObject({ teams: [{ code: mine, name: mine }], likes: [{ code }], reports: [{ code, reason: 'other', text: 'boh' }] })
})
