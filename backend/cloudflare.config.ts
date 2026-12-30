import { bindings, defineConfig, triggers } from 'cf/config'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'dreamdex-api',
    compatibilityDate: '2026-12-08',
    entrypoint,
    // I registri delle richieste nel pannello di Cloudflare (Observability): tempo di calcolo di ognuna, errori.
    // Senza la parte dopo il ? dell'indirizzo, che può contenere i codici dei link delle email
    observability: { enabled: true, redactQueryString: true },
    // Sullo stesso dominio del sito: dreamdex.dev/api/... va al server, il resto resta alle Pages (cookie dello stesso sito)
    // e dreamdex.dev/trainer/... e /team/... passano dal server solo per l'anteprima del link (la pagina resta quella delle Pages)
    triggers: [
      triggers.fetch({ pattern: 'dreamdex.dev/api/*', zone: 'dreamdex.dev' }),
      triggers.fetch({ pattern: 'dreamdex.dev/trainer/*', zone: 'dreamdex.dev' }),
      triggers.fetch({ pattern: 'dreamdex.dev/team/*', zone: 'dreamdex.dev' }),
      // Community: rifare voti vecchi e immagini che mancano (src/community/jobs.ts)
      triggers.scheduled({ schedule: '*/10 * * * *' }),
    ],
    env: {
      // Il database D1: nel codice si legge come env.DB (come un DataSource iniettato da Spring)
      DB: bindings.d1({ name: 'dreamdex', id: 'd72ca963-b43c-42d0-8d46-77de54489df2' }),
      // Le immagini dei Trainer e dei team pubblicati (magazzino di file R2, in Europa come il database)
      IMAGES: bindings.r2({ name: 'dreamdex-images', jurisdiction: 'eu' }),
      // Indirizzo pubblico del sito: Better Auth lo usa per i link e per controllare da dove arrivano le richieste
      BETTER_AUTH_URL: bindings.text('https://dreamdex.dev'),
      // Dove arrivano le segnalazioni del sito (inoltro di Cloudflare verso la posta di chi gestisce DreamDex)
      FEEDBACK_TO: bindings.text('feedback@dreamdex.dev'),
      // Chiave segreta che firma le sessioni: online nei segreti di Cloudflare, sul PC in .dev.vars (mai nel repository)
      BETTER_AUTH_SECRET: bindings.secret(),
      // Chiave di Resend per mandare le email (conferma, password dimenticata)
      EMAIL_API_KEY: bindings.secret(),
      // App di accesso di Google e Discord
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      DISCORD_CLIENT_ID: bindings.secret(),
      DISCORD_CLIENT_SECRET: bindings.secret(),
      // Chi gestisce la Community: id utente separati da virgola
      ADMIN_IDS: bindings.secret(),
    },
  },
})
