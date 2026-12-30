import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { accountDeleted, resetAccount } from '../../src/account/store';
import { setOwnImage, useOwnImage } from '../../src/trainer/ownImage';
import { renderHook } from '@testing-library/react';
import { cropToBlobs } from '../../src/trainer/crop';
import { ImageCrop } from '../../src/trainer/ImageCrop';
import { LangProvider } from '../../src/i18n/react';
import { fixtureData } from '../fixtures/data';
import { fakeServer as baseServer, profileOf, type Handler } from '../helpers/fakeServer';

const USER = { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' };
const SYNC = { '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }] as [number, unknown] };

/** Il server finto con la propria scheda (Rosso). */
const fakeServer = (routes: Record<string, Handler>) =>
  baseServer({ '/api/trainer/Rosso': () => [200, profileOf('Rosso')], ...routes });

/** Apre la propria scheda Trainer e la scheda Impostazioni. */
async function openSettings(user: ReturnType<typeof userEvent.setup>) {
  history.replaceState(null, '', '/trainer/Rosso');
  render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
  await user.click(await screen.findByRole('tab', { name: /^Account/ }));
}

beforeEach(() => { localStorage.clear(); resetAccount(); history.replaceState(null, '', '/'); });
afterEach(() => { resetAccount(); vi.unstubAllGlobals(); vi.restoreAllMocks(); history.replaceState(null, '', '/'); });

describe('Impostazioni della scheda Trainer: l\'account', () => {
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
    await openSettings(user);
    const dialog = screen.getByRole('tabpanel', { name: /^Account/ });
    expect(await within(dialog).findByText('Entrato con Google')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Password\s*Non impostata/ })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Esci' }));
    // Fuori: la scheda non è più la propria (niente Impostazioni) e la barra torna ad Accedi
    expect(await screen.findByRole('button', { name: /^Accedi/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^Account/ })).toBeNull();
    expect(localStorage.getItem('dreamdex.account.hint')).toBeNull();
  });

  it('cambio nome dalla propria scheda: si resta sulla propria scheda, col nome nuovo', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    let current = USER;
    fakeServer({
      '/api/auth/get-session': () => [200, { user: current }],
      '/api/me/account': () => [200, { username: current.username, displayUsername: current.displayUsername, email: USER.email, emailVerified: true, providers: ['credential'], hasPassword: true }],
      '/api/auth/update-user': () => { current = { ...USER, username: 'blu', displayUsername: 'Blu' }; return [200, { status: true }]; },
      '/api/trainer/Blu': () => [200, profileOf('Blu')],
      ...SYNC,
    });
    await openSettings(user);
    const panel = screen.getByRole('tabpanel', { name: /^Account/ });
    await user.click(await within(panel).findByRole('button', { name: /Nome utente/ }));
    await user.type(await screen.findByLabelText('Nuovo nome utente'), 'Blu');
    await user.click(screen.getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(location.pathname).toBe('/trainer/Blu'));
    expect(await screen.findByRole('heading', { level: 2, name: /Blu/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Account/ })).toBeInTheDocument();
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
    await openSettings(user);
    await user.click(await screen.findByRole('button', { name: /Elimina account/ }));
    const dialog = screen.getByRole('alertdialog', { name: "Eliminare l'account?" });
    await user.type(within(dialog).getByLabelText('Password per confermare'), 'sbagliata');
    await user.click(within(dialog).getByRole('button', { name: 'Elimina account' }));
    expect(await within(dialog).findByText('Password sbagliata.')).toBeInTheDocument();
    await user.clear(within(dialog).getByLabelText('Password per confermare'));
    await user.type(within(dialog).getByLabelText('Password per confermare'), 'giusta123');
    await user.click(within(dialog).getByRole('button', { name: 'Elimina account' }));
    await waitFor(() => expect(calls.some(c => c.path === '/api/auth/delete-user' && c.body?.password === 'giusta123')).toBe(true));
    expect(await screen.findByRole('button', { name: /^Accedi/ })).toBeInTheDocument();
    // La scheda Trainer si chiude: si torna alla scheda Pokémon
    await waitFor(() => expect(location.pathname).toBe('/'));
    expect(screen.getByRole('tab', { name: /Pokémon/, selected: true })).toBeInTheDocument();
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
    await openSettings(user);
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

});

