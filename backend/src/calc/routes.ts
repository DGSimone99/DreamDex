import { Hono } from 'hono'
import { z } from 'zod'
import { CALC_MAX_JOBS, type CalcRequest, type CalcResponse } from '../../../shared/calc'
import type { Archetype } from '../../../src/engine/archetype'
import type { EngineData } from '../../../src/engine/data'
import { DEFAULT_FORMAT, type FormatId } from '../../../src/engine/format'
import { dataSource, formatOptions } from '../../../src/engine/formats'
import type { GameId } from '../../../src/engine/games'
import type { EffectiveLists } from '../../../src/engine/lists'
import type { TeamSet } from '../../../src/engine/sets'
import { computeGains, type GainJob } from '../../../src/engine/teamGain'
import { auth } from '../auth'
import type { AppEnv } from '../session'
import { engineReady, sourceData } from './engine'

const FORMAT_IDS = formatOptions().map((f) => f.id) as [FormatId, ...FormatId[]]
const ARCHETYPES = ['hyperOffense', 'bulkyOffense', 'balance', 'semiStall', 'stall', 'doubles'] as const satisfies readonly Archetype[]
const names = z.array(z.string().max(100)).max(2000)

// Solo forma e dimensione: team e set sono quelli del motore, li legge lui (come nel calcolo in sottofondo del sito)
const requestSchema = z.object({
  version: z.string().max(100),
  formatId: z.enum(FORMAT_IDS),
  game: z.enum(['sv']).nullable().optional(),
  ignoreMeta: z.boolean().optional(),
  allowMultipleMegas: z.boolean().optional(),
  lang: z.enum(['it', 'en']),
  archetype: z.enum(ARCHETYPES).optional(),
  quick: z.boolean().optional(),
  lists: z
    .object({
      favorites: names,
      bans: names,
      overridden: z.array(z.tuple([z.string().max(100), z.enum(['favorites', 'bans'])])).max(2000),
      universal: names,
      allow: names.optional(),
    })
    .nullable()
    .optional(),
  jobs: z
    .array(
      z.object({
        key: z.string().max(2000),
        team: z.array(z.record(z.string(), z.unknown())).max(6),
        replaceIndex: z.number().int().min(0).max(5).nullable(),
        set: z.record(z.string(), z.unknown()),
      }),
    )
    .max(CALC_MAX_JOBS),
})

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Le liste dell'utente come le vuole il motore (insiemi). */
const toLists = (lists: NonNullable<CalcRequest['lists']>): EffectiveLists => ({
  favorites: new Set(lists.favorites),
  bans: new Set(lists.bans),
  overridden: new Map(lists.overridden),
  universal: new Set(lists.universal),
  ...(lists.allow ? { allow: new Set(lists.allow) } : {}),
})

/**
 * /api/calc: il server fa una parte dei voti del sito. Ogni voto si cerca prima nella cache comune (chiave = versione
 * del calcolo + contesto + voto) e si calcola solo se manca; poi resta in cache per chi lo chiede dopo. Il sito chiede
 * pezzi piccoli in parallelo e, se il server non risponde o rifiuta, li calcola da sé.
 */
export const calcRoutes = new Hono<AppEnv>().post('/gains', async (c) => {
  // Limite per indirizzo: il calcolo costa, nessuno deve poterlo usare senza fine
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
  if (!(await c.env.CALC_LIMIT.limit({ key: ip })).success) return c.json({ error: 'tooManyRequests' }, 429)
  // Solo per chi ha fatto l'accesso: il calcolo si paga a tempo, l'indirizzo pubblico non deve poterlo usare chiunque
  if (!(await auth.api.getSession({ headers: c.req.raw.headers }))) return c.json({ error: 'unauthorized' }, 401)

  const parsed = requestSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return c.json({ error: 'badRequest' }, 400)
  const request = parsed.data
  if (request.version !== __CALC_VERSION__) return c.json({ version: __CALC_VERSION__ }, 409)

  // Il contesto del calcolo (tutto quello che, oltre al voto, cambia il risultato) e una chiave per voto
  const { version, jobs, ...context } = request
  const prefix = `${version}|${JSON.stringify(context)}|`
  const keys = await Promise.all(jobs.map((job) => sha256(prefix + JSON.stringify([job.team, job.replaceIndex, job.set]))))

  const values: unknown[] = new Array(jobs.length)
  const found = new Map<string, string>()
  if (keys.length) {
    const rows = await c.env.DB.prepare(`SELECT key, value FROM calc_cache WHERE key IN (${keys.map(() => '?').join(',')})`)
      .bind(...keys)
      .all<{ key: string; value: string }>()
    for (const row of rows.results) found.set(row.key, row.value)
  }
  const missing = jobs.flatMap((job, i) => (found.has(keys[i]) ? [] : [i]))
  keys.forEach((key, i) => { if (found.has(key)) values[i] = JSON.parse(found.get(key)!) })

  if (missing.length) {
    await engineReady()
    const data: EngineData = {
      ...(await sourceData(dataSource({ ...DEFAULT_FORMAT, formatId: request.formatId }))),
      formatId: request.formatId,
      game: (request.game ?? null) as GameId | null,
      ignoreMeta: request.ignoreMeta,
      allowMultipleMegas: request.allowMultipleMegas,
      userLists: request.lists ? toLists(request.lists) : undefined,
    }
    const computed = computeGains(missing.map((i) => jobs[i] as unknown as GainJob & { team: TeamSet[] }), data, request.lang, request.archetype, request.quick)
    const now = Date.now()
    await c.env.DB.batch(
      missing.map((i, k) => {
        values[i] = JSON.parse(JSON.stringify(computed[k] ?? null))
        return c.env.DB.prepare('INSERT OR IGNORE INTO calc_cache (key, value, created_at) VALUES (?, ?, ?)').bind(keys[i], JSON.stringify(values[i]), now)
      }),
    )
  }
  return c.json({ values, cached: jobs.length - missing.length } satisfies CalcResponse)
})
