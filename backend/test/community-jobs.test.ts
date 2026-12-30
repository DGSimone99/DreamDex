import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamVote } from '../../shared/community'
import { refreshTeams } from '../src/community/jobs'
import { sprites } from '../src/community/picture'
import { VOTE_VERSION } from '../src/community/version'
import { newTrainer, seedTeam } from './helpers'

const VOTE = { overall: 71 } as TeamVote
const good = async () => VOTE
const bad = async () => { throw new Error('motore rotto') }
const row = (code: string) => env.DB.prepare('SELECT overall, vote_version, vote_tries, image_tries, updated_at, text, format FROM community_team WHERE code = ?').bind(code)
  .first<{ overall: number | null; vote_version: string | null; vote_tries: number; image_tries: number; updated_at: number; text: string; format: string }>()
const set = (code: string, sql: string, ...values: unknown[]) => env.DB.prepare(`UPDATE community_team SET ${sql} WHERE code = ?`).bind(...values, code).run()
/** `n` team con un voto di regole vecchie e l'immagine già fatta. */
async function old(n: number, format = 'ou') {
  const { userId } = await newTrainer(), codes: string[] = []
  for (let i = 0; i < n; i++) {
    const code = await seedTeam(userId)
    await set(code, "overall = 40, vote = '{\"overall\":40}', vote_version = 'vecchia', vote_tries = 0, image_key = 'x.png', format = ?", format)
    codes.push(code)
  }
  return codes
}

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM community_team').run()
  vi.spyOn(sprites, 'load').mockResolvedValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('rifare i voti', () => {
  it('voto di regole vecchie: si rifà, senza toccare testo e data', async () => {
    const [code] = await old(1), before = await row(code)
    expect(await refreshTeams(env, 10, good)).toBe(1)
    expect(await row(code)).toEqual({ ...before, overall: 71, vote_version: VOTE_VERSION })
  })

  it('dieci per giro finché finiscono', async () => {
    await old(25)
    const done: number[] = []
    for (let i = 0; i < 4; i++) done.push(await refreshTeams(env, 10, good))
    expect(done).toEqual([10, 10, 5, 0])
  }, 30_000)

  it('un solo formato per giro (memoria del server)', async () => {
    await old(2, 'ou'); await old(2, 'gen9ou')
    const formats: string[][] = []
    for (let i = 0; i < 2; i++) {
      const seen: string[] = []
      expect(await refreshTeams(env, 10, async (_, format) => { seen.push(format); return VOTE })).toBe(2)
      formats.push([...new Set(seen)])
    }
    expect(formats.map((f) => f.length)).toEqual([1, 1])
    expect(formats.flat().sort()).toEqual(['gen9ou', 'ou'])
  })

  it('voto mai riuscito: riprovato, cinque volte al massimo; con regole nuove si riparte', async () => {
    const [code] = await old(1)
    await set(code, 'overall = NULL, vote = NULL, vote_version = NULL')
    const vote = vi.fn(bad)
    for (let i = 0; i < 7; i++) await refreshTeams(env, 10, vote)
    expect(vote).toHaveBeenCalledTimes(5)
    await set(code, "vote_version = 'vecchia'")
    expect(await refreshTeams(env, 10, good)).toBe(1)
    expect(await row(code)).toMatchObject({ overall: 71, vote_tries: 0 })
  })

  it('un team che non si riesce a votare tiene il voto vecchio e non ferma gli altri', async () => {
    const [broken, ...others] = await old(3)
    await set(broken, "text = 'rotto'")
    const vote = vi.fn(async (text: string) => (text === 'rotto' ? bad() : VOTE))
    for (let i = 0; i < 8; i++) await refreshTeams(env, 1, vote)
    for (const code of others) expect((await row(code))!.overall).toBe(71)
    expect((await row(broken))!.overall).toBe(40)
    expect(vote.mock.calls.filter(([text]) => text === 'rotto').length).toBe(5)
  })

  it('un giro interrotto a metà (il server ferma il calcolo) conta come tentativo', async () => {
    const [code] = await old(1)
    let during: number | undefined
    await refreshTeams(env, 10, async () => { during = (await row(code))!.vote_tries; return VOTE })
    expect(during).toBe(1)
  })
})

describe('rifare le immagini', () => {
  it('immagine che manca: riprovata al massimo cinque volte', async () => {
    const [code] = await old(1)
    await set(code, 'image_key = NULL')
    for (let i = 0; i < 7; i++) await refreshTeams(env, 10, good)
    expect((await row(code))!.image_tries).toBe(5)
  })
})
