import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { fixtureData, fixtureStats } from '../fixtures/data';
import { mostCommonSet } from '../../src/engine/sets';

const team = ['Great Tusk', 'Gholdengo', 'Kingambit'].map(name => mostCommonSet(fixtureStats, name)).filter(set => !!set);

/** Un motore nuovo con le memorie vuote, come quello della pagina e quello di ogni calcolo in sottofondo. */
async function engine() {
  vi.resetModules();
  const [ready, rating, analysis, damage, single] = await Promise.all([
    import('../../src/engine/readyTeam'), import('../../src/engine/rating'), import('../../src/engine/analysis'), import('../../src/engine/damage'), import('../../src/engine/singleBreak')]);
  return { ...ready, ...rating, ...analysis, ...damage, ...single };
}

describe('il primo voto preparato in sottofondo', () => {
  beforeEach(() => { vi.resetModules(); });

  it('un colpo preparato altrove si usa senza rifarlo', async () => {
    const worker = await engine();
    const { hits } = worker.recordHits(() => worker.bestHit(team[0], team[1]));
    expect(hits).toHaveLength(1);
    const page = await engine();
    page.primeHits(hits.map(([key, hit]) => [key, { ...hit!, expected: 0.123 }]));
    expect(page.bestHit(team[0], team[1])?.expected).toBe(0.123);
  });

  it.each(['ou', 'natdexdoubles'] as const)('la pagina arriva allo stesso voto e alla stessa analisi (%s)', async formatId => {
    const data: EngineData = { ...fixtureData, formatId };
    const alone = await engine();
    const rating = alone.rateTeam(team, data, 'it'), analysis = alone.analyzeTeam(team, data);
    const worker = await engine();
    // Come all'apertura vera: il calcolo in sottofondo ha già votato il team ("warm") e ha le sue memorie piene
    worker.rateTeam(structuredClone(team), data, 'it');
    const ready = structuredClone(worker.readyTeam(structuredClone(team), data, 'it'));
    expect(ready.hits.length).toBeGreaterThan(0);
    const page = await engine();
    page.primeTeam(team, data, ready);
    // Solo colpi già pronti: rifacendo l'analisi la pagina non ne calcola di nuovi
    const known = new Set(ready.hits.map(([key]) => key));
    const used = page.recordHits(() => page.analyzeTeam(team, data));
    expect(used.hits.filter(([key]) => !known.has(key))).toEqual([]);
    expect(used.value).toEqual(analysis);
    const vote = page.recordHits(() => page.rateTeam(team, data, 'it')!);
    expect(vote.hits.filter(([key]) => !known.has(key))).toEqual([]);
    const again = vote.value;
    // Senza le parti nascoste dei passi (contengono funzioni, diverse in ogni motore): i turni si confrontano sotto
    expect(JSON.parse(JSON.stringify(again))).toEqual(JSON.parse(JSON.stringify(rating)));
    // Anche i turni della scheda Meta si rigiocano uguali (nel singolo stanno fuori dai passi)
    const steps = (r: typeof again) => r.breakthrough!.rows.flatMap(row => row.routes.flatMap(x => [x.steps, ...x.options.map(o => o.steps)].flat()));
    const logs = steps(rating!).map(step => alone.singleDuelLog(step));
    expect(steps(again).map(step => page.singleDuelLog(step))).toEqual(logs);
    if (formatId === 'ou') expect(logs.some(log => !!log)).toBe(true);
  });
});
