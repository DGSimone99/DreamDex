import type { TeamVote } from '../../shared/community';
import { emptySet, STAT_IDS, type StatID, type TeamSet } from './sets';

/** Una squadra da torneo (fonte pkmn): nome, autore, i suoi Pokémon e il voto già pronto (scripts/team-votes.ts), se c'è. */
export interface TournamentTeam { name: string; author: string; team: TeamSet[]; vote?: TeamVote | null }

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

function stats(value: unknown): Partial<Record<StatID, number>> {
  const out: Partial<Record<StatID, number>> = {};
  if (isRecord(value)) for (const id of STAT_IDS) if (typeof value[id] === 'number') out[id] = value[id] as number;
  return out;
}

/** Un set della fonte nella forma dell'app; i campi che mancano si riempiono come in `emptySet`. */
function normalizeSet(raw: unknown): TeamSet | null {
  if (!isRecord(raw)) return null;
  const species = text(raw.species);
  if (!species) return null;
  const base = emptySet(species);
  const ivs = stats(raw.ivs);
  const teraType = text(raw.teraType);
  return {
    ...base,
    item: typeof raw.item === 'string' ? raw.item : base.item,
    ability: text(raw.ability) ?? base.ability,
    moves: Array.isArray(raw.moves) ? raw.moves.filter((m): m is string => typeof m === 'string' && !!m).slice(0, 4) : [],
    nature: text(raw.nature) ?? base.nature,
    evs: stats(raw.evs),
    ...(Object.keys(ivs).length ? { ivs } : {}),
    ...(teraType ? { teraType } : {}),
  };
}

/** Il JSON della fonte (lista di `{ name, author?, data: Set[] }`) o quello già salvato da fetch-data (`team: Set[]`): tiene le squadre da 1 a 6 set validi, scarta il resto. */
export function normalizeTeams(raw: unknown): TournamentTeam[] {
  if (!Array.isArray(raw)) return [];
  const teams: TournamentTeam[] = [];
  for (const entry of raw) {
    const sets = isRecord(entry) ? (Array.isArray(entry.data) ? entry.data : entry.team) : null;
    if (!isRecord(entry) || !Array.isArray(sets) || sets.length < 1 || sets.length > 6) continue;
    const team = sets.map(normalizeSet);
    if (team.some(set => !set)) continue;
    teams.push({ name: text(entry.name) ?? '', author: text(entry.author) ?? '', team: team as TeamSet[] });
  }
  return teams;
}

/** Le squadre coi voti già pronti; se il file dei voti manca o non è di queste squadre restano senza. */
export const withVotes = (teams: TournamentTeam[], votes: unknown): TournamentTeam[] =>
  Array.isArray(votes) && votes.length === teams.length ? teams.map((team, i) => ({ ...team, vote: votes[i] as TeamVote | null })) : teams;
