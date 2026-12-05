import { describe, expect, it } from 'vitest';
import { Generations, Move } from '@smogon/calc';
import { bestHit } from '../../src/engine/damage';
import type { TeamSet } from '../../src/engine/sets';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: TeamSet['evs'], extra: Partial<TeamSet> = {}): TeamSet =>
  ({ species, item, ability, moves, nature, evs, ...extra });

const toxapex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Recover'], 'Bold', { hp: 252, def: 252 });
const lopunny = set('Lopunny', 'Lopunnite', 'Limber', ['Close Combat'], 'Jolly', { atk: 252, spe: 252 });

describe('bestHit', () => {
  it('Close Combat di Mega Lopunny su Toxapex difensivo: tra il 15% e il 25%', () => {
    const hit = bestHit(lopunny, toxapex)!;
    expect(hit.move).toBe('Close Combat');
    expect(hit.expected).toBeGreaterThan(0.15);
    expect(hit.expected).toBeLessThan(0.25);
  });

  it('Body Press usa la Difesa: dopo Iron Defense fa più danno', () => {
    const corv = set('Corviknight', 'Leftovers', 'Pressure', ['Body Press', 'Iron Defense'], 'Impish', { hp: 252, def: 252 });
    expect(bestHit(corv, toxapex, { boosts: { def: 2 } })!.expected).toBeGreaterThan(bestHit(corv, toxapex)!.expected);
  });

  it('Eruption, Water Spout, Dragon Energy: ×0,625 sul danno medio e sul minimo (piene solo a PS pieni), il massimo pieno', () => {
    const heatran = set('Heatran', 'Leftovers', 'Flash Fire', ['Eruption'], 'Modest', { hp: 252, spa: 252 });
    const eruption = bestHit(heatran, toxapex)!;
    const flamethrower = bestHit({ ...heatran, moves: ['Flamethrower'] }, toxapex)!;
    // Flamethrower: la media sta poco sotto il massimo (tiri 85–100%); Eruption scende a circa 0,625 di quel rapporto
    expect(flamethrower.expected / flamethrower.max).toBeGreaterThan(0.85);
    expect(eruption.expected / eruption.max).toBeGreaterThan(0.5);
    expect(eruption.expected / eruption.max).toBeLessThan(0.62);
    // Il massimo resta quello di 150 contro 90 di potenza
    expect(eruption.max / flamethrower.max).toBeGreaterThan(1.5);
    const kyogre = set('Kyogre', 'Choice Specs', 'Drizzle', ['Water Spout'], 'Modest', { spa: 252, spe: 252 });
    const spout = bestHit(kyogre, lopunny)!;
    expect(spout.expected / spout.max).toBeLessThan(0.62);
  });

  it('solo mosse di stato: nessun colpo', () => {
    expect(bestHit(set('Blissey', 'Heavy-Duty Boots', 'Natural Cure', ['Soft-Boiled', 'Toxic'], 'Bold', { hp: 252, def: 252 }), toxapex)).toBeNull();
  });

  it('il Tera dichiarato conta solo se richiesto', () => {
    const gambit = set('Kingambit', 'Leftovers', 'Supreme Overlord', ['Kowtow Cleave'], 'Adamant', { hp: 252, atk: 252 }, { teraType: 'Dark' });
    expect(bestHit(gambit, toxapex, { tera: true })!.expected).toBeGreaterThan(bestHit(gambit, toxapex)!.expected);
  });

  it('la mossa Z solo se richiesta e se il cristallo è del tipo di una mossa', () => {
    const kyurem = set('Kyurem', 'Groundium Z', 'Pressure', ['Earth Power'], 'Timid', { spa: 252, spe: 252 });
    expect(bestHit(kyurem, toxapex, { z: true })!.expected).toBeGreaterThan(bestHit(kyurem, toxapex, { z: false })!.expected);
    const normal = { ...kyurem, item: 'Normalium Z' };
    expect(bestHit(normal, toxapex, { z: true })!.expected).toBe(bestHit(normal, toxapex, { z: false })!.expected);
  });

  it('il meteo passa al calcolo: la pioggia alza l\'Acqua e abbassa il Fuoco', () => {
    const water = set('Barraskewda', 'Choice Band', 'Swift Swim', ['Liquidation'], 'Adamant', { atk: 252, spe: 252 });
    const fire = set('Heatran', 'Leftovers', 'Flash Fire', ['Magma Storm'], 'Modest', { spa: 252, spe: 252 });
    const target = set('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake'], 'Jolly', { hp: 252 });
    expect(bestHit(water, target, { conditions: ['rain'] })!.expected).toBeGreaterThan(bestHit(water, target)!.expected);
    expect(bestHit(fire, target, { conditions: ['rain'] })!.expected).toBeLessThan(bestHit(fire, target)!.expected);
  });

  it('Sheer Cold pesa la sua precisione del 30%', () => {
    const lapras = set('Lapras', 'Leftovers', 'Water Absorb', ['Sheer Cold'], 'Modest', { spa: 252 });
    const hit = bestHit(lapras, toxapex)!;
    expect(hit.expected).toBeLessThanOrEqual(0.31);
    expect(hit.min).toBeGreaterThanOrEqual(1);
  });

  it('Choice Band e Specs valgono il loro ×1,5 pieno: il blocco si paga con la mossa sola, non sul danno', () => {
    const chomp = set('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake'], 'Adamant', { atk: 252 });
    const target = set('Heatran', 'Leftovers', 'Flash Fire', ['Magma Storm'], 'Calm', { hp: 252, spd: 252 });
    const plain = bestHit(chomp, target)!;
    const band = bestHit({ ...chomp, item: 'Choice Band' }, target)!;
    expect(band.expected / plain.expected).toBeCloseTo(1.5, 1);
  });

  it('una specie sconosciuta non rompe il calcolo', () => {
    expect(bestHit(set('Notamon', '', '', ['Tackle'], 'Hardy', {}), toxapex)).toBeNull();
  });

  describe('abilità, strumento ed EV contano da tutte e due le parti', () => {
    const chomp = set('Garchomp', '', 'Rough Skin', ['Earthquake'], 'Adamant', { atk: 252 });
    const target = set('Heatran', 'Leftovers', 'Flash Fire', ['Magma Storm'], 'Calm', { hp: 252, spd: 252 });
    it('attaccante: Choice Band, Huge Power, EV e natura', () => {
      expect(bestHit({ ...chomp, item: 'Choice Band' }, target)!.expected).toBeGreaterThan(bestHit(chomp, target)!.expected);
      const azu = set('Azumarill', 'Choice Band', 'Huge Power', ['Play Rough'], 'Adamant', { hp: 252, atk: 252 });
      expect(bestHit(azu, target)!.expected).toBeGreaterThan(bestHit({ ...azu, ability: 'Sap Sipper' }, target)!.expected);
      expect(bestHit(chomp, target)!.expected).toBeGreaterThan(bestHit({ ...chomp, nature: 'Modest', evs: {} }, target)!.expected);
    });
    it('difensore: Assault Vest, Multiscale, EV e natura', () => {
      const specs = set('Kingdra', 'Choice Specs', 'Swift Swim', ['Draco Meteor'], 'Modest', { spa: 252 });
      const tank = set('Ting-Lu', 'Leftovers', 'Vessel of Ruin', ['Earthquake'], 'Careful', { hp: 252, spd: 252 });
      expect(bestHit(specs, { ...tank, item: 'Assault Vest' })!.expected).toBeLessThan(bestHit(specs, tank)!.expected);
      const nite = set('Dragonite', 'Heavy-Duty Boots', 'Multiscale', ['Extreme Speed'], 'Adamant', { hp: 252 });
      expect(bestHit(specs, nite)!.expected).toBeLessThan(bestHit(specs, { ...nite, ability: 'Inner Focus' })!.expected);
      expect(bestHit(chomp, { ...target, nature: 'Bold', evs: { hp: 252, def: 252 } })!.expected)
        .toBeLessThan(bestHit(chomp, { ...target, nature: 'Modest', evs: {} })!.expected);
    });
  });
});

