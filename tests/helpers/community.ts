import { screen, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { vi } from 'vitest';
import type { PublishedTeam, TeamVote } from '../../shared/community';
import type { EngineData } from '../../src/engine/data';
import { emptySet, exportShowdown, type TeamSet } from '../../src/engine/sets';
import type { TournamentTeam } from '../../src/engine/tournamentTeams';
import { fixtureData } from '../fixtures/data';
import { fakeServer, profileOf, type Handler } from './fakeServer';

export const vote = (overall: number, grade = 'A'): TeamVote =>
  ({ overall, grade, areas: { strength: 81, defense: 72, speed: 63, meta: 54 }, teamType: 'bulkyOffense', styles: [] });

const MOVE: Record<string, string> = { Garchomp: 'Earthquake', Zapdos: 'Discharge', 'Charizard-Mega-Y': 'Heat Wave' };
/** Un set semplice con almeno una mossa. */
export const mon = (species: string, item = 'Leftovers'): TeamSet => ({ ...emptySet(species), item, moves: [MOVE[species] ?? 'Protect'], evs: { hp: 252, spe: 4 } });
export const six = (...species: string[]): TeamSet[] => species.map(name => mon(name));

export const PUNTE = six('Garchomp', 'Zapdos', 'Gholdengo', 'Toxapex', 'Clefable', 'Corviknight');
export const SOLE = [mon('Charizard', 'Charizardite Y'), ...six('Venusaur', 'Zapdos', 'Heatran', 'Torkoal', 'Ferrothorn')];
export const SABBIA = six('Tyranitar', 'Excadrill', 'Garchomp', 'Zapdos', 'Slowking', 'Clefable');

export const cups: TournamentTeam[] = [
  { name: 'Punte', author: 'Anna', team: PUNTE, vote: vote(87) },
  { name: 'Sole', author: 'Bruno', team: SOLE, vote: vote(74, 'B') },
  { name: '', author: 'Carla', team: SABBIA, vote: null },
];
export const communityData: EngineData = { ...fixtureData, tournamentTeams: cups };

/** Un team pubblicato come lo manda il server. */
export const published = (code: string, extra: Partial<PublishedTeam> = {}): PublishedTeam => ({
  code, trainer: { name: 'Marta', image: null }, name: `Team ${code}`, note: '', format: 'ou', text: exportShowdown(PUNTE), vote: vote(82),
  likes: 4, liked: false, mine: false, savedId: null, hidden: false, createdAt: Date.UTC(2026, 11, 20), updatedAt: Date.UTC(2026, 11, 20), ...extra,
});
/** Un codice valido per il team numero `n`. */
export const codeOf = (n: number) => `aaaaaa${String.fromCharCode(97 + Math.floor(n / 26))}${String.fromCharCode(97 + (n % 26))}`;
export const many = (n: number, extra: Partial<PublishedTeam> = {}) => Array.from({ length: n }, (_, i) => published(codeOf(i), { name: `Team ${i + 1}`, ...extra }));

export const USER = { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' };
/** Un server con i team dei Trainer (pagine da 24). `login`: è entrato Rosso. */
export function communityServer(teams: PublishedTeam[], routes: Record<string, Handler> = {}, { login = false, admin = false } = {}) {
  if (login) localStorage.setItem('dreamdex.account.hint', '1');
  return fakeServer({
    ...(login ? {
      '/api/auth/get-session': () => [200, { user: USER }],
      '/api/me/account': () => [200, { username: 'Rosso', email: USER.email, emailVerified: true, providers: [], hasPassword: true, admin }],
      '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }],
      '/api/trainer/Rosso': () => [200, profileOf('Rosso')],
    } satisfies Record<string, Handler> : {}),
    'GET /api/community': (_body, _init, query) => {
      const from = Number(query.get('cursor') ?? 0), format = query.get('format'), trainer = query.get('trainer');
      const found = teams.filter(team => (!query.get('liked') || team.liked) && (!format || team.format === format) && (!trainer || team.trainer.name === trainer) && team.name.toLowerCase().includes((query.get('name') ?? '').toLowerCase()) && (team.vote?.overall ?? 0) >= Number(query.get('min') ?? 0));
      return [200, { teams: found.slice(from, from + 24), next: from + 24 < found.length ? String(from + 24) : null, total: found.length }];
    },
    ...Object.fromEntries(teams.map(team => [`GET /api/community/${team.code}`, (() => [200, team]) as Handler])),
    ...routes,
  });
}

/** Telefono: valgono i "max-width" larghi abbastanza, non i "min-width". `reduced`: animazioni ridotte. */
export const stubPhone = (reduced = false) => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: query.includes('reduced-motion') ? reduced : /max-width: (1099|759|599)px/.test(query) && !/min-width: (760|600)px\)/.test(query),
  media: query, addEventListener() {}, removeEventListener() {},
}));

/** La carta di un team su computer, dal suo nome. */
export const cardOf = (name: string) => within(screen.getByRole('heading', { level: 3, name }).closest('li')!);
/** Apre il menu ⋯ di una carta. */
export async function openMenu(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name: `Altre azioni su ${name}` }));
  return within(screen.getByRole('menu'));
}
/** Sceglie una voce dal menu ⋯ di una carta. */
export const fromMenu = async (user: UserEvent, name: string, item: string) =>
  user.click((await openMenu(user, name)).getByRole('menuitem', { name: item }));
