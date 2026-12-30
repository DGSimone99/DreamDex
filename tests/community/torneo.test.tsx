import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { DEFAULT_CHOICE } from '../../src/engine/formatChoice';
import { exportShowdown } from '../../src/engine/sets';
import { loadSavedTeams, loadSession, loadTeamCards, loadTeamCollapsed, saveTeamCollapsed } from '../../src/storage';
import { deleteMySet, mySetsOf, resetMySetsCache } from '../../src/ui/mySets';
import { cardOf, cups, communityData, PUNTE, SABBIA, six, SOLE } from '../helpers/community';
import { fixtureData } from '../fixtures/data';

// Server spento: si apre Torneo
beforeEach(() => { localStorage.clear(); resetMySetsCache(); history.replaceState(null, '', '/'); vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('spento'); })); });
afterEach(() => { vi.unstubAllGlobals(); });

const session = (team = six('Garchomp', 'Clefable')) =>
  localStorage.setItem('dreamdex.session', JSON.stringify({ team, choice: DEFAULT_CHOICE }));

async function open(loadSource = vi.fn(async () => ({ ...fixtureData, tournamentTeams: [{ name: 'Gen nove', author: '', team: PUNTE }] }))) {
  const user = userEvent.setup();
  render(<App data={communityData} storage={localStorage} initialLang="it" loadSource={loadSource} />);
  await user.click(screen.getByRole('tab', { name: 'Community' }));
  const page = await screen.findByRole('region', { name: 'Community' });
  await waitFor(() => expect(names(page).length).toBeGreaterThan(0));
  return { user, page, loadSource };
}
const names = (page: HTMLElement) => [...page.querySelectorAll('.com-open')].map(el => el.textContent);
const choose = async (user: ReturnType<typeof userEvent.setup>, field: string, option: RegExp | string) => {
  await user.click(screen.getByRole('combobox', { name: field }));
  await user.click(await screen.findByRole('option', { name: option }));
};

