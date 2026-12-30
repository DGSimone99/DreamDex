import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { COMMUNITY_LIMITS as L, type PublishedTeam, type TeamPage } from '../../shared/community'
import { voteOnServer } from '../src/community/engine'
import { sprites } from '../src/community/picture'
import { api, newTrainer, newUser, postJson, publishBody, seedTeam, SIX, teamText } from './helpers'

// L'immagine del link ha i suoi test: qui niente richieste a Showdown
beforeEach(() => { vi.spyOn(sprites, 'load').mockResolvedValue(null) })

const publish = (cookie: string, changes: Record<string, unknown> = {}) => postJson('/me/teams', cookie, publishBody(changes))
const put = (code: string, cookie: string, changes: Record<string, unknown> = {}) =>
  api(`/me/teams/${code}`, cookie, { method: 'PUT', body: JSON.stringify(publishBody(changes)) })
const list = async (query: string, cookie = '') => (await (await api(`/community?${query}`, cookie)).json()) as TeamPage
const get = (code: string, cookie = '') => api(`/community/${code}`, cookie)
const countOf = async (userId: string) => (await env.DB.prepare('SELECT COUNT(*) n FROM community_team WHERE user_id = ?').bind(userId).first<{ n: number }>())!.n
const codes = (page: TeamPage) => page.teams.map((t) => t.code)

describe('pubblicare', () => {
  it('senza account 401; email non confermata 403', async () => {
    expect((await publish('')).status).toBe(401)
    const { cookie, userId } = await newUser()
    const response = await publish(cookie)
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'unverified' })
    expect(await countOf(userId)).toBe(0)
  })

  it('team buono: pubblicato col voto del server, mai quello mandato dal sito', async () => {
    const { cookie, username, email } = await newTrainer()
    const response = await publish(cookie, { name: ' <b>Pioggia</b> ', note: 'Prima Zapdos', vote: { overall: 100 } })
    expect(response.status).toBe(201)
    const text = await response.text()
    const team = JSON.parse(text) as PublishedTeam
    expect(team.code).toMatch(/^[a-z0-9]{8}$/)
    expect(team).toMatchObject({ name: '<b>Pioggia</b>', note: 'Prima Zapdos', format: 'gen9ou', likes: 0, liked: false, mine: true, savedId: 's1', hidden: false, trainer: { name: username, image: null } })
    expect(team.vote).toEqual(await voteOnServer(teamText(), 'gen9ou'))
    expect(text).not.toContain(email)
    const seen = (await (await get(team.code)).json()) as PublishedTeam
    expect(seen).toMatchObject({ mine: false, savedId: null, name: '<b>Pioggia</b>' })
    expect(seen.text.split('\n\n').map((set) => set.split('\n')[0].trim())).toEqual(SIX.map(([name]) => name))
  }, 60_000)

  it.each([
    ['5 Pokémon', 'size', { text: teamText(SIX.slice(1)) }],
    ['7 Pokémon', 'size', { text: teamText([...SIX, ['Dragonite', 'Extreme Speed']]) }],
    ['un nome che non esiste', 'size', { text: teamText([['Pippo', 'Earthquake'], ...SIX.slice(1)]) }],
    ['un membro senza mosse', 'moves', { text: teamText([['Great Tusk', ''], ...SIX.slice(1)]) }],
    ['una mossa impossibile', 'rules', { text: teamText([['Great Tusk', 'Spore'], ...SIX.slice(1)]) }],
    ['una mossa che non esiste', 'rules', { text: teamText([['Great Tusk', 'Pippo'], ...SIX.slice(1)]) }],
    ['un Pokémon bannato', 'rules', { text: teamText([['Koraidon', 'Flare Blitz'], ...SIX.slice(1)]) }],
    ['un formato non ammesso', 'badRequest', { format: 'ubers' }],
    ['nota troppo lunga', 'badRequest', { note: 'x'.repeat(L.note + 1) }],
    ['nome vuoto', 'badRequest', { name: '   ' }],
    ['testo troppo lungo', 'badRequest', { text: teamText() + '\n'.repeat(L.teamText) }],
  ])('%s: 400 (%s) e niente nel database', async (_name, error, changes) => {
    const { cookie, userId } = await newTrainer()
    const response = await publish(cookie, changes)
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error })
    expect(await countOf(userId)).toBe(0)
  }, 30_000)

  it('i soprannomi non si pubblicano', async () => {
    const { cookie } = await newTrainer()
    const text = teamText().replace(SIX[0][0], `Brutta parola (${SIX[0][0]})`)
    expect(text).toContain('Brutta parola')
    const response = await publish(cookie, { text })
    expect(response.status).toBe(201)
    expect((await response.json() as PublishedTeam).text).not.toContain('Brutta parola')
  })
  it('al massimo 50 team, anche con due richieste insieme', async () => {
    const { cookie, userId } = await newTrainer()
    for (let i = 0; i < L.perTrainer - 1; i++) await seedTeam(userId)
    const statuses = (await Promise.all([publish(cookie), publish(cookie)])).map((r) => r.status).sort()
    expect(statuses).toEqual([201, 409])
    expect(await countOf(userId)).toBe(L.perTrainer)
  }, 60_000)

  it('più di 10 in un\'ora: 429', async () => {
    const { cookie, userId } = await newTrainer()
    await env.DB.prepare('INSERT INTO rateLimit (id, key, count, lastRequest) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), `publish:${userId}`, L.publishPerHour, Date.now()).run()
    expect((await publish(cookie)).status).toBe(429)
    expect(await countOf(userId)).toBe(0)
  })
})

