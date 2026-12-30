import { env } from 'cloudflare:workers'
import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { username } from 'better-auth/plugins'
import { dropLikesOf } from './community/moderation'
import { dropImagesOf } from './community/store'
import { sendEmailChange, sendPasswordReset, sendVerification } from './email'
import { canLinkAccount } from './linking'
import { copySocialImage, linkCopyWanted, removeImage } from './trainer/images'
import { freeUsername, isValidUsername, USERNAME_MAX, USERNAME_MIN } from './username'

const DAY = 60 * 60 * 24
// Il sito di sviluppo (npm run dev): accettato solo quando il server gira sul PC (online l'indirizzo è sempre dreamdex.dev)
const DEV_SITE = 'http://localhost:5173'
const isLocal = (request?: Request) => !!request && new URL(request.url).hostname === 'localhost'
const SIGN_IN_LIMIT = { window: 5 * 60, max: 10 }

// Prima di ogni richiesta agli account: i controlli che la libreria non fa da sola
const beforeRequest = createAuthMiddleware(async (ctx) => {
  const body = ctx.body as Record<string, unknown> | undefined
  if (ctx.path === '/sign-up/email' && body) {
    // Iscrizione con email: il nome utente è obbligatorio (Google e Discord lo ricevono in automatico)
    if (typeof body.username !== 'string' || body.username === '')
      throw APIError.from('BAD_REQUEST', { message: 'Username is required', code: 'USERNAME_REQUIRED' })
    // Il "nome" di Better Auth non lo chiediamo: è il nome utente
    if (typeof body.name !== 'string' || body.name === '') body.name = body.username
    // L'immagine arriva solo da Google o Discord (o caricata dalla scheda Trainer), mai scritta da chi si iscrive
    delete body.image
  }
  // Cambio nome utente: anche quello mostrato (con le maiuscole come scritte) cambia
  if (ctx.path === '/update-user' && body && typeof body.username === 'string' && body.displayUsername === undefined)
    body.displayUsername = body.username
  // Cancellare l'account: chi ha una password deve scriverla (senza password basta una sessione recente)
  if (ctx.path === '/delete-user' && body && !body.password) {
    const session = await getSessionFromCtx(ctx)
    const credential = session && (await ctx.context.internalAdapter.findCredentialAccount(session.user.id))
    if (credential?.password) throw APIError.from('BAD_REQUEST', { message: 'Password is required', code: 'PASSWORD_REQUIRED' })
  }
  // Cambio email: chi ha una password deve scriverla; chi non ce l'ha (Google, Discord) deve essere entrato da poco
  if (ctx.path === '/change-email' && body) {
    const session = await getSessionFromCtx(ctx)
    if (!session) return
    const password = body.password
    delete body.password
    const credential = await ctx.context.internalAdapter.findCredentialAccount(session.user.id)
    if (credential?.password) {
      if (typeof password !== 'string' || password === '')
        throw APIError.from('BAD_REQUEST', { message: 'Password is required', code: 'PASSWORD_REQUIRED' })
      if (!(await ctx.context.password.verify({ hash: credential.password, password })))
        throw APIError.from('BAD_REQUEST', { message: 'Invalid password', code: 'INVALID_PASSWORD' })
    } else if (Date.now() - new Date(session.session.createdAt).getTime() >= ctx.context.sessionConfig.freshAge * 1000) {
      throw APIError.from('BAD_REQUEST', { message: 'Session expired. Re-authenticate to perform this action.', code: 'SESSION_EXPIRED' })
    }
  }
})

/** Il tipo di link nel token di /verify-email (il token è già controllato dalla libreria: qui si legge e basta). */
function linkType(token: unknown): unknown {
  if (typeof token !== 'string') return undefined
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return (JSON.parse(atob(part)) as { requestType?: unknown }).requestType
  } catch {
    return undefined
  }
}