describe('mosse multicolpo e Parental Bond', () => {
  const toxapex = { species: 'Toxapex', item: 'Black Sludge', ability: 'Regenerator', moves: ['Recover'], nature: 'Bold', evs: { hp: 252, def: 252 } };
  it('Icicle Spear con Skill Link somma i colpi', () => {
    const cloyster = { species: 'Cloyster', item: 'Focus Sash', ability: 'Skill Link', moves: ['Icicle Spear'], nature: 'Jolly', evs: { atk: 252, spe: 252 } };
    // 5 colpi da circa il 3% l'uno contro Toxapex difensivo; con 3 colpi sarebbe sotto il 10%
    expect(bestHit(cloyster, toxapex)!.expected).toBeGreaterThan(0.14);
  });
  it('Mega Kangaskhan con Parental Bond fa più danno di Kangaskhan', () => {
    const kanga = { species: 'Kangaskhan', item: 'Life Orb', ability: 'Scrappy', moves: ['Double-Edge'], nature: 'Adamant', evs: { atk: 252, spe: 252 } };
    expect(bestHit({ ...kanga, item: 'Kangaskhanite' }, toxapex)!.expected).toBeGreaterThan(bestHit({ ...kanga, item: 'Leftovers' }, toxapex)!.expected);
  });
});

