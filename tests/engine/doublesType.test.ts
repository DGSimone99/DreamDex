import { afterEach, describe, expect, it } from 'vitest';
import { teamArchetype } from '../../src/engine/archetype';
import { DOUBLES_RULES, formatRules, isOneType, NATDEX_OU_RULES } from '../../src/engine/formatRules';
import { needsArchetype } from '../../src/engine/needs';
import { rateTeam, setDoublesWeights } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { t } from '../../src/i18n';
import { fixtureData } from '../fixtures/data';
import { SAMPLE_TEAMS } from '../fixtures/sampleTeams';

const mk = (species: string, item: string, ability: string, moves: string[], nature = 'Jolly', evs: TeamSet['evs'] = { atk: 252, spe: 252, spd: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const bulky = { hp: 248, def: 252, spd: 8 };

// Tutti e 6 passivi: in singolo è uno stall
const stallTeam: TeamSet[] = [
  mk('Dondozo', 'Leftovers', 'Unaware', ['Body Press', 'Liquidation', 'Rest', 'Sleep Talk'], 'Impish', bulky),
  mk('Blissey', 'Leftovers', 'Natural Cure', ['Protect', 'Seismic Toss', 'Toxic', 'Wish'], 'Bold', bulky),
  mk('Clodsire', 'Leftovers', 'Unaware', ['Amnesia', 'Poison Jab', 'Recover', 'Spikes'], 'Careful', bulky),
  mk('Corviknight', 'Leftovers', 'Pressure', ['Body Press', 'Defog', 'Iron Defense', 'Roost'], 'Impish', bulky),
  mk('Gliscor', 'Toxic Orb', 'Poison Heal', ['Earthquake', 'Protect', 'Stealth Rock', 'Toxic'], 'Impish', bulky),
  mk('Toxapex', 'Rocky Helmet', 'Regenerator', ['Knock Off', 'Recover', 'Scald', 'Toxic Spikes'], 'Bold', bulky),
];

const doublesData = { ...fixtureData, formatId: 'natdexdoubles' as const };
/** Senza statistiche il Meta non c'è: restano le tre aree (e i pesi di prova di setDoublesWeights). */
const noMeta = { ...doublesData, stats: null };
const ouData = { ...fixtureData, formatId: 'ou' as const };
const sampleTeam = SAMPLE_TEAMS[0].team;

afterEach(() => setDoublesWeights(null));

describe('doppio: un tipo di team solo', () => {
  it('National Dex Doubles usa la regola del tipo unico, il singolo no', () => {
    expect(formatRules('natdexdoubles')).toBe(DOUBLES_RULES);
    expect(isOneType(DOUBLES_RULES)).toBe(true);
    expect(isOneType(NATDEX_OU_RULES)).toBe(false);
  });

  it('in doppio il tipo è sempre "doubles", anche con un team da stall o incompleto', () => {
    expect(teamArchetype(stallTeam, DOUBLES_RULES)!.archetype).toBe('doubles');
    expect(teamArchetype(stallTeam.slice(0, 2), DOUBLES_RULES)!.archetype).toBe('doubles');
    expect(needsArchetype(stallTeam.slice(0, 2), DOUBLES_RULES)).toBe('doubles');
    expect(teamArchetype([], DOUBLES_RULES)).toBeNull();
  });

  it('in doppio le tre aree pesano un terzo e non c\'è "vicino a"', () => {
    const r = rateTeam(stallTeam, doublesData)!;
    expect(r.teamType).toBe('doubles');
    // Col Meta a sé (2026-12-05): 35 al Meta, il resto in parti uguali; senza meta un terzo l'una
    expect(r.weights.meta).toBeCloseTo(0.35, 6);
    for (const key of ['strength', 'defense', 'speed'] as const) expect(r.weights[key]).toBeCloseTo(0.65 / 3, 6);
    expect(rateTeam(stallTeam, noMeta)!.weights).toEqual({ strength: 1 / 3, defense: 1 / 3, speed: 1 / 3 });
    // Anche incompleto: "doubles", non "balance"
    expect(rateTeam(stallTeam.slice(0, 2), doublesData)!.teamType).toBe('doubles');
  });

  it('setDoublesWeights cambia solo i pesi del doppio', () => {
    const before = rateTeam(sampleTeam, ouData)!;
    setDoublesWeights({ strength: 0.5, defense: 0.3, speed: 0.2 });
    expect(rateTeam(stallTeam, noMeta)!.weights).toEqual({ strength: 0.5, defense: 0.3, speed: 0.2 });
    const during = rateTeam(sampleTeam, ouData)!;
    expect(during.overall).toBe(before.overall);
    expect(during.weights).toEqual(before.weights);
    setDoublesWeights(null);
    expect(rateTeam(stallTeam, noMeta)!.weights).toEqual({ strength: 1 / 3, defense: 1 / 3, speed: 1 / 3 });
  });


  it('i nomi: Doppio / Doubles', () => {
    expect(t('it', 'archetype.doubles')).toBe('Doppio');
    expect(t('en', 'archetype.doubles')).toBe('Doubles');
  });
});
