import { Hono } from 'hono'
import { auth } from './auth'
import { feedbackRoutes } from './feedback'
import { meRoutes } from './me'
import { syncRoutes } from './sync/routes'
import { previewPage } from './trainer/preview'
import { imageRoutes, trainerRoutes } from './trainer/routes'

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

// /api/trainer/:name: la scheda pubblica di un Trainer
app.route('/trainer', trainerRoutes)

// /api/img/:file: le immagini dei Trainer
app.route('/img', imageRoutes)

// /api/feedback: Segnala o suggerisci, per email
app.route('/feedback', feedbackRoutes)

// Cloudflare chiama questo oggetto: fetch a ogni richiesta (niente main() né server da avviare).
// /trainer/<nome> è una pagina del sito: il server la prende solo per metterci l'anteprima del Trainer (titolo, immagine)
export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) =>
    new URL(req.url).pathname.startsWith('/trainer/') ? previewPage(req, env) : app.fetch(req, env, ctx),
} satisfies ExportedHandler<Env>
