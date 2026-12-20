import { describe, expect, it } from 'vitest';
import { fieldSpeed, hitsToKO } from '../../src/engine/duel';
import { emptySet, type TeamSet } from '../../src/engine/sets';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: Partial<TeamSet['evs']>): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...evs } });

const regieleki = set('Regieleki', 'Choice Specs', 'Transistor', ['Thunderbolt'], 'Timid', { spa: 252, spe: 252 });
const gyarados = set('Gyarados', 'Leftovers', 'Intimidate', ['Waterfall'], 'Jolly', { atk: 252, spe: 252 });
const tyranitar = set('Tyranitar', 'Choice Band', 'Sand Stream', ['Stone Edge'], 'Adamant', { hp: 252, atk: 252 });
const volcarona = set('Volcarona', 'Heavy-Duty Boots', 'Flame Body', ['Fiery Dance'], 'Timid', { spa: 252, spe: 252 });

describe('colpi e velocità contro una minaccia', () => {
  it('colpi per il KO dal danno medio', () => {
    expect(hitsToKO(1)).toBe(1);
    expect(hitsToKO(0.5)).toBe(2);
    expect(hitsToKO(0.34)).toBe(3);
    expect(hitsToKO(0)).toBe(Infinity);
  });

  it('la velocità in campo tiene conto di strumento e meteo del team', () => {
    expect(fieldSpeed(regieleki, [regieleki])).toBeGreaterThan(fieldSpeed(gyarados, [gyarados]));
    expect(fieldSpeed(tyranitar, [tyranitar])).toBeLessThan(fieldSpeed(volcarona, [volcarona]));
  });
});
