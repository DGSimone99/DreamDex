import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import { calcVersion, dexGen9Only, learnsetTable, roundDataNumbers } from '../scripts/enginePlugins'

export default defineConfig({
  // Gli stessi plugin del motore del sito: tabella delle mosse, dati arrotondati come nel sito pubblicato, solo Gen 9
  plugins: [learnsetTable(), roundDataNumbers(), dexGen9Only(), cloudflare()],
  // La versione del calcolo, dagli stessi file del sito (cartella principale del repository)
  define: { __CALC_VERSION__: JSON.stringify(calcVersion('..')) },
  build: {
    minify: true
  }
})
