import { describe, expect, it } from 'vitest';
import { clash, PLAN_LIMIT, plansOf, playClash, type ClashSetup, type SidePlan } from '../../src/engine/pairClash';
import { emptySet, type TeamSet } from '../../src/engine/sets';

type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const special: Evs = { spa: 252, spe: 252, hp: 4 };
const bulky: Evs = { hp: 252, def: 128, spd: 128 };
const P = (more: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...more });
const show = (r: unknown) => JSON.stringify(r);

const glass = mk('Flutter Mane', 'Protosynthesis', ['Shadow Ball'], 'Choice Specs', 'Timid', special);
const idle = mk('Blissey', 'Natural Cure', ['Soft-Boiled'], '', 'Bold', bulky);
const incineroar = mk('Incineroar', 'Blaze', ['Fake Out', 'Knock Off'], '', 'Adamant', bulky);
const tornadus = mk('Tornadus', 'Prankster', ['Tailwind', 'Bleakwind Storm'], '', 'Timid', special);
const amoonguss = mk('Amoonguss', 'Regenerator', ['Rage Powder', 'Pollen Puff'], '', 'Bold', bulky);
const indeedee = mk('Indeedee-F', 'Own Tempo', ['Follow Me', 'Psychic'], '', 'Bold', bulky);
const porygon = mk('Porygon2', 'Download', ['Trick Room', 'Tri Attack'], 'Eviolite', 'Sassy', bulky);
const garchomp = mk('Garchomp', 'Rough Skin', ['Dragon Claw', 'Earthquake'], '', 'Jolly');
const metagross = mk('Metagross', 'Clear Body', ['Meteor Mash'], '', 'Adamant', bulky);

