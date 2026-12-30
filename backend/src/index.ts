import { Hono } from 'hono'
import { auth } from './auth'
import { refreshTeams } from './community/jobs'
import { communityRoutes } from './community/routes'
import { feedbackRoutes } from './feedback'
import { meRoutes } from './me'
import { hasPreview, previewPage } from './preview'
import { syncRoutes } from './sync/routes'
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

// /api/community: i team pubblicati dai Trainer
app.route('/community', communityRoutes)

// /api/img/:file: le immagini dei Trainer e dei team pubblicati
app.route('/img', imageRoutes)

// /api/feedback: Segnala o suggerisci, per email
app.route('/feedback', feedbackRoutes)

// Cloudflare chiama questo oggetto: fetch a ogni richiesta (niente main() né server da avviare).
// /trainer/<nome> e /team/<codice> sono pagine del sito: il server le prende solo per metterci l'anteprima (titolo, immagine)
export default {
  fetch: (req: Request, env: Env, ctx: ExecutionContext) =>
    hasPreview(new URL(req.url).pathname) ? previewPage(req, env) : app.fetch(req, env, ctx),
  // Ogni 10 minuti (cloudflare.config.ts): voti da rifare dopo un cambio di regole o dati, immagini che mancano
  scheduled: async (_event, env) => { await refreshTeams(env) },
} satisfies ExportedHandler<Env>
