import { describe, expect, it } from 'vitest';
import { parries } from '../../src/engine/cores';
import { emptySet } from '../../src/engine/sets';
import type { TeamSet } from '../../src/engine/sets';

const mk = (species: string, ability?: string): TeamSet => {
  const s = emptySet(species);
  return ability ? { ...s, ability } : s;
};

const garchomp = mk('Garchomp', 'Rough Skin');
const scizor = mk('Scizor', 'Technician');
const valiant = mk('Iron Valiant', 'Quark Drive');

describe('parries', () => {
  it('Scizor copre Garchomp', () => {
    expect(parries(scizor, garchomp)).toEqual(expect.arrayContaining(['Ice', 'Dragon', 'Fairy']));
  });
  it('Garchomp copre Scizor', () => expect(parries(garchomp, scizor)).toEqual(['Fire']));
  it('Iron Valiant copre Garchomp', () => expect(parries(valiant, garchomp)).toEqual(['Dragon']));
  it('con abilità: Levitate para il Terreno', () => {
    const rotom = mk('Rotom-Wash', 'Levitate');
    expect(parries(rotom, mk('Heatran', 'Flash Fire'))).toContain('Ground');
  });
});
