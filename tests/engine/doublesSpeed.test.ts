import { describe, expect, it } from 'vitest';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, ability: string, moves: string[]): TeamSet =>
  ({ ...emptySet(species), ability, moves, nature: 'Adamant', evs: { atk: 252, hp: 252, spd: 4 } });

describe('doppio: Tailwind nella Velocità', () => {
  it('Tailwind di un compagno: turno 1 in singolo, tutti e tre in doppio con Prankster', () => {
    const team = [
      mk('Tornadus', 'Prankster', ['Tailwind', 'Bleakwind Storm', 'Protect']),
      mk('Garchomp', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Protect']),
      mk('Kingambit', 'Defiant', ['Kowtow Cleave', 'Iron Head', 'Protect']),
    ];
    const doubles = rateTeam(team, { ...fixtureData, formatId: 'natdexdoubles' })!.speed;
    const singles = rateTeam(team, { ...fixtureData, formatId: 'ou' })!.speed;
    expect(singles.control).toBeGreaterThan(0);
    expect(doubles.control).toBeGreaterThan(singles.control);
    expect(doubles.speed).toBe(singles.speed);
    const gain = (speed: typeof doubles) => speed.members[1].gains.find(g => g.condition === 'tailwind')!.gain;
    expect(gain(doubles)).toBeCloseTo(3 * gain(singles), 10);
  });

  it('senza Tailwind la Velocità è la stessa nei due formati', () => {
    const team = [mk('Garchomp', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Swords Dance']), mk('Kingambit', 'Defiant', ['Kowtow Cleave', 'Sucker Punch', 'Iron Head'])];
    expect(rateTeam(team, { ...fixtureData, formatId: 'natdexdoubles' })!.speed.value).toBe(rateTeam(team, { ...fixtureData, formatId: 'ou' })!.speed.value);
  });
});
