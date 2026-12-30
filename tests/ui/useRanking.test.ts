import { describe, expect, it } from 'vitest';
import type { RankingParams } from '../../src/engine/candidateRanking';
import type { EngineData } from '../../src/engine/data';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import type { TipsParams, WorkerRequest } from '../../src/engine/rankingProtocol';
import type { TeamSet } from '../../src/engine/sets';
import { RankingClient, workerCount } from '../../src/ui/useRanking';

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
function setup(count = 3, held?: Asked['kind'], candidates = 12, items: unknown[] = []) {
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
            : message.kind === 'rank' ? { result: { items, excluded: 0 } }
            : message.kind === 'setsPlan' ? { groups: message.items.map((_, i) => ['a', 'b', 'c'].map(k => ({ ...jobs[0], key: `set ${i}${k}` }))) }
            : message.kind === 'estimates' ? { values: message.jobs.map(job => (job.key.endsWith('a') ? 0 : 1)) }
            : message.kind === 'votes' ? { votes: message.teams.map(() => 70) }
            : message.kind === 'improve' ? (message.votes.length ? { answer: { changes: [] } } : { answer: { ask: asks } })
            : message.kind === 'tipsPlan' ? { jobs } : message.kind === 'tips' ? { tips: { solvers: {}, moves: [], ...(message.first && { partial: true }) } }
            : message.kind === 'meta' ? { pieces: message.teams.map(() => ({ only: message.only, bytes: new Uint8Array(1) })) }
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
const wanted = { team, format: DEFAULT_FORMAT, lang: 'it' } as TipsParams;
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
  it('il Meta del doppio non aspetta il calcolo fermo sui Consigli', async () => {
    const { client, asked, metaBy, finish } = setup(3, 'tips');
    const tipped = client.tips(wanted, data);
    await settled();
    expect(asked).toContain('tips');
    expect(await Promise.race([client.pairMeta(team, doubles).then(() => 'pronto'), settled().then(() => 'fermo')])).toBe('pronto');
    expect(metaBy).toEqual(new Set([1, 2]));
    finish();
    await tipped;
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

describe('RankingClient e i Consigli', () => {
  it('coi Consigli aperti la lista, che non si vede, lascia loro i calcoli; chiusi, riparte', async () => {
    const { client, asked, finish } = setup(3, 'tipsPlan');
    let closed = false;
    const list = client.request(input);
    const tipped = client.tips(wanted, data, () => closed);
    await settled();
    expect(asked).not.toContain('gains');
    closed = true;
    client.wakeWaiting();
    await settled();
    expect(asked).toContain('gains');
    finish();
    expect(await list).toEqual({ items: [], excluded: 0 });
    await tipped;
  });

  it('aperti: prima chi risolve i problemi, poi anche i cambi di mossa', async () => {
    const { client, asked } = setup(2);
    const early: unknown[] = [];
    const all = await client.tips(wanted, data, () => false, x => early.push(x));
    expect(asked.filter(kind => kind.startsWith('tips'))).toEqual(['tipsPlan', 'tips', 'tipsPlan', 'tips']);
    expect(early).toEqual([{ solvers: {}, moves: [], partial: true }]);
    expect(all).toEqual({ solvers: {}, moves: [] });
  });

  it('preparati in anticipo: il primo giro è pronto anche se si aprono a metà', async () => {
    const { client } = setup(2);
    const early: unknown[] = [];
    await client.tips(wanted, data, () => true, x => early.push(x));
    expect(early).toHaveLength(1);
  });

  it('se il team cambia si fermano, e i calcoli restano buoni', async () => {
    const { client, finish } = setup(3, 'tipsPlan');
    const tips = client.tips(wanted, data);
    await settled();
    client.cancelTips();
    finish();
    expect(await tips).toBeNull();
    expect(client.isBroken).toBe(false);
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

  it('il primo calcolo fermo sui Consigli non fa aspettare i set', async () => {
    const { client, asked, voters, finish } = setup(3, 'tips');
    const tipped = client.tips(wanted, data);
    await settled();
    expect(asked).toContain('tips');
    expect(await Promise.race([client.improve(team, 9, data), settled().then(() => 'fermo')])).toEqual([]);
    expect(voters).toEqual(new Set([1, 2]));
    finish();
    await tipped;
  });

  it('con due soli calcoli, tutti e due occupati, i set arrivano lo stesso', async () => {
    const { client, finish } = setup(2, 'duelTips');
    const tips = client.duelTips(team, 0, team[1], [], data);
    const tipped = client.tips(wanted, data);
    const improved = client.improve(team, 9, data);
    await settled();
    finish();
    expect(await improved).toEqual([]);
    await Promise.all([tips, tipped]);
  });

  it('con la finestra aperta i Consigli preparati in anticipo aspettano i set', async () => {
    const { client, asked, finish } = setup(3, 'votes');
    const improved = client.improve(team, 9, data);
    const tipped = client.tips(wanted, data, () => true);
    await settled();
    expect(asked).not.toContain('gains');
    finish();
    expect(await improved).toEqual([]);
    expect(await tipped).toEqual({ solvers: {}, moves: [] });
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

describe('RankingClient e il set migliore dei candidati', () => {
  const items = ['Heatran', 'Toxapex'].map(species => ({ species, set: member(species), teamGain: { overall: 70, gain: 1 } }));
  it('la lista arriva subito, poi torna una volta sola coi set provati', async () => {
    const { client, asked } = setup(3, undefined, 12, items);
    const lists: unknown[] = [];
    expect(await client.request(input, list => lists.push(list), true)).toEqual({ items, excluded: 0 });
    await settled();
    expect(lists).toHaveLength(1);
    expect(asked.filter(kind => kind === 'setsPlan')).toHaveLength(1);
    expect(asked).toContain('estimates');
  });
  it('se il team cambia non si continua; senza chiederlo (telefono) non parte', async () => {
    const { client, asked, finish } = setup(3, 'setsPlan', 12, items);
    const lists: unknown[] = [];
    await client.request(input, list => lists.push(list), true);
    client.cancelList();
    finish();
    await settled();
    expect(lists).toHaveLength(0);
    expect(asked).not.toContain('estimates');
    const phone = setup(3, undefined, 12, items);
    await phone.client.request(input, () => {});
    await settled();
    expect(phone.asked).not.toContain('setsPlan');
  });
  it('sul telefono solo il candidato aperto', async () => {
    const { client, asked } = setup(3, undefined, 12, items);
    const lists: unknown[] = [];
    await client.setOf(input, items[0] as never, list => lists.push(list));
    expect(lists).toHaveLength(1);
    expect(asked).not.toContain('plan');
  });
});

describe('RankingClient e il Meta diviso per minacce', () => {
  /** Tre minacce, tre calcoli: chi ha chiesto cosa. */
  const shared = async (count: number, held?: Asked['kind'], during?: (client: RankingClient) => void) => {
    const run = setup(count, held);
    const metas: { teams: number; only: number[] }[] = [], finished: { species: string[]; pieces: number[][][] }[] = [];
    for (const worker of (run.client as unknown as { workers: { worker: Worker }[] }).workers) {
      const post = worker.worker.postMessage.bind(worker.worker) as (m: unknown) => void;
      worker.worker.postMessage = ((message: WorkerRequest) => {
        if (message.kind === 'meta') metas.push({ teams: message.teams.length, only: message.only });
        if (message.kind === 'votes') finished.push({ species: message.teams.map(t => t[0].species), pieces: (message.meta ?? []).map(m => m.map(p => p.only)) });
        post(message);
      }) as Worker['postMessage'];
    }
    during?.(run.client);
    expect(await run.client.improve(team, 9, doubles)).toEqual([]);
    run.finish();
    return { ...run, metas, finished };
  };

  it('ogni voto riceve ogni minaccia una volta sola, e si finisce una volta sola', async () => {
    const { metas, finished } = await shared(3);
    expect(metas).toHaveLength(3 * asks.length);
    expect(finished.flatMap(f => f.species).sort()).toEqual(asks.map(t => t[0].species).sort());
    for (const { pieces } of finished) for (const piece of pieces) expect(piece.flat().sort()).toEqual([0, 1, 2]);
  });

  it('un calcolo fermo su altro non riceve pezzi: le sue minacce le fanno gli altri', async () => {
    const { finished, voters } = await shared(3, 'duelTips', client => { void client.duelTips(team, 0, team[1], [], doubles); });
    expect(voters).toEqual(new Set([0, 1]));
    for (const { pieces } of finished) for (const piece of pieces) expect(piece.flat().sort()).toEqual([0, 1, 2]);
  });

  it('il team cambiato a metà ferma i voti, e i calcoli restano buoni', async () => {
    const { client, asked, finish } = setup(3, 'meta');
    let dropped = false;
    const run = client.improve(team, 9, doubles, { background: () => true, dropped: () => dropped });
    await settled();
    dropped = true;
    finish();
    await expect(run).rejects.toBeDefined();
    expect(asked.filter(kind => kind === 'meta')).toHaveLength(3);
    expect(client.isBroken).toBe(false);
    expect(await client.improve(team, 9, doubles)).toEqual([]);
  });
});
