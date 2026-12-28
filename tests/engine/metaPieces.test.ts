import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { defaultChoice, fillProposals, fillSteps } from '../../src/engine/fillProposals';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { forgetPieces, metaThreatCount, packMeta, primeMeta } from '../../src/engine/metaPieces';
import { rateTeam } from '../../src/engine/rating';
import { readyTeam } from '../../src/engine/readyTeam';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, item: string, ability: string, moves: string[]): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature: 'Adamant', evs: { atk: 252, spe: 252, hp: 4 } });
const team: TeamSet[] = [
  mk('Garchomp', 'Rocky Helmet', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Stealth Rock', 'Swords Dance']),
  mk('Incineroar', 'Leftovers', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot']),
  // Una mossa di stato bloccata dalla Choice e due Mega: il voto li legge a modo suo, e i pezzi devono fare lo stesso
  mk('Rillaboom', 'Choice Band', 'Grassy Surge', ['Swords Dance', 'Grassy Glide', 'Wood Hammer', 'U-turn']),
  mk('Scizor', 'Scizorite', 'Technician', ['Bullet Punch', 'U-turn', 'Swords Dance', 'Roost']),
  mk('Venusaur', 'Venusaurite', 'Chlorophyll', ['Sludge Bomb', 'Energy Ball', 'Synthesis', 'Leech Seed']),
  mk('Toxapex', 'Black Sludge', 'Regenerator', ['Surf', 'Haze', 'Recover', 'Toxic Spikes']),
];
const singles: EngineData = { ...fixtureData, formatId: 'ou' };
const doubles: EngineData = { ...fixtureData, formatId: 'natdexdoubles' };
const split = (data: EngineData, parts: number) =>
  Array.from({ length: parts }, (_, p) => Array.from({ length: metaThreatCount(data) }, (_, i) => i).filter(i => i % parts === p));

describe('il Meta di un voto diviso per minacce', () => {
  it.each([['singolo', singles], ['doppio', doubles]])('%s: il voto coi pezzi è identico a quello fatto tutto insieme', (_, data) => {
    expect(metaThreatCount(data)).toBeGreaterThan(1);
    primeMeta(team, data, split(data, 3).map(only => packMeta(team, data, only)).reverse());
    const pieces = rateTeam(team, data)!;
    // Il voto ha davvero letto i pezzi: senza strade
    expect(pieces.breakthrough!.rows.every(row => row.routes.length === 0)).toBe(true);
    forgetPieces(team, data);
    const whole = rateTeam(team, data)!;
    expect(whole.breakthrough!.rows.some(row => row.routes.length > 0)).toBe(true);
    const { breakthrough: a, ...restA } = pieces, { breakthrough: b, ...restB } = whole;
    expect(restA).toEqual(restB);
    expect(a!.value).toBe(b!.value);
    expect(a!.rows.map(r => [r.species, r.lost, r.score])).toEqual(b!.rows.map(r => [r.species, r.lost, r.score]));
  });

  it('se manca un pezzo il voto rifà il Meta da sé', () => {
    const other = [...team].reverse();
    primeMeta(other, singles, split(singles, 2).slice(1).map(only => packMeta(other, singles, only)));
    expect(rateTeam(other, singles)!.breakthrough!.rows.some(row => row.routes.length > 0)).toBe(true);
  });

  it('la pagina riceve sempre anche le strade', () => {
    const five = team.slice(0, 5);
    primeMeta(five, singles, split(singles, 2).map(only => packMeta(five, singles, only)));
    expect(readyTeam(five, singles, 'it').meta!.rows.some(row => row.routes.length > 0)).toBe(true);
  });
});

describe('Completa team annuncia i team che sta per votare', () => {
  it.each([['set fermi', true], ['set da ritoccare', false]])('%s: le proposte sono le stesse, con o senza annunci e coi voti fatti altrove', (_, keep) => {
    const start = team.slice(0, 3), choice = { ...defaultChoice(start), keepSets: start.map(() => keep) };
    const presets = { Garchomp: [
      { name: 'Attacco', format: 'gen9nationaldex', set: mk('Garchomp', 'Life Orb', 'Rough Skin', ['Earthquake', 'Outrage', 'Stone Edge', 'Swords Dance']) },
      { name: 'Trappole', format: 'gen9nationaldex', set: mk('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake', 'Dragon Tail', 'Stealth Rock', 'Spikes']) },
    ] };
    const data: EngineData = { ...singles, presets };
    const steps = fillSteps(start, choice, [], DEFAULT_FORMAT, data);
    const proposals: unknown[] = [];
    let announced = 0, voted = 0;
    let next = steps.next();
    while (!next.done) {
      const step = next.value;
      if (step && 'soon' in step) {
        announced += step.soon.length;
        // Un voto su tre non arriva: lo fa chi l'ha chiesto
        const votes = step.vote && step.soon.map((t, i) => (i % 3 ? rateTeam(t, data, 'en')?.overall ?? null : undefined));
        if (votes) voted += votes.length;
        next = steps.next(votes as (number | null)[] | undefined);
      } else {
        proposals.push(step);
        next = steps.next();
      }
    }
    expect(announced).toBeGreaterThan(0);
    expect(voted > 0).toBe(!keep);
    expect([...fillProposals(start, choice, [], DEFAULT_FORMAT, data)]).toEqual(proposals);
  });
});
