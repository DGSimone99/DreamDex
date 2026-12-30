import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'
import { calcVersion, dexGen9Only, learnsetTable } from '../scripts/enginePlugins'

export default defineConfig({
  // Il motore del voto è quello del sito: stessa tabella delle mosse, solo la Gen 9 della libreria
  plugins: [learnsetTable(), dexGen9Only(), cloudflare()],
  define: { __CALC_VERSION__: JSON.stringify(calcVersion('..')) },
  build: {
    minify: true
  }
})
