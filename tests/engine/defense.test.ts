import { describe, expect, it } from 'vitest';
import { bestHit } from '../../src/engine/damage';
import { DEPTH } from '../../src/engine/depth';
import { dummyAttacker, dummyStats, typedHits, teamDefense } from '../../src/engine/defense';
import { hazardRemover, sustainParts } from '../../src/engine/sustain';
import { holdCredit } from '../../src/engine/metaHold';
import type { TeamSet } from '../../src/engine/sets';
import { softScore } from '../../src/engine/scale';
import { fixtureData } from '../fixtures/data';
import { TYPES } from '../../src/engine/types';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: TeamSet['evs']): TeamSet =>
  ({ species, item, ability, moves, nature, evs });
/** La Difesa di un membro da solo. */
const alone = (member: TeamSet, data: Parameters<typeof teamDefense>[1]) => teamDefense([member], data).members[0];
const noStats = { stats: null, sets: null, formatId: 'ou' as const };
/** Recupero meno perdite per turno (in quota dei PS), dalle parti di `sustainParts`. */
const sustainability = (set: TeamSet) => {
  const parts = sustainParts(set);
  return parts.recovery - parts.rocks - parts.itemLoss;
};

describe('sustainability: recupero contro perdite per turno', () => {
  it('Boots e Magic Guard azzerano Stealth Rock; Magic Guard anche Life Orb', () => {
    const zard = set('Charizard', 'Leftovers', 'Blaze', ['Flamethrower'], 'Timid', { spa: 252 });
    expect(sustainability(zard)).toBeCloseTo(0.0625 - 0.5);
    expect(sustainability({ ...zard, item: 'Heavy-Duty Boots' })).toBeCloseTo(0);
    const clef = set('Clefable', 'Life Orb', 'Magic Guard', ['Moonblast', 'Moonlight'], 'Modest', { hp: 252, spa: 252 });
    expect(sustainability(clef)).toBeCloseTo(0.5);
  });

  it('con chi toglie gli hazard nel team la Stealth Rock pesa metà (e lo dice), Life Orb no', () => {
    const zard = set('Charizard', 'Life Orb', 'Blaze', ['Flamethrower'], 'Timid', { spa: 252 });
    const corv = set('Corviknight', 'Leftovers', 'Pressure', ['Defog', 'Roost'], 'Impish', { hp: 252, def: 252 });
    const remover = hazardRemover([zard, corv]);
    expect(remover).toBe('Defog (Corviknight)');
    expect(sustainParts(zard, remover)).toMatchObject({ rocks: 0.25, rocksHalvedBy: 'Defog (Corviknight)', itemLoss: 0.1 });
    expect(sustainParts(zard)).toMatchObject({ rocks: 0.5, rocksHalvedBy: null });
    expect(hazardRemover([zard])).toBeNull();
    // Chi non prende la Stealth Rock non ha niente da dimezzare
    expect(sustainParts({ ...zard, item: 'Heavy-Duty Boots' }, remover).rocksHalvedBy).toBeNull();
  });

  it('Sheer Force toglie il costo di Life Orb solo se una mossa ha effetti secondari', () => {
    const king = set('Nidoking', 'Life Orb', 'Sheer Force', ['Earth Power', 'Sludge Wave'], 'Timid', { spa: 252, spe: 252 });
    expect(sustainParts(king).itemLoss).toBe(0);
    expect(sustainParts({ ...king, moves: ['Earthquake', 'Stealth Rock'] }).itemLoss).toBeCloseTo(0.1);
  });

  it('gli strumenti che tolgono PS: Flame Orb e Toxic Orb (non a chi è immune allo stato), Sticky Barb, Black Sludge fuori dai Veleno', () => {
    const ursa = set('Ursaluna', 'Flame Orb', 'Guts', ['Facade', 'Headlong Rush'], 'Adamant', { atk: 252 });
    expect(sustainParts(ursa)).toMatchObject({ itemLoss: 0.0625, itemLossFrom: 'Flame Orb' });
    // Un Fuoco non si brucia, Magic Guard non prende danno
    expect(sustainParts({ ...ursa, species: 'Arcanine' }).itemLoss).toBe(0);
    expect(sustainParts({ ...ursa, ability: 'Magic Guard' }).itemLoss).toBe(0);
    const toxic = { ...ursa, item: 'Toxic Orb' };
    expect(sustainParts(toxic).itemLoss).toBeCloseTo(0.125);
    expect(sustainParts({ ...toxic, species: 'Corviknight' }).itemLoss).toBe(0);
    expect(sustainParts({ ...ursa, item: 'Sticky Barb' }).itemLoss).toBeCloseTo(0.0625);
    // Black Sludge: cura un Veleno, toglie PS agli altri
    expect(sustainParts({ ...ursa, item: 'Black Sludge' })).toMatchObject({ itemLoss: 0.125, recovery: 0 });
    expect(sustainParts({ ...ursa, species: 'Toxapex', item: 'Black Sludge' })).toMatchObject({ itemLoss: 0, recovery: 0.0625 });
  });

  it('Poison Heal cura solo con Toxic Orb (senza, il Pokémon non è avvelenato)', () => {
    const gliscor = set('Gliscor', 'Toxic Orb', 'Poison Heal', ['Earthquake', 'Protect'], 'Impish', { hp: 252, def: 252 });
    expect(sustainParts(gliscor)).toMatchObject({ sources: ['Poison Heal'], recovery: 0.125 });
    expect(sustainParts({ ...gliscor, item: 'Leftovers' })).toMatchObject({ sources: ['Leftovers'], recovery: 0.0625 });
  });

  it('Regenerator vale 0,33, in più della mossa di cura', () => {
    expect(sustainability(set('Slowbro', 'Heavy-Duty Boots', 'Regenerator', ['Slack Off', 'Scald'], 'Bold', { hp: 252, def: 252 }))).toBeCloseTo(0.5 + 0.33);
  });

  it('fonti nuove: Leech Seed e le mosse che assorbono un ottavo, Pain Split un quarto; conta la mossa migliore', () => {
    const ferro = set('Ferrothorn', 'Heavy-Duty Boots', 'Iron Barbs', ['Leech Seed', 'Power Whip', 'Stealth Rock'], 'Relaxed', { hp: 252, def: 252 });
    expect(sustainParts(ferro)).toMatchObject({ sources: ['Leech Seed'], recovery: 0.125 });
    const breloom = set('Breloom', 'Heavy-Duty Boots', 'Technician', ['Drain Punch', 'Mach Punch'], 'Jolly', { atk: 252 });
    expect(sustainParts(breloom)).toMatchObject({ sources: ['Drain Punch'], recovery: 0.125 });
    const giratina = set('Giratina', 'Heavy-Duty Boots', 'Pressure', ['Pain Split', 'Leech Seed'], 'Impish', { hp: 252, def: 252 });
    expect(sustainParts(giratina)).toMatchObject({ sources: ['Pain Split'], recovery: 0.25 });
  });

  it('Rain Dish e Dry Skin curano solo con la pioggia del team, Ice Body con la neve', () => {
    const ludi = set('Ludicolo', 'Heavy-Duty Boots', 'Rain Dish', ['Hydro Pump'], 'Modest', { spa: 252 });
    expect(sustainParts(ludi).recovery).toBe(0);
    expect(sustainParts(ludi, null, ['rain'])).toMatchObject({ sources: ['Rain Dish'], recovery: 0.0625 });
    const toxi = set('Toxicroak', 'Heavy-Duty Boots', 'Dry Skin', ['Drain Punch'], 'Adamant', { atk: 252 });
    expect(sustainParts(toxi, null, ['rain']).recovery).toBeCloseTo(0.125 + 0.125);
    const glalie = set('Glalie', 'Heavy-Duty Boots', 'Ice Body', ['Freeze-Dry'], 'Timid', { spa: 252 });
    expect(sustainParts(glalie, null, ['snow']).recovery).toBe(0.0625);
    expect(sustainParts(glalie, null, ['rain']).recovery).toBe(0);
  });
});