describe('mosse a due turni', () => {
  const leafeon = { species: 'Leafeon', item: 'Life Orb', ability: 'Chlorophyll', moves: ['Solar Blade'], nature: 'Adamant', evs: { atk: 252, spe: 252 } };
  const target = { species: 'Terapagos', item: 'Leftovers', ability: 'Tera Shift', moves: [], nature: 'Calm', evs: { hp: 252, spd: 252 } };
  it('senza sole Solar Blade carica un turno: vale metà danno', () => {
    const plain = bestHit(leafeon, target)!;
    const sun = bestHit(leafeon, target, { conditions: ['sun'] })!;
    // Al sole è immediata (e non dimezzata); senza sole conta metà
    expect(plain.expected).toBeLessThan(sun.expected * 0.6);
  });
});

describe('correzioni della revisione finale', () => {
  const steel = { species: 'Heatran', item: 'Leftovers', ability: 'Flash Fire', moves: [], nature: 'Calm', evs: { hp: 252, spd: 252 } };
  it('Aegislash e le forme estetiche si calcolano (attacca in Blade, difende in Shield)', () => {
    const aegis = { species: 'Aegislash', item: 'Leftovers', ability: 'Stance Change', moves: ['Shadow Ball'], nature: 'Modest', evs: { spa: 252 } };
    expect(bestHit(aegis, steel)).not.toBeNull();
    const garchomp = { species: 'Garchomp', item: '', ability: 'Rough Skin', moves: ['Earthquake'], nature: 'Adamant', evs: { atk: 252 } };
    expect(bestHit(garchomp, { ...aegis, moves: [] })).not.toBeNull();
    expect(bestHit(garchomp, { ...steel, species: 'Gastrodon-East', ability: 'Storm Drain' })).not.toBeNull();
  });

  it('il superefficace usa il tipo vero della mossa: Pixilate, Ivy Cudgel, Freeze-Dry, Tera Blast', () => {
    const dragon = { species: 'Dragonite', item: 'Heavy-Duty Boots', ability: 'Multiscale', moves: [], nature: 'Adamant', evs: { hp: 252 } };
    const sylveon = { species: 'Sylveon', item: 'Choice Specs', ability: 'Pixilate', moves: ['Hyper Voice'], nature: 'Modest', evs: { spa: 252 } };
    expect(bestHit(sylveon, dragon, { superEffectiveOnly: true })).not.toBeNull();
    const ogerpon = { species: 'Ogerpon-Wellspring', item: 'Wellspring Mask', ability: 'Water Absorb', moves: ['Ivy Cudgel'], nature: 'Jolly', evs: { atk: 252 } };
    expect(bestHit(ogerpon, steel, { superEffectiveOnly: true })).not.toBeNull();
    const lapras = { species: 'Lapras', item: 'Leftovers', ability: 'Water Absorb', moves: ['Freeze-Dry'], nature: 'Modest', evs: { spa: 252 } };
    const swampert = { species: 'Swampert', item: 'Leftovers', ability: 'Torrent', moves: [], nature: 'Relaxed', evs: { hp: 252, def: 252 } };
    expect(bestHit(lapras, swampert, { superEffectiveOnly: true })).not.toBeNull();
    // Un colpo neutro resta escluso
    expect(bestHit({ ...sylveon, ability: 'Cute Charm' }, dragon, { superEffectiveOnly: true })).toBeNull();
  });
});

