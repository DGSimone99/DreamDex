import path from 'node:path'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
import { calcVersion, learnsetTable } from '../scripts/enginePlugins'

export default defineConfig({
  plugins: [
    // Il plugin viene dal Vite della cartella principale (un'altra copia di Vite): stesso oggetto, tipi diversi
    learnsetTable() as never,
    // I test girano dentro lo stesso ambiente di Cloudflare, con la configurazione di cloudflare.config.ts
    cloudflareTest(async () => ({
      config: true,
      miniflare: {
        // Le migrazioni lette da migrations/, passate ai test per applicarle (vedi test/apply-migrations.ts)
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, 'migrations')),
          // Valore fisso solo per i test (quello vero è un segreto)
          BETTER_AUTH_SECRET: 'test-secret-solo-per-i-test-0123456789',
          // Vuota: nei test le email non partono
          EMAIL_API_KEY: '',
          GOOGLE_CLIENT_ID: 'test-google-id',
          GOOGLE_CLIENT_SECRET: 'test-google-secret',
          DISCORD_CLIENT_ID: 'test-discord-id',
          DISCORD_CLIENT_SECRET: 'test-discord-secret',
        },
      },
    })),
  ],
  define: { __CALC_VERSION__: JSON.stringify(calcVersion('..')) },
  test: {
    setupFiles: ['./test/apply-migrations.ts'],
  },
})