// Gli account: la libreria fa iscrizione, accesso, sessioni e password (come Spring Security, ma già pronto)
export const auth = betterAuth({
  database: env.DB,
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  // Solo sul PC: il sito di sviluppo su localhost può chiamare il server locale
  trustedOrigins: (request) => (isLocal(request) ? [DEV_SITE] : []),
  basePath: '/api/auth',
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    sendResetPassword: ({ user, url }) => sendPasswordReset(user.email, url),
  },
  // Email di conferma all'iscrizione; la stessa funzione manda anche il link per la nuova email (cambio email)
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: ({ user, url }, request) =>
      request && new URL(request.url).pathname.endsWith('/change-email') ? sendEmailChange(user.email, url) : sendVerification(user.email, url),
  },
  user: {
    // Cambio email (con la password, vedi sopra): il link arriva al nuovo indirizzo, l'email cambia solo quando lo si apre
    changeEmail: { enabled: true },
    // Cancellare l'account (con la password, o con una sessione recente per chi non ce l'ha)
    // Team, liste e contatore spariscono da soli (ON DELETE CASCADE nelle tabelle)
    deleteUser: { enabled: true },
  },
  // Sessione di 30 giorni, rinnovata se il sito si usa (al massimo una volta al giorno)
  session: { expiresIn: 30 * DAY, updateAge: DAY },
  // Al massimo 10 tentativi di accesso ogni 5 minuti per indirizzo IP
  // Il conteggio sta nel database: su Cloudflare ogni richiesta può arrivare a una copia diversa del server, la memoria non basta
  rateLimit: {
    enabled: true,
    storage: 'database',
    customRules: { '/sign-in/email': SIGN_IN_LIMIT, '/sign-in/username': SIGN_IN_LIMIT },
  },
  // Collegando Google o Discord a un account esistente, nome e immagine del profilo social vanno sull'utente
  // (l'immagine diventa quella del Trainer solo se non ne ha già una, vedi databaseHooks; il nome mostrato resta il nome utente)
  account: { accountLinking: { updateUserInfoOnLink: true } },
  // Accesso con Google e Discord (chiavi delle app create nelle loro console)
  socialProviders: {
    google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
    discord: { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET },
  },
  // Nome utente unico (senza maiuscole: "Ash" e "ash" sono lo stesso), si entra anche con quello
  plugins: [username({ minUsernameLength: USERNAME_MIN, maxUsernameLength: USERNAME_MAX, usernameValidator: isValidUsername })],
  hooks: { before: beforeRequest },
  databaseHooks: {
    // Chi entra con Google o Discord riceve un nome utente fatto dal nome del profilo
    user: {
      // Link del cambio email aperto: il nuovo indirizzo è confermato (la libreria copia lo stato della vecchia email)
      update: {
        before: async (user, ctx) => {
          if (ctx?.path !== '/verify-email' || typeof user.email !== 'string' || user.emailVerified !== false) return
          if (linkType(ctx.query?.token) === 'change-email-verification') return { data: { ...user, emailVerified: true } }
        },
        // Collegato Google o Discord più tardi (la libreria copia lì l'immagine del profilo): la prende solo chi non ne ha una
        after: async (user, ctx) => {
          if (!user.image || !ctx?.path.startsWith('/callback/')) return
          if (await linkCopyWanted(env.DB, user.id)) await copySocialImage(env, user.id, user.image)
        },
      },
      create: {
        before: async (user) => {
          if ('username' in user && user.username) return
          const name = await freeUsername(env.DB, user.name)
          return { data: { ...user, username: name.toLowerCase(), displayUsername: name } }
        },
        // Nato da Google o Discord: la sua immagine del profilo diventa quella del Trainer (copiata, se si riesce)
        after: async (user) => {
          if (user.image) await copySocialImage(env, user.id, user.image)
        },
      },
      // Account cancellato: anche le immagini (sua e dei suoi team) e i suoi mi piace dal conto (il resto sparisce con la cascata del database)
      delete: { before: async (user) => { await removeImage(env, user.id); await dropImagesOf(env, user.id); await dropLikesOf(env.DB, user.id) } },
    },
    // Collegamento a un account con la stessa email solo se l'email è confermata da tutte e due le parti
    account: { create: { before: async (account) => ((await canLinkAccount(env.DB, account)) ? undefined : false) } },
  },
  // Su Cloudflare l'IP di chi chiama arriva in questa intestazione
  advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
})
