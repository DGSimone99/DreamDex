import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalcRequest } from '../../shared/calc';
import type { WorkerData } from '../../src/engine/rankingProtocol';
import { ServerCalc } from '../../src/engine/serverCalc';
import type { GainJob } from '../../src/engine/teamGain';
import { RankingClient } from '../../src/ui/useRanking';

const data: WorkerData = { stats: 0, sets: 0, fallback: 0, presets: 0, fallbackPresets: 0, fallbackStats: 0, userLists: 0, tournamentTeams: 0, formatId: 'ou' };
const jobs = (n: number): GainJob[] => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, team: [], replaceIndex: null, set: { species: `S${i}` } as never }));
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => localStorage.setItem('dreamdex.serverCalc', 'on'));
afterEach(() => localStorage.clear());

describe('ServerCalc', () => {
  it('spento senza interruttore', () => {
    localStorage.clear();
    expect(new ServerCalc(vi.fn()).available()).toBe(false);
  });

  it('manda versione, contesto e voti; restituisce i valori', async () => {
    const fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init!.body)) as CalcRequest;
      expect(body).toMatchObject({ version: __CALC_VERSION__, formatId: 'ou', lang: 'it' });
      return reply(200, { values: body.jobs.map(job => ({ from: job.key })), cached: 0 });
    });
    const values = await new ServerCalc(fetch as never).gains({ data, lists: null, lang: 'it' }, jobs(2));
    expect(values).toEqual([{ from: 'k0' }, { from: 'k1' }]);
  });

  it('409 (versione diversa): basta server', async () => {
    const calc = new ServerCalc(vi.fn(() => reply(409, { version: 'x' })) as never);
    await expect(calc.gains({ data, lists: null, lang: 'it' }, jobs(1))).rejects.toThrow();
    expect(calc.available()).toBe(false);
  });

  it('401 (senza accesso): basta server, anche dopo la pausa', async () => {
    let now = 0;
    const calc = new ServerCalc(vi.fn(() => reply(401, { error: 'unauthorized' })) as never, () => now);
    await expect(calc.gains({ data, lists: null, lang: 'it' }, jobs(1))).rejects.toThrow();
    now = 10 * 60_000;
    expect(calc.available()).toBe(false);
  });

  it('429 o server giù: pausa, poi di nuovo disponibile', async () => {
    let now = 0;
    const calc = new ServerCalc(vi.fn(() => reply(429, {})) as never, () => now);
    await expect(calc.gains({ data, lists: null, lang: 'it' }, jobs(1))).rejects.toThrow();
    expect(calc.available()).toBe(false);
    now = 61_000;
    expect(calc.available()).toBe(true);
    const down = new ServerCalc(vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))) as never, () => now);
    await expect(down.gains({ data, lists: null, lang: 'it' }, jobs(1))).rejects.toThrow();
    expect(down.available()).toBe(false);
  });
});

/** Un calcolo del browser finto: risponde ai voti con { from: 'local' }. */
function fakeWorker(): Worker {
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null,
    postMessage(message: { kind: string; id: number; jobs?: GainJob[] }) {
      if (message.kind !== 'gains') return;
      setTimeout(() => worker.onmessage?.({ data: { id: message.id, ok: true, kind: 'gains', values: message.jobs!.map(() => ({ from: 'local' })) } } as MessageEvent), 5);
    },
  };
  return worker as unknown as Worker;
}

describe('lista con il server come calcolo in più', () => {
  const run = (server: ServerCalc) => {
    const client = new RankingClient(fakeWorker, 2, 1, server);
    return (client as unknown as { gains: (...a: unknown[]) => Promise<[string, { from: string }][]> }).gains(jobs(40), 'it', undefined, data, () => true);
  };

  it('server acceso: una parte dei voti la fa il server, tutti arrivano', async () => {
    const fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) =>
      reply(200, { values: (JSON.parse(String(init!.body)) as CalcRequest).jobs.map(() => ({ from: 'server' })), cached: 0 }));
    const result = await run(new ServerCalc(fetch as never));
    expect(result.map(([key]) => key)).toEqual(jobs(40).map(job => job.key));
    expect(result.some(([, value]) => value.from === 'server')).toBe(true);
    expect(result.some(([, value]) => value.from === 'local')).toBe(true);
  });

  it('server giù: tutti i voti li fa il browser, nessuno perso', async () => {
    const result = await run(new ServerCalc(vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))) as never));
    expect(result).toHaveLength(40);
    expect(result.every(([, value]) => value.from === 'local')).toBe(true);
  });
});
