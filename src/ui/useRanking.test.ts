import { describe, expect, it } from 'vitest';
import type { RankingParams } from '../engine/candidateRanking';
import type { EngineData } from '../engine/data';
import { DEFAULT_FORMAT } from '../engine/format';
import type { AdviceParams, WorkerRequest } from '../engine/rankingProtocol';
import type { TeamSet } from '../engine/sets';
import { RankingClient, workerCount } from './useRanking';

const member = (species: string): TeamSet => ({ species, item: '', ability: '', moves: [], nature: 'Serious', evs: {} });
const team = ['Garchomp', 'Gholdengo'].map(member);
const data = { stats: null, sets: null, fallback: null, presets: null, formatId: 'ou' } as unknown as EngineData;
const input = {
  source: { team, replaceIndex: 0, format: DEFAULT_FORMAT, scope: 'add', data } as Omit<RankingParams, 'applied' | 'filtering' | 'lang'> & { data: EngineData },
  query: { applied: {}, filtering: false, lang: 'it' } as Pick<RankingParams, 'applied' | 'filtering' | 'lang'>,
};
const makeJobs = (length: number) => Array.from({ length }, (_, i) => ({ key: `voto ${i}`, team, replaceIndex: 0, set: member(`Candidato ${i}`) }));

type Asked = Extract<WorkerRequest, { id: number }>;
/** I team da votare che Migliora i set chiede al primo giro; al secondo, coi voti, ha finito. */
const asks = Array.from({ length: 12 }, (_, i) => [member(`Variante ${i}`)]);
/** Calcoli finti: rispondono subito, una richiesta alla volta; `held` (un tipo di richiesta) risponde solo quando lo dice il test. */
function setup(count = 3, held?: Asked['kind'], candidates = 12) {
  const jobs = makeJobs(candidates);
  const asked: string[] = [];
  const voters = new Set<number>();
  const metaBy = new Set<number>();
  const voted: string[] = [];
  let finish = () => {};
  const gate = new Promise<void>(resolve => { finish = resolve; });
  let made = 0;
  const make = () => {
    const index = made++;
    let queue = Promise.resolve();
    const worker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage(message: Asked) {
        if (!('id' in message)) return;
        asked.push(message.kind);
        if (message.kind === 'pairMeta') metaBy.add(index);
        if (message.kind === 'votes') { voters.add(index); voted.push(...message.teams.map(t => t[0].species)); }
        queue = queue.then(async () => {
          if (message.kind === held) await gate;
          const answer = message.kind === 'plan' ? { jobs } : message.kind === 'gains' ? { values: message.jobs.map(() => null) }
            : message.kind === 'rank' ? { result: { items: [], excluded: 0 } }
            : message.kind === 'votes' ? { votes: message.teams.map(() => 70) }
            : message.kind === 'improve' ? (message.votes.length ? { answer: { changes: [] } } : { answer: { ask: asks } })
            : message.kind === 'advicePlan' ? { jobs } : message.kind === 'advice' ? { advice: { members: [] } }
            : message.kind === 'pairMeta' ? { rows: message.only.map(() => ({ score: 50 })) }
            : { result: { tips: [] } };
          worker.onmessage?.({ data: { id: message.id, ok: true, kind: message.kind, ...answer } });
        });
      },
    };
    return worker as unknown as Worker;
  };
  return { client: new RankingClient(make, count), asked, voters, voted, metaBy, finish: () => finish() };
}
const advice = { team, format: DEFAULT_FORMAT, problems: [], lang: 'it' } as unknown as AdviceParams;
const settled = () => new Promise<void>(resolve => setTimeout(resolve, 20));

const used = (usage: number) => ({ usage, count: 100, abilities: { 'Rough Skin': 1 }, items: { 'Life Orb': 1 }, teraTypes: {}, moves: { Earthquake: 1 }, spreads: { 'Jolly:0/252/0/0/4/252': 1 }, teammates: {}, checks: {} });
const doubles = { ...data, sets: {}, presets: {}, formatId: 'gen9doublesou',
  stats: { meta: { month: '2026-10', cutoff: 1500, battles: 1000 }, pokemon: { Garchomp: used(0.4), Incineroar: used(0.3), Gholdengo: used(0.2) } } } as unknown as EngineData;

describe('quanti calcoli in sottofondo', () => {
  it('quattro sui PC potenti, tre da quattro core in su, due sotto', () => {
    expect([1, 2, 4, 8, 12, 16].map(workerCount)).toEqual([2, 2, 3, 3, 4, 4]);
  });
});

describe('RankingClient e i lavori lunghi', () => {
  it('il Meta del doppio non aspetta il calcolo fermo sui consigli del Coaching', async () => {
    const { client, asked, metaBy, finish } = setup(3, 'advice');
    const advised = client.advise(advice, data);
    await settled();
    expect(asked).toContain('advice');
    expect(await Promise.race([client.pairMeta(team, doubles).then(() => 'pronto'), settled().then(() => 'fermo')])).toBe('pronto');
    expect(metaBy).toEqual(new Set([1, 2]));
    finish();
    await advised;
  });

  it.each([2, 3])('la lista arriva anche mentre i consigli della Sfida occupano un calcolo (%i calcoli)', async count => {
    const { client, finish } = setup(count, 'duelTips');
    const tips = client.duelTips(team, 0, team[1], [], data);
    await settled();
    const list = await Promise.race([client.request(input), settled().then(() => 'ferma')]);
    expect(list).toEqual({ items: [], excluded: 0 });
    finish();
    await tips;
  });
});

