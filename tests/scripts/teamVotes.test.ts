import { describe, expect, it } from 'vitest';
import { roundData } from '../../scripts/enginePlugins';
import { readSource } from '../../src/data/load';

const vote = { overall: 80, grade: 'A', areas: { strength: 1, defense: 2, speed: 3, meta: 4 }, teamType: 'balance', styles: [] };
const file = (value: unknown) => () => Promise.resolve(value);
const source = (votes?: unknown) => readSource({
  '/data/x/teams.json': file([{ name: 'a', author: '', team: [{ species: 'Kingambit' }] }, { name: 'b', author: '', team: [{ species: 'Toxapex' }] }]),
  ...(votes === undefined ? {} : { '/data/x/teamVotes.json': file(votes) }),
}, 'x');

describe('voti pronti dei team da torneo', () => {
  it('ognuno va al suo team', async () => {
    expect((await source([vote, null])).tournamentTeams!.map(t => t.vote)).toEqual([vote, null]);
  });
  it.each([['manca', undefined], ['di un altro giro', [vote]], ['rotto', { a: 1 }]])('file che %s: team senza voto, nessun errore', async (_n, votes) => {
    expect((await source(votes)).tournamentTeams!.map(t => t.vote)).toEqual([undefined, undefined]);
  });
  it('roundData: 6 cifre come nella versione pubblicata', () => {
    expect(roundData({ a: [0.123456789, 3, 'x'], b: null })).toEqual({ a: [0.123457, 3, 'x'], b: null });
  });
});
