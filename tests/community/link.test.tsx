import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { takeBack } from '../../src/account/back';
import { teamFromPath } from '../../src/community/route';
import type { PublishedTeam } from '../../shared/community';
import { DEFAULT_CHOICE } from '../../src/engine/formatChoice';
import { exportShowdown } from '../../src/engine/sets';
import { spyClipboard } from '../helpers/clipboard';
import { cardOf, codeOf, communityData, communityServer, fromMenu, many, openMenu, published, six, SOLE } from '../helpers/community';
import type { Handler } from '../helpers/fakeServer';

beforeEach(() => { localStorage.clear(); resetAccount(); history.replaceState(null, '', '/'); });
afterEach(() => { resetAccount(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

const FAR = published('lontanoa', { name: 'Lontano', format: 'natdexdoubles', text: exportShowdown(SOLE) });
function openAt(path: string, { teams = many(20), extra = [] as PublishedTeam[], routes = {} as Record<string, Handler>, login = false, admin = false } = {}) {
  const calls = communityServer(teams, { ...Object.fromEntries(extra.map(team => [`GET /api/community/${team.code}`, (() => [200, team]) as Handler])), ...routes }, { login, admin });
  const user = userEvent.setup();
  history.replaceState(null, '', path);
  render(<App data={communityData} storage={localStorage} initialLang="it" loadSource={async () => communityData} />);
  return { calls, user };
}
/** Il team del link sta per primo nella lista. */
const title = () => document.querySelector('.com-page .com-open');

it('teamFromPath: solo codici validi', () => {
  expect(teamFromPath('/team/abcd2345')).toBe('abcd2345');
  expect(teamFromPath('/team/abcd2345/')).toBe('abcd2345');
  expect(teamFromPath('/team/No!')).toBe('');
  expect(teamFromPath('/trainer/Marta')).toBeNull();
});

describe('Link di un team', () => {
  it('apre la Community su quel team, anche fuori dalla lista e di un altro formato', async () => {
    const { user } = openAt('/team/lontanoa', { extra: [FAR] });
    await waitFor(() => expect(title()).toHaveTextContent('Lontano'));
    expect(screen.getByRole('tab', { name: 'Community' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('combobox', { name: 'Formato' })).toHaveValue('National Dex Doubles');
    // Un'altra sezione toglie il team dall'indirizzo, Indietro lo riporta
    await user.click(screen.getByRole('tab', { name: /^Liste/ }));
    expect(location.pathname).toBe('/');
    act(() => { history.back(); });
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Community' })).toHaveAttribute('aria-selected', 'true'));
  });
  it('un team che non c\'è: lo dice e si passa agli altri', async () => {
    const { user } = openAt('/team/spariteo');
    expect(await screen.findByText('Team non trovato')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Guarda gli altri team' }));
    expect(location.pathname).toBe('/');
    await waitFor(() => expect(title()).toHaveTextContent('Team 1'));
  });
  it('Copia link', async () => {
    const { user } = openAt(`/team/${codeOf(1)}`);
    const copied = spyClipboard();
    await waitFor(() => expect(title()).toHaveTextContent('Team 2'));
    await fromMenu(user, 'Team 2', 'Copia link');
    expect(copied()).toBe(`${location.origin}/team/${codeOf(1)}`);
    expect(screen.getByText('Link copiato.')).toBeInTheDocument();
  });
  it('Usa questo team resta su quel team', async () => {
    const { user } = openAt('/team/lontanoa', { extra: [FAR] });
    await waitFor(() => expect(title()).toHaveTextContent('Lontano'));
    await user.click(cardOf('Lontano').getByRole('button', { name: 'Usa questo team' }));
    expect(screen.getByText('Lontano caricato.')).toBeInTheDocument();
    expect(title()).toHaveTextContent('Lontano');
  });
});

describe('Segnala e chi gestisce', () => {
  it('motivo e riga facoltativa, una volta sola, poi grazie', async () => {
    const { calls, user } = openAt(`/team/${codeOf(0)}`, { login: true, routes: { [`POST /api/me/reports/${codeOf(0)}`]: () => [204, null] } });
    await waitFor(() => expect(document.querySelector('.acc-rail')).toHaveTextContent('Rosso'));
    await fromMenu(user, 'Team 1', 'Segnala');
    const dialog = screen.getByRole('dialog', { name: 'Segnala Team 1' });
    await user.click(within(dialog).getByRole('radio', { name: 'Pubblicità o spam' }));
    await user.type(within(dialog).getByRole('textbox'), 'Link');
    await user.dblClick(within(dialog).getByRole('button', { name: 'Segnala' }));
    expect(await screen.findByText('Grazie, controlleremo questo team.')).toBeInTheDocument();
    const sent = calls.filter(c => c.path.startsWith('/api/me/reports'));
    expect(sent.map(c => c.body)).toEqual([{ reason: 'spam', text: 'Link' }]);
  });
  it('fuori dall\'account Segnala apre l\'accesso', async () => {
    const { user } = openAt(`/team/${codeOf(0)}`);
    await fromMenu(user, 'Team 1', 'Segnala');
    expect(screen.getByRole('dialog')).toHaveClass('auth-dialog');
  });
  it('Rimetti e Togli solo per chi gestisce il sito', async () => {
    const hidden = published('nascosto', { name: 'Nascosto', hidden: true });
    const { calls, user } = openAt('/team/nascosto', { extra: [hidden], login: true, admin: true, routes: { 'POST /api/me/moderate/nascosto': () => [204, null] } });
    await waitFor(async () => {
      const menu = await openMenu(user, 'Nascosto');
      if (!menu.queryByRole('menuitem', { name: 'Rimetti' })) { await user.keyboard('{Escape}'); throw new Error('non si sa ancora chi gestisce'); }
    });
    await user.click(screen.getByRole('menuitem', { name: 'Rimetti' }));
    await waitFor(() => expect(cardOf('Nascosto').queryByText('Nascosto', { selector: '.tr-chip' })).toBeNull());
    expect((await openMenu(user, 'Nascosto')).queryByRole('menuitem', { name: 'Rimetti' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Togli' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Togli' }));
    await waitFor(() => expect(calls.filter(c => c.path.startsWith('/api/me/moderate')).map(c => c.body)).toEqual([{ action: 'restore' }, { action: 'remove' }]));
  });
  it('gli altri non li vedono', async () => {
    const { user } = openAt(`/team/${codeOf(0)}`, { login: true });
    await waitFor(() => expect(document.querySelector('.acc-rail')).toHaveTextContent('Rosso'));
    const menu = await openMenu(user, 'Team 1');
    expect(menu.getAllByRole('menuitem').map(el => el.textContent)).toEqual(['Copia link', 'Segnala']);
  });
});

describe('Da Completa team', () => {
  const from = async (team: ReturnType<typeof six>) => {
    localStorage.setItem('dreamdex.session', JSON.stringify({ team, choice: DEFAULT_CHOICE }));
    const { user } = openAt('/');
    await user.click(screen.getByRole('button', { name: 'Completa team' }));
    await user.click(screen.getByRole('button', { name: 'Cerca team con questi Pokémon nella Community' }));
    await waitFor(() => expect(document.querySelector('.com-open')).toBeInTheDocument());
    return { user, names: () => [...document.querySelectorAll('.com-open')].map(el => el.textContent) };
  };
  it('apre Torneo coi team che hanno tutti i miei Pokémon', async () => {
    const { names } = await from(six('Garchomp', 'Gholdengo'));
    await waitFor(() => expect(names()).toEqual(['Punte']));
    expect(document.querySelector('.fill-panel')).toBeNull();
  });
  it('nessuno li ha tutti: i più simili, e lo dice', async () => {
    const { names } = await from(six('Tyranitar', 'Pikachu', 'Slowking'));
    expect(await screen.findByText('Nessun team ha tutti i tuoi Pokémon: ecco i più simili.')).toBeInTheDocument();
    expect(names()).toEqual(['Team di Carla', 'Punte', 'Sole']);
  });
});

describe('Tornando da Google, Discord o dall\'email si riprende da dove si era', () => {
  const back = (path: string, wanted: object | null, at = Date.now()) => localStorage.setItem('dreamdex.account.back', JSON.stringify({ path, tab: 'community', wanted, at }));
  it('Pubblica un team si riapre nella Community', async () => {
    back('/', { kind: 'publish' });
    openAt('/?account=in', { login: true });
    expect(await screen.findByRole('dialog', { name: 'Pubblica un team' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Community' })).toHaveAttribute('aria-selected', 'true');
    expect(localStorage.getItem('dreamdex.account.back')).toBeNull();
  });
  it('il mi piace parte sul team del link, una volta sola', async () => {
    back(`/team/${codeOf(1)}`, { kind: 'like', code: codeOf(1) });
    const { calls } = openAt('/?account=verified', { login: true, routes: { [`PUT /api/me/likes/${codeOf(1)}`]: () => [200, { likes: 5, liked: true }] } });
    await waitFor(() => expect(calls.filter(c => c.path.includes('like') && c.method !== 'GET')).toHaveLength(1));
    expect(location.pathname).toBe(`/team/${codeOf(1)}`);
  });
  it('dopo un giorno, o con un indirizzo che non è del sito, si parte dalla pagina normale', async () => {
    back('/', { kind: 'publish' }, Date.now() - 25 * 60 * 60 * 1000);
    openAt('/?account=in', { login: true });
    await waitFor(() => expect(document.querySelector('.acc-rail')).toHaveTextContent('Rosso'));
    expect(screen.queryByRole('dialog', { name: 'Pubblica un team' })).toBeNull();
    back('/altro', null);
    expect(takeBack()?.path).toBe('/');
  });
});
