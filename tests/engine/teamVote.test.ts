import { describe, expect, it } from 'vitest';
import type { AreaKey } from '../../src/engine/rating';
import type { AreaId } from '../../shared/community';
import { teamArchetype } from '../../src/engine/archetype';
import { formatRules } from '../../src/engine/formatRules';
import { rateTeam } from '../../src/engine/rating';
import { emptySet } from '../../src/engine/sets';
import { teamVote, tournamentVotes, votingData } from '../../src/engine/teamVote';
import { slowIn } from '../../src/engine/trickRoom';
import { fixtureData } from '../fixtures/data';

// Le aree della forma corta sono quelle del motore: se una cambia nome non compila
const sameKeys: [AreaId] extends [AreaKey] ? ([AreaKey] extends [AreaId] ? true : never) : never = true;

const team = ['Great Tusk', 'Gholdengo', 'Kingambit', 'Dragapult', 'Toxapex', 'Zapdos'].map((species, i) =>
  ({ ...emptySet(species), moves: [['Earthquake'], ['Shadow Ball'], ['Sucker Punch'], ['Draco Meteor'], ['Scald'], ['Hurricane']][i] }));

describe('teamVote', () => {
  it.each(['ou', 'gen9doublesou'] as const)('%s: lo stesso voto, le stesse aree e lo stesso tipo di team del sito', formatId => {
    expect(sameKeys).toBe(true);
    const data = votingData(fixtureData, formatId);
    const rating = rateTeam(team, data, 'en')!;
    const kind = teamArchetype(team, formatRules(formatId), slowIn(team, data))!;
    expect(teamVote(team, data)).toEqual({
      overall: rating.overall, grade: rating.grade, teamType: kind.archetype, styles: kind.styles,
      areas: Object.fromEntries(rating.areas.map(a => [a.key, a.value])),
    });
  });
  it('specie doppia: niente voto', () => {
    expect(teamVote([team[0], team[0]], votingData(fixtureData, 'ou'))).toBeNull();
  });
  it('un voto per ogni team da torneo, nel loro ordine', () => {
    const data = { ...fixtureData, tournamentTeams: [{ name: 'a', author: '', team }, { name: 'b', author: '', team: [team[0], team[0]] }] };
    expect(tournamentVotes(data, 'ou')).toEqual([teamVote(team, votingData(fixtureData, 'ou')), null]);
  });
});
