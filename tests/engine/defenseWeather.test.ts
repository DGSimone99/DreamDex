import { describe, expect, it } from 'vitest';
import { typedHits } from '../../src/engine/defense';
import type { TeamSet } from '../../src/engine/sets';
import { TYPES } from '../../src/engine/types';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: TeamSet['evs']): TeamSet =>
  ({ species, item, ability, moves, nature, evs });

const noStats = { stats: null, sets: null, formatId: 'ou' as const };
/** Il credito di un tipo (la media dei due lati). */
const cell = (credits: number[], type: string) => (credits[2 * TYPES.indexOf(type as never)] + credits[2 * TYPES.indexOf(type as never) + 1]) / 2;

const garganacl = set('Garganacl', 'Leftovers', 'Purifying Salt', ['Salt Cure', 'Recover'], 'Careful', { hp: 252, spd: 252 });
const ferrothorn = set('Ferrothorn', 'Leftovers', 'Iron Barbs', ['Spikes', 'Power Whip'], 'Relaxed', { hp: 252, def: 252 });
const hippowdon = set('Hippowdon', 'Leftovers', 'Sand Stream', ['Slack Off', 'Earthquake'], 'Impish', { hp: 252, def: 252 });
const torkoal = set('Torkoal', 'Heat Rock', 'Drought', ['Lava Plume', 'Rapid Spin'], 'Bold', { hp: 252, def: 252 });
const tyranitar = set('Tyranitar', 'Leftovers', 'Sand Stream', ['Stone Edge'], 'Careful', { hp: 252, spd: 252 });

describe('Difesa col meteo del team', () => {
  it('sabbia di un compagno: Dif. Speciale ×1,5 alle Roccia al primo turno, con la roccia in tutti e tre', () => {
    const credit = (team: TeamSet[]) => cell(typedHits(garganacl, noStats, team).credits, 'Water');
    const plain = credit([garganacl]), sand = credit([garganacl, hippowdon]);
    expect(sand).toBeGreaterThan(plain);
    expect(credit([garganacl, { ...hippowdon, item: 'Smooth Rock' }])).toBeGreaterThan(sand);
  });

  it('in doppio la sabbia di un compagno vale per tutti e tre i turni, anche senza roccia', () => {
    const doubles = { ...noStats, formatId: 'natdexdoubles' as const };
    const credit = (mate: TeamSet) => cell(typedHits(garganacl, doubles, [garganacl, mate]).credits, 'Water');
    expect(credit(hippowdon)).toBe(credit({ ...hippowdon, item: 'Smooth Rock' }));
    expect(credit(hippowdon)).toBeGreaterThan(cell(typedHits(garganacl, doubles).credits, 'Water'));
  });

  it('la sabbia che il membro porta da solo vale piena', () => {
    const own = cell(typedHits(tyranitar, noStats).credits, 'Water');
    const mate = cell(typedHits({ ...tyranitar, ability: 'Unnerve' }, noStats, [{ ...tyranitar, ability: 'Unnerve' }, hippowdon]).credits, 'Water');
    expect(own).toBeGreaterThan(mate);
  });

  it('il sole di un compagno conta anche quando fa male: Acqua più debole, Fuoco più forte', () => {
    // Ferrothorn regge già l'Acqua al massimo (credito 1): il sole si vede sul danno del primo colpo, fisico e speciale
    const water = TYPES.indexOf('Water' as never);
    const hits = (team: TeamSet[]) => typedHits(ferrothorn, noStats, team).held.slice(2 * water, 2 * water + 2);
    const [alone, sun] = [hits([ferrothorn]), hits([ferrothorn, torkoal])];
    sun.forEach((x, k) => expect(x).toBeLessThan(alone[k]));
    // Su Ferrothorn il Fuoco manda già KO (tetto 1): il Fuoco più forte si vede su Clefable
    const clefable = set('Clefable', 'Leftovers', 'Magic Guard', ['Moonblast'], 'Calm', { hp: 252, spd: 252 });
    expect(cell(typedHits(clefable, noStats, [clefable, torkoal]).credits, 'Fire')).toBeLessThan(cell(typedHits(clefable, noStats).credits, 'Fire'));
    // Chi porta il suo meteo (Hippowdon con la sabbia) non prende il sole del compagno
    expect(typedHits(hippowdon, noStats, [hippowdon, torkoal]).credits).toEqual(typedHits(hippowdon, noStats).credits);
  });

  it('senza meteo nel team non cambia niente', () => {
    expect(typedHits(ferrothorn, noStats, [ferrothorn, garganacl]).credits).toEqual(typedHits(ferrothorn, noStats).credits);
  });
});
