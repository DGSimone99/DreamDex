import { describe, expect, it } from 'vitest';
import { typedHits } from '../../src/engine/defense';
import { memberOffense } from '../../src/engine/offense';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { turnFields } from '../../src/engine/teamField';
import { TYPES } from '../../src/engine/types';

const set = (species: string, item: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), item, ability, moves });
const singles = { stats: null, sets: null, formatId: 'ou' as const };
const doubles = { ...singles, formatId: 'natdexdoubles' as const };
const rain = ['rain'], none: string[] = [];
const swimmer = set('Vaporeon', 'Leftovers', 'Water Absorb', ['Scald']);

describe('meteo e campi messi con una mossa', () => {
  it('chi lo mette sceglie: senza, oppure ci spende il primo turno e ce l\'ha dal secondo', () => {
    const own = { ...swimmer, moves: ['Scald', 'Rain Dance'] };
    expect(turnFields(own, [own], singles)).toEqual([{ turns: [none, none, none], sets: false }, { turns: [none, rain, rain], sets: true }]);
  });

  it('il compagno in singolo l\'ha già messo; in doppio vale dal secondo turno, con Prankster subito', () => {
    const mate = (ability: string, item = '') => set('Politoed', item, ability, ['Rain Dance']);
    const turns = (m: TeamSet, data: typeof singles | typeof doubles) => turnFields(swimmer, [swimmer, m], data).map(p => p.turns);
    expect(turns(mate('Water Absorb'), singles)).toEqual([[rain, none, none]]);
    expect(turns(mate('Water Absorb', 'Damp Rock'), singles)).toEqual([[rain, rain, rain]]);
    expect(turns(mate('Water Absorb'), doubles)).toEqual([[none, rain, rain]]);
    expect(turns(mate('Prankster'), doubles)).toEqual([[rain, rain, rain]]);
    expect(turns(mate('Drizzle'), doubles)).toEqual([[rain, rain, rain]]);
  });

  it('Chilly Reception fa uscire chi la usa: la neve è solo per i compagni', () => {
    const king = set('Slowking-Galar', 'Leftovers', 'Regenerator', ['Sludge Bomb', 'Chilly Reception']);
    expect(turnFields(king, [king], singles)).toEqual([{ turns: [none, none, none], sets: false }]);
    expect(turnFields(swimmer, [swimmer, king], singles)).toEqual([{ turns: [['snow'], none, none], sets: false }]);
  });

  it('in Offesa averla non toglie mai niente e costa un turno: meno della pioggia di un\'abilità', () => {
    const credits = (s: TeamSet) => memberOffense(s, [s], singles)!.hits.map(h => h.credit);
    const plain = credits(swimmer), own = credits({ ...swimmer, moves: ['Scald', 'Rain Dance'] }), drizzle = credits({ ...swimmer, ability: 'Drizzle' });
    own.forEach((x, i) => { expect(x).toBeGreaterThanOrEqual(plain[i] - 1e-9); expect(x).toBeLessThanOrEqual(drizzle[i] + 1e-9); });
    expect(own.reduce((a, b) => a + b)).toBeLessThan(drizzle.reduce((a, b) => a + b));
    // Con uno strumento Scelta resterebbe bloccato sulla mossa di stato
    const specs = { ...swimmer, item: 'Choice Specs' };
    expect(credits({ ...specs, moves: ['Scald', 'Rain Dance'] })).toEqual(credits(specs));
  });

  it('in Difesa la mette solo se conviene: contro il Fuoco sì, contro l\'Acqua no', () => {
    const ferro = set('Ferrothorn', 'Leftovers', 'Iron Barbs', ['Power Whip']), dancer = { ...ferro, moves: ['Power Whip', 'Rain Dance'] };
    const plain = typedHits(ferro, singles).credits, own = typedHits(dancer, singles).credits;
    own.forEach((x, i) => expect(x).toBeGreaterThanOrEqual(plain[i] - 1e-9));
    const water = 2 * TYPES.indexOf('Water' as never);
    expect(own.slice(water, water + 2)).toEqual(plain.slice(water, water + 2));
    const wall = set('Blissey', 'Leftovers', 'Natural Cure', ['Seismic Toss']), wet = { ...wall, moves: ['Seismic Toss', 'Rain Dance'] };
    const fire = 2 * TYPES.indexOf('Fire' as never), sum = (s: TeamSet) => typedHits(s, singles).credits.slice(fire, fire + 2).reduce((a, b) => a + b);
    expect(sum(wet)).toBeGreaterThan(sum(wall));
  });
});
