import { describe, expect, it } from 'vitest';
import { rankCandidates } from '../../src/engine/candidateRanking';
import { EMPTY_FILTERS } from '../../src/engine/filters';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { moveFixes } from '../../src/engine/moveFixes';
import { problemIds } from '../../src/engine/problems';
import { rankedAdditions, rankedReplacements, rankingMisses } from '../../src/engine/rankings';
import { rateTeam } from '../../src/engine/rating';
import { improveReplacements } from '../../src/engine/replace';
import { emptySet, mostCommonSet, type TeamSet } from '../../src/engine/sets';
import { rankByTeamGain, withCandidate } from '../../src/engine/teamGain';
import { teamTips } from '../../src/engine/teamTips';
import { fixtureData, fixtureStats } from '../fixtures/data';
import { solversIn } from '../helpers/tips';

const format = DEFAULT_FORMAT;
const data = { ...fixtureData, formatId: format.formatId, format };
// Due membri deboli lasciano spazio ai sostituti delle statistiche di prova
const junk = (species: string): TeamSet => ({ ...emptySet(species), moves: ['Splash'] });
const six = [...['Great Tusk', 'Gholdengo', 'Toxapex', 'Corviknight'].map(n => mostCommonSet(fixtureStats, n)!), junk('Magikarp'), junk('Sunkern')];
const three = six.slice(0, 3);
const idsOf = (team: TeamSet[]) => problemIds(team, data, rateTeam(team, data, 'it')!, 'it');

describe('i Consigli: chi risolve ogni problema', () => {
  const tips = [six, three].map(team => ({ team, tips: teamTips(team, format, data, 'it'), before: idsOf(team) }));

  it('risolve = il problema sparisce davvero nel team col cambio, e +N è il voto vero', () => {
    for (const { team, tips: { solvers }, before } of tips) {
      expect(Object.keys(solvers).length).toBeGreaterThan(0);
      const now = rateTeam(team, data, 'it')!.overall;
      for (const [id, items] of Object.entries(solvers)) {
        expect(before).toContain(id);
        for (const item of items) {
          const after = withCandidate(team, item.set, item.replaces ?? null);
          expect(idsOf(after)).not.toContain(id);
          expect(rateTeam(after, data, 'it')!.overall - now).toBe(item.teamGain!.gain);
        }
      }
    }
  });

  it('dal voto più alto, ogni specie una volta sola', () => {
    for (const { tips: { solvers } } of tips) for (const items of Object.values(solvers)) {
      const nets = items.map(x => x.teamGain!.gain - (x.teamGain!.penalty ?? 0));
      expect(nets).toEqual([...nets].sort((a, b) => b - a));
      expect(new Set(items.map(x => x.species)).size).toBe(items.length);
    }
  });

  it('gli stessi Pokémon della lista senza filtri: i numeri tornano', () => {
    const list = rankCandidates({ team: six, replaceIndex: null, format, scope: 'all', applied: EMPTY_FILTERS, filtering: false, lang: 'it' }, data);
    const names = (s: typeof list.solvers) => Object.fromEntries(Object.entries(s).map(([id, items]) => [id, items.map(x => x.species)]));
    expect(names(tips[0].tips.solvers)).toEqual(names(list.solvers));
  });

  it('coi posti liberi anche le aggiunte; a team pieno solo cambi', () => {
    const adds = (i: number) => Object.values(tips[i].tips.solvers).flat().filter(x => x.replaces === undefined);
    expect(adds(1).length).toBeGreaterThan(0);
    expect(adds(0)).toEqual([]);
  });

  it('i cambi di mossa sono quelli di moveFixes; il primo giro non li ha ancora', () => {
    expect(tips[0].tips.moves).toEqual(moveFixes(six, format, data, 'it'));
    expect(tips[0].tips.partial).toBeUndefined();
    const first = teamTips(six, format, data, 'it', true);
    expect(first).toMatchObject({ partial: true, moves: [] });
    expect(first.few).toBeUndefined();
    expect(first.solvers).toEqual(tips[0].tips.solvers);
  });

  it('nel doppio il primo giro prova solo pochi Pokémon e lo dice', () => {
    const doubles = { ...format, formatId: 'natdexdoubles' as const };
    const first = teamTips(three, doubles, { ...fixtureData, formatId: 'natdexdoubles', format: doubles }, 'it', true);
    expect(first).toMatchObject({ partial: true, few: true });
  });

  it('i preferiti non escono', () => {
    expect(solversIn(six, format, data).some(f => f.index === 4)).toBe(true);
    const team = six.map((m, i) => (i === 4 ? { ...m, favorite: true } : m));
    expect(solversIn(team, format, data).some(f => f.index === 4)).toBe(false);
  });

  it('senza statistiche o con un Pokémon solo, niente', () => {
    expect(teamTips(six, format, { ...data, stats: null }, 'it')).toEqual({ solvers: {}, moves: [] });
    expect(teamTips(six.slice(0, 1), format, data, 'it')).toEqual({ solvers: {}, moves: [] });
  });

  it('meta spento con le statistiche: chi risolve sì, minacce del meta no', () => {
    const off = { ...format, meta: false };
    const { solvers } = teamTips(six, off, { ...data, format: off, ignoreMeta: true }, 'it');
    expect(Object.keys(solvers).length).toBeGreaterThan(0);
    expect(Object.keys(solvers).some(id => /^(meta|threat):/.test(id))).toBe(false);
  });
});

describe('classifiche condivise con la scheda Pokémon', () => {
  it('lo stesso team si classifica una volta sola, un team nuovo si calcola', () => {
    const team = [...three];
    const first = rankedAdditions(team, format, data, 100, 'it');
    const after = rankingMisses();
    expect(rankedAdditions(team, format, data, 100, 'it')).toBe(first);
    expect(rankingMisses()).toBe(after);
    rankedAdditions([...three], format, data, 100, 'it');
    expect(rankingMisses()).toBeGreaterThan(after);
  });

  it('stesso risultato con e senza memoria, e il conteggio degli esclusi si ripete', () => {
    const archetype = 'stall' as const;
    const direct = { excluded: 0 };
    const expected = rankByTeamGain(improveReplacements(six, 4, format, data, 100, undefined, 'it', archetype), six, 4, data, 'it', true, archetype, direct);
    const reports = [{ excluded: 0 }, { excluded: 0 }];
    for (const report of reports) {
      expect(rankedReplacements(six, 4, format, data, 100, 'it', archetype, report).map(c => [c.species, c.teamGain?.gain])).toEqual(expected.map(c => [c.species, c.teamGain?.gain]));
      expect(report.excluded).toBe(direct.excluded);
    }
  });
});
