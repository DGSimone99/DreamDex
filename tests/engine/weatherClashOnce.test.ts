import { describe, expect, it } from 'vitest';
import { coachTeam } from '../../src/engine/coach';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { rateTeam } from '../../src/engine/rating';
import { wastedEnablers } from '../../src/engine/synergy';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), ability, moves });
const pelipper = mk('Pelipper', 'Drizzle', ['Hurricane', 'U-turn']);
const barraskewda = mk('Barraskewda', 'Swift Swim', ['Liquidation']);
const sunny = mk('Clefable', 'Magic Guard', ['Moonblast', 'Sunny Day']);

/** Lo stesso setter non paga Scontro di climi e Setter a vuoto (2026-12-24). */
describe('Scontro di climi e Setter a vuoto', () => {
  const points = (team: TeamSet[], key: string) => rateTeam(team, fixtureData)!.penalty.items.filter(i => i.catalog === key).map(i => i.points);

  it('un Sunny Day che nessuno sfrutta in un team pioggia paga solo lo scontro', () => {
    const team = [pelipper, barraskewda, sunny];
    expect(points(team, 'weatherClash')).toEqual([3]);
    expect(points(team, 'unusedEnabler')).toEqual([]);
    expect(coachTeam(team, DEFAULT_FORMAT, fixtureData).problems.some(p => p.key?.startsWith('conditions:unused'))).toBe(false);
  });

  it('senza scontro il setter a vuoto paga ancora', () => {
    expect(points([sunny, mk('Toxapex', 'Regenerator', ['Recover'])], 'unusedEnabler')).toEqual([2]);
  });

  it('in doppio restano tutti e due', () => {
    expect(wastedEnablers([pelipper, barraskewda, sunny], true)).toHaveLength(1);
    expect(wastedEnablers([pelipper, barraskewda, sunny], false)).toEqual([]);
  });
});
