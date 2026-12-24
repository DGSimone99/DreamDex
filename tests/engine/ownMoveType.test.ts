import { describe, expect, it } from 'vitest';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { gainsFromCondition, unusedEnablers } from '../../src/engine/synergy';
import { attackingMoves } from '../../src/engine/types';

const mk = (species: string, ability: string, moves: string[], item = ''): TeamSet => ({ ...emptySet(species), ...(item && { item }), ability, moves });
const type = (set: TeamSet) => attackingMoves(set).map(m => m.type);
const tornadus = (move: string) => mk('Tornadus', 'Prankster', ['Bleakwind Storm', move]);

describe('mosse col tipo di chi le usa', () => {
  it('Ivy Cudgel e Raging Bull prendono il tipo della forma, le mosse sonore con Liquid Voice Acqua', () => {
    expect(type(mk('Ogerpon', 'Defiant', ['Ivy Cudgel']))).toEqual(['Grass']);
    expect(type(mk('Ogerpon-Wellspring', 'Water Absorb', ['Ivy Cudgel']))).toEqual(['Water']);
    expect(type(mk('Ogerpon-Hearthflame', 'Mold Breaker', ['Ivy Cudgel']))).toEqual(['Fire']);
    expect(type(mk('Ogerpon-Cornerstone', 'Sturdy', ['Ivy Cudgel']))).toEqual(['Rock']);
    expect(type(mk('Tauros-Paldea-Blaze', 'Intimidate', ['Raging Bull']))).toEqual(['Fire']);
    expect(type(mk('Tauros-Paldea-Combat', 'Intimidate', ['Raging Bull']))).toEqual(['Fighting']);
    expect(type(mk('Oricorio-Sensu', 'Dancer', ['Revelation Dance']))).toEqual(['Ghost']);
    expect(type(mk('Primarina', 'Liquid Voice', ['Hyper Voice', 'Psychic']))).toEqual(['Water', 'Psychic']);
    expect(type(mk('Primarina', 'Torrent', ['Hyper Voice']))).toEqual(['Normal']);
  });
});

describe('Setter a vuoto: chi attacca col tipo che il meteo potenzia lo sfrutta (2026-12-24)', () => {
  const garchomp = mk('Garchomp', 'Rough Skin', ['Earthquake']);
  const wellspring = mk('Ogerpon-Wellspring', 'Water Absorb', ['Ivy Cudgel']);
  it('Chi-Yu col sole, Ogerpon-Wellspring con la pioggia', () => {
    expect(unusedEnablers([tornadus('Sunny Day'), mk('Chi-Yu', 'Beads of Ruin', ['Heat Wave'])])).toEqual([]);
    expect(unusedEnablers([tornadus('Rain Dance'), wellspring])).toEqual([]);
    expect(gainsFromCondition(wellspring, 'rain')).toBe(true);
  });
  it('chi non ha quel tipo no', () => {
    expect(unusedEnablers([tornadus('Sunny Day'), garchomp])).toHaveLength(1);
    expect(unusedEnablers([tornadus('Sunny Day'), wellspring])).toHaveLength(1);
  });
});
