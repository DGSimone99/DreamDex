import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { outspeedShare, poolMedian, poolSpecies, speedPool, speedTier } from '../../src/engine/speed';
import { statusPool } from '../../src/engine/subRoles';
import type { SpeciesStats, StatsData } from '../../src/engine/stats';
import { fixtureData } from '../fixtures/data';

const entry = (usage: number, spread: string, items: Record<string, number>, abilities: Record<string, number> = {}): SpeciesStats => ({
  usage, count: 100, abilities, items, moves: {}, teraTypes: {}, spreads: { [spread]: 0.5 }, teammates: {}, checks: {},
});
const statsOf = (pokemon: StatsData['pokemon']): StatsData => ({ meta: { month: 'm', cutoff: 1, battles: 1 }, pokemon });
const dataOf = (pokemon: StatsData['pokemon']): EngineData => ({ stats: statsOf(pokemon), sets: {} });

const data = dataOf({
  'Landorus-Therian': entry(0.4, 'Jolly:0/252/4/0/0/252', { rockyhelmet: 0.5, choicescarf: 0.3 }), // 91 base → 309, Sciarpa 463
  'Iron Valiant': entry(0.3, 'Timid:0/0/0/252/4/252', { boosterenergy: 0.6, choicespecs: 0.3 }, { quarkdrive: 0.9 }), // 364, Booster 546
  'Great Tusk': entry(0.25, 'Jolly:0/252/4/0/0/252', { boosterenergy: 0.5 }, { protosynthesis: 1 }), // l'Attacco è più alto: niente boost
  Rillaboom: entry(0.2, 'Adamant:0/252/0/0/4/252', { choicescarf: 0.85 }), // 85 → 269, Sciarpa 403
  Gholdengo: entry(0.15, 'Timid:0/0/0/252/4/252', { choicescarf: 0.1, airballoon: 0.6 }), // 84 → 293
  Kingambit: entry(0.1, 'Adamant:252/252/0/0/4/0', {}), // senza strumenti nelle statistiche
});
const byName = (name: string) => speedPool(data).filter(r => r.species === name);

