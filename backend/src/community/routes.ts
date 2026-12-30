import { Hono, type Context } from 'hono'
import * as z from 'zod'
import { COMMUNITY_FORMATS, COMMUNITY_LIMITS as L, REPORT_REASONS, type CommunityFormat, type PublishBody } from '../../../shared/community'
import { jsonBody } from '../body'
import { allow } from '../limit'
import { optionalUser, requireAdmin, requireVerified, type AppEnv } from '../session'
import type { CheckedTeam, TeamProblem } from './check'
import { reportTeam, restoreTeam, setLike } from './moderation'
import { listNotices, markSeen } from './notices'
import { addTeam, cursorSize, editTeam, listTeams, readTeam, refreshVote, removeTeam } from './store'

const mons = z.string().optional().transform((value) => (value ? value.split(',') : []))
  .pipe(z.array(z.string().regex(/^[a-z0-9]{1,40}$/)).max(L.searchMons)).transform((list) => [...new Set(list)])

const listSchema = z.object({
  format: z.enum(COMMUNITY_FORMATS).optional(),
  name: z.string().trim().max(L.name).optional(),
  trainer: z.string().min(1).max(40).transform((name) => name.toLowerCase()).optional(),
  /** Solo quelli a cui chi guarda ha messo mi piace. */
  liked: z.literal('1').transform(() => true).optional(),
  mons,
  team: mons,
  min: z.coerce.number().int().min(0).max(100).default(0),
  sort: z.enum(['recent', 'liked', 'vote', 'similar']).default('recent'),
  cursor: z.string().max(200).optional(),
})
  // I team si guardano un formato alla volta; quelli di un Trainer (la sua pagina) e i mi piace tutti insieme
  .refine((q) => q.format || q.trainer || q.liked)

/** Il segno di dove si era arrivati: undefined = non valido. */
function readCursor(text: string | undefined, size: number): (string | number)[] | null | undefined {
  if (text === undefined) return null
  try {
    const parsed = z.array(z.union([z.number(), z.string().max(40)])).length(size).safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : undefined
  } catch {
    return undefined
  }
}

/** /api/community: i team pubblicati, anche senza account. */
export const communityRoutes = new Hono<AppEnv>()
  .use(optionalUser)
  .use(async (c, next) => {
    await next()
    c.header('cache-control', 'no-store')
  })
  .get('/', async (c) => {
    const query = listSchema.safeParse(c.req.query())
    if (!query.success) return c.json({ error: 'badRequest' }, 400)
    if (query.data.liked && !c.get('viewer').userId) return c.json({ error: 'unauthorized' }, 401)
    const after = readCursor(query.data.cursor, cursorSize(query.data.sort))
    if (after === undefined) return c.json({ error: 'badRequest' }, 400)
    return c.json(await listTeams(c.env.DB, { ...query.data, after }, c.get('viewer')))
  })
  .get('/:code', async (c) => {
    const team = await readTeam(c.env.DB, c.req.param('code'), c.get('viewer'))
    return team ? c.json(team) : c.json({ error: 'notFound' }, 404)
  })

const teamBody = jsonBody(z.object({
  savedId: z.string().max(100).nullable(),
  name: z.string().trim().min(1).max(L.name),
  note: z.string().trim().max(L.note),
  format: z.enum(COMMUNITY_FORMATS),
  text: z.string().min(1).max(L.teamText),
}))

/** Il controllo del team porta con sé il motore: si carica solo quando si pubblica o si modifica. */
const checkTeam = async (text: string, format: CommunityFormat): Promise<CheckedTeam | TeamProblem> => (await import('./check')).checkTeam(text, format)

/** Il contesto delle richieste, con o senza corpo (jsonBody). */
type AppContext = Omit<Context<AppEnv>, 'set'>

/** Il team da pubblicare o modificare, se è valido e non se ne sono mandati troppi nell'ultima ora. Altrimenti la risposta d'errore. */
async function allowedTeam(c: AppContext, input: PublishBody, action: 'publish' | 'edit', perHour: number): Promise<CheckedTeam | Response> {
  const team = await checkTeam(input.text, input.format)
  if ('error' in team) return c.json(team, 400)
  return (await allow(c.env.DB, `${action}:${c.get('userId')}`, perHour, 3600)) ? team : c.json({ error: 'limit' }, 429)
}

