import { applyD1Migrations, type D1Migration } from 'cloudflare:test'
import { env } from 'cloudflare:workers'

// Solo nei test c'è anche TEST_MIGRATIONS: l'elenco delle migrazioni preparato in vitest.config.ts
const { DB, TEST_MIGRATIONS } = env as Env & { TEST_MIGRATIONS: D1Migration[] }

// Prima dei test: il database di prova riceve le stesse tabelle di quello vero (come Flyway all'avvio di un test Spring)
await applyD1Migrations(DB, TEST_MIGRATIONS)