describe('gruppo della velocità: Sciarpa e Booster come due versioni della stessa specie', () => {
  it('Landorus-T con la Sciarpa al 30%: senza (peso 0,7) e con (peso 0,3)', () => {
    const lando = byName('Landorus-Therian');
    expect(lando.map(r => ({ scarf: r.scarf, weight: r.weight, value: r.value }))).toEqual([
      { scarf: false, weight: 0.7, value: 309 },
      { scarf: true, weight: 0.3, value: 463 },
    ]);
  });

  it('Iron Valiant con la Booster Energy al 60%: senza (0,4) e col boost ×1,5 (0,6)', () => {
    const valiant = byName('Iron Valiant');
    expect(valiant.map(r => ({ booster: !!r.booster, weight: r.weight, value: r.value }))).toEqual([
      { booster: false, weight: 0.4, value: 364 },
      { booster: true, weight: 0.6, value: 546 },
    ]);
    expect(valiant.every(r => !r.scarf)).toBe(true);
  });

  it('Great Tusk con la Booster: una sola versione, perché l\'Attacco è la statistica più alta', () => {
    const tusk = byName('Great Tusk');
    expect(tusk).toHaveLength(1);
    expect(tusk[0].booster).toBeFalsy();
    expect(tusk[0].weight).toBe(1);
  });

  it('quota vera, senza soglie: Sciarpa all\'85% e al 10% fanno due versioni; senza strumenti: una versione', () => {
    expect(byName('Rillaboom').map(r => ({ scarf: r.scarf, weight: r.weight, value: r.value }))).toEqual([{ scarf: false, weight: 0.15000000000000002, value: 269 }, { scarf: true, weight: 0.85, value: 403 }]);
    expect(byName('Gholdengo').map(r => ({ scarf: r.scarf, weight: r.weight, value: r.value }))).toEqual([{ scarf: false, weight: 0.9, value: 293 }, { scarf: true, weight: 0.1, value: 439 }]);
    expect(byName('Kingambit').map(r => ({ scarf: r.scarf, weight: r.weight }))).toEqual([{ scarf: false, weight: 1 }]);
  });

  it('la quota superata pesa le versioni: tra 309 e 463 si supera il 70% di Landorus', () => {
    expect(outspeedShare(400, byName('Landorus-Therian'), 'Garchomp')).toBeCloseTo(0.7);
    expect(outspeedShare(500, byName('Landorus-Therian'), 'Garchomp')).toBeCloseTo(1);
    expect(outspeedShare(463, byName('Landorus-Therian'), 'Garchomp')).toBeCloseTo(0.7 + 0.15);
  });

  it('il totale dei rivali e le specie del gruppo contano le specie, non le versioni', () => {
    const garchomp: TeamSet = { ...emptySet('Garchomp'), nature: 'Jolly', evs: { spe: 252 } };
    expect(speedPool(data).length).toBe(10);
    expect(speedTier(garchomp, data)!.total).toBe(6);
    expect(poolSpecies(data)).toEqual(['Landorus-Therian', 'Iron Valiant', 'Great Tusk', 'Rillaboom', 'Gholdengo', 'Kingambit']);
    const status = statusPool(data);
    expect(status.map(r => r.species)).toEqual(poolSpecies(data));
  });

  it('la mediana del gruppo pesa le versioni', () => {
    // Gholdengo da solo con la Sciarpa al 30%: 293 (peso 0,7) e 439 (0,3): la mediana è 293, non la più veloce delle due
    const single = dataOf({ Gholdengo: entry(0.5, 'Timid:0/0/0/252/4/252', { choicescarf: 0.3, airballoon: 0.5 }) });
    expect(speedPool(single).map(r => r.value)).toEqual([293, 439]);
    expect(poolMedian(single)).toBe(293);
  });

  it('una voce delle statistiche senza strumenti né spread (dati di riserva): una versione, peso 1, niente errori', () => {
    const bare = { usage: 0.3, count: 10, abilities: {}, moves: {}, teraTypes: {}, teammates: {}, checks: {} } as unknown as SpeciesStats;
    const d = dataOf({ Garchomp: bare, Gholdengo: entry(0.2, 'Timid:0/0/0/252/4/252', { choicescarf: 0.3 }) });
    const pool = speedPool(d);
    const chomp = pool.filter(r => r.species === 'Garchomp');
    expect(chomp).toHaveLength(1);
    expect(chomp[0].weight).toBe(1);
    expect(chomp[0].scarf).toBe(false);
    expect(Number.isFinite(chomp[0].value)).toBe(true);
    expect(pool.filter(r => r.species === 'Gholdengo')).toHaveLength(2);
  });

  it('senza meta: una versione per specie, peso 1, nessun Booster', () => {
    const pool = speedPool({ stats: null, sets: null });
    expect(pool.length).toBeGreaterThan(20);
    expect(pool.every(r => r.weight === 1 && !r.booster && !r.scarf)).toBe(true);
  });

  it('Sciarpa al 100%: una sola versione, con la Sciarpa', () => {
    const d = dataOf({ Rillaboom: entry(0.2, 'Adamant:0/252/0/0/4/252', { choicescarf: 1 }) });
    expect(speedPool(d).map(r => ({ scarf: r.scarf, weight: r.weight }))).toEqual([{ scarf: true, weight: 1 }]);
  });

  it('il gruppo sono tutti i completamente evoluti delle statistiche, non solo i più usati: Chansey no', () => {
    const many = Object.fromEntries(['Garchomp', 'Gholdengo', 'Kingambit', 'Rillaboom', 'Dragapult', 'Toxapex', 'Corviknight', 'Ferrothorn', 'Clefable', 'Heatran',
      'Tyranitar', 'Excadrill', 'Slowbro', 'Skarmory', 'Blissey', 'Chansey', 'Hippowdon', 'Gliscor', 'Zapdos', 'Moltres', 'Tornadus-Therian', 'Rotom-Wash',
      'Volcarona', 'Dragonite', 'Gyarados', 'Azumarill', 'Scizor', 'Magnezone', 'Weavile', 'Hawlucha', 'Serperior', 'Primarina', 'Hatterene', 'Mimikyu',
      'Lucario', 'Tapu Koko', 'Tapu Lele', 'Tapu Fini', 'Tapu Bulu', 'Victini', 'Jirachi', 'Celebi', 'Mew', 'Latios', 'Latias'].map((n, i) => [n, entry(0.5 - i / 100, 'Hardy:0/0/0/0/0/0', {})]));
    const d = dataOf(many);
    expect(poolSpecies(d)).toHaveLength(44);
    expect(poolSpecies(d)).not.toContain('Chansey');
  });

  it('chi non ha statistiche nel formato entra con quelle di un altro formato, dopo i più usati; chi non ne ha da nessuna parte no', () => {
    const other = (spread: string) => ({ ...entry(0.9, spread, {}), format: 'gen9nationaldexuu' });
    const own = dataOf({ Gholdengo: entry(0.1, 'Timid:0/0/0/252/4/252', {}) });
    const d: EngineData = { ...own, fallbackStats: {
      Gholdengo: other('Modest:252/0/0/252/4/0'), Arcanine: other('Impish:252/0/252/0/4/0'), Growlithe: other('Jolly:0/252/0/0/4/252'),
      Pikachu: other('Jolly:0/252/0/0/4/252'), 'Silvally-Fire': other('Jolly:0/252/0/0/4/252'), 'Silvally-Water': other('Jolly:0/252/0/0/4/252'),
    } };
    const pool = speedPool(d), names = pool.map(r => r.species);
    // Gholdengo col set del formato (293), Arcanine col suo vero, senza EV in Velocità; Growlithe e Pikachu si evolvono ancora
    expect(names.slice(0, 2)).toEqual(['Gholdengo', 'Arcanine']);
    expect(pool.slice(0, 2).map(r => r.value)).toEqual([293, 226]);
    expect(names).not.toContain('Growlithe');
    expect(names).not.toContain('Pikachu');
    // Le forme con le stesse statistiche contano una volta; la riserva che cambia rifà il gruppo
    expect(names.filter(n => n.startsWith('Silvally'))).toHaveLength(1);
    expect(speedPool(own).map(r => r.species)).toEqual(['Gholdengo']);
  });
});

describe('poolMedian', () => {
  it('è la Velocità a metà del gruppo, pesando le versioni con la Sciarpa', () => {
    const sorted = [...speedPool(fixtureData)].sort((a, b) => a.value - b.value);
    const half = sorted.reduce((acc, r) => acc + r.weight, 0) / 2;
    let cumulative = 0;
    const expected = sorted.find(r => (cumulative += r.weight) >= half)!.value;
    expect(poolMedian(fixtureData)).toBe(expected);
  });
});
