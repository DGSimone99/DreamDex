import { describe, expect, it } from 'vitest';
import { monKey } from '../../src/engine/monKey';
import { emptySet } from '../../src/engine/sets';

const set = (species: string, item = '') => ({ ...emptySet(species), item });

describe('monKey', () => {
  it('la Mega è lo stesso Pokémon di partenza', () => {
    expect(monKey(set('Charizard', 'Charizardite Y'))).toBe('charizard');
    expect(monKey(set('Charizard-Mega-X'))).toBe('charizard');
    expect(monKey(set('Charizard'))).toBe('charizard');
  });
  it('le altre forme restano diverse', () => {
    expect(monKey(set('Rotom-Wash'))).not.toBe(monKey(set('Rotom-Heat')));
    expect(monKey(set('Ninetales'))).not.toBe(monKey(set('Ninetales-Alola')));
    expect(monKey(set('Landorus'))).not.toBe(monKey(set('Landorus-Therian')));
  });
});
