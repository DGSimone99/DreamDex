import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { ClashSetup, SidePlan } from '../../src/engine/clashTypes';
import { playClash } from '../../src/engine/pairClash';
import { emptySet, type TeamSet } from '../../src/engine/sets';

type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const bulky: Evs = { hp: 252, def: 128, spd: 128 };
const P = (more: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...more });
const show = (r: unknown) => JSON.stringify(r);

const idle = mk('Milotic', 'Marvel Scale', ['Splash'], '', 'Bold', bulky);
const knocker = mk('Incineroar', 'Blaze', ['Knock Off'], '', 'Adamant', bulky);
const burner = mk('Heatran', 'Flash Fire', ['Flash Cannon'], '', 'Modest', { spa: 252, hp: 252, spd: 4 });

describe('lo scontro due contro due: schermi', () => {
  const reflect = mk('Grimmsnarl', 'Prankster', ['Reflect'], '', 'Careful', bulky);
  const light = mk('Grimmsnarl', 'Prankster', ['Light Screen'], '', 'Careful', bulky);

  it('Reflect al turno 1 riduce i colpi fisici sul lato di chi lo mette', () => {
    const setup: ClashSetup = { mine: [reflect, idle], foes: [knocker, null], helps: true };
    expect(plansOf(setup, 0).some(p => p.screen === 0)).toBe(true);
    const plain = playClash(setup, P(), P({ target: 'second' })), screened = playClash(setup, P({ screen: 0 }), P({ target: 'second' }));
    expect(screened.hp[1], show({ plain, screened })).toBeGreaterThan(plain.hp[1]);
  });

  it('Light Screen non riduce i colpi fisici, Reflect non riduce quelli speciali', () => {
    const phys: ClashSetup = { mine: [light, idle], foes: [knocker, null], helps: true };
    expect(playClash(phys, P({ screen: 0 }), P({ target: 'second' })).hp[1]).toBeCloseTo(playClash(phys, P(), P({ target: 'second' })).hp[1], 6);
    const spec: ClashSetup = { mine: [reflect, idle], foes: [burner, null], helps: true };
    expect(playClash(spec, P({ screen: 0 }), P({ target: 'second' })).hp[1]).toBeCloseTo(playClash(spec, P(), P({ target: 'second' })).hp[1], 6);
  });

  it('Aurora Veil solo con la neve in campo, e vale per fisico e speciale', () => {
    const veil = mk('Ninetales-Alola', 'Snow Warning', ['Aurora Veil'], '', 'Timid', bulky);
    const dry = { ...veil, ability: 'Snow Cloak' };
    expect(plansOf({ mine: [dry, idle], foes: [knocker, null], helps: true }, 0).some(p => p.screen !== undefined)).toBe(false);
    for (const foe of [knocker, burner]) {
      const setup: ClashSetup = { mine: [veil, idle], foes: [foe, null], helps: true };
      const plain = playClash(setup, P(), P({ target: 'second' })), screened = playClash(setup, P({ screen: 0 }), P({ target: 'second' }));
      expect(screened.hp[1], show({ foe: foe.species, plain, screened })).toBeGreaterThan(plain.hp[1]);
    }
  });

  it('senza helps nessun piano con schermi o potenziamenti', () => {
    const plans = plansOf({ mine: [reflect, mk('Kingambit', 'Defiant', ['Swords Dance', 'Iron Head'])], foes: [knocker, null] }, 0);
    expect(plans.every(p => p.screen === undefined && p.setup === undefined)).toBe(true);
  });
});

describe('lo scontro due contro due: potenziamenti', () => {
  it('Swords Dance: un turno per caricarsi, poi i colpi fanno il doppio', () => {
    const dancer = mk('Kingambit', 'Defiant', ['Swords Dance', 'Iron Head'], '', 'Adamant');
    const setup: ClashSetup = { mine: [dancer, idle], foes: [idle, null], helps: true };
    expect(plansOf(setup, 0).some(p => p.setup === 0)).toBe(true);
    const plain = playClash(setup, P(), P()), boosted = playClash(setup, P({ setup: 0 }), P());
    expect(boosted.stopped ? (!plain.stopped || boosted.turns < plain.turns) : boosted.threatHp < plain.threatHp, show({ plain, boosted })).toBe(true);
  });

  it('Dragon Dance alza anche la velocità: dal turno dopo muove prima di chi era veloce uguale', () => {
    const plainMon = mk('Garchomp', 'Rough Skin', ['Dragon Claw'], '', 'Jolly');
    const dancer = mk('Garchomp', 'Rough Skin', ['Dragon Dance', 'Dragon Claw'], '', 'Jolly');
    const setup: ClashSetup = { mine: [dancer, idle], foes: [plainMon, null], helps: true };
    const plain = playClash(setup, P(), P()), boosted = playClash(setup, P({ setup: 0 }), P());
    expect(boosted.stopped && (!plain.stopped || boosted.lost < plain.lost), show({ plain, boosted })).toBe(true);
  });

  it('chi si potenzia al turno 1 non fa anche Fake Out', () => {
    const both = mk('Kangaskhan', 'Scrappy', ['Fake Out', 'Power-Up Punch', 'Swords Dance', 'Return']);
    const plans = plansOf({ mine: [both, idle], foes: [idle, null], helps: true }, 0);
    expect(plans.some(p => p.setup === 0)).toBe(true);
    expect(plans.some(p => p.setup === 0 && p.fakeOut?.user === 0)).toBe(false);
  });
});
