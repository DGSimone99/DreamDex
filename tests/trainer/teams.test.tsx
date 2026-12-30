import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { DEFAULT_CHOICE } from '../../src/engine/formatChoice';
import { loadSavedTeams } from '../../src/storage';
import { fixtureData } from '../fixtures/data';
import { spyClipboard } from '../helpers/clipboard';
import { fakeServer, profileOf } from '../helpers/fakeServer';

const USER = { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' };
const SYNC = { '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }] as [number, unknown] };
const LANDO = 'Landorus-Therian @ Choice Scarf\nAbility: Intimidate\n- Earthquake\n\nGarchomp @ Life Orb\nAbility: Rough Skin\n- Earthquake';
const HAZARD_OLD = 'Garchomp @ Rocky Helmet\nAbility: Rough Skin\n- Stealth Rock';
const HAZARD_NEW = 'Garchomp @ Rocky Helmet\nAbility: Rough Skin\n- Stealth Rock\n\nCorviknight @ Leftovers\nAbility: Pressure\n- Roost';
const MARTA_TEAM = 'Gengar @ Life Orb\nAbility: Cursed Body\n- Shadow Ball\n\nPikachu @ Light Ball\nAbility: Static\n- Thunderbolt';
const show = (slot: number, name: string, text: string) => ({ slot, name, text, choice: DEFAULT_CHOICE, copiedAt: Date.UTC(2026, 11, 10) });

beforeEach(() => { localStorage.clear(); resetAccount(); history.replaceState(null, '', '/'); });
afterEach(() => { resetAccount(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

function saved(...teams: { name: string; text: string }[]) {
  localStorage.setItem('dreamdex.savedTeams', JSON.stringify(teams.map((t, i) => ({ ...t, choice: DEFAULT_CHOICE, id: `s${i}`, updatedAt: 1 }))));
}

function openOwn(showcase: ReturnType<typeof show>[]) {
  localStorage.setItem('dreamdex.account.hint', '1');
  const profile = profileOf('Rosso', { showcase });
  const calls = fakeServer({
    '/api/auth/get-session': () => [200, { user: USER }],
    '/api/trainer/Rosso': () => [200, profile],
    'POST /api/me/showcase': body => [200, { ...profile, showcase: [{ slot: 1, ...body, copiedAt: 2 }] }],
    'PUT /api/me/showcase/1': body => [200, { ...profile, showcase: [{ slot: 1, ...body, copiedAt: 2 }] }],
    'PUT /api/me/showcase/2': body => [200, { ...profile, showcase: [{ slot: 2, ...body, copiedAt: 2 }] }],
    'DELETE /api/me/showcase/2': () => [200, profile],
    ...SYNC,
  });
  history.replaceState(null, '', '/trainer/Rosso');
  render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
  return calls;
}

describe('Team preferiti: i propri', () => {
  it('con 3 preferiti non se ne aggiungono altri', async () => {
    openOwn([show(1, 'A', HAZARD_OLD), show(2, 'B', HAZARD_OLD), show(3, 'C', HAZARD_OLD)]);
    const region = await screen.findByRole('region', { name: 'Team preferiti' });
    expect(within(region).queryByRole('button', { name: /Aggiungi un team preferito|Scegli un team/ })).toBeNull();
  });

  it('uscendo dall\'account la propria pagina resta in piedi, senza gli inviti a riempirla', async () => {
    openOwn([show(1, 'A', HAZARD_OLD)]);
    await screen.findByRole('region', { name: 'Pokémon preferiti' });
    act(() => resetAccount());
    expect(screen.getByRole('region', { name: 'Team preferiti' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Pokémon preferiti' })).toBeNull();
  });

  it('scegliere un team salvato: il server riceve nome, testo e formato', async () => {
    const user = userEvent.setup();
    saved({ name: 'Offensivo Landorus', text: LANDO });
    const calls = openOwn([]);
    await user.click(await screen.findByRole('button', { name: 'Scegli un team dai tuoi Team salvati' }));
    const dialog = screen.getByRole('dialog', { name: 'Aggiungi un team preferito' });
    await user.click(within(dialog).getByRole('button', { name: 'Aggiungi Offensivo Landorus' }));
    // Il posto lo sceglie il server (il primo libero): due schede aperte non scrivono sullo stesso
    await waitFor(() => expect(calls.find(c => c.method === 'POST' && c.path === '/api/me/showcase')).toMatchObject({
      path: '/api/me/showcase', body: { name: 'Offensivo Landorus', text: LANDO, choice: DEFAULT_CHOICE },
    }));
  });

  it('un team già nel profilo non si sceglie due volte', async () => {
    const user = userEvent.setup();
    saved({ name: 'Hazard', text: HAZARD_OLD });
    openOwn([show(2, 'Hazard', HAZARD_OLD)]);
    await user.click(await screen.findByRole('button', { name: 'Aggiungi un team preferito' }));
    const dialog = screen.getByRole('dialog', { name: 'Aggiungi un team preferito' });
    expect(within(dialog).getByText('Già nel profilo')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Aggiungi Hazard' })).toBeNull();
  });

  it('Togli sullo slot 2', async () => {
    const user = userEvent.setup();
    const calls = openOwn([show(2, 'Hazard', HAZARD_OLD)]);
    await user.click(await screen.findByRole('button', { name: 'Altre azioni su Hazard' }));
    await user.click(screen.getByRole('menuitem', { name: 'Togli dai preferiti' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.path === '/api/me/showcase/2')).toBe(true));
    // Annulla lo rimette allo stesso posto
    const toast = (await screen.findByText('Hazard tolto dai preferiti.')).closest<HTMLElement>('[role=status]')!;
    await user.click(within(toast).getByRole('button', { name: 'Annulla' }));
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toMatchObject({ path: '/api/me/showcase/2', body: { name: 'Hazard', text: HAZARD_OLD } }));
  });

  it('Aggiorna: il testo nuovo del team salvato con lo stesso nome', async () => {
    const user = userEvent.setup();
    saved({ name: 'Hazard Stack con Pex', text: HAZARD_NEW });
    const calls = openOwn([show(1, 'Hazard Stack con Pex', HAZARD_OLD)]);
    await user.click(await screen.findByRole('button', { name: /^Altre azioni su/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Aggiorna dal team salvato' }));
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body).toMatchObject({ name: 'Hazard Stack con Pex', text: HAZARD_NEW }));
  });

  it('Cambia l\'ordine: chi si mette al centro va per primo, e Aggiorna lo lascia lì', async () => {
    const user = userEvent.setup();
    saved({ name: 'Hazard', text: HAZARD_NEW });
    const calls = openOwn([show(1, 'Hazard', HAZARD_NEW)]);
    await user.click(await screen.findByRole('button', { name: 'Altre azioni su Hazard' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cambia l\'ordine' }));
    const dialog = screen.getByRole('dialog', { name: 'Ordine dei Pokémon: Hazard' });
    await user.click(within(dialog).getByRole('button', { name: 'Corviknight, posto 2' }));
    await user.click(within(dialog).getByRole('button', { name: 'Metti al centro' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
    const sent = () => calls.filter(c => c.method === 'PUT').map(c => (c.body as { text: string }).text);
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatch(/^Corviknight[^]*Garchomp/);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Altre azioni su Hazard' }));
    await user.click(screen.getByRole('menuitem', { name: 'Aggiorna dal team salvato' }));
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatch(/^Corviknight[^]*Garchomp/);
  });

  it('Aggiorna senza più il team salvato: l\'avviso e nessuna chiamata', async () => {
    const user = userEvent.setup();
    const calls = openOwn([show(1, 'Sparito', HAZARD_OLD)]);
    await user.click(await screen.findByRole('button', { name: /^Altre azioni su/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Aggiorna dal team salvato' }));
    expect(await screen.findByText("Nei tuoi Team salvati non c'è più un team con questo nome.")).toBeInTheDocument();
    expect(calls.some(c => c.method === 'PUT')).toBe(false);
  });
});

describe('Team preferiti: quelli di un altro', () => {
  function openMarta() {
    fakeServer({ '/api/trainer/Marta_92': () => [200, profileOf('Marta_92', { showcase: [show(1, 'Rain', MARTA_TEAM)] })] });
    history.replaceState(null, '', '/trainer/Marta_92');
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
  }

  it('Usa questo team con un team attivo: quello di prima va in Team salvati', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.session', JSON.stringify({ team: [{ species: 'Garchomp', item: '', ability: '', moves: [], nature: '', evs: {} }, { species: 'Ditto', item: '', ability: '', moves: [], nature: '', evs: {} }], choice: DEFAULT_CHOICE }));
    openMarta();
    await user.click(await screen.findByRole('button', { name: 'Usa questo team' }));
    expect(location.pathname).toBe('/');
    expect(loadSavedTeams().some(t => t.name.includes('prima di Marta_92') && t.text.includes('Garchomp'))).toBe(true);
    expect(await screen.findByText('Team di Marta_92 caricato.')).toBeInTheDocument();
    expect(screen.getByText('Il tuo team di prima è in Team salvati.')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('dreamdex.session')!).team.map((s: { species: string }) => s.species)).toEqual(['Gengar', 'Pikachu']);
  });

  it('Usa questo team col team vuoto: niente da salvare, una frase sola', async () => {
    const user = userEvent.setup();
    openMarta();
    await user.click(await screen.findByRole('button', { name: 'Usa questo team' }));
    expect(await screen.findByText('Team di Marta_92 caricato.')).toBeInTheDocument();
    expect(screen.queryByText('Il tuo team di prima è in Team salvati.')).toBeNull();
    expect(loadSavedTeams()).toHaveLength(0);
  });

  it('Copia per Showdown: il testo del team negli appunti', async () => {
    const user = userEvent.setup();
    const copied = spyClipboard();
    openMarta();
    await user.click(await screen.findByRole('button', { name: 'Copia per Showdown' }));
    await waitFor(() => expect(copied()).toBe(MARTA_TEAM));
  });
});
