import type { CommunityFormat, CommunitySort, PublishBody, PublishedTeam, ReportReason, TeamPage } from '../../shared/community';
import { call } from '../account/api';

/** Cosa chiedere al server: i team di un formato (coi filtri) o quelli di un Trainer. */
export interface CommunityQuery {
  format?: CommunityFormat;
  trainer?: string;
  /** Solo quelli a cui ho messo mi piace (serve l'account). */
  liked?: 1;
  /** Pezzo del nome del team. */
  name?: string;
  /** Chiavi (monKey) dei Pokémon che il team deve avere tutti. */
  mons?: string[];
  min?: number;
  sort?: CommunitySort;
  /** Chiavi dei Pokémon del mio team, per l'ordine "simili". */
  team?: string[];
}

const search = (query: CommunityQuery, cursor?: string): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...query, cursor })) {
    const text = Array.isArray(value) ? value.join(',') : value;
    if (text) params.set(key, String(text));
  }
  return params.toString();
};
const code = (value: string) => encodeURIComponent(value);

/** Le chiamate al server per la Community. Gli errori sono AuthFailure (down, notFound, limit, unverified, full, own…). */
export const communityApi = {
  list: (query: CommunityQuery, cursor?: string) => call<TeamPage>(`/api/community?${search(query, cursor)}`),
  get: (team: string) => call<PublishedTeam>(`/api/community/${code(team)}`),
  publish: (body: PublishBody) => call<PublishedTeam>('/api/me/teams', body, 'POST'),
  edit: (team: string, body: PublishBody) => call<PublishedTeam>(`/api/me/teams/${code(team)}`, body, 'PUT'),
  remove: (team: string) => call<null>(`/api/me/teams/${code(team)}`, undefined, 'DELETE'),
  like: (team: string, liked: boolean) => call<{ likes: number; liked: boolean }>(`/api/me/likes/${code(team)}`, undefined, liked ? 'PUT' : 'DELETE'),
  report: (team: string, reason: ReportReason, text: string) => call<null>(`/api/me/reports/${code(team)}`, { reason, text }, 'POST'),
  moderate: (team: string, action: 'restore' | 'remove') => call<null>(`/api/me/moderate/${code(team)}`, { action }, 'POST'),
};
