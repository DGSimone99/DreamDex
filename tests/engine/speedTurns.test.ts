import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { speedScenarios, type SpeedScenario } from '../../src/engine/speedTurns';

const singles: EngineData = { stats: null, sets: null };
const doubles: EngineData = { stats: null, sets: null, formatId: 'gen9doublesou' };
const mon = (species: string, extra: Partial<TeamSet> = {}): TeamSet => ({ ...emptySet(species), nature: 'Jolly', evs: { spe: 252 }, ...extra });
const factors = (s: SpeedScenario) => s.turns.map(t => t.factor);
const best = (list: SpeedScenario[], condition: string) => list.filter(s => s.condition === condition);
const own = (set: TeamSet, team: TeamSet[] = [set], data = singles) => speedScenarios(set, team, data).own;
const control = (set: TeamSet, team: TeamSet[], data = singles) => speedScenarios(set, team, data).control;

describe('velocità in tre turni: la velocità del membro in ogni turno', () => {
  it('nessuna condizione: ×1 in tutti i turni', () => {
    const plain = own(mon('Garchomp', { moves: ['Earthquake'] }));
    expect(plain.map(factors)).toEqual([[1, 1, 1]]);
  });

  it('danza: turno 1 normale, poi +1 (Dragon Dance) o +2 (Shell Smash)', () => {
    expect(best(own(mon('Dragonite', { moves: ['Dragon Dance'] })), 'setup').map(factors)).toEqual([[1, 1.5, 1.5]]);
    expect(best(own(mon('Cloyster', { moves: ['Shell Smash'] })), 'setup').map(factors)).toEqual([[1, 2, 2]]);
  });

  it('Speed Boost: +1 alla fine di ogni turno', () => {
    expect(best(own(mon('Blaziken', { ability: 'Speed Boost', moves: ['Protect'] })), 'setup').map(factors)).toEqual([[1, 1.5, 2]]);
  });

  it('Booster Energy: ×1,5 in tutti e tre i turni', () => {
    const valiant = mon('Iron Valiant', { item: 'Booster Energy', ability: 'Quark Drive', nature: 'Timid', evs: { spa: 252, spe: 252 }, moves: ['Moonblast'] });
    expect(best(own(valiant), 'booster').map(factors)).toEqual([[1.5, 1.5, 1.5]]);
  });

  it('meteo del compagno per abilità: turno 1, tutti e tre con la roccia; il proprio Rain Dance: turni 2-3', () => {
    const swimmer = mon('Barraskewda', { ability: 'Swift Swim', moves: ['Liquidation'] });
    const pelipper = mon('Pelipper', { ability: 'Drizzle', moves: ['Hurricane'] });
    expect(best(own(swimmer, [swimmer, pelipper]), 'weather').map(factors)).toEqual([[2, 1, 1]]);
    const rock = { ...pelipper, item: 'Damp Rock' };
    expect(best(own(swimmer, [swimmer, rock]), 'weather').map(factors)).toEqual([[2, 2, 2]]);
    const dancer = mon('Barraskewda', { ability: 'Swift Swim', moves: ['Rain Dance'] });
    expect(best(own(dancer), 'weather').map(factors)).toEqual([[1, 2, 2]]);
  });

  it('meteo del compagno in doppio: tutti e tre per abilità; da mossa turni 2-3 (1-2-3 con Prankster)', () => {
    const swimmer = mon('Barraskewda', { ability: 'Swift Swim', moves: ['Liquidation'] });
    expect(best(own(swimmer, [swimmer, mon('Pelipper', { ability: 'Drizzle' })], doubles), 'weather').map(factors)).toEqual([[2, 2, 2]]);
    expect(best(own(swimmer, [swimmer, mon('Politoed', { ability: 'Water Absorb', moves: ['Rain Dance'] })], doubles), 'weather').map(factors)).toEqual([[1, 2, 2]]);
    expect(best(own(swimmer, [swimmer, mon('Whimsicott', { ability: 'Prankster', moves: ['Rain Dance'] })], doubles), 'weather').map(factors)).toEqual([[2, 2, 2]]);
  });

  it('Tailwind: del compagno turno 1 in singolo, turni 2-3 in doppio (1-2-3 con Prankster); il proprio turni 2-3', () => {
    const chomp = mon('Garchomp', { moves: ['Earthquake'] });
    const torn = mon('Tornadus-Therian', { ability: 'Regenerator', moves: ['Tailwind'] });
    expect(best(control(chomp, [chomp, torn]), 'tailwind').map(factors)).toEqual([[2, 1, 1]]);
    expect(best(control(chomp, [chomp, torn], doubles), 'tailwind').map(factors)).toEqual([[1, 2, 2]]);
    const prankster = { ...torn, species: 'Tornadus', ability: 'Prankster' };
    expect(best(control(chomp, [chomp, prankster], doubles), 'tailwind').map(factors)).toEqual([[2, 2, 2]]);
    const talon = mon('Talonflame', { ability: 'Gale Wings', moves: ['Tailwind'] });
    expect(best(control(chomp, [chomp, talon], doubles), 'tailwind').map(factors)).toEqual([[2, 2, 2]]);
    expect(best(control(torn, [torn]), 'tailwind').map(factors)).toEqual([[1, 2, 2]]);
  });

  it('Trick Room: il proprio turni 2-3 (turno 1 per ultimo); del compagno turno 1 in singolo, 2-3 in doppio', () => {
    const rooms = (s: SpeedScenario) => s.turns.map(t => t.room);
    const lasts = (s: SpeedScenario) => s.turns.map(t => t.last);
    const hatterene = mon('Hatterene', { moves: ['Trick Room'] });
    const mine = best(control(hatterene, [hatterene]), 'trickroom');
    expect(mine.map(rooms)).toEqual([[false, true, true]]);
    expect(mine.map(lasts)).toEqual([[true, false, false]]);
    const tank = mon('Iron Hands', { moves: ['Drain Punch'] });
    expect(best(control(tank, [tank, hatterene]), 'trickroom').map(rooms)).toEqual([[true, false, false]]);
    expect(best(control(tank, [tank, hatterene], doubles), 'trickroom').map(rooms)).toEqual([[false, true, true]]);
  });

  it('Sticky Web: tutti e tre i turni, rallenta chi non è immune', () => {
    const chomp = mon('Garchomp', { moves: ['Earthquake'] });
    const web = best(control(chomp, [chomp, mon('Ribombee', { moves: ['Sticky Web'] })]), 'web');
    expect(web).toHaveLength(1);
    expect(web[0].rivalFactor!({ species: 'Garchomp', value: 300, scarf: false, weight: 1 })).toBeCloseTo(2 / 3);
    expect(web[0].rivalFactor!({ species: 'Corviknight', value: 300, scarf: false, weight: 1, webImmune: true })).toBe(1);
  });

  it('Unburden: dal turno dopo che il membro consuma lo strumento per scelta sua', () => {
    const hawlucha = (item: string, moves: string[]) => mon('Hawlucha', { ability: 'Unburden', item, moves });
    const seed = hawlucha('Electric Seed', ['Close Combat']);
    expect(best(own(seed, [seed, mon('Pincurchin', { ability: 'Electric Surge' })]), 'unburden').map(factors)).toEqual([[2, 2, 2]]);
    expect(best(own(hawlucha('Sitrus Berry', ['Close Combat'])), 'unburden')).toEqual([]);
    expect(best(own(hawlucha('Fighting Gem', ['Close Combat'])), 'unburden').map(factors)).toEqual([[1, 2, 2]]);
    expect(best(own(hawlucha('White Herb', ['Close Combat'])), 'unburden').map(factors)).toEqual([[1, 2, 2]]);
    expect(best(own(hawlucha('Power Herb', ['Sky Attack'])), 'unburden').map(factors)).toEqual([[1, 2, 2]]);
  });

  it('Iron Ball e Slow Start a metà; Lagging Tail per ultimo', () => {
    expect(own(mon('Garchomp', { item: 'Iron Ball' })).map(factors)).toEqual([[0.5, 0.5, 0.5]]);
    expect(own(mon('Regigigas', { ability: 'Slow Start' })).map(factors)).toEqual([[0.5, 0.5, 0.5]]);
    expect(own(mon('Garchomp', { item: 'Lagging Tail' }))[0].turns.every(t => t.last)).toBe(true);
  });
});
