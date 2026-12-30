import type { AreaId, CommunityFormat, TeamVote } from '../../shared/community';
import { teamArchetype } from './archetype';
import type { EngineData } from './data';
import { DEFAULT_FORMAT } from './format';
import { formatRules } from './formatRules';
import { rateTeam, type TeamRating } from './rating';
import type { TeamSet } from './sets';
import { slowIn } from './trickRoom';

/** I dati di una fonte come li usa il voto del sito in quel formato (regole normali: ban attivi, una Mega). */
export const votingData = (data: EngineData, formatId: CommunityFormat): EngineData => ({ ...data, formatId, format: { ...DEFAULT_FORMAT, formatId } });

/** Il voto di un team in forma corta (Community): voto, aree, tipo di team e stili. null = il voto non si può dare. */
export function teamVote(team: TeamSet[], data: EngineData): TeamVote | null {
  return shortVote(rateTeam(team, data, 'en'), team, data);
}

/** Un voto già calcolato, in forma corta. */
export function shortVote(rating: TeamRating | null, team: TeamSet[], data: EngineData): TeamVote | null {
  const kind = teamArchetype(team, formatRules(data.formatId), slowIn(team, data));
  if (!rating || !kind) return null;
  return {
    overall: rating.overall,
    grade: rating.grade,
    areas: Object.fromEntries(rating.areas.map(area => [area.key, area.value])) as Record<AreaId, number>,
    teamType: kind.archetype,
    styles: kind.styles,
  };
}

/** I voti dei team da torneo della fonte, nel loro ordine. */
export const tournamentVotes = (data: EngineData, formatId: CommunityFormat): (TeamVote | null)[] =>
  (data.tournamentTeams ?? []).map(({ team }) => teamVote(team, votingData(data, formatId)));
