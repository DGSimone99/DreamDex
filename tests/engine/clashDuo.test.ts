import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { ClashSetup, PairLog, SidePlan } from '../../src/engine/clashTypes';
import { clash, playClash } from '../../src/engine/pairClash';
import type { TeamSet } from '../../src/engine/sets';

const mk = (species: string, ability: string, moves: string[], item = ''): TeamSet => ({ species, ability, moves, item, nature: 'Serious', evs: {} });
const P = (plan: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...plan });
const chomp = mk('Garchomp', 'Rough Skin', ['Earthquake', 'Dragon Claw']);
const mane = mk('Flutter Mane', 'Protosynthesis', ['Moonblast', 'Shadow Ball']);
const karp = mk('Magikarp', 'Swift Swim', ['Tackle']);
const blissey = mk('Blissey', 'Natural Cure', ['Soft-Boiled', 'Seismic Toss'], 'Leftovers');
const incin = mk('Incineroar', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot']);
const duo = (mine: ClashSetup['mine'], foes: ClashSetup['foes']): ClashSetup => ({ mine, foes, helps: true, duo: true });

describe('coppia vera: i due del meta contano alla pari', () => {
  it('caduto solo il primo lo scontro va avanti: serve anche il secondo', () => {
    const log: PairLog = { events: [], start: [] };
    const r = playClash(duo([chomp, mane], [karp, karp]), P(), P(), { pairLog: log });
    expect(r.stopped).toBe(true);
    expect(r.threatHp).toBe(0);
    const last = log.events.filter(e => e.kind === 'act').at(-1)!;
    expect(last.kind === 'act' && last.after.slice(2).every(hp => hp <= 1e-9)).toBe(true);
  });

  it('se ne resta uno in piedi non è una vittoria piena, anche se il primo è caduto', () => {
    // Magikarp cade subito, Blissey si cura: contro la sola minaccia sarebbe fermata senza perdere niente
    const weak = mk('Pikachu', 'Static', ['Thunderbolt']);
    const alone = clash({ ...duo([weak, weak], [karp, blissey]), duo: undefined });
    const both = clash(duo([weak, weak], [karp, blissey]));
    expect(alone.stopped).toBe(true);
    expect(both.threatHp).toBeGreaterThan(0.2);
    expect(both.lost).toBeGreaterThan(alone.lost);
  });

  it('l\'ordine dei due del meta conta poco: vince o perde allo stesso modo', () => {
    const a = clash(duo([chomp, mane], [incin, karp])), b = clash(duo([chomp, mane], [karp, incin]));
    expect(a.stopped).toBe(b.stopped);
    expect(Math.abs(a.lost - b.lost)).toBeLessThan(0.35);
  });

  it('Parting Shot: Incineroar può usarla anche dopo Fake Out, cala le statistiche e resta in campo', () => {
    const setup = duo([chomp, blissey], [incin, karp]);
    const plan = plansOf(setup, 1).find(p => p.fakeOut?.user === 0 && p.swap?.turn === 2);
    expect(plan).toBeDefined();
    const log: PairLog = { events: [], start: [] };
    playClash(setup, P(), plan!, { pairLog: log });
    expect(log.events.some(e => e.kind === 'act' && e.at === 2 && e.move === 'Parting Shot')).toBe(true);
    expect(log.events.some(e => e.kind === 'enter' && e.at >= 2)).toBe(false);
    // Chi la prende fa meno danno
    const hurt = (p: SidePlan) => playClash({ ...setup, turns: 2 }, P(), p).threatHp;
    expect(hurt(P({ swap: { slot: 0, to: 0, turn: 1 } }))).toBeGreaterThan(hurt(P()));
  });

  describe('tre Pokémon per fermarne due', () => {
    const strong: ClashSetup['foes'] = [mane, chomp];
    const bench = [karp, { ...karp, item: 'Leftovers' }, { ...karp, item: 'Sitrus Berry' }];
    const entries = (setup: ClashSetup) => {
      const log: PairLog = { events: [], start: [] };
      const r = playClash(setup, P(), P(), { pairLog: log });
      return { r, entered: log.events.filter(e => e.kind === 'enter' && e.at < 2).length };
    };
    it('entra una riserva sola, e caduti tutti e tre vale zero', () => {
      const { r, entered } = entries({ ...duo([karp, karp], strong), bench });
      expect(entered).toBe(1);
      expect(r.stopped).toBe(false);
      expect(r.lost).toBe(3);
    });
    it('due caduti non bastano per perdere: la riserva può ancora chiuderla', () => {
      const out = clash({ ...duo([karp, karp], [mk('Pikachu', 'Static', ['Thunderbolt']), mk('Pikachu', 'Static', ['Thunderbolt'])]), bench: [chomp] });
      expect(out.stopped).toBe(true);
      expect(out.lost).toBeGreaterThanOrEqual(1);
      expect(out.lost).toBeLessThan(3);
    });
    it('nel singolo e senza coppia vera si perde ancora a due', () => {
      expect(entries({ ...duo([karp, karp], strong), duo: undefined, bench }).r.lost).toBe(2);
    });
  });

  it('U-turn del meta è un colpo normale: non resta fermo chi ha solo quella', () => {
    const r = playClash(duo([mk('Alakazam', 'Inner Focus', ['Calm Mind']), karp], [mk('Landorus-Therian', 'Intimidate', ['U-turn']), karp]), P(), P());
    expect(r.hp[0]).toBe(0);
  });
});
