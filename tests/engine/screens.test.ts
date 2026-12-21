import { describe, expect, it } from 'vitest';
import { typedHits } from '../../src/engine/defense';
import { SCREEN_SHARE, SCREEN_SHARE_CLAY, teamScreens } from '../../src/engine/metaHold';
import { screensFit } from '../../src/engine/coherence';
import { formatRules } from '../../src/engine/formatRules';
import { teamOffense } from '../../src/engine/offense';
import { screenPlans, screenTurns } from '../../src/engine/teamField';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const set = (species: string, item: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), item, ability, moves });
const tusk = set('Great Tusk', 'Leftovers', 'Protosynthesis', ['Headlong Rush']);
const grimm = (item: string) => set('Grimmsnarl', item, 'Prankster', ['Reflect', 'Light Screen']);

describe('schermi in Difesa', () => {
  it('Reflect e Light Screen per la quota di partita: 5 turni, 8 con Light Clay', () => {
    expect(teamScreens([tusk])).toEqual({ physical: 0, special: 0 });
    expect(teamScreens([tusk, grimm('Leftovers')])).toEqual({ physical: SCREEN_SHARE, special: SCREEN_SHARE });
    expect(teamScreens([tusk, grimm('Light Clay')])).toEqual({ physical: SCREEN_SHARE_CLAY, special: SCREEN_SHARE_CLAY });
  });

  it('Aurora Veil conta solo con la neve del team', () => {
    const veil = set('Ninetales-Alola', 'Light Clay', 'Snow Cloak', ['Aurora Veil']);
    expect(teamScreens([veil])).toEqual({ physical: 0, special: 0 });
    const snow = { ...veil, ability: 'Snow Warning' };
    expect(teamScreens([snow])).toEqual({ physical: SCREEN_SHARE_CLAY, special: SCREEN_SHARE_CLAY });
  });

  const on = true, no = false;
  const doubles = { ...fixtureData, formatId: 'natdexdoubles' as const };
  const zama = (item: string, moves: string[]) => set('Zamazenta', item, 'Dauntless Shield', moves);
  const both = ['Reflect', 'Light Screen', 'Body Press'];

  it('singolo, schermi di un compagno: al primo turno, in tutti e tre con Light Clay', () => {
    const plans = (mate: TeamSet) => screenPlans(tusk, [tusk, mate], fixtureData);
    for (const plan of plans(grimm('Leftovers'))) expect(plan).toEqual([[on, no, no], [on, no, no]]);
    for (const plan of plans(grimm('Light Clay'))) expect(plan).toEqual([[on, on, on], [on, on, on]]);
    expect(plans(zama('', ['Reflect']))).toEqual([[[on, no, no], [no, no, no]]]);
    expect(screenPlans(tusk, [tusk], fixtureData)).toEqual([]);
  });

  it('chi li mette spende un turno per schermo: il primo lo copre dal secondo turno, il secondo dal terzo; con Prankster un turno prima', () => {
    const z = zama('Light Clay', both), g = grimm('Light Clay');
    expect(screenTurns(z, [z])).toBe(2);
    expect(screenPlans(z, [z], fixtureData)).toEqual([[[no, on, on], [no, no, on]], [[no, no, on], [no, on, on]]]);
    expect(screenPlans(g, [g], fixtureData)).toEqual([[[on, on, on], [no, on, on]], [[no, on, on], [on, on, on]]]);
  });

  it('in doppio il compagno è in campo insieme: valgono come per chi li mette, anche senza Light Clay', () => {
    const z = zama('', both);
    expect(screenPlans(tusk, [tusk, z], doubles)).toEqual(screenPlans(z, [tusk, z], doubles));
  });

  it('Aurora Veil copre i due lati con un turno solo, e solo con la neve', () => {
    const veil = (ability: string) => set('Ninetales-Alola', 'Light Clay', ability, ['Aurora Veil']);
    const snow = veil('Snow Warning'), dry = veil('Snow Cloak');
    expect(screenTurns(snow, [snow])).toBe(1);
    expect(screenPlans(tusk, [tusk, snow], fixtureData)).toEqual([[[on, on, on], [on, on, on]]]);
    expect(screenTurns(dry, [dry])).toBe(0);
    expect(screenPlans(tusk, [tusk, dry], fixtureData)).toEqual([]);
  });

  it('nella Difesa alzano i crediti dei compagni, non le fasce né i danni mostrati', () => {
    for (const data of [fixtureData, doubles]) {
      const plain = typedHits(tusk, data, [tusk]), screened = typedHits(tusk, data, [tusk, grimm('Light Clay')]);
      const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
      expect(sum(screened.credits)).toBeGreaterThan(sum(plain.credits));
      screened.credits.forEach((x, i) => expect(x).toBeGreaterThanOrEqual(plain.credits[i]));
      expect(screened.bands).toEqual(plain.bands);
      expect(screened.held).toEqual(plain.held);
    }
  });

  it('in Offesa chi li mette attacca solo nei turni che restano', () => {
    const credits = (moves: string[]) => { const z = zama('', moves); return teamOffense([z], fixtureData).members[0].hits.map(h => h.credit); };
    const free = credits(['Body Press', 'Crunch']);
    credits(['Body Press', 'Crunch', 'Reflect']).forEach((x, i) => expect(x).toBeCloseTo((2 / 3) * free[i], 9));
    credits(['Body Press', 'Crunch', 'Reflect', 'Light Screen']).forEach((x, i) => expect(x).toBeCloseTo(free[i] / 3, 9));
  });

  it('i consigli: solo chi è veloce o ha Prankster, e in singolo con almeno tre compagni che danzano', () => {
    const dancer = set('Garchomp', '', 'Rough Skin', ['Swords Dance', 'Earthquake']);
    const singles = formatRules('ou'), pairs = formatRules('gen9doublesou');
    const z = zama('Light Clay', both), slow = set('Slowbro', 'Light Clay', 'Regenerator', both);
    expect(screensFit(z, [dancer, dancer, dancer], singles)).toBe(true);
    expect(screensFit(z, [dancer, dancer, tusk], singles)).toBe(false);
    expect(screensFit(z, [tusk], pairs)).toBe(true);
    expect(screensFit(grimm(''), [dancer, dancer, dancer], singles)).toBe(true);
    expect(screensFit(slow, [dancer, dancer, dancer], singles)).toBe(false);
    // Chi li ha già non li perde, e un set senza schermi va sempre bene
    expect(screensFit(slow, [], singles, slow)).toBe(true);
    expect(screensFit(tusk, [], singles)).toBe(true);
  });
});
