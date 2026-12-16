import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { reasonOf } from '../../src/account/api';
import { takeAccountLink } from '../../src/account/link';
import { accountDeleted, resetAccount } from '../../src/account/store';
import { fixtureData } from '../fixtures/data';

type Handler = (body: Record<string, unknown> | null, init?: RequestInit) => [number, unknown];

/** Server finto: per ogni indirizzo una risposta; registra le chiamate. */
function fakeServer(routes: Record<string, Handler>) {
  const calls: { path: string; body: Record<string, unknown> | null }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'https://dreamdex.dev').pathname;
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ path, body });
    const route = routes[path];
    const [status, data] = route ? route(body, init) : [404, { error: 'notFound' }];
    return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

/** Il pulsante che manda il modulo (la linguetta in alto si chiama uguale). */
const submit = (dialog: HTMLElement) => within(dialog).getAllByRole('button', { name: 'Accedi' }).find(b => b.getAttribute('type') === 'submit')!;

const USER = { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' };
const SYNC = { '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }] as [number, unknown] };

beforeEach(() => {
  localStorage.clear();
  resetAccount();
});
afterEach(() => {
  resetAccount();
  vi.unstubAllGlobals();
});

describe('account: barra e finestra Accedi', () => {
  it('fuori: "Accedi" nella barra; senza segno nel browser non si chiede niente al server', () => {
    const calls = fakeServer({});
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    expect(screen.getByRole('button', { name: /Accedi/ })).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('password sbagliata: l\'errore sotto la password, si resta fuori', async () => {
    const user = userEvent.setup();
    const calls = fakeServer({ '/api/auth/sign-in/username': () => [401, { code: 'INVALID_USERNAME_OR_PASSWORD' }] });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(screen.getByRole('button', { name: /Accedi/ }));
    const dialog = screen.getByRole('dialog', { name: 'Account' });
    await user.type(within(dialog).getByLabelText('Nome utente o email'), 'Rosso');
    await user.type(within(dialog).getByLabelText('Password'), 'pikachu123');
    await user.click(submit(dialog));
    expect(await within(dialog).findByText('Nome utente, email o password sbagliata.')).toBeInTheDocument();
    expect(calls.at(-1)).toEqual({ path: '/api/auth/sign-in/username', body: { username: 'Rosso', password: 'pikachu123' } });
  });

  it('con "@" si entra con l\'email; dentro, la barra mostra il nome e lo stato', async () => {
    const user = userEvent.setup();
    let signedIn = false;
    fakeServer({
      '/api/auth/sign-in/email': () => { signedIn = true; return [200, { user: USER }]; },
      '/api/auth/get-session': () => [200, signedIn ? { user: USER } : null],
      ...SYNC,
    });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(screen.getByRole('button', { name: /Accedi/ }));
    const dialog = screen.getByRole('dialog', { name: 'Account' });
    await user.type(within(dialog).getByLabelText('Nome utente o email'), 'rosso@esempio.it');
    await user.type(within(dialog).getByLabelText('Password'), 'pikachu123');
    await user.click(submit(dialog));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Account' })).toBeNull());
    expect(await screen.findByRole('button', { name: 'Account: Rosso, Salvato' })).toBeInTheDocument();
    expect(localStorage.getItem('dreamdex.account.hint')).toBe('1');
  });

  it('iscrizione: nome utente non valido si dice subito; poi nome già preso dal server', async () => {
    const user = userEvent.setup();
    const calls = fakeServer({ '/api/auth/sign-up/email': () => [400, { code: 'USERNAME_IS_ALREADY_TAKEN' }] });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(screen.getByRole('button', { name: /Accedi/ }));
    const dialog = screen.getByRole('dialog', { name: 'Account' });
    await user.click(within(dialog).getByRole('button', { name: 'Registrati' }));
    await user.type(within(dialog).getByLabelText('Nome utente'), 'R!');
    await user.type(within(dialog).getByLabelText('Email'), 'rosso@esempio.it');
    await user.type(within(dialog).getByLabelText('Password'), 'pikachu123');
    await user.click(within(dialog).getByRole('button', { name: 'Crea account' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Da 3 a 20 caratteri');
    expect(calls).toHaveLength(0);
    await user.clear(within(dialog).getByLabelText('Nome utente'));
    await user.type(within(dialog).getByLabelText('Nome utente'), 'Rosso');
    await user.click(within(dialog).getByRole('button', { name: 'Crea account' }));
    expect(await within(dialog).findByText('Nome già preso.')).toBeInTheDocument();
  });

  it('troppi tentativi: il riquadro in cima e Accedi spento', async () => {
    const user = userEvent.setup();
    fakeServer({ '/api/auth/sign-in/username': () => [429, { message: 'Too many requests' }] });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(screen.getByRole('button', { name: /Accedi/ }));
    const dialog = screen.getByRole('dialog', { name: 'Account' });
    await user.type(within(dialog).getByLabelText('Nome utente o email'), 'Rosso');
    await user.type(within(dialog).getByLabelText('Password'), 'pikachu123');
    await user.click(submit(dialog));
    expect(await within(dialog).findByText('Troppi tentativi.')).toBeInTheDocument();
    expect(submit(dialog)).toBeDisabled();
  });

  it('Impostazioni › Account: nome, righe, e Esci torna fuori', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    let inside = true;
    fakeServer({
      '/api/auth/get-session': () => [200, inside ? { user: USER } : null],
      '/api/me/account': () => [200, { username: 'rosso', displayUsername: 'Rosso', email: USER.email, emailVerified: true, providers: ['google'], hasPassword: false }],
      '/api/auth/sign-out': () => { inside = false; return [200, { success: true }]; },
      ...SYNC,
    });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(await screen.findByRole('button', { name: /^Account: Rosso/ }));
    const dialog = screen.getByRole('dialog', { name: 'Impostazioni' });
    expect(await within(dialog).findByText('Entrato con Google')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Password\s*Non impostata/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Esci' }));
    expect(await within(dialog).findByRole('button', { name: 'Accedi o registrati' })).toBeInTheDocument();
    expect(localStorage.getItem('dreamdex.account.hint')).toBeNull();
  });

  it('elimina account: chiede la password e la manda', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    const calls = fakeServer({
      '/api/auth/get-session': () => [200, { user: USER }],
      '/api/me/account': () => [200, { username: 'rosso', displayUsername: 'Rosso', email: USER.email, emailVerified: true, providers: ['credential'], hasPassword: true }],
      '/api/auth/delete-user': body => (body?.password === 'giusta123' ? [200, { success: true }] : [400, { code: 'INVALID_PASSWORD' }]),
      ...SYNC,
    });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(await screen.findByRole('button', { name: /^Account: Rosso/ }));
    await user.click(await screen.findByRole('button', { name: /Elimina account/ }));
    const dialog = screen.getByRole('alertdialog', { name: "Eliminare l'account?" });
    await user.type(within(dialog).getByLabelText('Password per confermare'), 'sbagliata');
    await user.click(within(dialog).getByRole('button', { name: 'Elimina account' }));
    expect(await within(dialog).findByText('Password sbagliata.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Password per confermare'));
    await user.type(within(dialog).getByLabelText('Password per confermare'), 'giusta123');
    await user.click(within(dialog).getByRole('button', { name: 'Elimina account' }));
    await waitFor(() => expect(calls.some(c => c.path === '/api/auth/delete-user' && c.body?.password === 'giusta123')).toBe(true));
    expect(await screen.findByRole('button', { name: 'Accedi o registrati' })).toBeInTheDocument();
  });

  it('cambia email: chiede la password e la manda col nuovo indirizzo', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    const calls = fakeServer({
      '/api/auth/get-session': () => [200, { user: USER }],
      '/api/me/account': () => [200, { username: 'rosso', displayUsername: 'Rosso', email: USER.email, emailVerified: true, providers: ['credential'], hasPassword: true }],
      '/api/auth/change-email': body => (body?.password === 'giusta123' ? [200, { status: true }] : [400, { code: 'INVALID_PASSWORD' }]),
      ...SYNC,
    });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(await screen.findByRole('button', { name: /^Account: Rosso/ }));
    await user.click(await screen.findByRole('button', { name: /^Email/ }));
    const dialog = screen.getByRole('dialog', { name: 'Cambia email' });
    await user.type(within(dialog).getByLabelText('Nuova email'), 'blu@esempio.it');
    await user.type(within(dialog).getByLabelText('Password per confermare'), 'sbagliata');
    await user.click(within(dialog).getByRole('button', { name: 'Manda il link' }));
    expect(await within(dialog).findByText('Password sbagliata.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Password per confermare'));
    await user.type(within(dialog).getByLabelText('Password per confermare'), 'giusta123');
    await user.click(within(dialog).getByRole('button', { name: 'Manda il link' }));
    expect(await within(dialog).findByText('Link mandato a blu@esempio.it.')).toBeInTheDocument();
    expect(calls.some(c => c.path === '/api/auth/change-email' && c.body?.password === 'giusta123' && c.body?.newEmail === 'blu@esempio.it')).toBe(true);
  });

  it('dati di un altro account: la domanda, e la scelta va al salvataggio', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    localStorage.setItem('dreamdex.sync.owner', 'altro');
    localStorage.setItem('dreamdex.savedTeams', JSON.stringify([{ name: 'A', text: 'x', id: 'a', updatedAt: 1 }]));
    fakeServer({ '/api/auth/get-session': () => [200, { user: USER }], ...SYNC });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    const dialog = await screen.findByRole('alertdialog', { name: 'Dati di un altro account' });
    expect(dialog).toHaveTextContent('1 team');
    await user.click(within(dialog).getByRole('button', { name: /Mettili da parte/ }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('dreamdex.sync.aside.altro') ?? '{}')['dreamdex.savedTeams']).toContain('"A"'));
  });

  it('dati di un altro account, ma si esce prima di rispondere: la domanda si chiude, niente si sposta', async () => {
    localStorage.setItem('dreamdex.account.hint', '1');
    localStorage.setItem('dreamdex.sync.owner', 'altro');
    localStorage.setItem('dreamdex.savedTeams', JSON.stringify([{ name: 'A', text: 'x', id: 'a', updatedAt: 1 }]));
    fakeServer({ '/api/auth/get-session': () => [200, { user: USER }], ...SYNC });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await screen.findByRole('alertdialog', { name: 'Dati di un altro account' });
    act(() => accountDeleted());
    await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Dati di un altro account' })).toBeNull());
    expect(localStorage.getItem('dreamdex.sync.aside.altro')).toBeNull();
    expect(localStorage.getItem('dreamdex.sync.owner')).toBe('altro');
    expect(localStorage.getItem('dreamdex.savedTeams')).toContain('"A"');
  });
});

describe('account: link e codici', () => {
  it('link della nuova password: apre la finestra col token e pulisce l\'indirizzo', () => {
    history.replaceState(null, '', '/?account=reset&token=abc');
    expect(takeAccountLink()).toEqual({ view: { kind: 'reset', token: 'abc' }, toast: null });
    expect(location.search).toBe('');
    history.replaceState(null, '', '/?account=verified&error=TOKEN_EXPIRED');
    expect(takeAccountLink()?.toast).toEqual({ text: 'account.err.expired', ok: false });
    expect(takeAccountLink()).toBeNull();
  });

  it('i codici del server diventano motivi semplici', () => {
    expect(reasonOf(401, 'INVALID_EMAIL_OR_PASSWORD', '/api/auth/sign-in/email')).toBe('wrong');
    expect(reasonOf(401, 'INVALID_USERNAME_OR_PASSWORD')).toBe('wrong');
    expect(reasonOf(400, 'USERNAME_IS_ALREADY_TAKEN')).toBe('nameTaken');
    expect(reasonOf(400, 'INVALID_USERNAME')).toBe('badName');
    expect(reasonOf(422, 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')).toBe('emailTaken');
    expect(reasonOf(400, 'PASSWORD_TOO_SHORT')).toBe('short');
    expect(reasonOf(400, 'INVALID_PASSWORD', '/api/auth/delete-user')).toBe('wrongPassword');
    expect(reasonOf(400, 'PASSWORD_REQUIRED')).toBe('wrongPassword');
    expect(reasonOf(400, 'SESSION_EXPIRED')).toBe('fresh');
    expect(reasonOf(429, undefined)).toBe('limit');
    expect(reasonOf(503, undefined)).toBe('down');
    act(() => undefined);
  });
});