/** Dopo aver salvato il team: il voto, poi la risposta. L'immagine del link si disegna dopo: chi pubblica non aspetta. */
async function savedTeam(c: AppContext, code: string, status: 200 | 201) {
  await refreshVote(c.env.DB, code)
  c.executionCtx.waitUntil(import('./picture').then(({ drawTeam }) => drawTeam(c.env, code)))
  return c.json(await readTeam(c.env.DB, code, c.get('viewer')), status)
}

const reportSchema = z.object({ reason: z.enum(REPORT_REASONS), text: z.string().trim().max(L.reportText).default('') })
const seenSchema = z.object({ at: z.number().int().min(0) })
const moderateSchema = z.object({ action: z.enum(['restore', 'remove']) })

/** Il team di un altro che si può vedere: per mi piace e segnalazioni. Altrimenti la risposta d'errore. */
async function othersTeam(c: AppContext, code: string) {
  const team = await readTeam(c.env.DB, code, c.get('viewer'))
  if (!team) return c.json({ error: 'notFound' }, 404)
  return team.mine ? c.json({ error: 'own' }, 403) : null
}

/** /api/me/teams..., likes, reports, notices, moderate: quello che si fa nella Community col proprio account (montate in me.ts, dopo il controllo della sessione). */
export const communityMeRoutes = new Hono<AppEnv>()
  .post('/teams', requireVerified, teamBody, async (c) => {
    const team = await allowedTeam(c, c.get('body'), 'publish', L.publishPerHour)
    if (team instanceof Response) return team
    const code = await addTeam(c.env.DB, c.get('userId'), c.get('body'), team)
    return code ? savedTeam(c, code, 201) : c.json({ error: 'full' }, 409)
  })
  .put('/teams/:code', requireVerified, teamBody, async (c) => {
    const team = await allowedTeam(c, c.get('body'), 'edit', L.editsPerHour)
    if (team instanceof Response) return team
    const code = c.req.param('code')
    return (await editTeam(c.env, c.get('userId'), code, c.get('body'), team)) ? savedTeam(c, code, 200) : c.json({ error: 'notFound' }, 404)
  })
  .delete('/teams/:code', async (c) =>
    (await removeTeam(c.env, c.get('userId'), c.req.param('code'))) ? c.body(null, 204) : c.json({ error: 'notFound' }, 404))
  // PUT mette il mi piace, DELETE lo toglie: ripeterli non cambia niente
  .on(['PUT', 'DELETE'], '/likes/:code', requireVerified, async (c) => {
    const code = c.req.param('code'), liked = c.req.method === 'PUT'
    return (await othersTeam(c, code)) ?? c.json({ likes: await setLike(c.env.DB, c.get('userId'), code, liked), liked })
  })
  .post('/reports/:code', requireVerified, jsonBody(reportSchema), async (c) => {
    const code = c.req.param('code')
    const refused = await othersTeam(c, code)
    if (refused) return refused
    await reportTeam(c.env, c.get('userId'), code, c.get('body').reason, c.get('body').text)
    return c.body(null, 204)
  })
  // Le notifiche "Per te", e fin dove si sono lette
  .get('/notices', async (c) => {
    c.header('cache-control', 'no-store')
    return c.json({ notices: await listNotices(c.env.DB, c.get('userId')) })
  })
  .put('/notices/seen', jsonBody(seenSchema), async (c) => {
    await markSeen(c.env.DB, c.get('userId'), c.get('body').at)
    return c.body(null, 204)
  })
  // Solo chi gestisce il sito (ADMIN_IDS): rimettere o togliere un team segnalato
  .post('/moderate/:code', requireAdmin, jsonBody(moderateSchema), async (c) => {
    const code = c.req.param('code')
    const done = c.get('body').action === 'restore' ? await restoreTeam(c.env.DB, code) : await removeTeam(c.env, null, code)
    return done ? c.body(null, 204) : c.json({ error: 'notFound' }, 404)
  })