describe('Community: Torneo', () => {
  it('è l\'ultima voce e mostra i team del formato coi voti pronti', async () => {
    const { page } = await open();
    const tabs = within(screen.getByRole('tablist', { name: 'Sezioni' })).getAllByRole('tab');
    expect(tabs.at(-1)).toHaveAccessibleName('Community');
    expect(names(page)).toEqual(['Punte', 'Sole', 'Team di Carla']);
    expect(page.querySelector('.com-card .com-grade')).toHaveTextContent('voto A87');
    // Senza voto: il segno di attesa, non un numero
    expect(page.querySelectorAll('.com-card')[2].querySelector('.com-grade')).toHaveTextContent('voto in arrivo');
  });

  it('cerca chi ha tutti i Pokémon scelti (anche le Mega); le scelte si tolgono', async () => {
    const { user, page } = await open();
    await choose(user, 'Team per nome o Pokémon', 'Garchomp');
    expect(names(page)).toEqual(['Punte', 'Team di Carla']);
    await choose(user, 'Team per nome o Pokémon', 'Gholdengo');
    expect(names(page)).toEqual(['Punte']);
    await user.click(screen.getByRole('button', { name: 'Rimuovi filtro Garchomp' }));
    await user.click(screen.getByRole('button', { name: 'Rimuovi filtro Gholdengo' }));
    await choose(user, 'Team per nome o Pokémon', 'Charizard');
    expect(names(page)).toEqual(['Sole']);
  });

  it('nessun team con quei Pokémon: lo dice e si azzera', async () => {
    const { user, page } = await open();
    await choose(user, 'Team per nome o Pokémon', 'Charizard');
    await choose(user, 'Team per nome o Pokémon', 'Garchomp');
    expect(within(page).getByText('Nessun team trovato')).toBeInTheDocument();
    await user.click(within(page.querySelector<HTMLElement>('.com-empty')!).getByRole('button', { name: 'Azzera filtri' }));
    expect(names(page)).toHaveLength(3);
  });

  it('simili al mio team: prima chi ha più Pokémon in comune, e quanti', async () => {
    session(six('Tyranitar', 'Excadrill', 'Garchomp'));
    const { user, page } = await open();
    await choose(user, 'Ordina', 'Simili al mio team');
    expect(names(page)).toEqual(['Team di Carla', 'Punte', 'Sole']);
    expect(page.querySelector('.com-card')).toHaveTextContent('3 in comune');
  });

  it('il formato scelto nella pagina non cambia quello del team', async () => {
    session();
    const { user, page, loadSource } = await open();
    await choose(user, 'Formato', 'Gen 9 OU');
    await waitFor(() => expect(names(page)).toEqual(['Gen nove']));
    expect(loadSource).toHaveBeenCalledTimes(1);
    expect(loadSession(localStorage)?.choice).toEqual(DEFAULT_CHOICE);
  });

  it('Usa: salva prima il team attivo, poi carica quello col suo formato', async () => {
    session();
    const { user } = await open();
    await user.click(cardOf('Sole').getByRole('button', { name: 'Usa questo team' }));
    expect(loadSavedTeams()[0]).toMatchObject({ name: 'Team (prima di Sole)', text: exportShowdown(six('Garchomp', 'Clefable')) });
    await waitFor(() => expect(loadSession(localStorage)?.team.map(set => set.species)).toEqual(SOLE.map(set => set.species)));
    expect(screen.getByRole('status')).toHaveTextContent('Sole caricato.');
  });

  it('Usa: un team preso da qui e mai toccato, o già salvato, non lascia copie; Annulla rimette tutto', async () => {
    session();
    const { user } = await open();
    const use = (name: string) => user.click(cardOf(name).getByRole('button', { name: 'Usa questo team' }));
    const now = () => loadSession(localStorage)?.team.map(set => set.species);
    await use('Sole');
    expect(loadSavedTeams()).toHaveLength(1);
    await user.click(within(screen.getByRole('status')).getByRole('button', { name: 'Annulla' }));
    expect(loadSavedTeams()).toHaveLength(0);
    await waitFor(() => expect(now()).toEqual(['Garchomp', 'Clefable']));
    await use('Sole');
    await use('Punte');
    await use('Sole');
    // Solo il team di partenza, che era proprio
    expect(loadSavedTeams().map(team => team.name)).toEqual(['Team (prima di Sole)']);
    expect(screen.queryByText('Il tuo team di prima è in Team salvati.')).toBeNull();
  });

  it('il team parte ridotto, riaperto resta così per la sessione e la scelta salvata non cambia', async () => {
    session();
    saveTeamCollapsed(false);
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Espandi team' }));
    await user.click(screen.getByRole('tab', { name: 'Liste' }));
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    expect(screen.getByRole('button', { name: 'Comprimi team' })).toBeInTheDocument();
    expect(loadTeamCollapsed()).toBe(false);
  });

  it('set salvato con un clic: Annulla lo toglie, un altro clic non fa doppioni; ordine per voto', async () => {
    session();
    const { user } = await open();
    const set = cardOf('Punte').getByRole('button', { name: 'Salva il set di Zapdos' });
    await user.click(set);
    expect(mySetsOf('Zapdos')).toHaveLength(1);
    await user.click(set);
    expect(mySetsOf('Zapdos')).toHaveLength(1);
    deleteMySet('Zapdos', 0);
    await user.click(set);
    await user.click(within(screen.getByRole('status')).getByRole('button', { name: 'Annulla' }));
    expect(mySetsOf('Zapdos')).toHaveLength(0);
    await user.click(screen.getByRole('combobox', { name: 'Ordina' }));
    await user.click(await screen.findByRole('option', { name: 'Voto più alto' }));
    expect([...document.querySelectorAll('.com-list h3')].map(el => el.textContent)).toEqual(['Punte', 'Sole', 'Team di Carla']);
  });

  it('tastiera: i sei Pokémon sono una fermata sola, fra loro le frecce', async () => {
    session();
    const { user } = await open();
    const mons = within(cardOf('Punte').getByRole('group')).getAllByRole('button');
    mons[0].focus();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(mons[2]).toHaveFocus();
    await user.tab();
    expect(cardOf('Punte').getByRole('button', { name: 'Usa questo team' })).toHaveFocus();
  });

  it('carte grandi o piccole: si ricorda, anche col team espanso', async () => {
    session();
    const { user, page } = await open();
    await user.click(screen.getByRole('button', { name: 'Espandi team' }));
    expect(page.querySelectorAll('.com-card')).toHaveLength(cups.length);
    await user.click(screen.getByRole('button', { name: 'Carte piccole' }));
    expect(page.querySelectorAll('.com-row')).toHaveLength(cups.length);
    expect(loadTeamCards()).toBe('small');
    expect(SABBIA).toHaveLength(page.querySelectorAll('.com-row')[2].querySelectorAll('.com-mon').length);
  });
});