describe('memberDefense: quanti colpi di tipo regge (solo informazione)', () => {
  const blissey = set('Blissey', 'Heavy-Duty Boots', 'Natural Cure', ['Soft-Boiled', 'Seismic Toss'], 'Bold', { hp: 252, def: 252 });

  it('Regge = media dei 36 colpi (in piedi dopo tre colpi 1, KO al terzo 0,5); il valore è la media dei crediti', () => {
    const m = alone(blissey, noStats);
    const { bands, credits } = typedHits(blissey, noStats);
    const worth = { ohko: 0, two: 0, three: 0.5, four: 1 };
    expect(m.hold).toBe(Math.round(100 * bands.reduce((a, b) => a + worth[b], 0) / 36));
    expect(credits).toHaveLength(36);
    expect(m.value).toBe(Math.round(100 * credits.reduce((a, b) => a + b, 0) / 36));
    expect(m.metaHold).toBeNull();
  });

  it('Regge il meta: quota pesata per uso delle minacce che regge, non entra nel valore', () => {
    const m = alone(blissey, fixtureData);
    expect(m.metaHold!).toBeGreaterThanOrEqual(0);
    expect(m.metaHold!).toBeLessThanOrEqual(100);
    const plain = alone(blissey, { ...fixtureData, ignoreMeta: true });
    expect(plain.metaHold).toBeNull();
    expect(m.value).toBe(plain.value);
  });

  it('una specie sconosciuta non conta', () => {
    expect(teamDefense([set('Notamon', '', '', ['Tackle'], 'Hardy', {})], fixtureData).members).toEqual([]);
  });
});

