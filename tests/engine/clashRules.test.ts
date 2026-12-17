import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { SidePlan } from '../../src/engine/clashTypes';
import { clash, playClash } from '../../src/engine/pairClash';
import { fieldSpeed } from '../../src/engine/duel';
import { afterHit, dropImmune, holdsChoice, pranksterBlocked, PROTECT_MOVES, SASH_LEFT, tauntImmune } from '../../src/engine/clashRules';
import { emptySet, type TeamSet } from '../../src/engine/sets';

type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const P = (more: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...more });

describe('Focus Sash (2026-12-09)', () => {
  it('a vita piena un colpo da KO lascia 1 PS; non da ferito né contro i colpi multipli', () => {
    expect(afterHit(1, 1.5, true)).toBe(SASH_LEFT);
    expect(afterHit(0.9, 1.5, true)).toBeLessThan(0);
    expect(afterHit(1, 1.5, false)).toBeLessThan(0);
    expect(afterHit(1, 0.4, true)).toBeCloseTo(0.6, 9);
  });

  it('nel doppio: Chien-Pao con la Sash regge Earth Power di Landorus e lo manda KO', () => {
    const landorus = mk('Landorus', 'Sheer Force', ['Earth Power', 'Sludge Bomb', 'Protect'], 'Life Orb', 'Timid', { spa: 252, spe: 252, hp: 4 });
    const partner = mk('Amoonguss', 'Regenerator', ['Spore', 'Pollen Puff', 'Protect'], 'Rocky Helmet', 'Calm', { hp: 252, def: 128, spd: 128 });
    const pao = (item: string) => mk('Chien-Pao', 'Sword of Ruin', ['Ice Spinner', 'Sucker Punch', 'Sacred Sword', 'Protect'], item, 'Jolly');
    const mate = mk('Ting-Lu', 'Vessel of Ruin', ['Stomping Tantrum', 'Ruination'], 'Leftovers', 'Careful', { hp: 252, spd: 252 });
    // Landorus mira Chien-Pao (primo bersaglio) e lo farebbe cadere prima che colpisca? Chien-Pao è più veloce: si guarda la vita dopo lo scontro
    const run = (item: string) => playClash({ mine: [pao(item), mate], foes: [landorus, partner] }, P(), P({ target: 'first' }));
    expect(run('Focus Sash').stopped).toBe(true);
    expect(run('Focus Sash').lost).toBeLessThanOrEqual(run('Life Orb').lost + 1e-9);
  });
});