describe('Loaded Dice', () => {
  const chomp = (item: string, moves: string[]) => set('Garchomp', item, 'Rough Skin', moves, 'Jolly', { atk: 252, spe: 252 });
  const target = set('Blissey', '', 'Natural Cure', [], 'Bold', { hp: 252, def: 252 });
  it('Scale Shot con Loaded Dice fa 4,5 colpi medi (fra 3 e 5 colpi, tre quarti della differenza)', () => {
    const three = bestHit(chomp('', ['Scale Shot']), target)!.expected;
    const dice = bestHit(chomp('Loaded Dice', ['Scale Shot']), target)!.expected;
    expect(dice / three).toBeCloseTo(1.5, 1);
  });
  it('una mossa a colpo singolo non cambia con Loaded Dice', () => {
    expect(bestHit(chomp('Loaded Dice', ['Earthquake']), target)!.expected)
      .toBeCloseTo(bestHit(chomp('', ['Earthquake']), target)!.expected, 5);
  });
  it('Population Bomb: senza Loaded Dice ogni colpo tira la precisione e la mossa si ferma al primo mancato', () => {
    const maus = (item: string) => set('Maushold', item, 'Technician', ['Population Bomb'], 'Jolly', { atk: 252, spe: 252 });
    expect(new Move(Generations.get(9), 'Population Bomb').hits).toBe(10);
    const dice = bestHit(maus('Loaded Dice'), target)!.expected;
    // 10 colpi al 90%: 0,9 + 0,9² + … + 0,9¹⁰ ≈ 5,86 colpi a segno. Con Loaded Dice da 4 a 10 colpi (7 in media) e la
    // precisione tirata una volta: 0,9 × 7 = 6,3
    const sum = Array.from({ length: 10 }, (_, k) => 0.9 ** (k + 1)).reduce((a, b) => a + b, 0);
    expect(bestHit(maus(''), target)!.expected).toBeCloseTo(dice * sum / 6.3, 2);
  });
  it('Triple Axel: il colpo k vale con probabilità 0,9^k; con Skill Link la precisione si tira una volta', () => {
    const weavile = (ability: string) => set('Weavile', 'Life Orb', ability, ['Triple Axel'], 'Jolly', { atk: 252, spe: 252 });
    const hit = bestHit(weavile('Pressure'), target)!;
    // Potenze 20 / 40 / 60: 0,9·20 + 0,81·40 + 0,729·60 ≈ 94 contro 0,9·120 = 108
    expect(hit.expected / hit.max).toBeLessThan(0.9 * 0.9);
  });
  it('con Skill Link Loaded Dice non cambia niente (sempre 5 colpi)', () => {
    const cinccino = (item: string) => set('Cinccino', item, 'Skill Link', ['Tail Slap'], 'Jolly', { atk: 252, spe: 252 });
    expect(bestHit(cinccino('Loaded Dice'), target)!.expected).toBeCloseTo(bestHit(cinccino(''), target)!.expected, 5);
  });
});

describe('Loaded Dice e Population Bomb', () => {
  it('con Loaded Dice Population Bomb non vale meno che senza strumento', () => {
    const target = set('Blissey', '', 'Natural Cure', [], 'Bold', { hp: 252, def: 252 });
    const maus = (item: string) => set('Maushold', item, 'Technician', ['Population Bomb'], 'Jolly', { atk: 252, spe: 252 });
    expect(bestHit(maus('Loaded Dice'), target)!.expected).toBeGreaterThanOrEqual(bestHit(maus(''), target)!.expected);
  });
});

describe("abilità che alzano una statistica all'ingresso (2026-11-30)", () => {
  const zamazenta = (ability: string, moves = ['Close Combat']) => set('Zamazenta', 'Leftovers', ability, moves, 'Jolly', { atk: 252, spe: 252 });
  const charizard = set('Charizard', 'Charizardite X', 'Blaze', ['Flare Blitz', 'Scald'], 'Jolly', { atk: 252, spe: 252 });

  it('Dauntless Shield: Zamazenta prende i colpi fisici con la Difesa su di un livello', () => {
    const plain = bestHit(charizard, zamazenta('Pressure'), { incoming: true })!.expected;
    const shield = bestHit(charizard, zamazenta('Dauntless Shield'), { incoming: true })!.expected;
    expect(shield / plain).toBeGreaterThan(0.62);
    expect(shield / plain).toBeLessThan(0.72);
  });

  it('Dauntless Shield non cambia i colpi speciali, e alza Body Press', () => {
    const special = set('Charizard', 'Charizardite Y', 'Blaze', ['Flamethrower'], 'Timid', { spa: 252, spe: 252 });
    expect(bestHit(special, zamazenta('Dauntless Shield'), { incoming: true })!.expected).toBeCloseTo(bestHit(special, zamazenta('Pressure'), { incoming: true })!.expected, 5);
    expect(bestHit(zamazenta('Dauntless Shield', ['Body Press']), toxapex)!.expected).toBeGreaterThan(bestHit(zamazenta('Pressure', ['Body Press']), toxapex)!.expected * 1.3);
  });
});