const ORDER = ['ohko', 'two', 'three', 'four'];
describe('teamDefense: Coverage di tipi sui colpi', () => {
  const tusk = set('Great Tusk', 'Booster Energy', 'Protosynthesis', ['Headlong Rush', 'Rapid Spin'], 'Jolly', { atk: 252, spe: 252 });
  const toxapex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Recover', 'Haze', 'Surf'], 'Bold', { hp: 252, def: 252 });
  const corv = set('Corviknight', 'Leftovers', 'Pressure', ['Brave Bird', 'Defog', 'Roost'], 'Impish', { hp: 248, def: 168, spd: 92 });
  const team = [tusk, toxapex, corv];

  it('la Difesa è la Coverage tipi, col meta (area a sé) e senza', () => {
    const d = teamDefense(team, fixtureData);
    expect(d.value).toBe(d.coverageTypes.value);
    expect(teamDefense(team, { ...fixtureData, ignoreMeta: true }).value).toBe(d.value);
  });

  it('Coverage di tipi: per ogni tipo e lato la profondità 70/20/10 dei crediti, poi la media', () => {
    const d = teamDefense(team, noStats);
    const hits = team.map(m => typedHits(m, noStats, team).credits);
    const sideDepth = (k: number) => hits.map(h => h[k]).sort((a, b) => b - a).reduce((acc, x, i) => acc + (DEPTH[i] ?? 0) * x, 0);
    const depth = (c: number) => (sideDepth(2 * c) + sideDepth(2 * c + 1)) / 2;
    expect(d.coverageTypes.value).toBe(softScore(TYPES.reduce((acc, _, i) => acc + depth(i), 0) / 18));
    expect(d.coverageTypes.rows.map(r => r.level)).toEqual(TYPES.map((_, i) => Math.round(100 * depth(i))));
  });

  it('un muro fisico e uno speciale si completano: insieme valgono più di ognuno coi suoi due lati', () => {
    const blissey = set('Blissey', 'Leftovers', 'Natural Cure', ['Soft-Boiled'], 'Calm', { hp: 252, spd: 252 });
    const skarm = set('Skarmory', 'Leftovers', 'Sturdy', ['Roost'], 'Impish', { hp: 252, def: 252 });
    const d = teamDefense([blissey, skarm], noStats);
    const i = TYPES.indexOf('Dragon' as never);
    const [b, s] = [blissey, skarm].map(m => typedHits(m, noStats).credits);
    expect(b[2 * i + 1]).toBeGreaterThan(b[2 * i]);
    const both = (DEPTH[0] * Math.max(b[2 * i], s[2 * i]) + DEPTH[1] * Math.min(b[2 * i], s[2 * i]) + DEPTH[0] * Math.max(b[2 * i + 1], s[2 * i + 1]) + DEPTH[1] * Math.min(b[2 * i + 1], s[2 * i + 1])) / 2;
    expect(d.coverageTypes.rows[i].level).toBe(Math.round(100 * both));
  });

  it('scoperto: su un lato nessuno resta in piedi dopo due colpi; Regge = in piedi dopo tre colpi da tutti e due i lati', () => {
    const weavile = set('Weavile', 'Choice Band', 'Pressure', ['Triple Axel'], 'Jolly', { atk: 252, spe: 252 });
    for (const members of [[weavile], team]) {
      const d = teamDefense(members, noStats);
      const bands = members.map(m => typedHits(m, noStats, members).bands);
      d.coverageTypes.rows.forEach((row, i) => {
        const open = [0, 1].some(side => bands.every(b => ['ohko', 'two'].includes(b[2 * i + side])));
        expect(d.coverageTypes.weak.includes(row.type)).toBe(open);
        expect(row.heldBy).toEqual(members.filter((_, m) => bands[m][2 * i] === 'four' && bands[m][2 * i + 1] === 'four').map(m => m.species));
      });
    }
    expect(teamDefense([weavile], noStats).coverageTypes.weak.length).toBeGreaterThan(0);
    expect(teamDefense(team, noStats).coverageTypes.rows.find(r => r.type === 'Ground')!.heldBy).toContain('Corviknight');
  });

  it('per ogni membro e tipo: il danno del lato peggiore e i due lati', () => {
    const d = teamDefense(team, noStats);
    expect(d.typed).toHaveLength(3);
    const { held, bands } = typedHits(toxapex, noStats, team);
    const i = TYPES.indexOf('Ground' as never);
    expect(d.typed[1].cells[i]).toEqual({
      pct: Math.floor(100 * Math.max(held[2 * i], held[2 * i + 1])), physical: Math.floor(100 * held[2 * i]), special: Math.floor(100 * held[2 * i + 1]),
      band: [bands[2 * i], bands[2 * i + 1]].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0], physicalBand: bands[2 * i], specialBand: bands[2 * i + 1],
    });
  });

  it('un membro sconosciuto si salta; un membro solo: niente NaN; la Robustezza non c\'è più', () => {
    const notamon = set('Notamon', '', '', ['Tackle'], 'Hardy', {});
    expect(teamDefense([toxapex, notamon], noStats).value).toBe(teamDefense([toxapex], noStats).value);
    const one = teamDefense([toxapex], noStats);
    expect(Number.isNaN(one.value)).toBe(false);
    for (const key of ['robustness', 'physical', 'special', 'matrix']) expect(key in one).toBe(false);
  });

});

