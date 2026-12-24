import { describe, expect, it } from 'vitest';
import { bonusMalusCatalog, rateTeam } from '../../src/engine/rating';
import { DOUBLES_RULES } from '../../src/engine/formatRules';
import type { TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, item: string, ability: string, moves: string[], nature = 'Jolly'): TeamSet =>
  ({ species, item, ability, moves, nature, evs: { hp: 4, atk: 252, spe: 252 } });

/** Peso morto in singolo (2026-12-24): conta quello che il membro fa nel team, non la sua forza. */
describe('Peso morto in singolo', () => {
  const five = [
    mk('Great Tusk', 'Leftovers', 'Protosynthesis', ['Headlong Rush', 'Ice Spinner', 'Rapid Spin', 'Stealth Rock']),
    mk('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Kowtow Cleave', 'Sucker Punch', 'Iron Head', 'Swords Dance'], 'Adamant'),
    mk('Dragapult', 'Life Orb', 'Infiltrator', ['Dragon Darts', 'U-turn', 'Phantom Force']),
    mk('Corviknight', 'Leftovers', 'Pressure', ['Body Press', 'Roost', 'U-turn', 'Defog'], 'Impish'),
    mk('Ogerpon-Wellspring', 'Wellspring Mask', 'Water Absorb', ['Ivy Cudgel', 'Horn Leech', 'Play Rough']),
  ];
  const luvdisc = (moves = ['Scald', 'Ice Beam']) => mk('Luvdisc', 'Leftovers', 'Swift Swim', moves, 'Modest');
  const weak = (team: TeamSet[], data = fixtureData) => rateTeam(team, data)!.penalty.items.filter(i => i.catalog === 'weakMember');

  it('Luvdisc in un team completo non porta niente: −4, e solo a lui', () => {
    const r = rateTeam([...five, luvdisc()], fixtureData)!;
    expect(r.breakthrough).not.toBeNull();
    const items = r.penalty.items.filter(i => i.catalog === 'weakMember');
    expect(items.map(i => [i.parts?.member, i.points])).toEqual([['Luvdisc', 4]]);
    expect(items[0].text).toBe('In questo team Luvdisc porta poco: nel Meta, in difesa e come aiuto ai compagni');
    expect(r.overall).toBe(Math.min(100, Math.max(0, r.base - r.penalty.total + r.bonus.total)));
  });

  it('chi è utile in una giocata del Meta non lo prende mai', () => {
    const r = rateTeam([...five, luvdisc()], fixtureData)!;
    const steps = r.breakthrough!.rows.flatMap(row => row.steps);
    const dead = weak([...five, luvdisc()]).map(i => i.parts?.member);
    for (const s of steps) if (s.result !== 'ko' || (s.dealt ?? 0) >= 0.5) expect(dead).not.toContain(s.species);
    // Chi cade in uno scontro porta con sé il danno fatto
    for (const s of steps) if (s.result === 'ko' && !s.carrier) expect(s.dealt).toBeGreaterThanOrEqual(0);
  });

  it('un team incompleto non lo prende', () => {
    expect(weak([five[0], luvdisc()])).toEqual([]);
  });

  it("chi porta un'utilità vera è salvo, Ditto con Imposter pure", () => {
    expect(weak([...five, mk('Delibird', 'Leftovers', 'Hustle', ['Spikes', 'Present'])])).toEqual([]);
    expect(weak([...five, mk('Ditto', 'Choice Scarf', 'Imposter', ['Transform'])])).toEqual([]);
  });

  it('la seconda Mega, che combatte senza pietra, non lo prende', () => {
    const lopunny = (item: string) => mk('Lopunny', item, 'Limber', ['Splash']);
    const team = [...five.slice(0, 4), mk('Diancie', 'Diancite', 'Clear Body', ['Diamond Storm', 'Moonblast'])];
    expect(weak([...team, lopunny('Lopunnite')])).toEqual([]);
    // Lo stesso Lopunny senza pietra lo prende
    expect(weak([...team, lopunny('')]).map(i => i.parts?.member)).toEqual(['Lopunny']);
  });

  it('senza dati del meta resta la forza del Pokémon', () => {
    expect(weak([luvdisc()], { ...fixtureData, stats: null }).map(i => i.points)).toEqual([4]);
  });

  it('il catalogo spiega la regola del formato', () => {
    const when = (rules?: typeof DOUBLES_RULES) => bonusMalusCatalog('it', rules).find(e => e.key === 'weakMember')!.when;
    expect(when()).toContain('meno del 50%');
    expect(when()).toContain('al massimo 3 tipi');
    expect(when(DOUBLES_RULES)).toBe('Un membro troppo debole per il formato');
  });
});
