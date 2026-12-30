import { env } from 'cloudflare:workers'
import { createMiddleware } from 'hono/factory'
import { auth } from './auth'
import type { Viewer } from './community/store'

/** Tipo dell'app: le cose di Cloudflare (env) e quelle messe dai middleware (userId, email confermata, chi guarda). */
export type AppEnv = { Bindings: Env; Variables: { userId: string; verified: boolean; viewer: Viewer } }

/** Chi gestisce il sito: gli id utente nel segreto ADMIN_IDS (mai i nomi: un nome si può cambiare). */
const isAdmin = (userId: string) => (env.ADMIN_IDS ?? '').split(',').some((id) => id.trim() === userId)
const viewerOf = (userId: string | null): Viewer => ({ userId, admin: userId !== null && isAdmin(userId) })

/** Solo chi è entrato: senza sessione 401, altrimenti mette userId (come un filtro di Spring Security). */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const session = await auth.api.getSession({ headers: c.req.raw.headers })
  if (!session) return c.json({ error: 'unauthorized' }, 401)
  c.set('userId', session.user.id)
  c.set('verified', session.user.emailVerified)
  c.set('viewer', viewerOf(session.user.id))
  await next()
})

/** Dopo requireUser: solo chi ha confermato l'email (pubblicare, mi piace, segnalare). */
export const requireVerified = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('verified')) return c.json({ error: 'unverified' }, 403)
  await next()
})

/** Dopo requireUser: solo chi gestisce il sito. */
export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('viewer').admin) return c.json({ error: 'forbidden' }, 403)
  await next()
})

/** Pagine aperte a tutti che cambiano un po' per chi è entrato: senza sessione va avanti lo stesso. */
export const optionalUser = createMiddleware<AppEnv>(async (c, next) => {
  const session = c.req.header('cookie') ? await auth.api.getSession({ headers: c.req.raw.headers }) : null
  c.set('viewer', viewerOf(session?.user.id ?? null))
  await next()
})
