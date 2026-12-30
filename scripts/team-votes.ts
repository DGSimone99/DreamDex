/**
 * I voti dei team da torneo (scheda Community), calcolati una volta per tutte: `data/<fonte>/teamVotes.json`, un voto per
 * team nell'ordine di teams.json. `npm run team-votes -- gen9ou`: solo quella fonte. Va rifatto quando cambiano le regole del voto o i dati (lo fa ogni pubblicazione).
 */
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { COMMUNITY_FORMATS } from '../shared/community';
import { roundData } from './enginePlugins';

type Module<T> = Promise<T>;
const server = await createServer({ server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const only = process.argv.slice(2);
try {
  // Il motore passa da Vite: legge i dati e le mosse imparabili coi suoi import (import.meta.glob, virtual:learnsets)
  const load = await (server.ssrLoadModule('/src/data/load.ts') as Module<typeof import('../src/data/load')>);
  const { initTiers } = await (server.ssrLoadModule('/src/engine/dex.ts') as Module<typeof import('../src/engine/dex')>);
  const { initBans, dataSource } = await (server.ssrLoadModule('/src/engine/formats.ts') as Module<typeof import('../src/engine/formats')>);
  const { initGames } = await (server.ssrLoadModule('/src/engine/games.ts') as Module<typeof import('../src/engine/games')>);
  const { initLearnsets } = await (server.ssrLoadModule('/src/engine/learnsets.ts') as Module<typeof import('../src/engine/learnsets')>);
  const { DEFAULT_FORMAT } = await (server.ssrLoadModule('/src/engine/format.ts') as Module<typeof import('../src/engine/format')>);
  const { tournamentVotes } = await (server.ssrLoadModule('/src/engine/teamVote.ts') as Module<typeof import('../src/engine/teamVote')>);
  initTiers(await load.loadTiers());
  initBans(await load.loadBans());
  initGames(await load.loadGameDex());
  await initLearnsets();
  for (const formatId of COMMUNITY_FORMATS) {
    const source = dataSource({ ...DEFAULT_FORMAT, formatId });
    if (only.length && !only.includes(source)) continue;
    if (!existsSync(`data/${source}/teams.json`)) { console.log(`[${source}] Nessun team da torneo.`); continue; }
    // I numeri arrotondati della versione pubblicata: il voto pronto è lo stesso che si vede aprendo il team
    const votes = tournamentVotes(roundData(await load.loadSource(source)) as Awaited<ReturnType<typeof load.loadSource>>, formatId);
    await writeFile(`data/${source}/teamVotes.json`, JSON.stringify(votes));
    console.log(`[${source}] ${votes.filter(Boolean).length} voti su ${votes.length} team.`);
  }
} finally {
  await server.close();
}
