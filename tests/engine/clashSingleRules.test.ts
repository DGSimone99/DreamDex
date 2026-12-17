import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { ClashSetup, SidePlan } from '../../src/engine/clashTypes';
import { clash, playClash } from '../../src/engine/pairClash';
import { emptySet, type TeamSet } from '../../src/engine/sets';

// Le regole del singolo vecchio rimesse nel motore unico (2026-12-09): valgono per singolo e doppio
type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const bulky: Evs = { hp: 252, def: 252, spd: 4 };
const P = (more: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...more });
const show = (r: unknown) => JSON.stringify(r);
const single = (me: TeamSet, foe: TeamSet): ClashSetup => ({ mine: [me, null], foes: [foe, null], helps: true });
/** Vita tolta alla minaccia in uno scontro senza KO (6 turni). */
const dealt = (setup: ClashSetup, mine: SidePlan, foes: SidePlan = P()) => 1 - playClash(setup, mine, foes).threatHp;

/** Il rapporto atteso, a meno degli arrotondamenti del calcolo dei danni (numeri interi). */
const near = (x: number, want: number, why: unknown) => expect(Math.abs(x - want), show({ x, want, why })).toBeLessThan(0.015);

const wall = mk('Blissey', 'Natural Cure', ['Splash'], '', 'Bold', { hp: 252, def: 252, spd: 4 });

describe('potenziamenti su tutte le statistiche', () => {
  it('Bulk Up alza anche la Difesa: i colpi fisici fanno meno che contro Hone Claws', () => {
    const hitter = mk('Rattata', 'Guts', ['Tackle']);
    const bulkUp = mk('Conkeldurr', 'Guts', ['Bulk Up', 'Tackle'], '', 'Adamant', bulky);
    const claws = { ...bulkUp, moves: ['Hone Claws', 'Tackle'] };
    const a = dealt(single(hitter, bulkUp), P(), P({ setup: 0 })), b = dealt(single(hitter, claws), P(), P({ setup: 0 }));
    expect(a, show({ a, b })).toBeLessThan(b - 1e-6);
  });

  it('Calm Mind alza anche la Difesa Speciale: i colpi speciali fanno meno che contro Growth', () => {
    const caster = mk('Pichu', 'Static', ['Thunder Shock'], '', 'Modest', { spa: 252, spe: 252, hp: 4 });
    const calm = mk('Clefable', 'Magic Guard', ['Calm Mind', 'Moonblast'], '', 'Bold', { hp: 252, def: 252, spd: 4 });
    const growth = { ...calm, moves: ['Growth', 'Moonblast'] };
    const a = dealt(single(caster, calm), P(), P({ setup: 0 })), b = dealt(single(caster, growth), P(), P({ setup: 0 }));
    expect(a, show({ a, b })).toBeLessThan(b - 1e-6);
  });
});

describe('schermi col loro valore vero', () => {
  it('in singolo Reflect dimezza i colpi fisici, per 5 turni', () => {
    const reflect = mk('Grimmsnarl', 'Prankster', ['Reflect'], '', 'Careful', { hp: 252, def: 252, spd: 4 });
    const hitter = mk('Rattata', 'Run Away', ['Tackle']);
    const setup: ClashSetup = { mine: [reflect, null], foes: [hitter, null], helps: true };
    const plain = playClash(setup, P(), P()), screened = playClash(setup, P({ screen: 0 }), P());
    // Turni 1–5 a metà, il 6 pieno: 3,5 colpi invece di 6
    near((1 - screened.hp[0]) / (1 - plain.hp[0]), 3.5 / 6, { plain, screened });
  });
});

describe('meteo con la mossa: costa un turno e dura 5 turni', () => {
  const lotad = mk('Lotad', 'Swift Swim', ['Rain Dance', 'Water Gun'], '', 'Modest', { spa: 252, spe: 252, hp: 4 });

  it('Rain Dance è un piano; senza usarla non piove', () => {
    expect(plansOf(single(lotad, wall), 0).some(p => p.field === 0)).toBe(true);
    const noMove = { ...lotad, moves: ['Water Gun'] };
    expect(dealt(single(lotad, wall), P())).toBeCloseTo(dealt(single(noMove, wall), P()), 6);
  });

  it('Rain Dance al turno 1: piove dal turno 2 al 5 (4 colpi a 1,5), il 6 asciutto', () => {
    const plain = dealt(single(lotad, wall), P()), rain = dealt(single(lotad, wall), P({ field: 0 }));
    near(rain / plain, 7 / 6, { plain, rain });
  });

  it('con Damp Rock piove 8 turni: fino alla fine dello scontro', () => {
    const rock = { ...lotad, item: 'Damp Rock' };
    const plain = dealt(single(rock, wall), P()), rain = dealt(single(rock, wall), P({ field: 0 }));
    near(rain / plain, 7.5 / 6, { plain, rain });
  });

  it('Drizzle mette la pioggia entrando, anche lei per 5 turni', () => {
    const drizzle = mk('Politoed', 'Drizzle', ['Water Gun'], '', 'Modest', { spa: 252, spe: 252, hp: 4 });
    const dry = { ...drizzle, ability: 'Water Absorb' };
    const a = dealt(single(drizzle, wall), P()), b = dealt(single(dry, wall), P());
    near(a / b, 8.5 / 6, { a, b });
  });
});

