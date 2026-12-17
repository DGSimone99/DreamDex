import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { rankCandidates } from '../../src/engine/candidateRanking';
import { loadBans, loadGameDex, loadSource, loadTiers } from '../../src/data/load';
import { initTiers } from '../../src/engine/dex';
import { EMPTY_FILTERS } from '../../src/engine/filters';
import { DEFAULT_FORMAT, type Format } from '../../src/engine/format';
import { dataSource, initBans } from '../../src/engine/formats';
import { initGames } from '../../src/engine/games';
import { emptySet } from '../../src/engine/sets';
import { collectGainJobs, computeGains } from '../../src/engine/teamGain';

/**
 * I voti di riferimento per i test del server (backend/test/fixtures/gains.json): calcolati qui col motore del sito, il
 * server deve dare gli stessi. Solo con `npm run fixture:gains` (dopo un cambio di motore o di dati).
 */
it.runIf(process.env.npm_lifecycle_event === 'fixture:gains')('voti di riferimento per il server', async () => {
  initTiers(await loadTiers()); initBans(await loadBans()); initGames(await loadGameDex());
  const cases: [Format, string[]][] = [
    [DEFAULT_FORMAT, ['Great Tusk', 'Kingambit', 'Toxapex']],
    [{ ...DEFAULT_FORMAT, formatId: 'gen9doublesou' }, ['Incineroar', 'Rillaboom', 'Flutter Mane']],
  ];
  const out = [];
  for (const [format, names] of cases) {
    const data = { ...(await loadSource(dataSource(format))), formatId: format.formatId };
    const team = names.map(name => ({ ...emptySet(name) }));
    const params = { team, replaceIndex: null, format, scope: 'add' as const, applied: EMPTY_FILTERS, filtering: false, lang: 'it' as const };
    const jobs = collectGainJobs(() => rankCandidates(params, data)).slice(0, 4);
    out.push({ formatId: format.formatId, jobs, values: computeGains(JSON.parse(JSON.stringify(jobs)), data, 'it', undefined) });
  }
  writeFileSync('backend/test/fixtures/gains.json', JSON.stringify({ version: __CALC_VERSION__, cases: out }));
}, 600_000);
