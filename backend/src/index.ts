import { Hono } from 'hono'
import { auth } from './auth'
import { feedbackRoutes } from './feedback'
import { meRoutes } from './me'
import { syncRoutes } from './sync/routes'

// L'applicazione: come la classe con @SpringBootApplication, ma è solo un oggetto a cui si attaccano gli indirizzi
const app = new Hono<{ Bindings: Env }>().basePath('/api')

// GET /api/health: risponde se il server è acceso (come un @GetMapping("/health") in un @RestController)
app.get('/health', (c) => c.json({ ok: true }))

// /api/auth/...: iscrizione, accesso, uscita, sessione. Le gestisce tutte Better Auth
app.on(['GET', 'POST'], '/auth/*', (c) => auth.handler(c.req.raw))

// /api/sync: scaricare e mandare team, liste e set
app.route('/sync', syncRoutes)

// /api/me: pagina dell'account, password per chi entra con Google o Discord, scaricare i miei dati
app.route('/me', meRoutes)

// /api/feedback: Segnala o suggerisci, per email
app.route('/feedback', feedbackRoutes)

// Cloudflare chiama questo oggetto a ogni richiesta: niente main() né server da avviare
export default app
