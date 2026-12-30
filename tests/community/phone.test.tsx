import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { exportShowdown } from '../../src/engine/sets';
import { saveTeamCards } from '../../src/storage';
import { codeOf, communityData, communityServer, many, PUNTE, stubPhone } from '../helpers/community';
import type { Handler } from '../helpers/fakeServer';

beforeEach(() => {
  localStorage.clear(); resetAccount(); history.replaceState(null, '', '/');
  stubPhone();
});
// Il foglio ancora aperto toglie il suo passo dalla cronologia: si aspetta che lo faccia, se no lo farebbe durante la prova dopo
afterEach(async () => { cleanup(); await new Promise(resolve => setTimeout(resolve, 20)); resetAccount(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

async function open(path = '/', routes: Record<string, Handler> = {}) {
  communityServer(many(20), routes, { login: Object.keys(routes).length > 0 });
  const user = userEvent.setup();
  history.replaceState(null, '', path);
  render(<App data={communityData} storage={localStorage} initialLang="it" loadSource={async () => communityData} />);
  if (path === '/') await user.click(screen.getByRole('tab', { name: 'Community' }));
  await waitFor(() => expect(document.querySelector('.com-open')).toHaveTextContent('Team 1'));
  return { user };
}
const sheet = () => document.querySelector('.com-body.sheet-open');
const gone = () => waitFor(() => expect(sheet()).toBeNull());

describe('Community su telefono', () => {
  it('solo carte grandi, anche se sul computer si erano scelte le piccole', async () => {
    saveTeamCards('small');
    await open();
    expect(document.querySelectorAll('.com-card')).toHaveLength(20);
    expect(screen.queryByRole('group', { name: 'Carte' })).toBeNull();
    expect(sheet()).toBeNull();
  });
  it('toccando una carta il team copre la pagina, con la scena in cima; Tutti i team e Indietro lo chiudono', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Team 2' }));
    expect(sheet()).not.toBeNull();
    const detail = document.querySelector<HTMLElement>('.com-detail')!;
    expect(detail).toHaveFocus();
    expect(detail.firstElementChild).toHaveClass('hall');
    expect(within(detail).getByRole('img', { name: /^Sala d'Onore: Garchomp, Zapdos/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tutti i team' }));
    await gone();
    await user.click(screen.getByRole('button', { name: 'Team 3' }));
    expect(sheet()).not.toBeNull();
    act(() => { history.back(); });
    await gone();
  });
  it('da un link è già aperto; chiudendolo il team esce dall\'indirizzo', async () => {
    const { user } = await open(`/team/${codeOf(1)}`);
    await waitFor(() => expect(sheet()).not.toBeNull());
    expect(document.querySelector('.com-detail h2')).toHaveTextContent('Team 2');
    await user.click(screen.getByRole('button', { name: 'Tutti i team' }));
    await gone();
    expect(location.pathname).toBe('/');
  });
  it('dal foglio alla pagina del Trainer e poi a un\'altra sezione: niente resta bloccato', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Team 2' }));
    await user.click(within(document.querySelector<HTMLElement>('.com-detail')!).getByRole('button', { name: /Marta/ }));
    expect(location.pathname).toBe('/trainer/Marta');
    await user.click(screen.getByRole('tab', { name: 'Pokémon' }));
    expect(location.pathname).toBe('/');
    expect(sheet()).toBeNull();
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    // Tornando nella Community c'è la lista
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    expect(sheet()).toBeNull();
    expect(location.pathname).toBe('/');
  });
  it('Indietro dalla pagina del Trainer torna al team', async () => {
    const { user } = await open();
    const toTrainer = () => user.click(within(document.querySelector<HTMLElement>('.com-detail')!).getByRole('button', { name: /Marta/ }));
    await user.click(screen.getByRole('button', { name: 'Team 2' }));
    await toTrainer();
    act(() => { history.back(); });
    await waitFor(() => expect(location.pathname).toBe('/'));
    await act(() => new Promise(done => { setTimeout(done, 300); }));
    expect(sheet()).not.toBeNull();
    expect(document.querySelector('.com-detail h2')).toHaveTextContent('Team 2');
  });
  it('dal Trainer si torna con la barra in basso: Tutti i team non riapre la sua pagina', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Team 2' }));
    await user.click(within(document.querySelector<HTMLElement>('.com-detail')!).getByRole('button', { name: /Marta/ }));
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    expect(sheet()).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Tutti i team' }));
    await gone();
    await act(() => new Promise(done => { setTimeout(done, 100); }));
    expect(location.pathname).toBe('/');
  });
  it('mi piace a un team tolto nel frattempo: lo dice e torna alla lista, non mostra un altro team', async () => {
    localStorage.setItem('dreamdex.account.hint', '1');
    const { user } = await open('/', { [`PUT /api/me/likes/${codeOf(1)}`]: () => [404, { error: 'notFound' }] });
    await user.click(screen.getByRole('button', { name: 'Team 2' }));
    await user.click(within(document.querySelector<HTMLElement>('.com-detail')!).getByRole('button', { name: /mi piace/i }));
    await gone();
    expect(screen.queryByRole('button', { name: 'Team 2' })).toBeNull();
  });
  it('la barra in basso ha cinque voci', async () => {
    await open();
    expect(within(screen.getByRole('tablist', { name: 'Sezioni' })).getAllByRole('tab').map(el => el.id)).toEqual(['tab-pokemon', 'tab-analysis', 'tab-meta', 'tab-lists', 'tab-community']);
  });
  it('Filtri: formato, voto minimo e ordine nella finestra; fuori resta il conto e il chip', async () => {
    const { user } = await open();
    const page = within(screen.getByRole('region', { name: 'Community' }));
    expect(screen.queryByRole('slider', { name: 'Voto minimo' })).toBeNull();
    await user.click(page.getByRole('button', { name: 'Filtri' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Filtri' }));
    fireEvent.change(dialog.getByRole('slider', { name: 'Voto minimo' }), { target: { value: '80' } });
    await user.click(await dialog.findByRole('button', { name: 'Mostra 20 team' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(page.getByRole('button', { name: 'Filtri (1 attivo)' })).toBeInTheDocument();
    expect(screen.getByText('Voto 80+')).toBeInTheDocument();
  });
});

describe('Pagina del Trainer su telefono', () => {
  const text = exportShowdown(PUNTE);
  const profile = { '/api/trainer/Marta': (() => [200, { name: 'Marta', since: 1, bio: '', mons: [], format: null, image: null, preview: null,
    showcase: [{ slot: 1, name: 'Le punte', choice: null, text, copiedAt: 1 }] }]) as Handler };
  async function visit() {
    communityServer(many(3), profile);
    history.replaceState(null, '', '/trainer/Marta');
    render(<App data={communityData} storage={localStorage} initialLang="it" />);
    return userEvent.setup();
  }
  it('con una finestra aperta Indietro chiude prima lei, poi il foglio', async () => {
    const user = await visit();
    await user.click(await screen.findByRole('tab', { name: /Team pubblicati/ }));
    await user.click(await screen.findByRole('button', { name: 'Team 1' }));
    await user.click(within(document.querySelector<HTMLElement>('.com-detail')!).getByRole('button', { name: 'Segnala' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => { history.back(); });
    await waitFor(() => expect(document.querySelector('.help-backdrop:not(.closing)')).toBeNull());
    expect(document.querySelector('.com-detail')).toBeInTheDocument();
    act(() => { history.back(); });
    await gone();
    expect(location.pathname).toBe('/trainer/Marta');
  });
  it('un team preferito si apre sopra, senza voto, e si torna al profilo', async () => {
    const user = await visit();
    await user.click(await screen.findByRole('button', { name: 'Le punte' }));
    const detail = document.querySelector<HTMLElement>('.com-detail')!;
    expect(detail).toHaveFocus();
    expect(detail).not.toHaveTextContent('Il voto di questo team');
    expect(within(detail).getByRole('button', { name: 'Usa questo team' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Torna al profilo' }));
    await gone();
    expect(location.pathname).toBe('/trainer/Marta');
    await waitFor(() => expect(document.querySelectorAll('.app [inert]')).toHaveLength(0));
  });
  it('un team pubblicato si apre sopra il profilo, non nella Community', async () => {
    const user = await visit();
    await user.click(await screen.findByRole('tab', { name: /Team pubblicati/ }));
    await user.click(await screen.findByRole('button', { name: 'Team 2' }));
    expect(location.pathname).toBe('/trainer/Marta');
    expect(document.querySelector('.com-detail h2')).toHaveTextContent('Team 2');
    act(() => { history.back(); });
    await gone();
    expect(location.pathname).toBe('/trainer/Marta');
    expect(screen.getByRole('tab', { name: /Team pubblicati/ })).toHaveAttribute('aria-selected', 'true');
  });
});