describe('server giù sulla propria pagina', () => {
  it('Profilo: non si carica (Riprova); Impostazioni: Esci e il salvataggio ci sono', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'https://dreamdex.dev').pathname;
      if (path === '/api/auth/get-session') return new Response(JSON.stringify({ user: USER }), { status: 200, headers: { 'content-type': 'application/json' } });
      throw new TypeError('Failed to fetch');
    }));
    history.replaceState(null, '', '/trainer/Rosso');
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    expect(await screen.findByRole('heading', { name: 'Il profilo non si carica' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Riprova/ })).toBeInTheDocument();
    // Senza server la descrizione non si può salvare: niente invito a scriverla
    expect(screen.queryByRole('button', { name: /Aggiungi una descrizione/ })).toBeNull();
    await user.click(await screen.findByRole('tab', { name: /^Account/ }));
    const panel = screen.getByRole('tabpanel', { name: /^Account/ });
    expect(within(panel).getByRole('button', { name: 'Esci' })).toBeInTheDocument();
    expect(within(panel).getAllByRole('status').length).toBeGreaterThan(0);
    expect(await within(panel).findAllByText('Server non raggiungibile')).toHaveLength(4);
  });
});

describe('server giù già all\'avvio', () => {
  it('chi era entrato resta sé stesso, con la sua pagina; tornato il server si riparte da solo', async () => {
    localStorage.setItem('dreamdex.account.hint', '1');
    localStorage.setItem('dreamdex.account.who', JSON.stringify({ id: 'u1', name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' }));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    history.replaceState(null, '', '/trainer/Rosso');
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    expect(await screen.findByRole('button', { name: 'Account: Rosso, Non salvato' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Account/ })).toBeInTheDocument();
    fakeServer({ '/api/auth/get-session': () => [200, { user: USER }], ...SYNC });
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByRole('button', { name: 'Account: Rosso, Salvato' })).toBeInTheDocument();
  });
  it('uscendo il nome si dimentica', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    fakeServer({ '/api/auth/get-session': () => [200, { user: USER }], '/api/auth/sign-out': () => [200, {}], ...SYNC });
    await openSettings(user);
    expect(localStorage.getItem('dreamdex.account.who')).not.toContain('@');
    await user.click(screen.getByRole('button', { name: 'Esci' }));
    await waitFor(() => expect(localStorage.getItem('dreamdex.account.who')).toBeNull());
  });
});

describe('Impostazioni del sito: la riga Account', () => {
  it('dentro: apre la propria scheda Trainer e chiude la finestra', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    fakeServer({ '/api/auth/get-session': () => [200, { user: USER }], ...SYNC });
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await screen.findByRole('button', { name: /^Account: Rosso/ });
    await user.click(screen.getByRole('button', { name: 'Impostazioni' }));
    await user.click(screen.getByRole('button', { name: /apri la tua scheda Trainer/ }));
    expect(location.pathname).toBe('/trainer/Rosso');
    expect(screen.queryByRole('dialog', { name: 'Impostazioni' })).toBeNull();
  });

  it('fuori: Accedi o registrati apre la finestra Account', async () => {
    const user = userEvent.setup();
    fakeServer({});
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(screen.getByRole('button', { name: 'Impostazioni' }));
    await user.click(screen.getByRole('button', { name: /Accedi o registrati/ }));
    expect(await screen.findByRole('dialog', { name: /Accedi|Account/ })).toBeInTheDocument();
  });
});