describe('Shedinja e il suo solo PS', () => {
  it('scottato va KO a fine turno (quanto attecchisce Will-O-Wisp: entro due turni)', () => {
    const shedinja = mk('Shedinja', 'Wonder Guard', ['Shadow Sneak'], '', 'Adamant');
    const burner = mk('Milotic', 'Marvel Scale', ['Will-O-Wisp', 'Scald'], '', 'Bold', { hp: 252, def: 252, spd: 4 });
    const r = playClash(single(burner, shedinja), P({ status: { user: 0, on: 0, id: 'willowisp' } }), P());
    expect(r.stopped && r.turns <= 2, show(r)).toBe(true);
  });
});

describe('Choice Scarf tolta con Knock Off', () => {
  it('senza la Scarf la minaccia torna lenta: al turno 2 muove prima chi la chiude', () => {
    const chomp = mk('Garchomp', 'Rough Skin', ['Dragon Claw'], 'Choice Scarf', 'Adamant', { spe: 252 });
    const weavile = mk('Weavile', 'Pressure', ['Knock Off', 'Ice Spinner'], '', 'Jolly');
    const knocked = playClash(single(weavile, chomp), P({ knock: 0 }), P());
    // Sticky Hold: Knock Off non toglie la Scarf, la minaccia resta più veloce e chiude lei
    const kept = playClash(single(weavile, { ...chomp, ability: 'Sticky Hold' }), P({ knock: 0 }), P());
    expect(knocked.stopped && !kept.stopped, show({ knocked, kept })).toBe(true);
  });
});

describe('cura mentre la minaccia si protegge', () => {
  it('chi mette pressione usa la sua mossa di recupero nel turno di Protect', () => {
    const pex = mk('Toxapex', 'Limber', ['Toxic', 'Protect', 'Tackle'], '', 'Bold', { hp: 252, def: 252, spd: 4 });
    const hippo = mk('Hippowdon', 'Sand Force', ['Bulldoze', 'Slack Off'], '', 'Adamant', { atk: 252, hp: 252, def: 4 });
    const healer = playClash(single(hippo, pex), P(), P({ wear: 0 }));
    const plain = playClash(single({ ...hippo, moves: ['Bulldoze'] }, pex), P(), P({ wear: 0 }));
    expect(healer.hp[0], show({ healer, plain })).toBeGreaterThan(plain.hp[0] + 0.05);
  });
});

// Il confronto riga per riga col singolo vecchio (2026-12-10)
const S = (me: TeamSet, foe: TeamSet, more: Partial<ClashSetup> = {}): ClashSetup => ({ ...single(me, foe), ...more });

describe('nel singolo conta chi entra per ultimo', () => {
  it('il meteo: Politoed che entra su Torkoal porta la pioggia; se Torkoal entra su di lui resta il sole', () => {
    const toed = mk('Politoed', 'Drizzle', ['Water Gun'], '', 'Modest', { spa: 252, spe: 252, hp: 4 });
    const koal = mk('Torkoal', 'Drought', ['Splash'], '', 'Bold', bulky);
    const rain = playClash(S(toed, koal, { entry: true }), P(), P()), sun = playClash(S(toed, koal, { entry: false }), P(), P());
    expect(rain.turns, show({ rain, sun })).toBeLessThan(sun.turns);
  });

  it('Intimidate: conta solo per chi entra (Arcanine già in campo non intimidisce chi arriva)', () => {
    const arc = mk('Arcanine', 'Intimidate', ['Splash'], '', 'Bold', bulky);
    const rat = mk('Rattata', 'Run Away', ['Tackle']);
    const cut = playClash(S(arc, rat, { entry: true }), P(), P()), plain = playClash(S({ ...arc, ability: 'Flash Fire' }, rat, { entry: true }), P(), P());
    const front = playClash(S(arc, rat, { entry: false }), P(), P()), frontPlain = playClash(S({ ...arc, ability: 'Flash Fire' }, rat, { entry: false }), P(), P());
    expect(cut.hp[0], show({ cut, plain })).toBeGreaterThan(plain.hp[0] + 0.05);
    expect(front.hp[0]).toBeCloseTo(frontPlain.hp[0], 6);
  });
});

describe('lo stato messo entrando', () => {
  it('Toxic sul membro che entra è al posto del colpo: dopo la minaccia ha ancora il turno 1', () => {
    const mil = mk('Milotic', 'Marvel Scale', ['Toxic', 'Scald'], '', 'Bold', bulky);
    const tox = P({ status: { user: 0, on: 0, id: 'toxic' } });
    const entry = playClash(S(wall, mil, { entry: true }), P(), tox), front = playClash(S(wall, mil, { entry: false }), P(), tox);
    // Entrando prende il veleno e poi un Scald in più (al turno 1) di chi era già in campo
    expect(entry.hp[0], show({ entry, front })).toBeLessThan(front.hp[0] - 0.03);
  });
});

