import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { SidePlan } from '../../src/engine/clashTypes';
import { playClash } from '../../src/engine/pairClash';
import { emptySet, type TeamSet } from '../../src/engine/sets';

type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const P = (more: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...more });
/** Singolo: il nostro contro la minaccia, coi piani dati. */
const duel = (me: TeamSet, foe: TeamSet, foePlan = P()) => playClash({ mine: [me, null], foes: [foe, null] }, P(), foePlan);

describe('Bacche e strumenti consumabili nello scontro (2026-12-11)', () => {
  const kingambit = mk('Kingambit', 'Supreme Overlord', ['Kowtow Cleave', 'Iron Head', 'Sucker Punch'], 'Black Glasses');
  const chomp = (item: string, ability = 'Rough Skin') => mk('Garchomp', ability, ['Earthquake', 'Dragon Claw'], item, 'Jolly');

  it('Sitrus Berry: a metà vita cura un quarto, una volta', () => {
    // La minaccia cade negli stessi turni: conta solo la cura
    const plain = duel(chomp(''), kingambit);
    expect(duel(chomp('Sitrus Berry'), kingambit).hp[0]).toBeCloseTo(plain.hp[0] + 0.25, 2);
  });

  it('bacca di resistenza: dimezza solo il primo colpo super efficace del suo tipo', () => {
    const quake = mk('Garchomp', 'Rough Skin', ['Earthquake'], 'Rocky Helmet', 'Jolly', { spe: 252, hp: 4 });
    const gholdengo = (item: string) => mk('Gholdengo', 'Good as Gold', ['Make It Rain', 'Shadow Ball'], item, 'Bold', { hp: 252, def: 252, spe: 4 });
    const plain = duel(gholdengo(''), quake), shuca = duel(gholdengo('Shuca Berry'), quake);
    // Senza la bacca cade al secondo Earthquake; con la bacca il primo vale metà: regge un turno in più e colpisce ancora
    expect(shuca.turns).toBeGreaterThan(plain.turns);
    expect(shuca.threatHp).toBeLessThan(plain.threatHp);
  });

  it('Weakness Policy: dopo un colpo super efficace +2 in Attacco, la minaccia cade prima', () => {
    const lando = mk('Landorus', 'Sheer Force', ['Earth Power', 'Sludge Bomb'], 'Life Orb', 'Timid', { spa: 252, spe: 252, hp: 4 });
    const hands = (item: string) => mk('Iron Hands', 'Quark Drive', ['Drain Punch', 'Wild Charge', 'Heavy Slam'], item, 'Careful', { hp: 252, spd: 252, atk: 4 });
    expect(duel(hands('Weakness Policy'), lando).threatHp).toBeLessThan(duel(hands(''), lando).threatHp - 0.2);
  });

  it('Lum Berry: il primo stato se ne va subito', () => {
    const wisp = mk('Gholdengo', 'Good as Gold', ['Make It Rain', 'Shadow Ball', 'Will-O-Wisp'], 'Leftovers', 'Bold', { hp: 252, def: 252, spe: 4 });
    const plan = P({ status: { user: 0, on: 0, id: 'willowisp' } });
    expect(duel(chomp('Lum Berry'), wisp, plan).lost).toBeLessThan(duel(chomp(''), wisp, plan).lost);
  });

  it('Unburden: consumato lo strumento (qui la Focus Sash) la velocità raddoppia', () => {
    const pao = mk('Chien-Pao', 'Sword of Ruin', ['Icicle Crash', 'Sucker Punch'], 'Choice Band', 'Jolly');
    const sneasler = (ability: string) => mk('Sneasler', ability, ['Dire Claw'], 'Focus Sash', 'Jolly');
    // Regge il primo colpo con la Sash, poi con Unburden muove prima di Chien-Pao e lo chiude
    expect(duel(sneasler('Unburden'), pao).stopped).toBe(true);
    expect(duel(sneasler('Poison Touch'), pao).stopped).toBe(false);
  });
});

