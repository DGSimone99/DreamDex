import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { defenseSharesOf } from '../../src/engine/defense';
import { metaIsSeparate } from '../../src/engine/formatRules';
import { offenseSharesOf } from '../../src/engine/offense';
import { DOUBLES_META_WEIGHTS, rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, ability: string, moves: string[], item = ''): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature: 'Adamant', evs: { atk: 252, spe: 252, hp: 4 } });

const doublesData: EngineData = { ...fixtureData, formatId: 'natdexdoubles' };
const noStats: EngineData = { stats: null, sets: {}, formatId: 'natdexdoubles' };

const team: TeamSet[] = [
  mk('Torkoal', 'Drought', ['Eruption', 'Earth Power', 'Protect']),
  mk('Venusaur', 'Chlorophyll', ['Sludge Bomb', 'Energy Ball', 'Protect']),
  mk('Garchomp', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Protect']),
  mk('Incineroar', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot']),
  mk('Rillaboom', 'Grassy Surge', ['Fake Out', 'Grassy Glide', 'Wood Hammer', 'U-turn']),
  mk('Amoonguss', 'Regenerator', ['Rage Powder', 'Spore', 'Pollen Puff', 'Protect']),
];

describe('il Meta è un\'area a sé anche in doppio', () => {
  it('col meta il doppio ha il Meta a sé; senza statistiche no', () => {
    expect(metaIsSeparate(doublesData)).toBe(true);
    expect(metaIsSeparate(noStats)).toBe(false);
  });

  it('Offesa solo sui tipi, Difesa solo sui tipi: il Recupero in doppio non conta (2026-12-08)', () => {
    expect(offenseSharesOf(doublesData)).toEqual({ types: 1, meta: 0 });
    expect(defenseSharesOf(doublesData)).toEqual({ types: 1, meta: 0, sustain: 0 });
  });

  it('il voto ha la prova di sfondamento e quattro aree: Meta 35, le altre tre uguali', () => {
    const rating = rateTeam(team, doublesData)!;
    expect(rating.breakthrough).not.toBeNull();
    expect(rating.areas.map(a => a.key)).toContain('meta');
    expect(DOUBLES_META_WEIGHTS.meta).toBe(35);
    expect(rating.weights.meta).toBeCloseTo(0.35, 6);
    for (const key of ['defense', 'strength', 'speed'] as const) expect(rating.weights[key]).toBeCloseTo(0.65 / 3, 6);
  });

  it('senza statistiche: niente Meta, tre aree a un terzo', () => {
    const rating = rateTeam(team, noStats)!;
    expect(rating.breakthrough).toBeNull();
    for (const key of ['defense', 'strength', 'speed'] as const) expect(rating.weights[key]).toBeCloseTo(1 / 3, 6);
  });

  it('un team di due membri prende comunque il voto', () => {
    const rating = rateTeam(team.slice(0, 2), doublesData)!;
    expect(rating.overall).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(rating.breakthrough!.value)).toBe(true);
  });
});

describe('la prova del Meta in doppio: mosse a due bersagli al 75% anche per i colpi del team', () => {
  // Dal 2026-12-06 la prova in doppio è due contro due (pairClash.ts) e non ha più il diario dello scambio:
  // il 75% su due bersagli e il 100% su uno solo si controllano lì, sullo scontro vero
  it('Heat Wave su due bersagli in piedi toglie meno vita che su uno solo', async () => {
    const { playClash } = await import('../../src/engine/pairClash');
    const heatran = mk('Heatran', 'Flash Fire', ['Heat Wave']);
    const idle = mk('Blissey', 'Natural Cure', ['Soft-Boiled']);
    const target = mk('Blissey', 'Natural Cure', ['Soft-Boiled']);
    const plan = { target: 'first' as const, allyHit: 'avoid' as const };
    const alone = playClash({ mine: [heatran, idle], foes: [target, null] }, plan, plan);
    const two = playClash({ mine: [heatran, idle], foes: [target, idle] }, plan, plan);
    expect(alone.threatHp).toBeGreaterThan(0);
    expect((1 - two.threatHp) / (1 - alone.threatHp)).toBeCloseTo(0.75, 2);
  });
});