describe('mossa di cura con la Choice', () => {
  const credits = (item: string, ...moves: string[]) =>
    typedHits(set('Slowbro', item, 'Own Tempo', ['Surf', ...moves], 'Bold', { hp: 252, def: 252 }), noStats).credits;
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

  it('cura una volta sola: più di niente, meno di chi non è bloccato', () => {
    const locked = sum(credits('Choice Scarf', 'Slack Off'));
    expect(locked).toBeGreaterThan(sum(credits('Choice Scarf')));
    expect(locked).toBeLessThan(sum(credits('', 'Slack Off')));
  });

  it('con Trick la Choice passa all\'avversario: cura come senza', () => {
    expect(credits('Choice Scarf', 'Slack Off', 'Trick')).toEqual(credits('', 'Slack Off', 'Trick'));
  });
});

describe('attaccante finto e colpi per tipo', () => {
  const natdex = { stats: null, sets: null, formatId: 'ou' as const };
  const gen9 = { stats: null, sets: null, formatId: 'gen9ou' as const };
  const idx = (type: string, special = false) => 2 * TYPES.indexOf(type as never) + (special ? 1 : 0);

  it("l'attaccante finto ha l'Attacco medio del quarto più forte del suo tipo (in Gen 9 senza Mega)", () => {
    // National Dex: Drago speciale forte (~151), Lotta speciale debole (~114), Lotta fisico forte (~144)
    expect(Math.abs(dummyAttacker(natdex, 'spa', 'Dragon').baseStats!.spa! - 151)).toBeLessThanOrEqual(4);
    expect(Math.abs(dummyAttacker(natdex, 'spa', 'Fighting').baseStats!.spa! - 114)).toBeLessThanOrEqual(4);
    expect(Math.abs(dummyAttacker(natdex, 'atk', 'Fighting').baseStats!.atk! - 144)).toBeLessThanOrEqual(4);
    expect(dummyAttacker(natdex, 'spa', 'Dragon').baseStats!.spa!).toBeGreaterThan(dummyAttacker(natdex, 'spa', 'Fighting').baseStats!.spa!);
    expect(dummyAttacker(gen9, 'spa', 'Dragon').baseStats!.spa!).toBeLessThanOrEqual(dummyAttacker(natdex, 'spa', 'Dragon').baseStats!.spa!);
    expect(dummyAttacker(natdex, 'atk', 'Fire').types).toEqual(['Fire']);
  });

  it("dummyStats dà alla guida le stesse statistiche dell'attaccante finto del tipo", () => {
    for (const data of [natdex, gen9]) {
      for (const type of ['Water', 'Dragon', 'Bug']) {
        expect(dummyStats(data.formatId, type)).toEqual({ atk: dummyAttacker(data, 'atk', type).baseStats!.atk!, spa: dummyAttacker(data, 'spa', type).baseStats!.spa! });
      }
    }
  });

  it('36 colpi: Blissey regge meglio lo speciale; Levitate e Flash Fire annullano Terra e Fuoco', () => {
    const blissey = set('Blissey', 'Heavy-Duty Boots', 'Natural Cure', ['Soft-Boiled'], 'Bold', { hp: 252, def: 252 });
    const b = typedHits(blissey, natdex).held;
    expect(b).toHaveLength(36);
    expect(b[idx('Normal', true)]).toBeLessThan(b[idx('Normal')]);
    const rotom = set('Rotom-Wash', 'Leftovers', 'Levitate', ['Volt Switch'], 'Bold', { hp: 252, def: 252 });
    expect(typedHits(rotom, natdex).held[idx('Ground')]).toBe(0);
    const heatran = set('Heatran', 'Leftovers', 'Flash Fire', ['Magma Storm'], 'Calm', { hp: 252, spd: 252 });
    expect(typedHits(heatran, natdex).held[idx('Fire', true)]).toBe(0);
    const chomp = set('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake'], 'Jolly', { atk: 252, spe: 252 });
    expect(typedHits(chomp, natdex).held[idx('Ground')]).toBeLessThan(typedHits(heatran, natdex).held[idx('Ground')]);
  });

  it('la danza difensiva si gioca nei tre turni: Iron Defense fa valere di più i colpi fisici, il danno mostrato resta quello del primo', () => {
    const corv = set('Corviknight', 'Leftovers', 'Pressure', ['Body Press', 'Iron Defense'], 'Impish', { hp: 252, def: 252 });
    const withSetup = typedHits(corv, natdex), noSetup = typedHits({ ...corv, moves: ['Body Press'] }, natdex);
    expect(withSetup.credits[idx('Fighting')]).toBeGreaterThan(noSetup.credits[idx('Fighting')]);
    expect(withSetup.credits[idx('Fighting', true)]).toBe(noSetup.credits[idx('Fighting', true)]);
    expect(withSetup.held).toEqual(noSetup.held);
  });

  it('credito del colpo solo (minacce del meta): pieno sotto un terzo, metà sotto la metà, niente da lì in su', () => {
    expect([0, 0.33, 1 / 3, 0.49, 0.5, 1].map(holdCredit)).toEqual([1, 1, 0.5, 0.5, 0, 0]);
  });
});