describe('leggere e cercare', () => {
  it('formato, Pokémon, voto minimo', async () => {
    const { userId } = await newTrainer()
    const a = await seedTeam(userId, { format: 'ou', mons: ['charizard', 'toxapex'], overall: 80 })
    const b = await seedTeam(userId, { format: 'ou', mons: ['charizard', 'rotomwash'], overall: 79 })
    const waiting = await seedTeam(userId, { format: 'ou', mons: ['charizard'], overall: null })
    await seedTeam(userId, { format: 'natdexdoubles', mons: ['charizard', 'toxapex'] })
    expect(codes(await list('format=ou&mons=charizard'))).toEqual([waiting, b, a])
    expect(await list('format=ou&mons=charizard,toxapex')).toMatchObject({ total: 1, next: null, teams: [{ code: a }] })
    expect(codes(await list('format=ou&mons=rotomheat'))).toEqual([])
    expect(codes(await list('format=ou&mons=charizard&min=80'))).toEqual([a])
  })

  it('nome del team: un pezzo, maiuscole o no, insieme agli altri filtri; % e _ valgono come lettere', async () => {
    const { cookie, username } = await newTrainer()
    const make = async (name: string) => ((await (await publish(cookie, { name })).json()) as PublishedTeam).code
    const rain = await make('Pioggia 100%'), sun = await make('Sole forte')
    const q = (name: string) => `trainer=${username}&name=${encodeURIComponent(name)}`
    expect(await list(q('PIOGG'))).toMatchObject({ total: 1, teams: [{ code: rain }] })
    expect(codes(await list(q('0%')))).toEqual([rain])
    expect(codes(await list(q('_')))).toEqual([])
    expect(codes(await list(`${q('sole')}&format=gen9ou`))).toEqual([sun])
    expect(codes(await list(`${q('sole')}&format=ou`))).toEqual([])
    expect(codes(await list(q(' ')))).toEqual([sun, rain])
  }, 60_000)

  it('pubblicando un Pokémon con la Megapietra si trova cercando la specie', async () => {
    const { cookie } = await newTrainer()
    const response = await publish(cookie, { format: 'ou', text: teamText(SIX).replace('Zapdos', 'Charizard @ Charizardite Y') })
    expect(response.status).toBe(201)
    const { code } = (await response.json()) as PublishedTeam
    const mons = (await env.DB.prepare('SELECT mon FROM community_mon WHERE code = ? ORDER BY mon').bind(code).all<{ mon: string }>()).results.map((r) => r.mon)
    expect(mons).toEqual(['charizard', 'corviknight', 'gholdengo', 'greattusk', 'kingambit', 'toxapex'])
  }, 60_000)

  it('ordine: recenti, più piaciuti, simili al mio team', async () => {
    const { userId, username } = await newTrainer()
    const old = await seedTeam(userId, { mons: ['aa', 'bb'], likes: 5, at: 1000, overall: 90 })
    const mid = await seedTeam(userId, { mons: ['aa'], likes: 9, at: 2000, overall: null })
    const last = await seedTeam(userId, { mons: ['cc'], likes: 5, at: 3000 })
    const q = `format=gen9ou&trainer=${username}`
    expect(codes(await list(`${q}&sort=recent`))).toEqual([last, mid, old])
    expect(codes(await list(`${q}&sort=liked`))).toEqual([mid, last, old])
    expect(codes(await list(`${q}&sort=vote`))).toEqual([old, last, mid])
    expect(codes(await list(`${q}&sort=similar&team=aa,bb`))).toEqual([old, mid, last])
  })

  it.each(['recent', 'liked', 'vote', 'similar'])('a pagine (%s): 24 poi 6, senza doppioni anche se ne arriva uno nuovo', async (sort) => {
    const { userId, username } = await newTrainer()
    for (let i = 0; i < 30; i++) await seedTeam(userId, { at: 5000 + (i >> 1), likes: i % 4, overall: i % 5 ? 70 + (i % 5) : null, mons: i % 3 ? ['aa'] : ['bb'] })
    const q = `format=gen9ou&trainer=${username}&sort=${sort}&team=aa`
    const first = await list(q)
    expect([first.teams.length, first.total]).toEqual([24, 30])
    await seedTeam(userId, { at: 9000, likes: 99, overall: 99, mons: ['aa'] })
    const second = await list(`${q}&cursor=${encodeURIComponent(first.next!)}`)
    expect([second.teams.length, second.next]).toEqual([6, null])
    expect(new Set([...codes(first), ...codes(second)]).size).toBe(30)
  })

  it('nascosto: solo il proprietario lo vede', async () => {
    const { userId, username, cookie } = await newTrainer()
    const code = await seedTeam(userId, { hidden: 1 })
    const q = `format=gen9ou&trainer=${username}`
    expect(codes(await list(q))).toEqual([])
    expect((await get(code)).status).toBe(404)
    expect((await list(q, cookie)).teams).toMatchObject([{ code, hidden: true, mine: true, savedId: 'salvato' }])
    expect((await get(code, cookie)).status).toBe(200)
  })

  it('di un Trainer senza formato: tutti i suoi team', async () => {
    const { userId, username } = await newTrainer()
    const a = await seedTeam(userId, { format: 'ou' }), b = await seedTeam(userId, { format: 'gen9doublesou' })
    expect(codes(await list(`trainer=${username.toUpperCase()}`))).toEqual([b, a])
  })

  it.each(['', 'format=ubers', 'format=ou&sort=boh', 'format=ou&cursor=boh', 'format=ou&min=mille', `format=ou&name=${'x'.repeat(L.name + 1)}`, 'format=ou&mons=a,b,c,d,e,f,g', "format=ou&mons=a'b"])('richiesta sbagliata (%s): 400', async (query) => {
    expect((await api(`/community?${query}`, '')).status).toBe(400)
  })

  it('codice che non esiste: 404', async () => {
    expect((await get('nonesist')).status).toBe(404)
  })
})