describe('chi la chiude e il muro', () => {
  it('il membro della panchina la manda KO dopo il sacrificio', () => {
    const karp = mk('Magikarp', 'Swift Swim', ['Splash']);
    const pika = mk('Pikachu', 'Static', ['Thunderbolt'], '', 'Timid', { spa: 252, spe: 252, hp: 4 });
    const golem = mk('Golem', 'Sturdy', ['Earthquake']);
    const r = clash(S(karp, pika, { entry: true, bench: [golem] }));
    expect(r.stopped && r.closer === 0 && r.enter?.[0]?.set === golem, show(r)).toBe(true);
  });

  it('il muro che regge fino alla fine non costa mai più di un membro', () => {
    const arc = mk('Arcanine', 'Flash Fire', ['Splash'], '', 'Bold', bulky);
    const r = playClash(S(arc, mk('Rattata', 'Run Away', ['Tackle']), { entry: false }), P(), P());
    expect(r.stopped && r.hp[0] < 0.5 && r.lost <= 1, show(r)).toBe(true);
  });
});

describe('le mosse giuste al momento giusto', () => {
  it('tolto lo strumento, Knock Off lascia il posto a una mossa più forte', () => {
    const purr = mk('Purrloin', 'Limber', ['Knock Off', 'Night Slash']);
    const blissL = { ...wall, item: 'Leftovers' };
    const both = playClash(S(purr, blissL), P(), P()), knock = playClash(S({ ...purr, moves: ['Knock Off'] }, blissL), P(), P());
    expect(both.turns, show({ both, knock })).toBeLessThan(knock.turns);
  });

  it('più lento e sta per cadere: usa la mossa con priorità per colpire prima', () => {
    const scizor = mk('Scizor', 'Light Metal', ['Bullet Punch', 'X-Scissor'], '', 'Brave', { atk: 252, hp: 4 });
    const zam = mk('Alakazam', 'Inner Focus', ['Fire Blast'], '', 'Timid', { spa: 252, spe: 252, hp: 4 });
    const r = playClash(S(scizor, zam), P(), P());
    expect(r.threatHp, show(r)).toBeLessThan(1);
  });

  it('Whirlwind va per ultimo: la minaccia potenziata colpisce prima (Haze invece va prima)', () => {
    const skarm = mk('Skarmory', 'Sturdy', ['Whirlwind'], '', 'Jolly', { spe: 252 });
    const gambit = mk('Kingambit', 'Defiant', ['Swords Dance', 'Kowtow Cleave'], '', 'Adamant', { atk: 252, hp: 252 });
    const whirl = playClash(S(skarm, gambit), P(), P({ setup: 0 })), haze = playClash(S({ ...skarm, moves: ['Haze'] }, gambit), P(), P({ setup: 0 }));
    expect(whirl.turns, show({ whirl, haze })).toBeLessThan(haze.turns);
  });

  it('Sucker Punch fallisce contro Destiny Bond: la minaccia colpisce con l\'altra mossa e cade con Gengar', () => {
    const gengar = mk('Gengar', 'Cursed Body', ['Destiny Bond', 'Shadow Ball'], '', 'Timid', { spa: 252, spe: 252, hp: 4 });
    const gambit = mk('Kingambit', 'Defiant', ['Sucker Punch', 'Iron Head'], '', 'Adamant', { atk: 252, hp: 252 });
    const r = playClash(S(gengar, gambit), P(), P());
    expect(r.stopped && r.hp[0] === 0, show(r)).toBe(true);
  });
});

describe('i colpi che cambiano le statistiche di chi li usa (2026-12-10)', () => {
  it('Hammer Arm rallenta: Machamp colpisce una volta e poi Conkeldurr muove prima (con Contrary resta veloce)', () => {
    const champ = mk('Machamp', 'Guts', ['Hammer Arm'], '', 'Jolly');
    const conk = mk('Conkeldurr', 'Iron Fist', ['Drain Punch'], '', 'Adamant');
    const slow = playClash(S(champ, conk), P(), P()), fast = playClash(S({ ...champ, ability: 'Contrary' }, conk), P(), P());
    expect(slow.dealt, show({ slow, fast })).toBeLessThan(fast.dealt * 0.6);
  });

  it('Power-Up Punch: il secondo colpo fa una volta e mezza il primo', () => {
    const pup = mk('Machamp', 'Guts', ['Power-Up Punch']);
    const one = 1 - playClash(S(pup, wall, { turns: 1 }), P(), P()).threatHp, two = 1 - playClash(S(pup, wall, { turns: 2 }), P(), P()).threatHp;
    near((two - one) / one, 1.5, { one, two });
  });
});