describe('Wonder Guard sui colpi di tipo', () => {
  it('Shedinja regge tutti i colpi non super efficaci e va KO solo con Fuoco, Volante, Roccia, Spettro e Buio', () => {
    const natdex = { stats: null, sets: null, formatId: 'ou' as const };
    const shedinja = set('Shedinja', 'Focus Sash', 'Wonder Guard', ['Shadow Sneak'], 'Adamant', { atk: 252 });
    const { held } = typedHits(shedinja, natdex);
    const at = (type: string) => held[2 * TYPES.indexOf(type as never)];
    expect(at('Normal')).toBe(0);
    expect(at('Water')).toBe(0);
    expect(at('Fire')).toBe(1);
    expect(at('Ghost')).toBe(1);
  });
});

describe("Tera Shell nella Difesa e nell'Offesa", () => {
  it('Terapagos-Terastal: Tera Shell vale pieno a PS pieni, regge più che senza ma sotto il 100%', () => {
    const tera = set('Terapagos-Terastal', 'Leftovers', 'Tera Shell', ['Tera Starstorm', 'Calm Mind', 'Rapid Spin', 'Rest'], 'Bold', { hp: 252, def: 252, spa: 4 });
    const plain = { ...tera, ability: 'Pressure' };
    // Col nome base è la stessa cosa (Tera Shift lo porta subito in forma Terastal)
    expect(typedHits({ ...tera, species: 'Terapagos', ability: 'Tera Shift' }, fixtureData)).toEqual(typedHits(tera, fixtureData));
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    expect(sum(typedHits(tera, fixtureData).held)).toBeLessThan(sum(typedHits(plain, fixtureData).held));
    const d = alone(tera, fixtureData);
    expect(d.hold).toBeLessThan(100);
    expect(d.metaHold!).toBeLessThan(100);
  });

  it("come bersaglio dell'Offesa Tera Shell toglie un quarto del suo effetto (senza recupero)", () => {
    const tera = set('Terapagos', 'Leftovers', 'Tera Shift', ['Tera Starstorm'], 'Bold', { hp: 252, def: 252 });
    const ghold = set('Gholdengo', 'Choice Specs', 'Good as Gold', ['Focus Blast'], 'Modest', { spa: 252, spe: 252 });
    const on = bestHit(ghold, tera)!.expected;
    const off = bestHit(ghold, { ...tera, species: 'Terapagos-Terastal', ability: 'Pressure' })!.expected;
    expect(on).toBeLessThan(off);
    expect(on).toBeGreaterThan(0.7 * off);
  });
});