describe('modificare e togliere', () => {
  it('nome, nota e ordine cambiano; mi piace e data restano; il voto si rifà solo col testo nuovo', async () => {
    const { userId, cookie } = await newTrainer()
    const code = await seedTeam(userId, { likes: 7, at: 1234, overall: 1 })
    const { VOTE_VERSION } = await import('../src/community/version')
    const { exportShowdown, importShowdown } = await import('../../src/engine/sets')
    await env.DB.prepare('UPDATE community_team SET vote_version = ?, text = ? WHERE code = ?').bind(VOTE_VERSION, exportShowdown(importShowdown(teamText()).sets), code).run()
    const same = (await (await put(code, cookie, { name: 'Nuovo', note: 'n', savedId: 's9' })).json()) as PublishedTeam
    expect(same).toMatchObject({ code, name: 'Nuovo', note: 'n', savedId: 's9', likes: 7, createdAt: 1234, vote: { overall: 1 } })
    expect(same.updatedAt).toBeGreaterThan(1234)
    const text = teamText([...SIX].reverse())
    const moved = (await (await put(code, cookie, { text })).json()) as PublishedTeam
    expect(moved.text.startsWith('Zapdos')).toBe(true)
    expect(moved.vote).toEqual(await voteOnServer(text, 'gen9ou'))
    expect(moved.createdAt).toBe(1234)
    const swapped = teamText([['Dragonite', 'Extreme Speed'], ...SIX.slice(1)])
    await put(code, cookie, { text: swapped })
    const mons = (await env.DB.prepare('SELECT mon FROM community_mon WHERE code = ?').bind(code).all<{ mon: string }>()).results.map((r) => r.mon)
    expect(mons).toContain('dragonite')
    expect(mons).not.toContain('greattusk')
  }, 60_000)

  it('team di un altro: 404 e niente cambia; team non valido: 400', async () => {
    const owner = await newTrainer(), other = await newTrainer()
    const code = await seedTeam(owner.userId)
    expect((await put(code, other.cookie, { name: 'Mio' })).status).toBe(404)
    expect((await api(`/me/teams/${code}`, other.cookie, { method: 'DELETE' })).status).toBe(404)
    expect((await put(code, owner.cookie, { text: teamText(SIX.slice(1)) })).status).toBe(400)
    expect(await (await get(code)).json()).toMatchObject({ name: code })
  }, 30_000)

  it('Togli: spariscono anche Pokémon, mi piace e segnalazioni', async () => {
    const { userId, cookie } = await newTrainer(), fan = await newTrainer()
    const code = await seedTeam(userId)
    await env.DB.prepare('INSERT INTO community_like VALUES (?, ?, 1)').bind(code, fan.userId).run()
    await env.DB.prepare("INSERT INTO community_report VALUES (?, ?, 'spam', '', 1)").bind(code, fan.userId).run()
    expect((await api(`/me/teams/${code}`, cookie, { method: 'DELETE' })).status).toBe(204)
    for (const table of ['community_team', 'community_mon', 'community_like', 'community_report'])
      expect(await env.DB.prepare(`SELECT 1 FROM ${table} WHERE code = ?`).bind(code).first()).toBeNull()
    expect((await api(`/me/teams/${code}`, cookie, { method: 'DELETE' })).status).toBe(404)
  })
})
