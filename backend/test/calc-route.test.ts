import { env, exports } from 'cloudflare:workers'
import { beforeAll, describe, expect, it } from 'vitest'
import type { CalcRequest, CalcResponse } from '../../shared/calc'
import fixture from './fixtures/gains.json'
import { newUser } from './helpers'

const [singles] = fixture.cases as unknown as { formatId: string; jobs: CalcRequest['jobs']; values: unknown[] }[]
let ip = 0
let cookie = ''

const calc = (body: Partial<CalcRequest>, address = `10.9.0.${++ip}`, session = cookie) =>
  exports.default.fetch('https://dreamdex.dev/api/calc/gains', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': address, cookie: session },
    body: JSON.stringify({ version: __CALC_VERSION__, formatId: singles.formatId, lang: 'it', jobs: singles.jobs.slice(0, 2), ...body }),
  })

describe('POST /api/calc/gains', () => {
  beforeAll(async () => {
    cookie = (await newUser()).cookie
  })

  it('senza accesso: 401', async () => {
    expect((await calc({}, undefined, '')).status).toBe(401)
  })

  it('stessi voti del sito, poi gli stessi dalla cache', async () => {
    const first = await calc({})
    expect(first.status).toBe(200)
    const a = (await first.json()) as CalcResponse
    expect(a.cached).toBe(0)
    // Con dati diversi da quelli del riferimento (vedi calc.test.ts) i valori non si confrontano
    if (fixture.version === __CALC_VERSION__) expect(a.values).toEqual(singles.values.slice(0, 2))
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM calc_cache').first('n')).toBeGreaterThanOrEqual(2)
    const b = (await (await calc({})).json()) as CalcResponse
    expect(b).toEqual({ values: a.values, cached: 2 })
  }, 120_000)

  it('la chiave di un voto non conta (stesso voto con un nome diverso: dalla cache)', async () => {
    await calc({ jobs: singles.jobs.slice(2, 3) })
    const renamed = singles.jobs.slice(2, 3).map((job) => ({ ...job, key: 'altro-nome' }))
    expect(((await (await calc({ jobs: renamed })).json()) as CalcResponse).cached).toBe(1)
  }, 120_000)

  it('contesto diverso (lingua): cache diversa', async () => {
    await calc({ jobs: singles.jobs.slice(3, 4) })
    expect(((await (await calc({ jobs: singles.jobs.slice(3, 4), lang: 'en' })).json()) as CalcResponse).cached).toBe(0)
  }, 120_000)

  it('versione diversa: 409 con quella del server', async () => {
    const response = await calc({ version: 'vecchia' })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ version: __CALC_VERSION__ })
  })

  it('troppi voti o forma sbagliata: 400', async () => {
    expect((await calc({ jobs: [...singles.jobs, ...singles.jobs].slice(0, 5) })).status).toBe(400)
    expect((await calc({ jobs: 'no' as never })).status).toBe(400)
    expect((await calc({ formatId: 'inesistente' })).status).toBe(400)
  })

  it('troppe richieste dallo stesso indirizzo: 429', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 605; i++) statuses.push((await calc({ jobs: [] }, '10.8.8.8')).status)
    expect(statuses.slice(0, 600).every((s) => s === 200)).toBe(true)
    expect(statuses.at(-1)).toBe(429)
  }, 120_000)
})
