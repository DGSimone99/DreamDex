import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { ClashSetup, FoeState, SidePlan } from '../../src/engine/clashTypes';
import { playClash } from '../../src/engine/pairClash';
import { singleBreakAgainst } from '../../src/engine/singleBreak';
import { emptySet, type TeamSet } from '../../src/engine/sets';

// La regia del singolo vecchio sul motore unico (2026-12-10)
type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const bulky: Evs = { hp: 252, def: 252, spd: 4 };
const P = (more: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...more });
const show = (r: unknown) => JSON.stringify(r);
const S = (me: TeamSet, foe: TeamSet, more: Partial<ClashSetup> = {}): ClashSetup => ({ mine: [me, null], foes: [foe, null], helps: true, ...more });
const fresh = (more: Partial<FoeState> = {}): FoeState => ({ hp: 1, boosted: 0, lowered: [0, 0], guard: [0, 0], slowed: 0, brn: 0, par: 0, sleep: 0, toxN: 0, toxTurns: 0, seedN: 0, drowsy: 0, locked: null, knocked: false, taunt: 0, zUsed: false, ...more });

describe('lo scontro riparte da dove era rimasta la minaccia', () => {
  const rat = mk('Rattata', 'Run Away', ['Tackle']);
  const wall = mk('Blissey', 'Natural Cure', ['Splash'], '', 'Bold', bulky);

  it('la vita: indebolita va giù prima', () => {
    const full = playClash(S(rat, wall), P(), P()), weak = playClash(S(rat, wall), P(), P(), { foe: fresh({ hp: 0.3 }) });
    expect(weak.stopped && weak.threatHp === 0 && full.threatHp > 0, show({ full, weak })).toBe(true);
  });

  it('i potenziamenti: già a +2 colpisce più forte', () => {
    const gambit = mk('Kingambit', 'Defiant', ['Swords Dance', 'Kowtow Cleave'], '', 'Adamant', { atk: 252, hp: 252 });
    const tank = mk('Blissey', 'Natural Cure', ['Splash'], '', 'Bold', bulky);
    const plain = playClash(S(tank, gambit, { turns: 1 }), P(), P()), up = playClash(S(tank, gambit, { turns: 1 }), P(), P(), { foe: fresh({ boosted: 1 }) });
    expect(1 - up.hp[0], show({ plain, up })).toBeGreaterThan((1 - plain.hp[0]) * 1.8);
  });

  it('lo stato della minaccia e il campo tornano indietro per lo scontro dopo', () => {
    const burner = mk('Milotic', 'Marvel Scale', ['Will-O-Wisp', 'Scald'], '', 'Bold', bulky);
    const r = playClash(S(burner, rat, { turns: 2 }), P({ status: { user: 0, on: 0, id: 'willowisp' } }), P());
    expect(r.foe.brn, show(r)).toBeGreaterThan(0);
  });

  it('la vita del nostro: entra con quella che gli resta', () => {
    const r = playClash(S(wall, rat, { turns: 1 }), P(), P(), { hp: 0.5 });
    expect(r.hp[0], show(r)).toBeLessThan(0.5);
  });
});

describe('Fake Out solo al primo turno in campo', () => {
  const fake = mk('Mienfoo', 'Inner Focus', ['Fake Out', 'Drain Punch']);
  const foe = mk('Mienfoo', 'Inner Focus', ['Fake Out', 'Drain Punch']);
  it('entrando sulla minaccia: il nostro sì, lei no', () => {
    const setup = S(fake, foe, { entry: true });
    expect(plansOf(setup, 0).some(p => p.fakeOut)).toBe(true);
    expect(plansOf(setup, 1).some(p => p.fakeOut)).toBe(false);
  });
  it('lei che entra sul nostro già in campo: lei sì, il nostro no', () => {
    const setup = S(fake, foe, { entry: false });
    expect(plansOf(setup, 0).some(p => p.fakeOut)).toBe(false);
    expect(plansOf(setup, 1).some(p => p.fakeOut)).toBe(true);
  });
});

describe('due schermi costano due turni', () => {
  it('contro chi attacca di speciale mette prima Light Screen', () => {
    const both = mk('Grimmsnarl', 'Prankster', ['Reflect', 'Light Screen'], '', 'Careful', bulky);
    const caster = mk('Pichu', 'Static', ['Thunder Shock'], '', 'Modest', { spa: 252, spe: 252, hp: 4 });
    const plain = playClash(S(both, caster), P(), P()), screened = playClash(S(both, caster), P({ screen: 0 }), P());
    expect((1 - screened.hp[0]) / (1 - plain.hp[0]), show({ plain, screened })).toBeLessThan(0.65);
  });
});

describe('la regia del singolo', () => {
  const threat = mk('Rattata', 'Run Away', ['Tackle']);
  it('chi la batte senza fatica: quasi niente perso', () => {
    const team = [mk('Magikarp', 'Swift Swim', ['Splash']), mk('Machamp', 'No Guard', ['Close Combat'])];
    const r = singleBreakAgainst(team, threat);
    expect(r.lost, show(r)).toBeLessThan(0.5);
  });
  it('nessuno la ferma: due membri persi', () => {
    const team = [mk('Magikarp', 'Swift Swim', ['Splash']), mk('Feebas', 'Swift Swim', ['Splash'])];
    const r = singleBreakAgainst(team, mk('Garchomp', 'Rough Skin', ['Earthquake']));
    expect(r.lost, show(r)).toBe(2);
  });
  it('il sacrificio la indebolisce e chi viene dopo la chiude gratis', () => {
    // Magikarp cade senza fare niente; chi entra dopo la chiude: il passo dopo un KO è gratis
    const team = [mk('Magikarp', 'Swift Swim', ['Splash']), mk('Machamp', 'No Guard', ['Close Combat'])];
    const r = singleBreakAgainst(team, mk('Pikachu', 'Static', ['Thunderbolt'], '', 'Timid', { spa: 252, spe: 252, hp: 4 }));
    expect(r.steps.at(-1)?.species === 'Machamp' && r.steps.at(-1)?.result === 'closes', show(r)).toBe(true);
  });
});
