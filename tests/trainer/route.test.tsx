import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { trainerFromPath } from '../../src/trainer/route';
import { fixtureData } from '../fixtures/data';
import { fakeServer, profileOf } from '../helpers/fakeServer';

const USER = { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' };
const SYNC = { '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }] as [number, unknown] };

beforeEach(() => { localStorage.clear(); resetAccount(); history.replaceState(null, '', '/'); });
afterEach(() => { resetAccount(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

describe('indirizzo della scheda Trainer', () => {
  it('trainerFromPath: solo /trainer/<nome valido>', () => {
    expect(trainerFromPath('/trainer/Rosso')).toBe('Rosso');
    expect(trainerFromPath('/trainer/Rosso/')).toBe('Rosso');
    expect(trainerFromPath('/trainer/')).toBeNull();
    expect(trainerFromPath('/trainer/a/b')).toBeNull();
    expect(trainerFromPath('/privacy')).toBeNull();
    expect(trainerFromPath('/trainer/Ros%20so')).toBeNull();
  });

  it('aperta da /trainer/<nome>: la pagina al posto delle sezioni; una sezione della barra la chiude', async () => {
    const user = userEvent.setup();
    fakeServer({ '/api/trainer/Marta_92': () => [200, profileOf('Marta_92')] });
    history.replaceState(null, '', '/trainer/Marta_92');
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    expect(await screen.findByRole('heading', { level: 1, name: /Marta_92/ })).toBeInTheDocument();
    const rail = screen.getByRole('tablist', { name: 'Sezioni' });
    expect(within(rail).queryByRole('tab', { selected: true })).toBeNull();
    await user.click(within(rail).getByRole('tab', { name: /Pokémon/ }));
    expect(location.pathname).toBe('/');
    expect(screen.queryByRole('heading', { level: 1, name: /Marta_92/ })).toBeNull();
  });

  it('Trainer che non esiste: "Trainer non trovato" e il ritorno al team builder', async () => {
    const user = userEvent.setup();
    fakeServer({});
    history.replaceState(null, '', '/trainer/nessuno');
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    expect(await screen.findByRole('heading', { name: 'Trainer non trovato' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Torna al team builder' }));
    expect(location.pathname).toBe('/');
  });

  it('dentro: il pulsante account apre la propria scheda', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    fakeServer({ '/api/auth/get-session': () => [200, { user: USER }], '/api/trainer/Rosso': () => [200, profileOf('Rosso')], ...SYNC });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(await screen.findByRole('button', { name: /^Account: Rosso/ }));
    expect(location.pathname).toBe('/trainer/Rosso');
    expect(await screen.findByRole('heading', { level: 1, name: /Rosso/ })).toBeInTheDocument();
  });

  it('Google: nella barra il nome utente, mai il nome vero del profilo', async () => {
    localStorage.setItem('dreamdex.account.hint', '1');
    fakeServer({ '/api/auth/get-session': () => [200, { user: { ...USER, name: 'Mario Rossi', username: 'marior', displayUsername: 'MarioR' } }], ...SYNC });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    expect(await screen.findByRole('button', { name: /^Account: MarioR/ })).toBeInTheDocument();
    expect(screen.queryByText('Mario Rossi')).toBeNull();
  });
});
