import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { ClashSetup, SidePlan } from '../../src/engine/clashTypes';
import { clash, PAIR_TURNS, playClash } from '../../src/engine/pairClash';
import { emptySet, type TeamSet } from '../../src/engine/sets';

type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const special: Evs = { spa: 252, spe: 252, hp: 4 };
const bulky: Evs = { hp: 252, def: 128, spd: 128 };
const P = (target: SidePlan['target'], allyHit: SidePlan['allyHit'] = 'avoid', more: Partial<SidePlan> = {}): SidePlan => ({ target, allyHit, ...more });

const flutter = mk('Flutter Mane', 'Protosynthesis', ['Moonblast', 'Shadow Ball', 'Protect'], '', 'Timid', special);
const kingambit = mk('Kingambit', 'Defiant', ['Iron Head', 'Sucker Punch', 'Protect'], 'Black Glasses');
const dragonite = mk('Dragonite', 'Multiscale', ['Extreme Speed', 'Iron Head', 'Protect'], 'Choice Band');
const blissey = mk('Blissey', 'Natural Cure', ['Seismic Toss', 'Protect'], 'Leftovers', 'Bold', { hp: 252, def: 252, spd: 4 });
const chansey = mk('Chansey', 'Natural Cure', ['Seismic Toss', 'Protect'], 'Eviolite', 'Bold', { hp: 252, def: 252, spd: 4 });
const wall = mk('Cresselia', 'Levitate', ['Moonblast', 'Protect'], 'Leftovers', 'Bold', bulky);
const garchomp = mk('Garchomp', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Protect'], 'Life Orb', 'Jolly');
const tornadus = mk('Tornadus', 'Prankster', ['Bleakwind Storm', 'Protect'], '', 'Timid', special);
const heatran = mk('Heatran', 'Flash Fire', ['Heat Wave', 'Flash Cannon', 'Protect'], '', 'Modest', special);
const heatranBare = mk('Heatran', 'Flash Fire', ['Heat Wave', 'Flash Cannon'], '', 'Modest', special);
const incineroar = mk('Incineroar', 'Intimidate', ['Flare Blitz', 'Knock Off', 'Protect'], '', 'Adamant', bulky);
const incineroarBlaze = { ...incineroar, ability: 'Blaze' };
const pelipper = mk('Pelipper', 'Drizzle', ['Hurricane', 'Protect'], '', 'Modest', special);
const pelipperDry = { ...pelipper, ability: 'Keen Eye' };
const kingdra = mk('Kingdra', 'Sniper', ['Surf', 'Hydro Pump', 'Protect'], '', 'Modest', special);
const metagross = mk('Metagross', 'Clear Body', ['Meteor Mash', 'Protect'], '', 'Adamant', bulky);

const run = (setup: ClashSetup, mine = P('first'), foes = P('first')) => playClash(setup, mine, foes);
/** `a` fa meglio di `b` contro la minaccia: la manda KO prima, o le lascia meno vita. */
const quicker = (a: { turns: number; threatHp: number; stopped: boolean }, b: { turns: number; threatHp: number; stopped: boolean }) =>
  (a.stopped && !b.stopped) || (a.stopped === b.stopped && (a.stopped ? a.turns < b.turns : a.threatHp < b.threatHp));

describe('lo scontro due contro due: regole base', () => {
  it('due attaccanti forti puntano una minaccia fragile e la fermano perdendo meno di un membro', () => {
    const r = clash({ mine: [kingambit, dragonite], foes: [flutter, wall] });
    expect(r.stopped).toBe(true);
    expect(r.lost).toBeLessThan(1);
    expect(r.closer === 0 || r.closer === 1).toBe(true);
  });

  it('una coppia che non le fa niente ma resta in piedi la tiene a bada: il muro costa almeno mezzo membro (come nel singolo)', () => {
    const ghost = mk('Gengar', 'Cursed Body', ['Shadow Ball', 'Sludge Bomb', 'Protect'], '', 'Timid', special);
    const r = clash({ mine: [blissey, chansey], foes: [ghost, wall] });
    expect(r.stopped).toBe(true);
    expect(r.lost).toBeGreaterThanOrEqual(0.5);
    expect(r.turns).toBe(PAIR_TURNS);
  });

  it('puntare in due lo stesso bersaglio toglie alla minaccia più vita che dividersi', () => {
    const setup: ClashSetup = { mine: [kingambit, dragonite], foes: [metagross, wall] };
    const both = run(setup, P('first'), P('split')), second = run(setup, P('second'), P('split'));
    expect(quicker(both, second)).toBe(true);
  });

  it('una mossa ad area su due bersagli fa il 75% del danno che fa su uno solo', () => {
    const lone = run({ mine: [heatran, blissey], foes: [metagross, null] });
    const two = run({ mine: [heatran, blissey], foes: [metagross, wall] });
    expect(quicker(lone, two)).toBe(true);
  });

  it('Terremoto accanto a un compagno Volante: nessun piano per l\'area, e il compagno non perde vita', () => {
    const setup: ClashSetup = { mine: [garchomp, tornadus], foes: [blissey, null] };
    expect(plansOf(setup, 0).map(p => p.allyHit)).toEqual(['avoid']);
    const blisseyIdle = mk('Blissey', 'Natural Cure', ['Soft-Boiled'], '', 'Bold', bulky);
    const r = run({ mine: [garchomp, tornadus], foes: [blisseyIdle, null] });
    expect(r.hp[1]).toBe(1);
  });

  it('Terremoto accanto a un compagno a terra con Protect: usarlo, fargli male o evitarlo', () => {
    const idle = mk('Blissey', 'Natural Cure', ['Soft-Boiled'], '', 'Bold', bulky);
    const setup: ClashSetup = { mine: [garchomp, heatran], foes: [idle, null] };
    expect(plansOf(setup, 0).map(p => p.allyHit).sort()).toEqual(['avoid', 'hurt', 'use']);
    const use = run(setup, P('first', 'use')), hurt = run(setup, P('first', 'hurt')), avoid = run(setup, P('first', 'avoid'));
    expect(use.hp[1]).toBe(1);
    expect(hurt.hp[1]).toBeLessThan(1);
    expect(avoid.hp[1]).toBe(1);
  });

  it('niente piano "usarlo" se il compagno a terra non ha una mossa per proteggersi', () => {
    const idle = mk('Blissey', 'Natural Cure', ['Soft-Boiled'], '', 'Bold', bulky);
    expect(plansOf({ mine: [garchomp, heatranBare], foes: [idle, null] }, 0).map(p => p.allyHit).sort()).toEqual(['avoid', 'hurt']);
  });

  it('a pari velocità muove prima il lato del meta', () => {
    // due Flutter Mane uguali: chi muove prima manda KO l'altra (Shadow Ball è superefficace)
    const glass = mk('Flutter Mane', 'Protosynthesis', ['Shadow Ball'], 'Choice Specs', 'Timid', special);
    const idle = mk('Blissey', 'Natural Cure', ['Soft-Boiled'], '', 'Bold', bulky);
    const r = run({ mine: [glass, idle], foes: [glass, null] });
    expect(r.hp[0]).toBeLessThan(1);
    const again = run({ mine: [{ ...glass, item: 'Choice Scarf' }, idle], foes: [glass, null] });
    expect(again.threatHp).toBeLessThan(1);
  });

  it('Intimidate del compagno della minaccia abbassa i danni di un membro fisico', () => {
    const withIt = run({ mine: [garchomp, tornadus], foes: [blissey, incineroar] });
    const without = run({ mine: [garchomp, tornadus], foes: [blissey, incineroarBlaze] });
    expect(quicker(without, withIt)).toBe(true);
  });

  it('il meteo viene solo dai quattro in campo: la pioggia di Pelipper spinge l\'acqua del compagno', () => {
    const sponge = mk('Blissey', 'Natural Cure', ['Seismic Toss'], '', 'Calm', { hp: 252, spd: 252, def: 4 });
    const rain = run({ mine: [kingdra, pelipper], foes: [sponge, null] });
    const dry = run({ mine: [kingdra, pelipperDry], foes: [sponge, null] });
    expect(quicker(rain, dry)).toBe(true);
  });

  it('la minaccia da sola (senza compagno) gioca lo stesso e sceglie chi colpire', () => {
    const setup: ClashSetup = { mine: [kingambit, dragonite], foes: [flutter, null] };
    expect(plansOf(setup, 0)).toHaveLength(1);
    expect(plansOf(setup, 1).length).toBeGreaterThan(1);
    expect(clash(setup).stopped).toBe(true);
  });

  it('clash sceglie il piano del team col caso peggiore migliore', () => {
    const setup: ClashSetup = { mine: [garchomp, heatran], foes: [metagross, incineroar] };
    const value = (r: { stopped: boolean; lost: number; threatHp: number }) => (r.stopped ? r.lost : 2 + r.threatHp);
    const mine = plansOf(setup, 0), foes = plansOf(setup, 1);
    const worstOf = mine.map(m => Math.max(...foes.map(f => value(playClash(setup, m, f)))));
    expect(value(clash(setup))).toBeCloseTo(Math.min(...worstOf));
  });
});
