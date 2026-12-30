import { Hono } from 'hono'
import { isAPIError } from 'better-auth/api'
import * as z from 'zod'
import { auth } from './auth'
import { exportCommunity } from './community/moderation'
import { communityMeRoutes } from './community/routes'
import { pull } from './sync/pull'
import { requireUser, type AppEnv } from './session'
import { exportTrainer } from './trainer/profile'
import { trainerMeRoutes } from './trainer/routes'

const setPasswordSchema = z.object({ newPassword: z.string().min(8).max(128) })

/** /api/me: i dati della persona (account, password, scaricare i dati). Per cancellare l'account: /api/auth/delete-user. */
export const meRoutes = new Hono<AppEnv>()
  .use(requireUser)
  // GET /api/me/account: quello che serve alla pagina dell'account, in una chiamata sola
  .get('/account', async (c) => {
    const userId = c.get('userId')
    const user = await c.env.DB.prepare('SELECT username, displayUsername, email, emailVerified FROM user WHERE id = ?')
      .bind(userId)
      .first<{ username: string | null; displayUsername: string | null; email: string; emailVerified: number }>()
    const { results } = await c.env.DB.prepare('SELECT providerId, password FROM account WHERE userId = ?')
      .bind(userId)
      .all<{ providerId: string; password: string | null }>()
    return c.json({
      username: user!.username,
      displayUsername: user!.displayUsername ?? user!.username,
      email: user!.email,
      emailVerified: user!.emailVerified === 1,
      providers: [...new Set(results.map((a) => a.providerId))],
      admin: c.get('viewer').admin,
      hasPassword: results.some((a) => a.providerId === 'credential' && a.password),
    })
  })
  // POST /api/me/set-password: chi è entrato solo con Google o Discord si crea una password
  .post('/set-password', async (c) => {
    const body = setPasswordSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'badRequest' }, 400)
    const hasPassword = await c.env.DB.prepare("SELECT 1 FROM account WHERE userId = ? AND providerId = 'credential' AND password IS NOT NULL")
      .bind(c.get('userId'))
      .first()
    if (hasPassword) return c.json({ error: 'passwordAlreadySet' }, 400)
    try {
      await auth.api.setPassword({ headers: c.req.raw.headers, body: body.data })
    } catch (error) {
      if (isAPIError(error)) return c.json({ error: error.body?.code ?? 'badRequest' }, 400)
      throw error
    }
    return c.json({ ok: true })
  })
  // GET /api/me/export: tutti i miei dati in JSON (anche i team cancellati, finché ci sono)
  .get('/export', async (c) => {
    const userId = c.get('userId')
    const user = await c.env.DB.prepare('SELECT username, displayUsername, email, createdAt FROM user WHERE id = ?').bind(userId).first()
    const { teams, docs } = await pull(c.env.DB, userId, 0)
    const trainer = await exportTrainer(c.env.DB, userId)
    const community = await exportCommunity(c.env.DB, userId)
    c.header('content-disposition', 'attachment; filename="dreamdex-dati.json"')
    return c.json({ user, teams, docs, ...trainer, community })
  })
  // PATCH /api/me/profile, PUT e DELETE /api/me/showcase/:slot: la propria scheda Trainer
  .route('/', trainerMeRoutes)
  // POST /api/me/teams, PUT e DELETE /api/me/teams/:code: i team pubblicati nella Community
  .route('/', communityMeRoutes)
