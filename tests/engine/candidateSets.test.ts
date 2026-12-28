import { describe, expect, it } from 'vitest';
import { rankCandidates, type RankingParams } from '../../src/engine/candidateRanking';
import { addTuned, mostPromising, setJobs } from '../../src/engine/candidateSets';
import type { EngineData } from '../../src/engine/data';
import { EMPTY_FILTERS } from '../../src/engine/filters';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { weatherMoves } from '../../src/engine/coherence';
import { emptySet, type PresetsData, type TeamSet } from '../../src/engine/sets';
import { computeGains, primeGains, type GainJob, type TeamGain } from '../../src/engine/teamGain';
import { fixtureData } from '../fixtures/data';

const team = (...names: string[]): TeamSet[] => names.map(name => ({ ...emptySet(name) }));
const params = (members: TeamSet[], extra: Partial<RankingParams> = {}): RankingParams => ({
  team: members, replaceIndex: null, format: DEFAULT_FORMAT, scope: 'add', applied: EMPTY_FILTERS, filtering: false, lang: 'it', ...extra,
});
/** Per ogni candidato della lista due set pronti in più, uguali al suo tranne lo strumento, e uno che si contraddice. */
function withPresets(p: RankingParams): EngineData {
  const presets: PresetsData = {};
  for (const { set } of rankCandidates(p, fixtureData).items) {
    if (set.species !== set.species.split('-Mega')[0] || /ite( [XY])?$/.test(set.item)) continue;
    presets[set.species] = [
      { name: 'Avanzi', format: 'gen9nationaldex', set: { ...set, item: 'Leftovers' } },
      { name: 'Bacca', format: 'gen9nationaldex', set: { ...set, item: 'Sitrus Berry' } },
      { name: 'Contraddetto', format: 'gen9nationaldex', set: { ...set, item: 'Choice Band', moves: ['Protect'] } },
    ];
  }
  return { ...fixtureData, presets };
}
const listed = (p: RankingParams, data: EngineData) => rankCandidates(p, data).items.map(item => ({ set: item.set, replaceIndex: item.replaces ?? p.replaceIndex }));

describe('il set migliore dei candidati', () => {
  it('chiede i voti degli altri set coerenti; già votati, non li chiede più', () => {
    const p = params(team('Great Tusk', 'Kingambit'));
    const data = withPresets(p);
    const groups = setJobs(listed(p, data), p, data);
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.flat().some(job => job.set.item === 'Choice Band')).toBe(false);
    primeGains([[groups[0][0].key, null]]);
    expect(setJobs(listed(p, data), p, data)).toHaveLength(groups.length - 1);
  });

  it('un set che vale di più prende il posto di quello di riferimento e la lista si riordina', () => {
    const p = params(team('Great Tusk', 'Kingambit'));
    const data = withPresets(p);
    const before = rankCandidates(p, data);
    const last = before.items[before.items.length - 1];
    const [group] = setJobs(listed(p, data).filter(x => x.set.species === last.set.species), p, data);
    const [vote] = computeGains([group[0]], data, 'it', undefined) as TeamGain[];
    primeGains([[group[0].key, { ...vote, overall: 100 }]]);
    const after = rankCandidates(p, data).items;
    expect(after).toHaveLength(before.items.length);
    expect(after[0]).toMatchObject({ species: last.species, set: group[0].set });
    expect(after[0].chosenSet).toBeTruthy();
    // Un voto più basso non cambia niente
    primeGains([[group[0].key, { ...vote, overall: 0 }]]);
    expect(rankCandidates(p, data)).toEqual(before);
  });

  it('un set ritoccato vale come gli altri', () => {
    const p = params(team('Great Tusk', 'Kingambit'));
    const [first] = rankCandidates(p, fixtureData).items;
    const job = addTuned({ set: { ...first.set, item: 'Leftovers' }, replaceIndex: null }, p, fixtureData);
    primeGains([[job.key, { ...first.teamGain!, overall: 100 }]]);
    expect(rankCandidates(p, fixtureData).items[0]).toMatchObject({ species: first.species, tuned: true, set: { item: 'Leftovers' } });
  });

  it('si votano solo i due più promettenti', () => {
    const group = ['a', 'b', 'c'].map(key => ({ key }) as GainJob);
    expect(mostPromising(group, [1, 3, 2]).map(job => job.key)).toEqual(['b', 'c']);
  });

  it('Rain Dance e Sunny Day insieme sono due meteo', () => {
    expect(weatherMoves({ ...emptySet('Tornadus'), moves: ['Rain Dance', 'Sunny Day', 'Tailwind'] })).toBe(2);
    expect(weatherMoves({ ...emptySet('Tornadus'), moves: ['Rain Dance', 'Tailwind'] })).toBe(1);
  });
});
