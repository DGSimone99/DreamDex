import { describe, expect, it } from 'vitest';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { coverageTargets, dexPool, distinctPool, typeAverage } from '../../src/engine/coverage';
import { bestHit } from '../../src/engine/damage';
import type { TeamSet } from '../../src/engine/sets';
import { usageOf } from '../../src/engine/stats';
import { fixtureData, fixtureStats } from '../fixtures/data';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: TeamSet['evs']): TeamSet =>
  ({ species, item, ability, moves, nature, evs });
const noMeta = { ...fixtureData, ignoreMeta: true, formatId: 'ou' as const };
const chomp = set('Garchomp', 'Life Orb', 'Rough Skin', ['Earthquake'], 'Adamant', { atk: 252, spe: 252 });

describe('coverageTargets', () => {
  it('col meta: le combinazioni di tipi dei più usati, pesate per uso, col Pokémon più usato di ognuna', () => {
    const targets = coverageTargets(fixtureData);
    expect(targets.reduce((a, t) => a + t.weight, 0)).toBeCloseTo(1);
    const labels = targets.map(t => t.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const target of targets) {
      const sameTypes = targets.filter(t => t.label === target.label);
      expect(sameTypes).toHaveLength(1);
      expect(usageOf(fixtureStats, target.set.species)).toBeGreaterThan(0);
    }
  });

  it('senza meta: i 18 tipi con lo stesso peso, contro un bersaglio neutro', () => {
    const targets = coverageTargets(noMeta);
    expect(targets).toHaveLength(18);
    for (const target of targets) {
      expect(target.weight).toBeCloseTo(1 / 18);
      expect(target.set.species).toBe('Mew');
      expect(target.set.types).toEqual([target.label]);
      expect(target.set.baseStats).toEqual(typeAverage(target.label, noMeta));
    }
    // Il bersaglio neutro prende il tipo: Earthquake è super efficace sull'Elettro, nullo sul Volante
    const electric = targets.find(t => t.label === 'Electric')!.set;
    const flying = targets.find(t => t.label === 'Flying')!.set;
    expect(bestHit(chomp, electric)!.expected).toBeGreaterThan(bestHit(chomp, targets.find(t => t.label === 'Water')!.set)!.expected);
    expect(bestHit(chomp, flying)!.expected).toBe(0);
  });
});

describe('manichini per tipo', () => {
  it("l'Acciaio medio del National Dex ha le difese di Bulbapedia (Mega comprese)", () => {
    const steel = typeAverage('Steel', { stats: null, sets: null, formatId: 'ou' });
    expect(Math.abs(steel.hp - 79)).toBeLessThanOrEqual(3);
    expect(Math.abs(steel.def - 116)).toBeLessThanOrEqual(3);
    expect(Math.abs(steel.spd - 90)).toBeLessThanOrEqual(3);
  });

  it('il manichino ha il peso tipico del tipo: Low Kick e Heavy Slam non sono più 20 e 120 fissi', () => {
    const targets = coverageTargets(noMeta);
    const of = (type: string) => targets.find(t => t.label === type)!.set;
    expect(of('Steel').weightkg).toBeGreaterThan(100);
    expect(of('Fairy').weightkg).toBeLessThan(25);
    // Grass Knot su un Acqua medio (55 kg: 80 di potenza; con Mew da 4 kg era 20)
    const gholdengo = set('Gholdengo', '', 'Good as Gold', ['Grass Knot'], 'Modest', { spa: 252 });
    const water = bestHit(gholdengo, of('Water'))!.expected;
    expect(water).toBeGreaterThan(0.5);
  });

  it("in Gen 9 niente Mega: l'Acciaio medio ha meno Difesa", () => {
    const natdex = typeAverage('Steel', { stats: null, sets: null, formatId: 'ou' });
    const gen9 = typeAverage('Steel', { stats: null, sets: null, formatId: 'gen9ou' });
    expect(gen9.def).toBeLessThan(natdex.def);
  });

  it('il Coleottero medio è più fragile della Roccia media, e lo stesso colpo neutro gli fa più male del Drago medio', () => {
    const data = { stats: null, sets: null, formatId: 'ou' as const };
    expect(typeAverage('Bug', data).def).toBeLessThan(typeAverage('Rock', data).def);
    const targets = coverageTargets(noMeta);
    const slam = set('Garchomp', '', 'Rough Skin', ['Body Slam'], 'Adamant', { atk: 252 });
    const bug = targets.find(t => t.label === 'Bug')!.set;
    const dragon = targets.find(t => t.label === 'Dragon')!.set;
    expect(bestHit(slam, bug)!.expected).toBeGreaterThan(bestHit(slam, dragon)!.expected);
  });
});

describe('forme doppie nelle medie', () => {
  it('le forme con gli stessi tipi e statistiche contano una volta: un Pikachu solo; quelle diverse restano', () => {
    const format = { ...DEFAULT_FORMAT, formatId: 'ou' as const };
    const names = (list: { baseSpecies: string }[], base: string) => list.filter(s => s.baseSpecies === base).length;
    const all = dexPool(format), one = distinctPool(format);
    expect(names(all, 'Pikachu')).toBeGreaterThan(10);
    expect(names(one, 'Pikachu')).toBe(1);
    // Stesse statistiche ma tipi diversi: ognuna conta nel suo tipo
    expect(names(one, 'Silvally')).toBe(names(all, 'Silvally'));
    expect(names(one, 'Rotom')).toBe(names(all, 'Rotom'));
    expect(typeAverage('Electric', { stats: null, sets: null, formatId: 'ou' })).toEqual({ hp: 76, def: 78, spd: 81 });
  });
});