describe('immagine del Trainer', () => {
  it('Togli immagine: DELETE e torna l\'iniziale', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dreamdex.account.hint', '1');
    const withImage = profileOf('Rosso', { image: '/api/img/a.webp', preview: '/api/img/a-og.jpg' });
    const calls = baseServer({
      '/api/auth/get-session': () => [200, { user: USER }],
      '/api/trainer/Rosso': () => [200, withImage],
      'DELETE /api/me/image': () => [200, profileOf('Rosso')],
      ...SYNC,
    });
    history.replaceState(null, '', '/trainer/Rosso');
    render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await user.click(await screen.findByRole('button', { name: 'Cambia immagine' }));
    await user.click(screen.getByRole('menuitem', { name: 'Togli immagine' }));
    // Prima si chiede, e il fuoco parte da Annulla: l'immagine non torna
    const ask = screen.getByRole('alertdialog', { name: "Togliere l'immagine?" });
    expect(within(ask).getByRole('button', { name: 'Annulla' })).toHaveFocus();
    expect(calls.some(c => c.method === 'DELETE')).toBe(false);
    await user.click(within(ask).getByRole('button', { name: 'Togli' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.path === '/api/me/image')).toBe(true));
    const head = screen.getByRole('heading', { level: 2, name: /Rosso/ }).closest('header')!;
    await waitFor(() => expect(head.querySelector('.tr-av.initial')?.textContent).toBe('R'));
  });

  it('un file che non è un\'immagine: lo dice senza chiudere', () => {
    render(<LangProvider lang="it"><ImageCrop file={new File(['ciao'], 'a.txt', { type: 'text/plain' })} onDone={vi.fn()} onOther={vi.fn()} onClose={vi.fn()} /></LangProvider>);
    expect(screen.getByText("Questo file non è un'immagine.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usa questa immagine' })).toBeDisabled();
  });

  /** Tela finta (jsdom non disegna): ricorda dimensioni e tipi chiesti. */
  function fakeCanvas(size = 1000) {
    const asked: { side: number; type: string }[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done: BlobCallback, type?: string) {
      asked.push({ side: this.width, type: type ?? '' });
      done(new Blob([new Uint8Array(size)], { type }));
    });
    return asked;
  }

  it('cropToBlobs: 256 WebP per il sito, 512 JPEG per le anteprime', async () => {
    const asked = fakeCanvas();
    const { site, preview } = await cropToBlobs(document.createElement('img'), { x: 0, y: 0, size: 100 });
    expect(asked).toEqual([{ side: 256, type: 'image/webp' }, { side: 512, type: 'image/jpeg' }]);
    expect(site.type).toBe('image/webp');
    expect(preview.type).toBe('image/jpeg');
  });

  /** Apre il ritaglio con un'immagine finta "caricata" e preme Usa questa immagine; il server risponde `status`. */
  async function uploadAnswering(status: number) {
    const user = userEvent.setup();
    fakeCanvas();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:prova');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    localStorage.setItem('dreamdex.account.hint', '1');
    baseServer({
      '/api/auth/get-session': () => [200, { user: USER }],
      '/api/trainer/Rosso': () => [200, profileOf('Rosso')],
      'PUT /api/me/image': () => [status, { error: status === 429 ? 'limit' : 'tooBig' }],
      ...SYNC,
    });
    history.replaceState(null, '', '/trainer/Rosso');
    const { container } = render(<App data={fixtureData} storage={localStorage} initialLang="it" />);
    await screen.findByRole('button', { name: 'Cambia immagine' });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(input, new File([new Uint8Array(10)], 'foto.png', { type: 'image/png' }));
    const dialog = await screen.findByRole('dialog', { name: 'Scegli la parte da mostrare' });
    const img = dialog.querySelector('.crop-stage img')!;
    Object.defineProperty(img, 'naturalWidth', { value: 800 });
    Object.defineProperty(img, 'naturalHeight', { value: 600 });
    fireEvent.load(img);
    await user.click(within(dialog).getByRole('button', { name: 'Usa questa immagine' }));
  }

  it('troppi cambi in un\'ora: lo dice', async () => {
    await uploadAnswering(429);
    // Dentro la finestra: fuori resterebbe dietro
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent("Hai cambiato immagine troppe volte. Riprova tra un'ora.");
  });

  it('immagine troppo grande: lo dice', async () => {
    await uploadAnswering(413);
    expect(await screen.findByText('Immagine troppo grande.')).toBeInTheDocument();
  });
});

describe('immagine della barra dopo aver eliminato l\'account', () => {
  it('si dimentica: un nuovo account con lo stesso nome non vede la vecchia immagine', () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    setOwnImage('Rosso', '/api/img/vecchia.webp');
    accountDeleted();
    const { result } = renderHook(() => useOwnImage('Rosso'));
    expect(result.current).toBeNull();
  });
});