describe('RankingClient e Migliora i set', () => {
  it('i voti si dividono fra tutti i calcoli, ognuno una volta sola', async () => {
    const { client, voters, voted } = setup(3);
    expect(await client.improve(team, 9, data)).toEqual([]);
    expect(voters).toEqual(new Set([0, 1, 2]));
    expect([...voted].sort()).toEqual(asks.map(t => t[0].species).sort());
  });

  it('con un calcolo occupato i voti li fanno gli altri', async () => {
    const { client, voters, finish } = setup(3, 'duelTips');
    const tips = client.duelTips(team, 0, team[1], [], data);
    expect(await client.improve(team, 9, data)).toEqual([]);
    expect(voters).toEqual(new Set([0, 1]));
    finish();
    await tips;
  });

  it('preparato in anticipo aspetta che la lista sia finita', async () => {
    const { client, asked } = setup();
    const list = client.request(input);
    const improved = client.improve(team, 9, data, { background: () => true });
    await list;
    expect(await improved).toEqual([]);
    expect(asked.indexOf('improve')).toBeGreaterThan(asked.lastIndexOf('rank'));
  });

  it('se si apre la finestra parte subito, senza aspettare la lista', async () => {
    const { client, asked } = setup();
    let background = true;
    const list = client.request(input);
    const improved = client.improve(team, 9, data, { background: () => background });
    background = false;
    client.wakeWaiting();
    await list;
    expect(asked.indexOf('improve')).toBeLessThan(asked.lastIndexOf('rank'));
    expect(await improved).toEqual([]);
  });

  it('se intanto il team è cambiato non parte, e i calcoli restano buoni', async () => {
    const { client, asked } = setup();
    const list = client.request(input);
    const improved = client.improve(team, 9, data, { background: () => true, dropped: () => true });
    await expect(improved).rejects.toThrow();
    await list;
    expect(asked).not.toContain('improve');
    expect(client.isBroken).toBe(false);
  });

  it('se il team cambia mentre si prepara si ferma a metà, e i calcoli restano buoni', async () => {
    const { client, asked, finish } = setup(3, 'votes');
    let dropped = false;
    const improved = client.improve(team, 9, data, { background: () => true, dropped: () => dropped });
    await settled();
    dropped = true;
    finish();
    await expect(improved).rejects.toThrow();
    expect(asked.filter(kind => kind === 'improve')).toHaveLength(1);
    expect(asked.filter(kind => kind === 'votes')).toHaveLength(3);
    expect(client.isBroken).toBe(false);
  });

  it('il primo calcolo fermo sui consigli del Coaching non fa aspettare i set', async () => {
    const { client, asked, voters, finish } = setup(3, 'advice');
    const advised = client.advise(advice, data);
    await settled();
    expect(asked).toContain('advice');
    expect(await Promise.race([client.improve(team, 9, data), settled().then(() => 'fermo')])).toEqual([]);
    expect(voters).toEqual(new Set([1, 2]));
    finish();
    await advised;
  });

  it('con due soli calcoli, tutti e due occupati, i set arrivano lo stesso', async () => {
    const { client, finish } = setup(2, 'duelTips');
    const tips = client.duelTips(team, 0, team[1], [], data);
    const advised = client.advise(advice, data);
    const improved = client.improve(team, 9, data);
    await settled();
    finish();
    expect(await improved).toEqual([]);
    await Promise.all([tips, advised]);
  });

  it('con la finestra aperta il Coaching preparato in anticipo aspetta i set', async () => {
    const { client, asked, finish } = setup(3, 'votes');
    const improved = client.improve(team, 9, data);
    const advised = client.advise(advice, data, () => true);
    await settled();
    expect(asked).not.toContain('gains');
    finish();
    expect(await improved).toEqual([]);
    expect(await advised).toEqual({ members: [] });
    expect(asked.indexOf('gains')).toBeGreaterThan(asked.lastIndexOf('votes'));
  });

  it('con la finestra aperta la correzione della lista del doppio aspetta i set', async () => {
    const { client, asked } = setup(3, undefined, 50);
    const lists: unknown[] = [];
    await client.request({ ...input, source: { ...input.source, data: doubles } }, list => lists.push(list));
    expect(await client.improve(team, 9, doubles)).toEqual([]);
    // Mentre i set si calcolano passa al massimo il giro già partito (un voto per calcolo)
    const during = asked.slice(asked.indexOf('improve'), asked.lastIndexOf('improve'));
    expect(during.filter(kind => kind === 'gains').length).toBeLessThanOrEqual(3);
    // Poi la correzione riprende e arriva in fondo: 30 candidati stimati, tre alla volta
    await settled();
    expect(lists).toHaveLength(10);
  });
});
