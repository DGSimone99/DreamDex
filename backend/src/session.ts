import { createMiddleware } from 'hono/factory'
import { auth } from './auth'

/** Tipo dell'app: le cose di Cloudflare (env) e quelle messe dai middleware (userId). */
export type AppEnv = { Bindings: Env; Variables: { userId: string } }

/** Solo chi è entrato: senza sessione 401, altrimenti mette userId (come un filtro di Spring Security). */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session) return c.json({ error: 'unauthorized' }, 401)
  c.set('userId', session.user.id)
  await next()
})