describe('Protect contro Fake Out (doppio, 2026-12-09)', () => {
  it('chi ha Protect ed è il bersaglio del Fake Out si protegge al primo turno: niente danno né tentennamento', () => {
    const incineroar = mk('Incineroar', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off'], 'Sitrus Berry', 'Careful', { hp: 252, spd: 252 });
    const partner = mk('Amoonguss', 'Regenerator', ['Pollen Puff', 'Clear Smog'], 'Rocky Helmet', 'Calm', { hp: 252, def: 128, spd: 128 });
    const chomp = (last: string) => mk('Garchomp', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Rock Slide', last]);
    const mate = mk('Iron Hands', 'Quark Drive', ['Drain Punch', 'Wild Charge'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252 });
    const fake = P({ fakeOut: { user: 0, on: 0 } });
    const run = (last: string) => playClash({ mine: [chomp(last), mate], foes: [incineroar, partner], helps: true }, P(), fake);
    expect(run('Protect').hp[0]).toBeGreaterThan(run('Stone Edge').hp[0] + 0.1);
    expect(run('Protect').lost).toBeLessThan(run('Stone Edge').lost);
  });
});

describe('Unburden, cali di statistiche e Sucker Punch nelle prove del Meta (2026-12-09)', () => {
  it('Unburden attivo da subito solo col seme e il suo campo: con la Focus Sash la velocità resta quella normale', () => {
    const sneasler = (item: string) => mk('Sneasler', 'Unburden', ['Close Combat', 'Dire Claw'], item, 'Jolly');
    const sash = fieldSpeed(sneasler('Focus Sash'), []);
    const seed = mk('Indeedee-F', 'Psychic Surge', ['Follow Me'], 'Psychic Seed', 'Sassy', { hp: 252, def: 252 });
    expect(fieldSpeed(sneasler('Psychic Seed'), [seed])).toBe(sash * 2);
    expect(fieldSpeed(sneasler('Psychic Seed'), [])).toBe(sash);
  });

  it('i cali di Overheat: il secondo colpo fa meno, e lo scontro dura di più', () => {
    const chiYu = (move: string) => mk('Chi-Yu', 'Beads of Ruin', [move], 'Choice Specs', 'Timid', { spa: 252, spe: 252, hp: 4 });
    const partner = mk('Amoonguss', 'Regenerator', ['Pollen Puff'], 'Rocky Helmet', 'Calm', { hp: 252, def: 128, spd: 128 });
    const wall = mk('Blissey', 'Natural Cure', ['Seismic Toss'], 'Heavy-Duty Boots', 'Calm', { hp: 252, def: 252, spd: 4 });
    const mate = mk('Chansey', 'Natural Cure', ['Seismic Toss'], 'Eviolite', 'Calm', { hp: 252, def: 252, spd: 4 });
    const run = (move: string) => playClash({ mine: [wall, mate], foes: [chiYu(move), partner] }, P(), P());
    // Overheat (130) contro Fire Blast senza cali (110): coi cali, dopo il primo turno Overheat fa meno
    expect(run('Overheat').lost).toBeLessThan(run('Fire Blast').lost);
  });

  it('Sucker Punch solo contro chi attacca: contro Follow Me non va a segno, nemmeno deviato', () => {
    const pao = (move: string) => mk('Chien-Pao', 'Sword of Ruin', [move], 'Life Orb', 'Jolly');
    const partner = mk('Amoonguss', 'Regenerator', ['Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 128, spd: 128 });
    const indeedee = mk('Indeedee-F', 'Psychic Surge', ['Follow Me'], 'Sitrus Berry', 'Sassy', { hp: 252, def: 252 });
    const blissey = mk('Blissey', 'Natural Cure', ['Seismic Toss'], 'Heavy-Duty Boots', 'Calm', { hp: 252, def: 252, spd: 4 });
    for (const target of ['first', 'second'] as const) {
      const run = (move: string) => playClash({ mine: [indeedee, blissey], foes: [pao(move), partner] }, P({ redirect: 0 }), P({ target }));
      expect(run('Sucker Punch').hp[0]).toBe(1);
      expect(run('Ice Spinner').hp[0]).toBeLessThan(1);
    }
  });
});

describe('Taunt nel doppio (2026-12-09)', () => {
  // Dal banco Gen 9 Doubles OU: Rillaboom + Landorus-T contro Hatterene + Indeedee-F (Follow Me, Trick Room)
  const hatterene = mk('Hatterene', 'Magic Bounce', ['Dazzling Gleam', 'Expanding Force', 'Trick Room', 'Protect'], 'Life Orb', 'Quiet', { hp: 252, spa: 252, spd: 4 });
  const indeedee = (ability: string) => mk('Indeedee-F', ability, ['Follow Me', 'Helping Hand', 'Trick Room', 'Dazzling Gleam'], 'Psychic Seed', 'Sassy', { hp: 248, def: 236, spd: 24 });
  const rillaboom = mk('Rillaboom', 'Grassy Surge', ['Wood Hammer', 'Grassy Glide', 'U-turn', 'Fake Out'], 'Assault Vest', 'Adamant', { hp: 232, atk: 252, def: 4, spd: 4, spe: 16 });
  const lando = (move: string) => mk('Landorus-Therian', 'Intimidate', ['Stomping Tantrum', 'U-turn', move, 'Stealth Rock'], 'Sitrus Berry', 'Adamant', { hp: 248, atk: 92, def: 64, spd: 100, spe: 4 });
  // Senza Psychic Surge (2026-12-14): sul Campo Psichico Fake Out non tocca nessuno, e ora non viene più tentato
  const run = (move: string, ability = 'Own Tempo') => clash({ mine: [rillaboom, lando(move)], foes: [hatterene, indeedee(ability)], helps: true });

  it('Taunt su Indeedee ferma Follow Me e Trick Room: si perde molto meno', () => {
    expect(run('Taunt').lost).toBeLessThan(run('Protect').lost - 0.3);
  });

  it('Aroma Veil protegge dal Taunt tutti e due: Taunt non serve', () => {
    expect(run('Taunt', 'Aroma Veil').lost).toBeCloseTo(run('Protect', 'Aroma Veil').lost, 9);
  });
});

describe('Mosse di stato al primo turno nel doppio (2026-12-09)', () => {
  // Il valore di un esito, come nello scontro: fermata = membri persi, non fermata = 2 più la vita che le resta
  const worth = (r: { stopped: boolean; lost: number; threatHp: number }) => (r.stopped ? r.lost : 2 + r.threatHp);

  it('Spore sulla minaccia (dal banco: Landorus + Amoonguss contro Diancie + Rillaboom)', () => {
    const diancie = mk('Diancie', 'Clear Body', ['Diamond Storm', 'Body Press', 'Trick Room', 'Protect'], 'Hard Stone', 'Brave', { hp: 252, atk: 252, spd: 4 });
    const rillaboom = mk('Rillaboom', 'Grassy Surge', ['Grassy Glide', 'Fake Out', 'U-turn', 'Wood Hammer'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spd: 4 });
    const lando = mk('Landorus', 'Sheer Force', ['Earth Power', 'Sludge Bomb', 'Sandsear Storm', 'Protect'], 'Life Orb', 'Modest', { hp: 252, spa: 112, spd: 132, spe: 12 });
    const guss = (move: string) => mk('Amoonguss', 'Regenerator', [move, 'Rage Powder', 'Pollen Puff', 'Protect'], 'Sitrus Berry', 'Calm', { hp: 252, def: 192, spd: 64 });
    const run = (move: string, foe = diancie) => clash({ mine: [lando, guss(move)], foes: [foe, rillaboom], helps: true });
    expect(worth(run('Spore'))).toBeLessThan(worth(run('Leer')) - 0.2);
    // Con la Safety Goggles Spore non la prende
    const goggles = { ...diancie, item: 'Safety Goggles' };
    expect(worth(run('Spore', goggles))).toBeCloseTo(worth(run('Leer', goggles)), 9);
  });

  it('Will-O-Wisp dimezza i colpi fisici della minaccia; con Guts non attecchisce', () => {
    const hands = (ability: string) => mk('Iron Hands', ability, ['Drain Punch', 'Wild Charge', 'Ice Punch'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252 });
    const rillaboom = mk('Rillaboom', 'Grassy Surge', ['Wood Hammer', 'Grassy Glide', 'U-turn'], 'Lum Berry', 'Adamant', { hp: 252, atk: 252 });
    const sableye = mk('Sableye', 'Prankster', ['Foul Play', 'Will-O-Wisp', 'Fake Out'], 'Rocky Helmet', 'Careful', { hp: 252, spd: 252 });
    const indeedee = mk('Indeedee-F', 'Friend Guard', ['Moonblast', 'Dazzling Gleam', 'Psychic'], 'Leftovers', 'Modest', { hp: 252, spa: 252 });
    const run = (ability: string, plan: SidePlan) => playClash({ mine: [sableye, indeedee], foes: [hands(ability), rillaboom], helps: true }, plan, P());
    const burn = P({ status: { user: 0, on: 0, id: 'willowisp' } });
    // Scottata colpisce meno: i nostri reggono di più e la minaccia resta con meno vita
    expect(run('Quark Drive', burn).threatHp).toBeLessThan(run('Quark Drive', P()).threatHp - 0.03);
    // Guts: Will-O-Wisp non attecchisce, il turno è solo perso
    expect(run('Guts', burn).threatHp).toBeGreaterThanOrEqual(run('Guts', P()).threatHp);
  });

});

describe('Colpi che abbassano le statistiche nel doppio (2026-12-09)', () => {
  const moon = mk('Roaring Moon', 'Protosynthesis', ['Knock Off', 'Breaking Swipe', 'Protect'], 'Booster Energy', 'Jolly', { hp: 248, spe: 252 });
  const hands = mk('Iron Hands', 'Quark Drive', ['Drain Punch', 'Wild Charge'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252 });
  const guss = mk('Amoonguss', 'Regenerator', ['Pollen Puff'], 'Sitrus Berry', 'Calm', { hp: 252, def: 252 });
  const ursaluna = mk('Ursaluna', 'Bulletproof', ['Facade', 'Headlong Rush'], 'Sitrus Berry', 'Brave', { hp: 252, atk: 252 });
  const kingambit = (ability: string) => mk('Kingambit', ability, ['Kowtow Cleave', 'Iron Head'], 'Black Glasses', 'Adamant', { hp: 252, atk: 252 });
  const run = (threat: TeamSet, plan: SidePlan) => playClash({ mine: [moon, hands], foes: [threat, guss], helps: true }, plan, P());

  it('Breaking Swipe al primo turno: la minaccia fisica colpisce meno', () => {
    expect(plansOf({ mine: [moon, hands], foes: [ursaluna, guss], helps: true }, 0).some(p => p.debuff === 0)).toBe(true);
    expect(run(ursaluna, P({ debuff: 0 })).lost).toBeLessThan(run(ursaluna, P()).lost - 0.1);
  });

  it('Clear Amulet non prende il calo; Defiant ci guadagna +2', () => {
    const amulet = { ...ursaluna, item: 'Clear Amulet' };
    expect(run(amulet, P({ debuff: 0 })).lost).toBeGreaterThanOrEqual(run(amulet, P()).lost);
    expect(run(kingambit('Defiant'), P({ debuff: 0 })).lost).toBeGreaterThan(run(kingambit('Supreme Overlord'), P({ debuff: 0 })).lost);
  });
});

describe('Strumenti Scelta e Yawn nel doppio (2026-12-09)', () => {
  it('chi ha uno strumento Scelta resta sulla prima mossa', () => {
    const lando = (item: string) => mk('Landorus-Therian', 'Intimidate', ['Earthquake', 'Rock Slide'], item, 'Jolly');
    const partner = mk('Indeedee-F', 'Psychic Surge', ['Helping Hand'], 'Psychic Seed', 'Sassy', { hp: 248, def: 236, spd: 24 });
    const heatran = mk('Heatran', 'Flash Fire', ['Magma Storm'], '', 'Calm', { hp: 252, spd: 252 });
    const tornadus = mk('Tornadus', 'Prankster', ['Bleakwind Storm'], 'Covert Cloak', 'Timid', { hp: 252, def: 252 });
    const run = (item: string) => playClash({ mine: [heatran, tornadus], foes: [lando(item), partner] }, P({ target: 'second' }), P());
    // Con la Scarf resta sul primo colpo (Rock Slide, per Tornadus): Heatran, che lo regge, resta in piedi; senza Scarf passa a Earthquake
    expect(run('Choice Scarf').hp[0]).toBeGreaterThan(0);
    expect(run('').hp[0]).toBe(0);
  });

  it('chi ha uno strumento Scelta non apre con le mosse d\'aiuto', () => {
    const rilla = (item: string) => mk('Rillaboom', 'Grassy Surge', ['Fake Out', 'Wood Hammer', 'Grassy Glide'], item, 'Adamant', { hp: 252, atk: 252 });
    const mate = mk('Incineroar', 'Intimidate', ['Flare Blitz', 'Knock Off'], 'Sitrus Berry', 'Adamant', { hp: 252, atk: 252 });
    // Non Gholdengo (2026-12-14): è tipo Spettro, Fake Out non lo tocca e non verrebbe tentato comunque
    const foe = mk('Heatran', 'Flash Fire', ['Heat Wave'], 'Life Orb', 'Modest', { spa: 252, spe: 252 });
    const plans = (item: string) => plansOf({ mine: [rilla(item), mate], foes: [foe, null], helps: true }, 0);
    expect(plans('Assault Vest').some(p => p.fakeOut)).toBe(true);
    expect(plans('Choice Band').some(p => p.fakeOut)).toBe(false);
  });

  it('Yawn: la minaccia si addormenta alla fine del turno dopo', () => {
    const ursaluna = mk('Ursaluna', 'Bulletproof', ['Facade', 'Headlong Rush'], '', 'Brave', { hp: 252, atk: 252 });
    const partner = mk('Amoonguss', 'Overcoat', ['Pollen Puff'], '', 'Calm', { hp: 252, def: 252 });
    const dozo = (move: string) => mk('Dondozo', 'Unaware', ['Wave Crash', move], 'Leftovers', 'Impish', { hp: 252, def: 252 });
    const mate = mk('Iron Hands', 'Quark Drive', ['Drain Punch', 'Wild Charge'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252 });
    const run = (move: string, plan: SidePlan) => playClash({ mine: [dozo(move), mate], foes: [ursaluna, partner], helps: true }, plan, P());
    // Tutti e due sul compagno: la minaccia resta in campo, e dal turno 3 dorme
    expect(run('Yawn', P({ status: { user: 0, on: 0, id: 'yawn' }, target: 'second' })).lost).toBeLessThan(run('Leer', P({ target: 'second' })).lost);
  });
});

describe('Regole comuni a singolo e doppio (clashRules, 2026-12-09)', () => {
  it('Taunt: Oblivious, Mental Herb, Good as Gold, Magic Bounce e l\'Aroma Veil del compagno', () => {
    expect(tauntImmune(mk('Hatterene', 'Magic Bounce', ['Trick Room']))).toBe(true);
    expect(tauntImmune(mk('Gholdengo', 'Good as Gold', ['Nasty Plot']))).toBe(true);
    expect(tauntImmune(mk('Cresselia', 'Levitate', ['Trick Room'], 'Mental Herb'))).toBe(true);
    expect(tauntImmune(mk('Ursaluna', 'Guts', ['Facade']), mk('Indeedee-F', 'Aroma Veil', ['Follow Me']))).toBe(true);
    expect(tauntImmune(mk('Ursaluna', 'Guts', ['Facade']), mk('Indeedee-F', 'Psychic Surge', ['Follow Me']))).toBe(false);
  });

  it('Prankster: fallisce sui tipi Buio e, sul Campo Psichico, su chi tocca terra', () => {
    expect(pranksterBlocked({ types: ['Dark', 'Steel'], grounded: true }, [])).toBe(true);
    expect(pranksterBlocked({ types: ['Ground'], grounded: true }, ['psychicterrain'])).toBe(true);
    expect(pranksterBlocked({ types: ['Flying'], grounded: false }, ['psychicterrain'])).toBe(false);
  });

  it('strumenti Scelta, Protect e cali dagli avversari', () => {
    expect(holdsChoice(mk('Chi-Yu', 'Beads of Ruin', ['Overheat'], 'Choice Scarf'))).toBe(true);
    expect(holdsChoice(mk('Darmanitan-Galar', 'Gorilla Tactics', ['Icicle Crash'], 'Life Orb'))).toBe(true);
    expect(PROTECT_MOVES.has('kingsshield') && PROTECT_MOVES.has('obstruct')).toBe(true);
    expect(dropImmune(mk('Baxcalibur', 'Thermal Exchange', ['Glaive Rush'], 'Clear Amulet'))).toBe(true);
    expect(dropImmune(mk('Metagross', 'Clear Body', ['Iron Head']))).toBe(true);
    expect(dropImmune(mk('Kingambit', 'Defiant', ['Kowtow Cleave']))).toBe(false);
  });
});
