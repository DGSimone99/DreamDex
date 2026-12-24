import { describe, expect, it } from 'vitest';
import { coachTeam } from '../../src/engine/coach';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { rateTeam } from '../../src/engine/rating';
import type { EngineData } from '../../src/engine/data';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), ability, moves });
const doublesData: EngineData = { ...fixtureData, formatId: 'gen9doublesou' };
const pelipper = mk('Pelipper', 'Drizzle', ['Hurricane', 'U-turn']);
const barraskewda = mk('Barraskewda', 'Swift Swim', ['Liquidation']);
const sunny = mk('Clefable', 'Magic Guard', ['Moonblast', 'Sunny Day']);
const torkoal = mk('Torkoal', 'Drought', ['Earth Power', 'Rapid Spin']);

/** Lo stesso setter non paga Scontro di climi e Setter a vuoto (2026-12-24). */
describe('Scontro di climi e Setter a vuoto', () => {
  const points = (team: TeamSet[], key: string, data: EngineData = fixtureData) => rateTeam(team, data)!.penalty.items.filter(i => i.catalog === key).map(i => i.points);

  it('un sole da abilità che nessuno sfrutta in un team pioggia paga solo lo scontro', () => {
    const team = [pelipper, barraskewda, torkoal];
    expect(points(team, 'weatherClash')).toEqual([2]);
    expect(points(team, 'unusedEnabler')).toEqual([]);
    expect(coachTeam(team, DEFAULT_FORMAT, fixtureData).problems.some(p => p.key?.startsWith('conditions:unused'))).toBe(false);
  });

  it('senza scontro il setter a vuoto paga ancora', () => {
    expect(points([sunny, mk('Toxapex', 'Regenerator', ['Recover'])], 'unusedEnabler')).toEqual([2]);
  });

  it('la stessa regola in doppio', () => {
    const team = [pelipper, barraskewda, torkoal];
    expect(points(team, 'weatherClash', doublesData)).toEqual([2]);
    expect(points(team, 'unusedEnabler', doublesData)).toEqual([]);
  });

  it('un Sunny Day in un team pioggia non è uno scontro: se nessuno lo sfrutta è un setter a vuoto, in singolo e in doppio', () => {
    for (const data of [fixtureData, doublesData]) {
      expect(points([pelipper, barraskewda, sunny], 'weatherClash', data)).toEqual([]);
      expect(points([pelipper, barraskewda, sunny], 'unusedEnabler', data)).toEqual([2]);
      // Anche quando c'è già uno scontro fra due abilità
      expect(points([pelipper, barraskewda, mk('Ninetales-Alola', 'Snow Warning', ['Moonblast']), sunny], 'unusedEnabler', data)).toEqual([2]);
      expect(points([pelipper, barraskewda, sunny, mk('Venusaur', 'Chlorophyll', ['Sludge Bomb'])], 'unusedEnabler', data)).toEqual([]);
    }
  });
});
