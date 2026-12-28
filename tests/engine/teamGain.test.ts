import { describe, expect, it } from 'vitest';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { rateTeam } from '../../src/engine/rating';
import { suggest } from '../../src/engine/scoring';
import { emptySet } from '../../src/engine/sets';
import { MISSING_BELOW } from '../../src/engine/needs';
import { areaDrops, areaSnapshot, bestSwaps, collectGainJobs, DOUBLES_SWAPS_PER_MEMBER, exactFirst, extrasDelta, primeGains, rankByTeamGain, rolesDelta, SWAPS_PER_MEMBER, swapsPerMember, withCandidate, type GainJob, type TeamGain } from '../../src/engine/teamGain';
import { formatRules } from '../../src/engine/formatRules';
import { getSpecies } from '../../src/engine/dex';
import { improveReplacements } from '../../src/engine/replace';
import { fixtureData } from '../fixtures/data';

describe('voto del team col candidato', () => {
  const team = [{ ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Rapid Spin'] }];

  it('aggiunge in fondo o sostituisce il membro', () => {
    const set = emptySet('Gholdengo');
    expect(withCandidate(team, set, null).map(s => s.species)).toEqual(['Great Tusk', 'Gholdengo']);
    expect(withCandidate(team, set, 0).map(s => s.species)).toEqual(['Gholdengo']);
  });

  it('ordina per voto del team, con quanto sale rispetto a ora', () => {
    const items = suggest(team, DEFAULT_FORMAT, fixtureData, 20);
    const ranked = rankByTeamGain(items, team, null, fixtureData, 'it');
    const before = rateTeam(team, fixtureData)!.overall;
    expect(ranked.map(r => r.teamGain!.overall)).toEqual([...ranked.map(r => r.teamGain!.overall)].sort((a, b) => b - a));
    for (const r of ranked) {
      expect(r.teamGain!.overall).toBe(rateTeam([...team, r.set], fixtureData)!.overall);
      expect(r.teamGain!.gain).toBe(r.teamGain!.overall - before);
    }
  });

  it('primo Pokémon o unico membro sostituito: nessun voto, ordine invariato', () => {
    const items = suggest([], DEFAULT_FORMAT, fixtureData, 5);
    expect(rankByTeamGain(items, [], null, fixtureData, 'it')).toEqual(items);
    expect(rankByTeamGain(items, team, 0, fixtureData, 'it')).toEqual(items);
  });

  it('senza ordinare (Sostituto simile) mantiene l\'ordine ma porta il voto', () => {
    const items = suggest(team, DEFAULT_FORMAT, fixtureData, 20);
    const kept = rankByTeamGain(items, team, null, fixtureData, 'it', false);
    expect(kept.map(r => r.species)).toEqual(items.map(r => r.species));
    expect(kept.every(r => r.teamGain)).toBe(true);
  });
});

describe('raccomandazioni libere', () => {
  const team = ['Great Tusk', 'Gholdengo', 'Kingambit'].map(name => ({ ...emptySet(name), moves: [] as string[] }));
  const candidates = (index: number) => improveReplacements(team, index, DEFAULT_FORMAT, fixtureData, 15);

  it('ogni candidato una volta, col membro che conviene di più sostituire; gli altri in alternativa', () => {
    const swaps = bestSwaps(team, fixtureData, 'it', candidates);
    expect(new Set(swaps.map(s => s.species)).size).toBe(swaps.length);
    const before = rateTeam(team, fixtureData)!.overall;
    for (const swap of swaps) {
      const after = rateTeam(withCandidate(team, swap.set, swap.replaces), fixtureData)!.overall;
      expect(swap.teamGain.gain).toBe(after - before);
      expect(swap.alternatives.every(alt => alt.gain <= swap.teamGain.gain && alt.index !== swap.replaces)).toBe(true);
    }
    expect(swaps.map(s => s.teamGain.overall)).toEqual([...swaps.map(s => s.teamGain.overall)].sort((a, b) => b - a));
  });

  it('i preferiti non escono mai', () => {
    const starred = team.map((set, i) => (i === 0 ? { ...set, favorite: true } : set));
    expect(bestSwaps(starred, fixtureData, 'it', candidates).every(s => s.replaces !== 0)).toBe(true);
  });

  it('niente doppioni di specie già nel team', () => {
    const names = team.map(s => s.species);
    expect(bestSwaps(team, fixtureData, 'it', candidates).every(s => !names.includes(s.species))).toBe(true);
  });
});

describe('punti per area', () => {
  const team = [
    { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Rapid Spin', 'Close Combat', 'Ice Spinner'] },
    { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'] },
  ];
  // Le aree spiegano il voto base; penalità e bonus (ridondanze, meteo, Tera) restano fuori
  it('areaPoints somma circa al cambio del voto base', () => {
    const ranked = rankByTeamGain(suggest(team, DEFAULT_FORMAT, fixtureData, 10), team, null, fixtureData, 'it');
    const before = rateTeam(team, fixtureData)!.base;
    expect(ranked.length).toBeGreaterThan(0);
    for (const r of ranked) {
      // I Ruoli stanno nei malus e bonus, non nel voto base
      const points = Object.entries(r.teamGain!.areaPoints ?? {}).filter(([k]) => k !== 'roles').reduce((a, [, b]) => a + b, 0);
      expect(Math.abs(points - (rateTeam([...team, r.set], fixtureData)!.base - before))).toBeLessThanOrEqual(1);
    }
  });
});

describe('cosa spiega il cambio di voto oltre alle aree', () => {
  const rating = (penalty: number, bonus: number, areas: [string, number][]) => ({
    penalty: { total: penalty, items: [] }, bonus: { total: bonus, items: [] },
    areas: areas.map(([key, value]) => ({ key, label: key, value })),
  }) as never;

  // Voci del voto: [punti, catalogo]; i ruoli mancanti (malus) fanno i punti dei Ruoli
  const graded = (malus: [number, string?][], bonus: [number, string?][], roles: { failures: number[] }) => ({
    penalty: { total: malus.reduce((n, [p]) => n + p, 0), items: malus.map(([points, catalog]) => ({ text: '', points, catalog })) },
    bonus: { total: bonus.reduce((n, [p]) => n + p, 0), items: bonus.map(([points, catalog]) => ({ text: '', points, catalog })) },
    roles: { failures: roles.failures.map(points => ({ points })) },
    areas: [],
  }) as never;

  it('Bonus/Malus: quanto cambiano penalità e bonus insieme, senza i ruoli; i Ruoli a parte', () => {
    const before = graded([[10, 'sameType'], [4, 'essentialRole']], [], { failures: [4] });
    const after = graded([[2, 'hazardDuplicate']], [[3, 'core']], { failures: [] });
    expect(extrasDelta(before, after)).toBe(11);
    expect(rolesDelta(before, after)).toBe(4);
    expect(extrasDelta(graded([], [], { failures: [] }), graded([[3, 'sameType']], [], { failures: [] }))).toBe(-3);
  });

  it('aree in calo, dalla più grande', () => {
    const before = rating(0, 0, [['defense', 70], ['strength', 80], ['roles', 60]]);
    const after = rating(0, 0, [['defense', 73], ['strength', 79], ['roles', 55]]);
    expect(areaDrops(before, after)).toEqual([{ key: 'roles', label: 'roles', change: -5 }, { key: 'strength', label: 'strength', change: -1 }]);
  });
});

describe('quanti sostituti per membro si valutano col voto', () => {
  it('nel singolo 15 come sempre, in doppio di più', () => {
    expect(swapsPerMember(formatRules('ou'))).toBe(15);
    expect(swapsPerMember(formatRules(undefined))).toBe(SWAPS_PER_MEMBER);
    expect(swapsPerMember(formatRules('natdexdoubles'))).toBe(DOUBLES_SWAPS_PER_MEMBER);
    expect(DOUBLES_SWAPS_PER_MEMBER).toBeGreaterThan(SWAPS_PER_MEMBER);
  });

  it('bestSwaps valuta al massimo quel numero per membro, anche se i candidati sono di più', () => {
    const team = ['Great Tusk', 'Gholdengo', 'Kingambit'].map(name => ({ ...emptySet(name), moves: ['Protect'] }));
    // 40 candidati finti per membro, tutti diversi e fuori dal team
    const names = ['Garchomp', 'Dragonite', 'Tyranitar', 'Salamence', 'Metagross', 'Blissey', 'Skarmory', 'Gengar', 'Alakazam', 'Machamp',
      'Snorlax', 'Lapras', 'Vaporeon', 'Jolteon', 'Flareon', 'Zapdos', 'Moltres', 'Articuno', 'Gyarados', 'Arcanine',
      'Scizor', 'Heracross', 'Umbreon', 'Espeon', 'Blaziken', 'Swampert', 'Sceptile', 'Gardevoir', 'Breloom', 'Milotic',
      'Lucario', 'Togekiss', 'Gliscor', 'Weavile', 'Rotom-Wash', 'Excadrill', 'Volcarona', 'Hydreigon', 'Ferrothorn', 'Conkeldurr'];
    expect(names.every(name => !!getSpecies(name))).toBe(true);
    const many = () => names.map((name, i) => ({ species: name, set: { ...emptySet(name), moves: ['Protect'] }, score: 100 - i }));
    const count = (formatId: 'ou' | 'natdexdoubles') => {
      const data = { ...fixtureData, formatId };
      const jobs = collectGainJobs(() => { bestSwaps(team, data, 'it', many); });
      return [0, 1, 2].map(index => jobs.filter(job => job.replaceIndex === index).length);
    };
    expect(count('ou')).toEqual([15, 15, 15]);
    expect(count('natdexdoubles')).toEqual([DOUBLES_SWAPS_PER_MEMBER, DOUBLES_SWAPS_PER_MEMBER, DOUBLES_SWAPS_PER_MEMBER]);
  });
});

describe('liste del doppio: conto veloce, poi il voto vero dei primi', () => {
  const gainOf = (overall: number, extra: Partial<TeamGain> = {}): TeamGain => ({ grade: 'B', overall, gain: overall - 70, ...extra });
  const job = (species: string, replaceIndex: number | null = null): GainJob => ({ key: `${species}|${replaceIndex}`, team: [], replaceIndex, set: emptySet(species) });

  it('sceglie i primi candidati per il conto veloce; gli altri dopo, nello stesso ordine', () => {
    const jobs = [job('A'), job('B'), job('C'), job('D')];
    const values = [gainOf(70), gainOf(80), gainOf(60), gainOf(75)];
    expect(exactFirst(jobs, values, 2)).toEqual({ now: [1, 3], later: [0, 2] });
  });

  it('nel Sostituto tutte le richieste di un candidato scelto si rifanno', () => {
    const jobs = [job('A', 0), job('B', 0), job('A', 1), job('C', 1)];
    const values = [gainOf(90), gainOf(80), gainOf(60), gainOf(85)];
    expect(exactFirst(jobs, values, 2)).toEqual({ now: [0, 3, 2], later: [1] });
  });

  it('le stime vanno in fondo alla lista, sotto i voti veri', () => {
    const team = [{ ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Rapid Spin'] }];
    const items = suggest(team, DEFAULT_FORMAT, fixtureData, 6);
    const jobs = collectGainJobs(() => { rankByTeamGain(items, team, null, fixtureData, 'it'); });
    // Il primo candidato con una stima altissima: resta sotto tutti quelli col voto vero
    primeGains(jobs.map((j, i) => [j.key, i === 0 ? gainOf(99, { rough: true }) : gainOf(50 + i)]));
    const ranked = rankByTeamGain(items, team, null, fixtureData, 'it');
    expect(ranked[ranked.length - 1].set.species).toBe(jobs[0].set.species);
    // Raccogliendo di nuovo i voti, la stima si chiede ancora (il voto vero non c'è); gli altri no
    expect(collectGainJobs(() => { rankByTeamGain(items, team, null, fixtureData, 'it'); }).map(j => j.key)).toEqual([jobs[0].key]);
  });
});

describe('i valori del voto dopo un cambio (Coaching a passi)', () => {
  const set = (species: string, moves: string[], item = '') => ({ ...emptySet(species), item, moves });
  const team = [
    set('Great Tusk', ['Headlong Rush', 'Rapid Spin', 'Stealth Rock', 'Close Combat']), set('Gholdengo', ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover']),
    set('Kingambit', ['Kowtow Cleave', 'Sucker Punch', 'Swords Dance', 'Iron Head']), set('Dragapult', ['Draco Meteor', 'Shadow Ball', 'U-turn', 'Flamethrower']),
    set('Toxapex', ['Recover', 'Haze', 'Toxic', 'Surf']), set('Zapdos', ['Thunderbolt', 'Hurricane', 'Roost', 'Heat Wave']),
  ];

  it('porta i membri di ogni core del voto, o null se il core manca', () => {
    const rating = rateTeam(team, fixtureData)!;
    const names = (core: { members: string[] } | null) => (core ? [...core.members].sort() : null);
    expect(areaSnapshot(rating).cores).toEqual({
      defense: names(rating.coreDefense), offense: names(rating.coreOffense), synergy: names(rating.coreSynergy), control: names(rating.coreControl) });
    expect(areaSnapshot({ ...rating, coreDefense: { ...rating.coreDefense!, members: ['Zapdos', 'Gholdengo'] }, coreOffense: null }).cores)
      .toMatchObject({ defense: ['Gholdengo', 'Zapdos'], offense: null });
  });

  it('porta solo i ruoli coperti davvero', () => {
    const rating = rateTeam(team, fixtureData)!;
    const covered = areaSnapshot(rating).coveredRoles;
    expect(covered).toContain('removal');
    expect(covered).toEqual(rating.roles.rows.filter(r => r.value >= MISSING_BELOW).map(r => r.key));
    const without = { ...rating, roles: { ...rating.roles, rows: rating.roles.rows.map(r => (r.key === 'removal' ? { ...r, value: 0 } : r)) } };
    expect(areaSnapshot(without).coveredRoles).not.toContain('removal');
  });
});
