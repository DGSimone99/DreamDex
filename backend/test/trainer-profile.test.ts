import { describe, expect, it } from 'vitest'
import type { TrainerProfile } from '../../shared/trainer'
import { api, newSocialUser, newUser } from './helpers'

const profile = async (name: string) => (await api(`/trainer/${name}`, '')).json() as Promise<TrainerProfile>

describe('scheda Trainer pubblica', () => {
  it('profilo di un Trainer nuovo: vuoto, nome come scritto, mai email', async () => {
    const { email } = await newUser('Rosso_T')
    const response = await api('/trainer/rosso_t', '')
    expect(response.status).toBe(200)
    const p = (await response.json()) as TrainerProfile
    expect(p).toMatchObject({ name: 'Rosso_T', bio: '', mons: [], format: null, image: null, preview: null, showcase: [] })
    expect(typeof p.since).toBe('number')
    expect(p.since).toBeGreaterThan(Date.now() - 60_000)
    expect(JSON.stringify(p)).not.toContain(email)
  })

  it('maiuscole nel nome: stessa pagina', async () => {
    await newUser('Rosso_T2')
    const response = await api('/trainer/ROSSO_T2', '')
    expect(response.status).toBe(200)
    expect(((await response.json()) as TrainerProfile).name).toBe('Rosso_T2')
  })

  it('nome che non esiste: 404 notFound', async () => {
    const response = await api('/trainer/nessuno_qui', '')
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'notFound' })
  })

  it('Google: il nome vero del profilo non esce mai', async () => {
    const { user, email } = await newSocialUser('Mario Verdi')
    const p = await profile(user.username)
    expect(p.name).toBe(user.displayUsername)
    const json = JSON.stringify(p)
    expect(json).not.toContain('Mario Verdi')
    expect(json).not.toContain(email)
  })
})

const patch = (cookie: string, body: unknown) => api('/me/profile', cookie, { method: 'PATCH', body: JSON.stringify(body) })
const putSlot = (cookie: string, slot: number | string, body: unknown) => api(`/me/showcase/${slot}`, cookie, { method: 'PUT', body: JSON.stringify(body) })
const team = { name: 'Hazard Stack', text: 'Garchomp @ Rocky Helmet\nAbility: Rough Skin', choice: { family: 'competitive', tier: 'OU' } }

describe('modificare il profilo', () => {
  it('descrizione: 300 caratteri sì, 301 no; il testo torna identico', async () => {
    const { cookie } = await newUser()
    expect((await patch(cookie, { bio: 'a'.repeat(300) })).status).toBe(200)
    expect((await patch(cookie, { bio: 'a'.repeat(301) })).status).toBe(400)
    const bio = '<b>x</b> https://a.it'
    const response = await patch(cookie, { bio })
    expect(((await response.json()) as TrainerProfile).bio).toBe(bio)
  })

  it('Pokémon preferiti: niente doppioni, al massimo 6, nomi corti; nomi non ufficiali accettati', async () => {
    const { cookie } = await newUser()
    expect((await patch(cookie, { mons: ['Gengar', 'Gengar'] })).status).toBe(400)
    expect((await patch(cookie, { mons: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'] })).status).toBe(400)
    expect((await patch(cookie, { mons: ['x'.repeat(41)] })).status).toBe(400)
    const response = await patch(cookie, { mons: ['Fakemon'] })
    expect(response.status).toBe(200)
    expect(((await response.json()) as TrainerProfile).mons).toEqual(['Fakemon'])
  })

  it('formato: un oggetto qualunque torna uguale, null lo toglie, oltre 1000 caratteri no', async () => {
    const { cookie } = await newUser()
    const format = { family: 'competitive', gen: 'natdex', tier: 'OU' }
    expect(((await (await patch(cookie, { format })).json()) as TrainerProfile).format).toEqual(format)
    expect(((await (await patch(cookie, { format: null })).json()) as TrainerProfile).format).toBeNull()
    expect((await patch(cookie, { format: { x: 'y'.repeat(1000) } })).status).toBe(400)
  })

  it('modificare solo la descrizione non cancella i preferiti', async () => {
    const { cookie } = await newUser()
    await patch(cookie, { mons: ['Gengar'] })
    const p = (await (await patch(cookie, { bio: 'ciao' })).json()) as TrainerProfile
    expect(p).toMatchObject({ bio: 'ciao', mons: ['Gengar'] })
  })

  it('team preferiti: slot da 1 a 3, togliere, testo non troppo lungo', async () => {
    const { cookie } = await newUser()
    expect((await putSlot(cookie, 0, team)).status).toBe(400)
    expect((await putSlot(cookie, 4, team)).status).toBe(400)
    expect((await putSlot(cookie, 'a', team)).status).toBe(400)
    expect((await putSlot(cookie, 2, { ...team, text: 'x'.repeat(6001) })).status).toBe(400)
    const saved = (await (await putSlot(cookie, 2, team)).json()) as TrainerProfile
    expect(saved.showcase).toHaveLength(1)
    expect(saved.showcase[0]).toMatchObject({ slot: 2, name: 'Hazard Stack', text: team.text, choice: team.choice })
    expect(saved.showcase[0].copiedAt).toBeGreaterThan(Date.now() - 60_000)
    const removed = (await (await api('/me/showcase/2', cookie, { method: 'DELETE' })).json()) as TrainerProfile
    expect(removed.showcase).toEqual([])
  })

  it('aggiungere un team preferito: il server sceglie il primo posto libero (due schede aperte non si sovrascrivono)', async () => {
    const { cookie } = await newUser()
    const add = (name: string) => api('/me/showcase', cookie, { method: 'POST', body: JSON.stringify({ ...team, name }) })
    await putSlot(cookie, 2, team)
    const one = (await (await add('Uno')).json()) as TrainerProfile
    expect(one.showcase.map((s) => [s.slot, s.name])).toEqual([[1, 'Uno'], [2, 'Hazard Stack']])
    const two = (await (await add('Due')).json()) as TrainerProfile
    expect(two.showcase.map((s) => s.slot)).toEqual([1, 2, 3])
    const full = await add('Tre')
    expect(full.status).toBe(409)
    expect(await full.json()).toEqual({ error: 'full' })
    expect((await api('/me/showcase', '', { method: 'POST', body: JSON.stringify(team) })).status).toBe(401)
  })

  it('senza sessione: 401', async () => {
    expect((await patch('', { bio: 'x' })).status).toBe(401)
    expect((await putSlot('', 1, team)).status).toBe(401)
    expect((await api('/me/showcase/1', '', { method: 'DELETE' })).status).toBe(401)
  })

  it('export: profilo e team preferiti miei', async () => {
    const { cookie } = await newUser()
    await patch(cookie, { bio: 'mia', mons: ['Gengar'] })
    await putSlot(cookie, 1, team)
    const data = (await (await api('/me/export', cookie)).json()) as { profile: Record<string, unknown>; showcase: unknown[] }
    expect(data.profile).toMatchObject({ bio: 'mia', mons: ['Gengar'], format: null, hasImage: false })
    expect(data.showcase).toHaveLength(1)
  })
})