describe('Aiuti al compagno nel doppio (2026-12-11)', () => {
  const foe = mk('Ting-Lu', 'Vessel of Ruin', ['Stone Edge', 'Throat Chop'], 'Leftovers', 'Adamant', { hp: 252, spd: 252, spe: 4 });
  const foeMate = mk('Amoonguss', 'Regenerator', ['Pollen Puff', 'Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 252, spe: 4 });
  const hitter = mk('Iron Hands', 'Quark Drive', ['Drain Punch', 'Wild Charge'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spe: 4 });
  const run = (mate: TeamSet, plan: Partial<SidePlan>) => playClash({ mine: [hitter, mate], foes: [foe, foeMate], helps: true }, P(plan), P());

  it('Helping Hand: il compagno colpisce del 50% in più, la minaccia cade prima', () => {
    const helper = mk('Indeedee-F', 'Psychic Surge', ['Helping Hand', 'Psychic'], 'Sitrus Berry', 'Sassy', { hp: 252, def: 252, spe: 4 });
    const helped = run(helper, { support: 1 }), alone = run(helper, {});
    expect(helped.stopped && alone.stopped).toBe(true);
    expect(helped.turns).toBeLessThan(alone.turns);
  });

  it('Hospitality: chi entra cura il compagno in campo di un quarto', () => {
    const host = (ability: string) => mk('Sinistcha', ability, ['Matcha Gotcha', 'Rage Powder'], 'Sitrus Berry', 'Bold', { hp: 252, def: 252, spe: 4 });
    const weak = mk('Iron Hands', 'Quark Drive', ['Close Combat'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spe: 4 });
    const filler = mk('Indeedee-F', 'Psychic Surge', ['Psychic', 'Dazzling Gleam', 'Teleport'], '', 'Sassy', { hp: 252, def: 252, spe: 4 });
    // Al turno 1 esce Indeedee (Teleport) ed entra Sinistcha: con Hospitality Iron Hands (già colpito) riprende un quarto
    const from = (ability: string) => playClash({ mine: [weak, filler], foes: [foe, foeMate], helps: true, bench: [host(ability)] }, P({ swap: { slot: 1, to: 0, turn: 1 } }), P({ target: 'first' }));
    const a = from('Hospitality'), b = from('Heatproof');
    expect(a.lost).toBeLessThan(b.lost);
  });

  it('i piani del doppio offrono il supporto solo a chi ha una mossa d\u2019aiuto', () => {
    const helper = mk('Indeedee-F', 'Psychic Surge', ['Helping Hand', 'Psychic'], '', 'Sassy');
    const plain = mk('Indeedee-F', 'Psychic Surge', ['Psychic', 'Dazzling Gleam'], '', 'Sassy');
    expect(plansOf({ mine: [hitter, helper], foes: [foe, foeMate], helps: true }, 0).some(p => p.support === 1)).toBe(true);
    expect(plansOf({ mine: [hitter, plain], foes: [foe, foeMate], helps: true }, 0).some(p => p.support !== undefined)).toBe(false);
  });
});

describe('Protezioni (2026-12-11)', () => {
  const nite = mk('Dragonite', 'Inner Focus', ['Extreme Speed'], 'Choice Band', 'Adamant', { hp: 4, atk: 252, spe: 252 });

  it('Armor Tail: le mosse con priorità non toccano chi lo ha (anche in singolo)', () => {
    const giraf = (ability: string) => mk('Farigiraf', ability, ['Psychic', 'Hyper Voice'], 'Leftovers', 'Modest', { hp: 252, spa: 252, spe: 4 });
    const one = (ability: string) => playClash({ mine: [giraf(ability), null], foes: [nite, null] }, P(), P());
    expect(one('Armor Tail').lost).toBeLessThan(one('Cud Chew').lost);
  });

  it('Armor Tail copre anche il compagno', () => {
    const giraf = (ability: string) => mk('Farigiraf', ability, ['Psychic', 'Hyper Voice'], 'Leftovers', 'Modest', { hp: 252, spa: 252, spe: 4 });
    const mate = mk('Iron Hands', 'Quark Drive', ['Close Combat'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spe: 4 });
    const foeMate = mk('Amoonguss', 'Regenerator', ['Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 252, spe: 4 });
    const two = (ability: string) => playClash({ mine: [mate, giraf(ability)], foes: [nite, foeMate] }, P(), P({ target: 'first' }));
    expect(two('Armor Tail').lost).toBeLessThan(two('Cud Chew').lost);
  });

  it('Friend Guard: il compagno prende un quarto in meno', () => {
    const mate = mk('Iron Hands', 'Quark Drive', ['Close Combat'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spe: 4 });
    const fairy = (ability: string) => mk('Clefairy', ability, ['Moonblast'], 'Eviolite', 'Bold', { hp: 252, def: 252, spe: 4 });
    const foeMate = mk('Amoonguss', 'Regenerator', ['Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 252, spe: 4 });
    const two = (ability: string) => playClash({ mine: [mate, fairy(ability)], foes: [nite, foeMate] }, P(), P({ target: 'first' }));
    expect(two('Friend Guard').lost).toBeLessThan(two('Magic Guard').lost);
  });

  it('Wide Guard ferma le mosse ad area', () => {
    const spread = mk('Kyogre', 'Drizzle', ['Water Spout'], 'Choice Specs', 'Modest', { hp: 4, spa: 252, spe: 252 });
    const foeMate = mk('Amoonguss', 'Regenerator', ['Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 252, spe: 4 });
    const mate = mk('Rillaboom', 'Grassy Surge', ['Wood Hammer'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spe: 4 });
    const guard = mk('Hitmontop', 'Intimidate', ['Wide Guard', 'Close Combat'], 'Sitrus Berry', 'Adamant', { hp: 252, atk: 252, spe: 4 });
    const setup = { mine: [mate, guard], foes: [spread, foeMate], helps: true } as const;
    expect(plansOf(setup as never, 0).some(p => p.wide === 1)).toBe(true);
    expect(playClash(setup as never, P({ wide: 1 }), P()).lost).toBeLessThan(playClash(setup as never, P(), P()).lost);
  });

  it('After You: il compagno lento muove subito dopo', () => {
    const gold = mk('Gholdengo', 'Good as Gold', ['Shadow Ball', 'Focus Blast'], 'Choice Specs', 'Modest', { hp: 4, spa: 252, spe: 252 });
    const foeMate = mk('Amoonguss', 'Regenerator', ['Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 252, spe: 4 });
    const bear = mk('Ursaluna', 'Guts', ['Headlong Rush'], 'Flame Orb', 'Brave', { hp: 252, atk: 252 });
    const kiss = mk('Togekiss', 'Serene Grace', ['After You', 'Air Slash'], 'Sitrus Berry', 'Timid', { hp: 4, spa: 252, spe: 252 });
    const setup = { mine: [bear, kiss], foes: [gold, foeMate], helps: true } as const;
    expect(plansOf(setup as never, 0).some(p => p.support === 1)).toBe(true);
    const a = playClash(setup as never, P({ support: 1 }), P({ target: 'first' })), b = playClash(setup as never, P(), P({ target: 'first' }));
    expect(a.turns < b.turns || a.lost < b.lost).toBe(true);
  });
});

describe('Encore, Substitute, Ruination (2026-12-11)', () => {
  it('Ruination toglie metà della vita che resta', () => {
    const lu = mk('Ting-Lu', 'Vessel of Ruin', ['Ruination'], 'Leftovers', 'Careful', { hp: 252, spd: 252, spe: 4 });
    const wall = mk('Blissey', 'Natural Cure', ['Seismic Toss'], 'Heavy-Duty Boots', 'Bold', { hp: 252, def: 252, spe: 4 });
    const r = playClash({ mine: [wall, null], foes: [lu, null] }, P(), P());
    expect(r.lost).toBeGreaterThan(0.4);
  });

  it('Encore: chi si è potenziato resta a potenziarsi invece di attaccare', () => {
    const gambit = mk('Kingambit', 'Supreme Overlord', ['Swords Dance', 'Kowtow Cleave'], 'Leftovers', 'Adamant', { hp: 252, atk: 252, spe: 4 });
    const fairy = (moves: string[]) => mk('Grimmsnarl', 'Frisk', moves, 'Light Clay', 'Careful', { hp: 252, spd: 252, spe: 4 });
    const setup = (moves: string[]) => ({ mine: [fairy(moves), null], foes: [gambit, null], helps: true }) as const;
    const withEnc = setup(['Encore', 'Spirit Break']);
    expect(plansOf(withEnc as never, 0).some(p => p.encore === 0)).toBe(true);
    const foeSetup = { ...P(), setup: 0 as const };
    const a = playClash(withEnc as never, P({ encore: 0 }), foeSetup), b = playClash(withEnc as never, P(), foeSetup);
    // Kingambit resta 3 turni a potenziarsi: Grimmsnarl perde lo stesso, ma lo lascia più basso
    expect(a.threatHp).toBeLessThan(b.threatHp - 0.05);
  });

  it('Substitute: para le mosse di stato e un colpo', () => {
    const shroom = mk('Amoonguss', 'Regenerator', ['Spore', 'Giga Drain'], 'Rocky Helmet', 'Calm', { hp: 252, spd: 252, spe: 4 });
    const user = (moves: string[]) => mk('Kingambit', 'Supreme Overlord', moves, 'Leftovers', 'Adamant', { hp: 252, atk: 252, spe: 4 });
    const foePlan = (id: string) => ({ ...P(), status: { user: 0 as const, on: 0 as const, id } });
    const sub = playClash({ mine: [user(['Substitute', 'Iron Head']), null], foes: [shroom, null], helps: true }, P({ sub: 0 }), foePlan('spore'));
    const plain = playClash({ mine: [user(['Substitute', 'Iron Head']), null], foes: [shroom, null], helps: true }, P(), foePlan('spore'));
    expect(sub.turns).toBeLessThan(plain.turns);
  });
});