describe('lo scontro due contro due: gli aiuti', () => {
  it('senza helps i piani non hanno aiuti; con helps sì, i piani base restano i primi e non si supera il limite', () => {
    const setup: ClashSetup = { mine: [incineroar, tornadus], foes: [metagross, garchomp] };
    expect(plansOf(setup, 0).every(p => !p.fakeOut && p.tailwind === undefined)).toBe(true);
    const on: ClashSetup = { ...setup, helps: true };
    const plans = plansOf(on, 0);
    expect(plans.length).toBeLessThanOrEqual(PLAN_LIMIT);
    expect(plans.slice(0, 3).every(p => !p.fakeOut && p.tailwind === undefined)).toBe(true);
    expect(plans.some(p => p.fakeOut?.user === 0 && p.fakeOut.on === 1)).toBe(true);
    expect(plans.some(p => p.tailwind === 1)).toBe(true);
    expect(plans.some(p => p.fakeOut && p.tailwind !== undefined)).toBe(true);
  });

  it('Fake Out mai su un tipo Spettro: non lo sente', () => {
    const plans = plansOf({ mine: [incineroar, idle], foes: [metagross, glass], helps: true }, 0);
    expect(plans.some(p => p.fakeOut?.on === 0)).toBe(true);
    expect(plans.some(p => p.fakeOut?.on === 1)).toBe(false);
  });

  it('lo stesso Pokémon non fa due aiuti insieme', () => {
    const both = mk('Whimsicott', 'Prankster', ['Tailwind', 'Fake Out', 'Moonblast']);
    const plans = plansOf({ mine: [both, idle], foes: [metagross, null], helps: true }, 0);
    expect(plans.some(p => p.fakeOut && p.tailwind !== undefined)).toBe(false);
  });

  it('Fake Out al turno 1 fa saltare il turno al bersaglio', () => {
    // Incineroar ha solo Fake Out: nessuno manda KO nessuno, e col Fake Out prende un colpo in meno (5 invece di 6)
    const setup: ClashSetup = { mine: [{ ...incineroar, moves: ['Fake Out'] }, idle], foes: [metagross, null], helps: true };
    const plain = playClash(setup, P(), P()), fake = playClash(setup, P({ fakeOut: { user: 0, on: 0 } }), P());
    expect(plain.hp[0]).toBeGreaterThan(0);
    expect(fake.hp[0], show({ plain, fake })).toBeGreaterThan(plain.hp[0]);
  });

  it('Fake Out non ferma un tipo Spettro (non lo tocca) né chi ha Inner Focus', () => {
    for (const foe of [glass, mk('Dragonite', 'Inner Focus', ['Dragon Claw'])]) {
      const base = playClash({ mine: [{ ...incineroar, moves: ['Fake Out'] }, idle], foes: [foe, null], helps: true }, P(), P());
      const fake = playClash({ mine: [{ ...incineroar, moves: ['Fake Out'] }, idle], foes: [foe, null], helps: true }, P({ fakeOut: { user: 0, on: 0 } }), P());
      // Incineroar senza altre mosse: con o senza Fake Out prende gli stessi colpi
      expect(fake.hp[0], show({ setup: foe.species, base, fake })).toBeCloseTo(base.hp[0], 6);
    }
  });

  it('Follow Me attira i colpi a bersaglio singolo: il compagno resta intatto', () => {
    const sponge = mk('Blissey', 'Natural Cure', ['Follow Me'], '', 'Bold', bulky);
    const tosser = mk('Blissey', 'Natural Cure', ['Seismic Toss'], '', 'Bold', bulky);
    const setup: ClashSetup = { mine: [sponge, idle], foes: [tosser, null], helps: true };
    const second = P({ target: 'second' });
    expect(playClash(setup, P(), second).hp[1]).toBeLessThan(1);
    const drawn = playClash(setup, P({ redirect: 0 }), second);
    expect(drawn.hp[1]).toBe(1);
    expect(drawn.hp[0]).toBeLessThan(1);
  });

  it('Rage Powder non attira un attaccante di tipo Erba; una mossa ad area non si lascia deviare', () => {
    const grass = mk('Rillaboom', 'Overgrow', ['Wood Hammer']);
    const a = playClash({ mine: [amoonguss, idle], foes: [grass, null], helps: true }, P({ redirect: 0 }), P({ target: 'second' }));
    expect(a.hp[1]).toBeLessThan(1);
    const quake = mk('Garchomp', 'Rough Skin', ['Earthquake'], '', 'Jolly');
    const b = playClash({ mine: [indeedee, idle], foes: [quake, null], helps: true }, P({ redirect: 0 }), P({ target: 'second' }));
    expect(b.hp[1]).toBeLessThan(1);
  });

  it('attirato da Rage Powder, sceglie la mossa contro chi prende il colpo (non contro il bersaglio voluto)', () => {
    // Contro Blissey la mossa migliore è Close Combat, che Amoonguss (Veleno) resiste; su Amoonguss va Flamethrower
    const only = mk('Infernape', 'Blaze', ['Close Combat'], '', 'Hasty');
    const both = mk('Infernape', 'Blaze', ['Close Combat', 'Flamethrower'], '', 'Hasty');
    const setup = (foe: typeof only): ClashSetup => ({ mine: [amoonguss, idle], foes: [foe, null], helps: true, turns: 1 } as ClashSetup);
    const a = playClash(setup(only), P({ redirect: 0 }), P({ target: 'second' }));
    const b = playClash(setup(both), P({ redirect: 0 }), P({ target: 'second' }));
    expect(b.hp[0], show({ a, b })).toBeLessThan(a.hp[0] - 0.1);
    expect(b.hp[1]).toBe(1);
  });

  it('il compagno della minaccia lascia il posto alla riserva solo col pivot (qui Incineroar: Intimidate cala i nostri colpi fisici)', () => {
    const scary = mk('Incineroar', 'Intimidate', ['Knock Off'], '', 'Adamant', bulky);
    const setup = { mine: [garchomp, idle], foes: [metagross, idle], foeBench: scary, foeBenchFor: 'partner', helps: true, turns: 1 } as ClashSetup;
    // 2026-12-14, utente: "il cambio è solo se cade o in caso di pivot"
    expect(plansOf(setup, 1).some(p => p.swap)).toBe(false);
    const pivoter = mk('Rillaboom', 'Grassy Surge', ['U-turn', 'Wood Hammer'], '', 'Adamant');
    const withPivot = { ...setup, foes: [metagross, pivoter] } as ClashSetup;
    const swaps = plansOf(withPivot, 1).filter(p => p.swap);
    expect(swaps.length).toBeGreaterThan(0);
    expect(swaps.every(p => p.swap!.slot === 1 && p.swap!.pivot)).toBe(true);
    // Anche per noi (2026-12-14, utente): dalla panchina si entra solo se uno cade o esce col pivot
    const ours = { mine: [garchomp, idle], foes: [metagross, idle], bench: [scary], helps: true, turns: 1 } as ClashSetup;
    expect(plansOf(ours, 0).some(p => p.swap)).toBe(false);
    const ourPivot = plansOf({ ...ours, mine: [garchomp, pivoter] } as ClashSetup, 0).filter(p => p.swap);
    expect(ourPivot.length).toBeGreaterThan(0);
    expect(ourPivot.every(p => p.swap!.slot === 1 && p.swap!.pivot)).toBe(true);
    const stay = playClash(setup, P(), P()), swap = playClash(setup, P(), P({ swap: { slot: 1, to: 0, turn: 1 } }));
    expect(swap.threatHp, show({ stay, swap })).toBeGreaterThan(stay.threatHp + 0.02);
  });

  it('Tailwind vale subito: chi muove dopo nello stesso turno è già più veloce', () => {
    // due Flutter Mane uguali: a pari velocità muove prima quella del meta; col Tailwind di Tornadus (Prankster) la nostra
    const setup: ClashSetup = { mine: [glass, tornadus], foes: [glass, null], helps: true };
    const plain = playClash(setup, P(), P()), wind = playClash(setup, P({ tailwind: 1 }), P());
    expect(wind.hp[0], show({ plain, wind })).toBeGreaterThan(plain.hp[0]);
  });

  it('Trick Room conta dal turno 2: da lì il più lento muove per primo', () => {
    // due colpi a testa per mandarsi KO: senza Trick Room la veloce colpisce due volte per prima, con Trick Room al turno 2 no
    const slow = mk('Flutter Mane', 'Protosynthesis', ['Shadow Ball'], '', 'Quiet', { spa: 252, hp: 252, spd: 4 });
    const fast = mk('Flutter Mane', 'Protosynthesis', ['Shadow Ball'], '', 'Timid', { hp: 252, spe: 252, spd: 4 });
    const setup: ClashSetup = { mine: [slow, porygon], foes: [fast, null], helps: true };
    const plain = playClash(setup, P(), P()), room = playClash(setup, P({ trickRoom: 1 }), P());
    expect(room.stopped && (!plain.stopped || room.lost < plain.lost), show({ plain, room })).toBe(true);
  });

  it('due Fake Out, uno per lato: ognuno va sul suo bersaglio', () => {
    // il nostro Fake Out va sul compagno della minaccia, il loro sul nostro secondo: tutti e due i bersagli saltano il turno 1
    const hitter = mk('Garchomp', 'Rough Skin', ['Dragon Claw'], '', 'Jolly');
    const faker = mk('Incineroar', 'Blaze', ['Fake Out'], '', 'Adamant', bulky);
    const setup: ClashSetup = { mine: [faker, hitter], foes: [hitter, faker], helps: true };
    const mineOnly = playClash(setup, P({ fakeOut: { user: 0, on: 0 } }), P());
    const both = playClash(setup, P({ fakeOut: { user: 0, on: 0 } }), P({ fakeOut: { user: 1, on: 1 } }));
    // col loro Fake Out sul nostro Garchomp, lui perde il colpo del turno 1: la minaccia resta con più vita
    expect(both.threatHp > mineOnly.threatHp || both.turns > mineOnly.turns, show({ mineOnly, both })).toBe(true);
  });

  it('due Trick Room si annullano', () => {
    const setup: ClashSetup = { mine: [glass, porygon], foes: [glass, porygon], helps: true };
    const none = playClash(setup, P(), P()), both = playClash(setup, P({ trickRoom: 1 }), P({ trickRoom: 1 }));
    // il Porygon2 che mette Trick Room non attacca al turno 1, ma l'ordine dei turni dopo resta quello di sempre
    expect(both.stopped).toBe(none.stopped);
  });

  it('con gli aiuti il team non va mai peggio che senza (ha solo piani in più); il meta nemmeno', () => {
    const mine: [TeamSet, TeamSet] = [incineroar, garchomp];
    const off = clash({ mine, foes: [metagross, null] });
    const onMine = clash({ mine, foes: [idle, null], helps: true }), offMine = clash({ mine, foes: [idle, null] });
    expect(onMine.lost).toBeLessThanOrEqual(offMine.lost + 1e-9);
    expect(off.stopped || off.lost === 2).toBe(true);
  });
});
