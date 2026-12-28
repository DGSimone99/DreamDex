import type { RankedCandidate } from '../../src/engine/candidateRanking';
import { battleName } from '../../src/engine/dex';
import type { EngineData } from '../../src/engine/data';
import type { Format } from '../../src/engine/format';
import type { TeamSet } from '../../src/engine/sets';
import { teamTips } from '../../src/engine/teamTips';
import type { Lang } from '../../src/i18n';

/** I Pokémon dei Consigli, ognuno una volta: `index` null per un'aggiunta. */
export function solversIn(team: TeamSet[], format: Format, data: EngineData, lang: Lang = 'it') {
  const items = new Set<RankedCandidate>(Object.values(teamTips(team, format, { ...data, formatId: format.formatId, format }, lang).solvers).flat());
  return [...items].map(c => {
    const index = c.replaces ?? null;
    return { species: c.species, set: c.set, index, member: index === null ? null : battleName(team[index]), gain: c.teamGain!.gain, solves: c.teamGain!.solves ?? [] };
  });
}
