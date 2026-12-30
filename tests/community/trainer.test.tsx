import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { DEFAULT_CHOICE } from '../../src/engine/formatChoice';
import { cardOf, codeOf, communityData, communityServer, fromMenu, many, published, six } from '../helpers/community';
import type { Handler } from '../helpers/fakeServer';

beforeEach(() => { localStorage.clear(); resetAccount(); history.replaceState(null, '', '/'); });
afterEach(() => { resetAccount(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

async function open() {
  const user = userEvent.setup();
  render(<App data={communityData} storage={localStorage} initialLang="it" loadSource={async () => communityData} />);
  await user.click(screen.getByRole('tab', { name: 'Community' }));
  const page = await screen.findByRole('region', { name: 'Community' });
  return { user, page, tab: (name: RegExp) => within(within(page).getByRole('tablist', { name: 'Di chi sono i team' })).getByRole('tab', { name }) };
}
const names = () => [...document.querySelectorAll('.com-list .com-open')].map(el => el.textContent);
const ready = (first: string) => waitFor(() => expect(names()[0]).toBe(first));
const slider = () => screen.queryByRole('slider', { name: 'Voto minimo' });

describe('Community: da dove si parte', () => {
  it('sotto 20 team dei Trainer si apre Torneo, da 20 in su Trainer', async () => {
    communityServer(many(19));
    const { tab } = await open();
    await ready('Punte');
    expect(tab(/Torneo/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/Trainer/)).toHaveTextContent('19');
  });
  it('con 20 si apre Trainer; la scelta a mano resta', async () => {
    communityServer(many(20));
    const { user, tab } = await open();
    await ready('Team 1');
    expect(tab(/Trainer/)).toHaveAttribute('aria-selected', 'true');
    await user.click(tab(/Torneo/));
    expect(names()[0]).toBe('Punte');
    await user.click(screen.getByRole('tab', { name: /^Liste/ }));
    await user.click(screen.getByRole('tab', { name: 'Community' }));
    expect(names()[0]).toBe('Punte');
  });
  it('server spento: Torneo; in Trainer lo dice e si riprova', async () => {
    let up = false;
    communityServer([], { 'GET /api/community': () => (up ? [200, { teams: many(1), next: null, total: 1 }] : [503, {}]) });
    const { user, page, tab } = await open();
    await ready('Punte');
    await user.click(tab(/Trainer/));
    expect(await within(page).findByText('I team non si caricano')).toBeInTheDocument();
    up = true;
    await user.click(within(page).getByRole('button', { name: 'Riprova' }));
    await ready('Team 1');
  });
  it('nessun team dei Trainer: lo dice e si può pubblicare', async () => {
    communityServer([]);
    const { user, page, tab } = await open();
    await ready('Punte');
    await user.click(tab(/Trainer/));
    expect(within(page).getByText('Ancora nessun team dei Trainer')).toBeInTheDocument();
  });
});

describe('Community: team dei Trainer', () => {
  it('voto minimo a passi di 5: in Trainer lo filtra il server, in Torneo il sito; Azzera lo toglie', async () => {
    const calls = communityServer(many(20));
    const { user, tab } = await open();
    await ready('Team 1');
    expect(slider()).toHaveAttribute('step', '5');
    slider()!.focus();
    act(() => { const el = slider() as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '85'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(await screen.findByText('Nessun team trovato')).toBeInTheDocument();
    expect(calls.filter(c => c.path === '/api/community').at(-1)!.query.get('min')).toBe('85');
    await user.click(tab(/Torneo/));
    expect(names()).toEqual(['Punte']);
    expect(screen.getByRole('button', { name: /Voto 85\+/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Azzera filtri' }));
    expect(names()).toHaveLength(3);
    expect(slider()).toHaveValue('0');
  });

  it('nome del team: la voce col testo scritto; in Trainer lo cerca il server, in Torneo il sito', async () => {
    const calls = communityServer(many(20));
    const { user, tab } = await open();
    await ready('Team 1');
    const field = () => screen.getByRole('combobox', { name: 'Team per nome o Pokémon' });
    await user.type(field(), 'team 12');
    await user.click(screen.getByRole('option', { name: 'Nome del team: team 12' }));
    await waitFor(() => expect(names()).toEqual(['Team 12']));
    expect(calls.at(-1)!.query.get('name')).toBe('team 12');
    await user.click(tab(/Torneo/));
    expect(await screen.findByText('Nessun team trovato')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /team 12/ }));
    // Senza Pokémon con quel nome Invio cerca il nome; con un Pokémon sceglie lui
    await user.type(field(), 'punt{Enter}');
    expect(names()).toEqual(['Punte']);
    await user.click(screen.getByRole('button', { name: /punt/ }));
    await user.type(field(), 'heatr{Enter}');
    expect(names()).toEqual(['Sole']);
  });

  it('due ricerche di fila: resta la risposta dell\'ultima anche se arriva prima', async () => {
    const answers: Record<string, (value: [number, unknown]) => void> = {};
    const list: Handler = (_b, _i, query) => {
      const mons = query.get('mons');
      return mons ? new Promise(done => { answers[mons] = done; }) : [200, { teams: many(20), next: null, total: 20 }];
    };
    communityServer([], { 'GET /api/community': list });
    const { user } = await open();
    await ready('Team 1');
    const choose = async (name: string) => {
      await user.click(screen.getByRole('combobox', { name: 'Team per nome o Pokémon' }));
      await user.click(await screen.findByRole('option', { name }));
    };
    await choose('Garchomp');
    await waitFor(() => expect(answers.garchomp).toBeDefined());
    await choose('Zapdos');
    await waitFor(() => expect(answers['garchomp,zapdos']).toBeDefined());
    answers['garchomp,zapdos']([200, { teams: [published('nuovaaaa')], next: null, total: 1 }]);
    await ready('Team nuovaaaa');
    await act(async () => { answers.garchomp([200, { teams: [published('vecchiaa')], next: null, total: 1 }]); });
    expect(names()).toEqual(['Team nuovaaaa']);
  });

  it('in fondo alla lista arriva la pagina dopo, senza doppioni', async () => {
    const seen: (() => void)[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private run: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(el: Element) { if (el.classList.contains('com-more')) seen.push(() => this.run([{ isIntersecting: true }])); }
      disconnect() {}
      unobserve() {}
    });
    const all = many(30);
    // Fra una pagina e l'altra un team è scivolato avanti: la seconda lo ripete
    const calls = communityServer(all, { 'GET /api/community': (_b, _i, query) => (query.get('cursor')
      ? [200, { teams: all.slice(23), next: null, total: 30 }] : [200, { teams: all.slice(0, 24), next: '24', total: 30 }]) });
    await open();
    await ready('Team 1');
    act(() => { seen.at(-1)!(); seen.at(-1)!(); });
    await waitFor(() => expect(names()).toHaveLength(30));
    expect(new Set(names()).size).toBe(30);
    expect(calls.filter(c => c.query.get('cursor'))).toHaveLength(1);
    expect(document.querySelector('.com-more')).toBeNull();
  });

  it('filtro cambiato in fondo alla lista: mai la pagina dopo della ricerca vecchia', async () => {
    let seen: IntersectionObserverCallback = () => {};
    vi.stubGlobal('IntersectionObserver', class { constructor(private cb: IntersectionObserverCallback) {} observe(el: Element) { if (el.classList.contains('com-more')) seen = this.cb; } disconnect() {} unobserve() {} });
    const calls = communityServer(many(30));
    const { user } = await open();
    await ready('Team 1');
    act(() => { const el = slider() as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '5'); el.dispatchEvent(new Event('input', { bubbles: true })); });
    act(() => seen([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    await waitFor(() => expect(calls.filter(c => c.path === '/api/community').length).toBeGreaterThan(1));
    expect(calls.filter(c => c.path === '/api/community').some(c => c.query.has('cursor'))).toBe(false);
  });
  it('la pagina dopo non arriva: lo dice, non insiste da sola, Riprova la chiede', async () => {
    let seen: IntersectionObserverCallback = () => {};
    vi.stubGlobal('IntersectionObserver', class { constructor(private cb: IntersectionObserverCallback) {} observe(el: Element) { if (el.classList.contains('com-more')) seen = this.cb; } disconnect() {} unobserve() {} });
    const all = many(30);
    let broken = true;
    const calls = communityServer(all, { 'GET /api/community': (_body, _init, query) => (query.get('cursor')
      ? broken ? [500, {}] : [200, { teams: all.slice(24), next: null, total: 30 }] : [200, { teams: all.slice(0, 24), next: '24', total: 30 }]) });
    const { user } = await open();
    await ready('Team 1');
    const bottom = () => act(() => seen([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
    bottom();
    expect(await screen.findByText('Non riesco a caricare gli altri team.')).toBeInTheDocument();
    bottom(); bottom();
    expect(calls.filter(c => c.query.get('cursor'))).toHaveLength(1);
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Riprova' }));
    await waitFor(() => expect(names()).toHaveLength(30));
    expect(document.querySelector('.com-more')).toBeNull();
  });
  it('ordine "simili": il server riceve i Pokémon del mio team', async () => {
    localStorage.setItem('dreamdex.session', JSON.stringify({ team: six('Garchomp', 'Clefable'), choice: DEFAULT_CHOICE }));
    const calls = communityServer(many(20));
    const { user } = await open();
    await ready('Team 1');
    await user.click(screen.getByRole('combobox', { name: 'Ordina' }));
    await user.click(await screen.findByRole('option', { name: 'Simili al mio team' }));
    await waitFor(() => expect(calls.at(-1)!.query.get('sort')).toBe('similar'));
    expect(calls.at(-1)!.query.get('team')).toBe('garchomp,clefable');
    expect(document.querySelector('.com-card')).toHaveTextContent('2 in comune');
  });
});

describe('Community: mi piace', () => {
  const heart = () => within(document.querySelector<HTMLElement>('.com-card')!).getByRole('button', { name: /^Mi piace/ });

  it('cambia subito e resta quello che dice il server', async () => {
    let answer: (value: [number, unknown]) => void = () => undefined;
    const calls = communityServer(many(20), { [`PUT /api/me/likes/${codeOf(0)}`]: () => new Promise(done => { answer = done; }) }, { login: true });
    const { user } = await open();
    await ready('Team 1');
    await user.click(heart());
    expect(heart()).toHaveAttribute('aria-pressed', 'true');
    expect(heart()).toHaveTextContent('5');
    // Finché si aspetta un altro clic non parte
    await user.click(heart());
    await act(async () => { answer([200, { likes: 7, liked: true }]); });
    await waitFor(() => expect(heart()).toHaveTextContent('7'));
    expect(calls.filter(c => c.path.startsWith('/api/me/likes'))).toHaveLength(1);
  });
  it('rifiutato: torna com\'era e lo dice (email da confermare)', async () => {
    communityServer(many(20), { [`PUT /api/me/likes/${codeOf(0)}`]: () => [403, { error: 'unverified' }] }, { login: true });
    const { user } = await open();
    await ready('Team 1');
    await user.click(heart());
    expect(await screen.findByText(/Prima conferma la tua email/)).toBeInTheDocument();
    expect(heart()).toHaveAttribute('aria-pressed', 'false');
    expect(heart()).toHaveTextContent('4');
  });
  it('senza account si apre l\'accesso', async () => {
    const calls = communityServer(many(20));
    const { user } = await open();
    await ready('Team 1');
    await user.click(heart());
    expect(await screen.findByRole('dialog', { name: 'Account' })).toBeInTheDocument();
    expect(screen.getByText('Accedi per mettere mi piace.')).toBeInTheDocument();
    expect(calls.some(c => c.path.startsWith('/api/me'))).toBe(false);
  });
  it('Pubblica senza account: dice perché e, una volta entrati, si apre da solo', async () => {
    communityServer(many(20), {
      'POST /api/auth/sign-in/username': () => [200, { user: { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' } }],
      '/api/me/account': () => [200, { username: 'Rosso', email: 'rosso@esempio.it', emailVerified: true, providers: [], hasPassword: true, admin: false }],
      '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }],
    });
    const { user } = await open();
    await ready('Team 1');
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Account' }));
    expect(dialog.getByText('Accedi per pubblicare un team.')).toBeInTheDocument();
    await user.type(dialog.getByLabelText('Nome utente o email'), 'rosso');
    await user.type(dialog.getByLabelText('Password'), 'password1{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Pubblica un team' })).toBeInTheDocument();
  });
  it('proprio team nascosto: sulla carta c\'è scritto perché', async () => {
    communityServer(many(20, { mine: true, hidden: true }), {}, { login: true });
    await open();
    await ready('Team 1');
    expect(document.querySelector('.com-card')).toHaveTextContent('Nascosto dopo alcune segnalazioni');
  });
  it('sul proprio team si vede solo il conto', async () => {
    communityServer(many(20, { mine: true, trainer: { name: 'Rosso', image: null } }), {}, { login: true });
    await open();
    await ready('Team 1');
    const card = document.querySelector<HTMLElement>('.com-card')!;
    expect(within(card).queryByRole('button', { name: /Mi piace/ })).toBeNull();
    expect(card).toHaveTextContent('4');
    expect(card).toHaveTextContent('Tuo');
  });
});

describe('Pagina del Trainer: team pubblicati', () => {
  const profile = { '/api/trainer/Marta': (() => [200, { name: 'Marta', since: 1, bio: '', mons: [], format: null, image: null, preview: null, showcase: [] }]) as Handler };
  it('il nome sulla carta apre la pagina; lì i suoi team, coi conti veri, che si aprono nella Community', async () => {
    communityServer(many(20), profile);
    const { user } = await open();
    await ready('Team 1');
    await user.click(within(document.querySelector<HTMLElement>('.com-card')!).getByRole('button', { name: /Marta/ }));
    const tab = await screen.findByRole('tab', { name: /Team pubblicati/ });
    await waitFor(() => expect(tab).toHaveTextContent('20'));
    await user.click(tab);
    // Carte grandi se non si sceglie altro; la scelta resta, separata da quella della Community
    expect(document.querySelectorAll('.com-mine .com-card')).toHaveLength(20);
    await user.click(within(document.querySelector<HTMLElement>('.com-mine')!).getByRole('button', { name: 'Carte piccole' }));
    const rows = document.querySelectorAll<HTMLElement>('.com-mine .com-row');
    expect(rows).toHaveLength(20);
    expect(localStorage.getItem('dreamdex.teamCards.trainer')).toBe('small');
    expect(localStorage.getItem('dreamdex.teamCards')).toBeNull();
    // Un clic su un Pokémon salva il suo set, e l'avviso dice quale
    await user.click(within(rows[2]).getByRole('button', { name: 'Salva il set di Zapdos' }));
    expect(screen.getByText('Set di Zapdos salvato in I miei set.')).toBeInTheDocument();
    await user.click(within(rows[2]).getByRole('button', { name: 'Altre azioni su Team 3' }));
    await user.click(screen.getByRole('menuitem', { name: 'Apri nella Community' }));
    expect(location.pathname).toBe(`/team/${codeOf(2)}`);
    await waitFor(() => expect(names()[0]).toBe('Team 3'));
    // Indietro torna dalla Trainer
    act(() => { history.back(); });
    expect(await screen.findByRole('tab', { name: /Team pubblicati/ })).toBeInTheDocument();
  });
  it('la barra: nome, tutti i formati o uno solo; il conto della scheda resta quello intero', async () => {
    const calls = communityServer([...many(3), published('doppioaa', { name: 'Doppio', format: 'natdexdoubles' })], profile);
    history.replaceState(null, '', '/trainer/Marta');
    const user = userEvent.setup();
    render(<App data={communityData} storage={localStorage} initialLang="it" />);
    const tab = await screen.findByRole('tab', { name: /Team pubblicati/ });
    await waitFor(() => expect(tab).toHaveTextContent('4'));
    await user.click(tab);
    expect(names()).toHaveLength(4);
    const page = within(screen.getByRole('tabpanel', { name: /Team pubblicati/ }));
    await user.type(page.getByRole('combobox', { name: 'Team per nome o Pokémon' }), 'doppio{Enter}');
    await waitFor(() => expect(names()).toEqual(['Doppio']));
    expect(calls.at(-1)!.query.get('trainer')).toBe('Marta');
    expect(calls.at(-1)!.query.has('format')).toBe(false);
    expect(tab).toHaveTextContent('4');
    await user.click(page.getByRole('combobox', { name: 'Formato' }));
    await user.click(page.getByRole('option', { name: 'National Dex OU' }));
    expect(await page.findByText('Nessun team trovato')).toBeInTheDocument();
    await user.click(within(document.querySelector<HTMLElement>('.com-mine .tr-empty')!).getByRole('button'));
    await waitFor(() => expect(names()).toHaveLength(4));
  });
  it('Mi piace, solo sulla propria pagina: i team col cuore; tolto resta lì ma non si conta', async () => {
    const teams = many(3, { liked: true });
    const calls = communityServer([...teams, published('altroaaa')], { [`DELETE /api/me/likes/${codeOf(0)}`]: () => [200, { likes: 3, liked: false }] }, { login: true });
    history.replaceState(null, '', '/trainer/Rosso');
    const user = userEvent.setup();
    render(<App data={communityData} storage={localStorage} initialLang="it" />);
    const tab = await screen.findByRole('tab', { name: /Mi piace/ });
    await waitFor(() => expect(tab).toHaveTextContent('3'));
    await user.click(tab);
    expect(names()).toEqual(['Team 1', 'Team 2', 'Team 3']);
    await user.click(within(document.querySelector<HTMLElement>('.com-mine .com-card')!).getByRole('button', { name: /^Mi piace/ }));
    await waitFor(() => expect(tab).toHaveTextContent('2'));
    expect(names()).toHaveLength(3);
    expect(calls.some(c => c.method === 'DELETE')).toBe(true);
  });
  it('pagina di un altro: i mi piace non si chiedono nemmeno', async () => {
    const calls = communityServer(many(2), profile, { login: true });
    history.replaceState(null, '', '/trainer/Marta');
    render(<App data={communityData} storage={localStorage} initialLang="it" />);
    await waitFor(() => expect(screen.getByRole('tab', { name: /Team pubblicati/ })).toHaveTextContent('2'));
    expect(screen.queryByRole('tab', { name: /Mi piace/ })).toBeNull();
    expect(calls.some(c => c.query.has('liked'))).toBe(false);
  });
  it('senza team pubblicati resta il testo di prima', async () => {
    communityServer([], profile);
    history.replaceState(null, '', '/trainer/Marta');
    const user = userEvent.setup();
    render(<App data={communityData} storage={localStorage} initialLang="it" />);
    await user.click(await screen.findByRole('tab', { name: /Team pubblicati/ }));
    expect(await screen.findByText('Nessun team pubblicato')).toBeInTheDocument();
  });
  it('la propria pagina senza team pubblicati: Pubblica un team si apre lì, un pulsante solo', async () => {
    communityServer(many(2), {}, { login: true });
    history.replaceState(null, '', '/trainer/Rosso');
    const user = userEvent.setup();
    render(<App data={communityData} storage={localStorage} initialLang="it" loadSource={async () => communityData} />);
    await user.click(await screen.findByRole('tab', { name: /Team pubblicati/ }));
    await screen.findByText('Nessun team pubblicato');
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    expect(await screen.findByRole('dialog', { name: 'Pubblica un team' })).toBeInTheDocument();
    expect(location.pathname).toBe('/trainer/Rosso');
  });
  it('i propri team si modificano e si tolgono dalla propria pagina; Togli chiede prima, col fuoco su Annulla', async () => {
    const own = many(2, { mine: true, trainer: { name: 'Rosso', image: null } });
    const calls = communityServer(own, { [`DELETE /api/me/teams/${codeOf(0)}`]: () => [200, { ok: true }] }, { login: true });
    history.replaceState(null, '', '/trainer/Rosso');
    const user = userEvent.setup();
    render(<App data={communityData} storage={localStorage} initialLang="it" loadSource={async () => communityData} />);
    const tab = await screen.findByRole('tab', { name: /Team pubblicati/ });
    await waitFor(() => expect(tab).toHaveTextContent('2'));
    await user.click(tab);
    // Il proprio team non si salva: c'è già
    expect(cardOf('Team 1').queryByRole('button', { name: 'Salva team' })).toBeNull();
    await fromMenu(user, 'Team 1', 'Modifica');
    await user.click(within(await screen.findByRole('dialog', { name: 'Modifica il team pubblicato' })).getByRole('button', { name: 'Annulla' }));
    await fromMenu(user, 'Team 1', 'Togli');
    const ask = screen.getByRole('alertdialog');
    expect(within(ask).getByRole('button', { name: 'Annulla' })).toHaveFocus();
    await user.click(within(ask).getByRole('button', { name: 'Togli' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true));
    await waitFor(() => expect([...document.querySelectorAll('.com-mine .com-list .com-open')].map(el => el.textContent)).toEqual(['Team 2']));
    expect(tab).toHaveTextContent('1');
  });
});
