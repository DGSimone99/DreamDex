import { Hono } from 'hono'
import { requireUser, type AppEnv } from '../session'
import { pull } from './pull'
import { push } from './push'
import { pushSchema } from './schema'

/** /api/sync: solo per chi è entrato. */
export const syncRoutes = new Hono<AppEnv>()
  .use(requireUser)
  // GET /api/sync?since=N: le modifiche dopo N (N non valido = da capo)
  .get('/', async (c) => {
    const since = Math.max(0, Math.floor(Number(c.req.query('since')) || 0))
    return c.json(await pull(c.env.DB, c.get('userId'), since))
  })
  // POST /api/sync: le modifiche del browser; risponde con quello che è stato salvato o tenuto
  .post('/', async (c) => {
    const body = pushSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'badRequest' }, 400)
    return c.json(await push(c.env.DB, c.get('userId'), body.data))
  })
