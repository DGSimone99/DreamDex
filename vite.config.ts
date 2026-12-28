import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { dexGen9Only, learnsetTable, roundDataNumbers } from './scripts/enginePlugins';

const VERSION = (JSON.parse(readFileSync('./package.json', 'utf8')) as { version: string }).version;

/** File di dati che l'avvio legge sempre (src/main.tsx e loadDataOrEmpty, formato iniziale National Dex OU). */
const BOOT_DATA = /[\/]data[\/](_tiers[\/]tiers|_rules[\/]bans|_games[\/]sv|_fallback[\/](stats|sets|presets)|gen9nationaldex[\/][^\/]+)\.json$|virtual:learnsets/;

/**
 * Avvio più rapido della versione pubblicata:
 * - il CSS non blocca più il disegno: la schermata di caricamento (stili già dentro index.html) appare subito;
 *   src/main.tsx aspetta il CSS prima di disegnare l'app;
 * - il codice e i dati dell'avvio si chiedono dopo il primo disegno, tutti insieme: i dati non aspettano più
 *   che il codice principale sia scaricato ed eseguito.
 */
function fastBoot(): Plugin {
  return {
    name: 'dreamdex-fast-boot',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const preload = Object.values(ctx.bundle ?? {})
          .filter(chunk => chunk.type === 'chunk' && !chunk.isEntry && chunk.facadeModuleId && BOOT_DATA.test(chunk.facadeModuleId))
          .map(chunk => '/' + chunk.fileName);
        let entry = '';
        html = html
          .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>\s*/, (_m, src: string) => ((entry = src), ''))
          .replace(/<link rel="stylesheet" crossorigin href="([^"]+)">/, (_m, href: string) =>
            `<link rel="stylesheet" href="${href}" media="print" onload="this.media='all'" data-app-css>`);
        if (!entry) throw new Error('fastBoot: script principale non trovato in index.html');
        const start = `<script>
      // Appena la schermata di caricamento è disegnata (o se la scheda è nascosta, o dopo 1,5 s): codice e dati dell'avvio, tutti insieme
      (function () {
        var started = false;
        function start() {
          if (started) return; started = true;
          ${JSON.stringify(preload)}.forEach(function (href) { var l = document.createElement('link'); l.rel = 'modulepreload'; l.href = href; document.head.appendChild(l); });
          var s = document.createElement('script'); s.type = 'module'; s.src = ${JSON.stringify(entry)}; document.body.appendChild(s);
        }
        if (document.hidden || typeof PerformanceObserver === 'undefined') return start();
        try {
          new PerformanceObserver(function (list) {
            if (list.getEntries().some(function (e) { return e.name === 'first-contentful-paint'; })) start();
          }).observe({ type: 'paint', buffered: true });
        } catch (e) { return start(); }
        setTimeout(start, 1500);
      })();
    </script>`;
        return html.replace('</body>', `  ${start}\n  </body>`);
      },
    },
  };
}

export default defineConfig({
  // La versione dell'app nel codice (Segnala la allega)
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  plugins: [react(), learnsetTable(), roundDataNumbers(), dexGen9Only(), fastBoot()],
  // Il calcolo in sottofondo (src/engine/ranking.worker.ts) come modulo: i dati dei formati restano file separati, caricati solo se servono
  worker: { format: 'es', plugins: () => [learnsetTable(), roundDataNumbers(), dexGen9Only()] },
  // Su Windows il watcher di sistema perdeva alcune modifiche: si controllano i file a intervalli
  // /api va al server locale (cartella backend/, npm run dev: porta 8788); se è spento il sito fa tutto da sé
  server: { watch: { usePolling: true, interval: 300 }, proxy: { '/api': 'http://localhost:8788' } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    // I test del server girano a parte (backend/, npm test lì dentro); il materiale locale ha copie vecchie del progetto
    exclude: [...configDefaults.exclude, 'backend/**', 'Materiale DreamDex/**'],
    // I test UI digitano lettera per lettera in jsdom: sotto carico parallelo superano i 5 s di default
    testTimeout: 15000,
    // Metà dei core: con un worker per core i test che montano l'App e calcolano i candidati si rubano la CPU e
    // scadono a caso (24 test in 12 file su 16 thread); a metà la suite intera passa in una volta, in un tempo simile
    maxWorkers: '50%',
  },
});
