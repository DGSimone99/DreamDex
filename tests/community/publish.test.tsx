import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { keepOrder } from '../../src/community/publishable';
import type { Handler } from '../helpers/fakeServer';
import { forgetDrafts } from '../../src/community/drafts';
import { DEFAULT_CHOICE, type FormatChoice } from '../../src/engine/formatChoice';
import { exportShowdown, importShowdown, type TeamSet } from '../../src/engine/sets';

import { codeOf, communityData, communityServer, fromMenu, many, mon, published, PUNTE, SOLE, SABBIA, six, USER as ROSSO } from '../helpers/community';

beforeEach(() => { localStorage.clear(); resetAccount(); forgetDrafts(); history.replaceState(null, '', '/'); });
afterEach(() => { resetAccount(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

const save = (...teams: { name: string; team: TeamSet[]; choice?: FormatChoice; id?: string }[]) =>
  localStorage.setItem('dreamdex.savedTeams', JSON.stringify(teams.map(({ name, team, choice = DEFAULT_CHOICE, id }, i) =>
    ({ name, text: exportShowdown(team), choice, id: id ?? `s${i}`, updatedAt: 1 }))));
const species = (text: string) => importShowdown(text).sets.map(set => set.species);
const MINE = { mine: true, trainer: { name: 'Rosso', image: null } };

async function open(routes: Record<string, Handler> = {}, teams = many(20)) {
  const calls = communityServer(teams, routes, { login: true });
  const user = userEvent.setup();
  render(<App data={communityData} storage={localStorage} initialLang="it" loadSource={async () => communityData} />);
  await user.click(screen.getByRole('tab', { name: 'Community' }));
  await waitFor(() => expect(document.querySelector('.com-open')).toBeInTheDocument(), { timeout: 5000 }); // la prima volta si carica anche il codice della pagina
  await waitFor(() => expect(document.querySelector('.acc-rail')).toHaveTextContent('Rosso'));
  return { calls, user };
}
const dialog = () => screen.getByRole('dialog');
async function choose(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
  await user.click(within(dialog()).getByRole('button', { name: `Scegli ${name}` }));
}
const order = () => [...dialog().querySelectorAll('.com-order button')].map(el => el.getAttribute('aria-label')!.split(',')[0]);
const sent = (calls: Awaited<ReturnType<typeof open>>['calls'], method = 'POST') => calls.filter(c => c.method === method && c.path.startsWith('/api/me/teams'));

describe('Pubblica un team', () => {
  it('nome già scritto, anteprima vera, ordine scelto: si manda la copia e il team salvato non cambia', async () => {
    save({ name: 'Le punte', team: PUNTE });
    const before = localStorage.getItem('dreamdex.savedTeams');
    const { calls, user } = await open({ 'POST /api/me/teams': body => [201, published('nuovoaaa', { ...MINE, ...body as object })] });
    await choose(user, 'Le punte');
    const name = within(dialog()).getByRole('textbox', { name: 'Nome del team' });
    expect(name).toHaveValue('Le punte');
    await user.clear(name);
    await user.type(name, 'Punte 2');
    expect(dialog().querySelector('.com-preview .com-open')).toHaveTextContent('Punte 2');
    await user.type(within(dialog()).getByRole('textbox', { name: 'Note (facoltative)' }), 'Ciao');
    expect(dialog()).toHaveTextContent('4/500');
    // Gholdengo al centro coi pulsanti, poi Zapdos avanti con Alt+freccia
    await user.click(within(dialog()).getByRole('button', { name: 'Gholdengo, posto 3' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Metti al centro' }));
    expect(order()).toEqual(['Gholdengo', 'Garchomp', 'Zapdos', 'Toxapex', 'Clefable', 'Corviknight']);
    fireEvent.keyDown(within(dialog()).getByRole('button', { name: 'Zapdos, posto 3' }), { key: 'ArrowLeft', altKey: true });
    expect(order().slice(0, 3)).toEqual(['Gholdengo', 'Zapdos', 'Garchomp']);
    expect(dialog().querySelector('.com-preview .hall')).toHaveAttribute('aria-label', expect.stringMatching(/: Gholdengo, Zapdos, Garchomp/));
    // Il voto c'è già, calcolato qui
    await waitFor(() => expect(dialog().querySelector('.com-preview .com-grade')).toHaveTextContent(/\d/));
    // Due clic di fila: una richiesta sola
    const go = within(dialog()).getByRole('button', { name: 'Pubblica' });
    fireEvent.click(go); fireEvent.click(go);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent(calls)).toHaveLength(1);
    expect(sent(calls)[0].body).toMatchObject({ savedId: 's0', name: 'Punte 2', note: 'Ciao', format: 'ou' });
    expect(species(sent(calls)[0].body!.text as string)).toEqual(['Gholdengo', 'Zapdos', 'Garchomp', 'Toxapex', 'Clefable', 'Corviknight']);
    expect(localStorage.getItem('dreamdex.savedTeams')).toBe(before);
    expect(screen.getByText('Team pubblicato.')).toBeInTheDocument();
  });

  it('chi non si può pubblicare resta in lista, spento, col motivo', async () => {
    const illegal = [mon('Garchomp'), ...PUNTE.slice(1, 5), { ...mon('Corviknight'), moves: ['Spore'] }];
    save(
      { name: 'Corto', team: PUNTE.slice(0, 5) },
      { name: 'Vuoto', team: [...PUNTE.slice(0, 5), { ...mon('Corviknight'), moves: [] }] },
      { name: 'Custom', team: illegal },
      { name: 'Mega', team: [mon('Charizard', 'Charizardite Y'), mon('Venusaur', 'Venusaurite'), ...PUNTE.slice(0, 4)], choice: { ...DEFAULT_CHOICE, multipleMegas: true } as FormatChoice },
      { name: 'Senza ban', team: [mon('Koraidon'), ...PUNTE.slice(0, 5)], choice: { ...DEFAULT_CHOICE, ignoreBans: true } as FormatChoice },
      { name: 'Libero', team: PUNTE, choice: { family: 'free', genLimit: 9, multipleMegas: false } },
    );
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    expect(within(dialog()).queryByRole('button', { name: /^Scegli/ })).toBeNull();
    const why = [...dialog().querySelectorAll('.com-why')].map(el => el.textContent);
    expect(why).toHaveLength(6);
    expect(why[0]).toBe('Servono sei Pokémon: ne ha 5');
    expect(why[1]).toBe('Corviknight non ha mosse');
    expect(why[2]).toMatch(/Corviknight/);
    expect(why[3]).toMatch(/Più Mega/);
    expect(why[4]).toMatch(/Koraidon/);
    expect(why[5]).toMatch(/Formato non ammesso/);
  });

  it('nessun team salvato: lo dice', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    expect(dialog().querySelector('.pick-empty')).toBeInTheDocument();
  });

  it.each([
    [409, { error: 'full' }, /50 team pubblicati/],
    [429, { error: 'limit' }, /Troppe pubblicazioni/],
    [403, { error: 'unverified' }, /Prima conferma la tua email/],
    [503, {}, /Non è andata/],
  ])('errore %i: la finestra resta coi dati', async (status, body, message) => {
    save({ name: 'Le punte', team: PUNTE });
    const { user } = await open({ 'POST /api/me/teams': () => [status, body] });
    await choose(user, 'Le punte');
    await user.type(within(dialog()).getByRole('textbox', { name: 'Note (facoltative)' }), 'Ciao');
    await user.click(within(dialog()).getByRole('button', { name: 'Pubblica' }));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog()).getByRole('textbox', { name: 'Note (facoltative)' })).toHaveValue('Ciao');
    expect(within(dialog()).getByRole('button', { name: 'Pubblica' })).toBeEnabled();
  });

  it('quello che si scrive resta come bozza; selezionare un testo e lasciare fuori non chiude; Ricomincia la butta', async () => {
    save({ name: 'Le punte', team: PUNTE });
    const { user } = await open();
    await choose(user, 'Le punte');
    const note = () => within(dialog()).getByRole('textbox', { name: 'Note (facoltative)' });
    await user.type(note(), 'Ciao');
    const backdrop = document.querySelector('.help-backdrop:not(.closing)')!;
    fireEvent.mouseDown(note()); fireEvent.click(backdrop);
    expect(note()).toHaveValue('Ciao');
    fireEvent.mouseDown(backdrop); fireEvent.click(backdrop);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    expect(note()).toHaveValue('Ciao');
    expect(within(dialog()).getByRole('textbox', { name: 'Nome del team' })).toHaveValue('Le punte');
    await user.click(within(dialog()).getByRole('button', { name: 'Ricomincia' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Scegli Le punte' }));
    expect(note()).toHaveValue('');
  });

  it('il team in uso è il primo, anche se non è salvato: scegliendolo si salva', async () => {
    localStorage.setItem('dreamdex.session', JSON.stringify({ team: SOLE, choice: DEFAULT_CHOICE }));
    save({ name: 'Le punte', team: PUNTE });
    const { calls, user } = await open({ 'POST /api/me/teams': body => [201, published('nuovoaaa', { ...MINE, ...body as object })] });
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    expect(dialog().querySelector('.pick-list li')).toHaveTextContent('Il mio teamLo stai usando');
    await user.click(within(dialog()).getByRole('button', { name: 'Scegli Il mio team' }));
    const kept = JSON.parse(localStorage.getItem('dreamdex.savedTeams')!).find((team: { name: string }) => team.name === 'Il mio team');
    expect(kept.text).toBe(exportShowdown(SOLE));
    await user.click(within(dialog()).getByRole('button', { name: 'Pubblica' }));
    await waitFor(() => expect(sent(calls)).toHaveLength(1));
    expect(sent(calls)[0].body).toMatchObject({ savedId: kept.id, name: 'Il mio team' });
  });

  it('senza nessun team: Crea un team porta alla scheda Pokémon', async () => {
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Crea un team' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tab', { name: /^Pokémon/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('la bozza resta nel browser', async () => {
    save({ name: 'Le punte', team: PUNTE });
    const { user } = await open();
    await choose(user, 'Le punte');
    await user.type(within(dialog()).getByRole('textbox', { name: 'Note (facoltative)' }), 'Ciao');
    expect(JSON.parse(localStorage.getItem('dreamdex.community.drafts')!)).toMatchObject([['u1 ', { name: 'Le punte', note: 'Ciao' }]]);
  });

  it('accesso scaduto: lo dice, si rientra e si ritrova quello che si scriveva', async () => {
    save({ name: 'Le punte', team: PUNTE });
    let refused = false;
    const { user } = await open({
      'POST /api/me/teams': () => { refused = true; return [401, { error: 'unauthorized' }]; }, '/api/auth/get-session': () => [200, refused ? null : { user: ROSSO }],
      '/api/auth/sign-in/username': () => [200, { user: ROSSO }],
    });
    await choose(user, 'Le punte');
    await user.type(within(dialog()).getByRole('textbox', { name: 'Note (facoltative)' }), 'Ciao');
    await user.click(within(dialog()).getByRole('button', { name: 'Pubblica' }));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Il tuo accesso è scaduto');
    await user.click(within(dialog()).getByRole('button', { name: 'Accedi' }));
    const auth = screen.getByRole('dialog', { name: 'Account' });
    await user.type(within(auth).getByLabelText('Nome utente o email'), 'Rosso');
    await user.type(within(auth).getByLabelText('Password'), 'pikachu123{Enter}');
    await waitFor(() => expect(document.querySelector('.help-backdrop:not(.closing) .com-form textarea')).toHaveValue('Ciao'));
  });

  it('email da confermare: si sa subito e la si può rimandare; confermata, l\'avviso sparisce', async () => {
    save({ name: 'Le punte', team: PUNTE });
    let verified = false;
    const { calls, user } = await open({
      '/api/auth/get-session': () => [200, { user: { ...ROSSO, emailVerified: verified } }], '/api/auth/send-verification-email': () => [200, { status: true }],
    });
    await user.click(screen.getByRole('button', { name: 'Pubblica un team' }));
    expect(dialog()).toHaveTextContent('Conferma la tua email per pubblicare');
    await user.click(within(dialog()).getByRole('button', { name: "Rimanda l'email" }));
    expect(await within(dialog()).findByText(/Email rimandata/)).toBeInTheDocument();
    expect(calls.find(c => c.path.endsWith('send-verification-email'))?.body).toMatchObject({ email: ROSSO.email });
    verified = true;
    fireEvent.focus(window);
    await waitFor(() => expect(dialog()).not.toHaveTextContent('Conferma la tua email'));
  });
});

describe('Modificare e togliere', () => {
  const mine = (extra = {}) => [published(codeOf(0), { ...MINE, name: 'Mio', note: 'Nota', savedId: 'x9', ...extra }), ...many(20).slice(1)];

  it('già compilata; Riprendi dal team salvato tiene l\'ordine scelto', async () => {
    const reversed = [...PUNTE].reverse();
    save({ name: 'Nome nuovo', team: [...PUNTE.slice(0, 5), mon('Heatran')], id: 'x9' });
    const { calls, user } = await open({ [`PUT /api/me/teams/${codeOf(0)}`]: body => [200, published(codeOf(0), { ...MINE, ...body as object })] }, mine({ text: exportShowdown(reversed) }));
    await fromMenu(user, 'Mio', 'Modifica');
    expect(within(dialog()).getByRole('textbox', { name: 'Nome del team' })).toHaveValue('Mio');
    expect(within(dialog()).getByRole('textbox', { name: 'Note (facoltative)' })).toHaveValue('Nota');
    expect(order()).toEqual(['Corviknight', 'Clefable', 'Toxapex', 'Gholdengo', 'Zapdos', 'Garchomp']);
    await user.click(within(dialog()).getByRole('button', { name: 'Riprendi dal team salvato' }));
    expect(order()).toEqual(['Clefable', 'Toxapex', 'Gholdengo', 'Zapdos', 'Garchomp', 'Heatran']);
    await user.click(within(dialog()).getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(sent(calls, 'PUT')).toHaveLength(1));
    expect(sent(calls, 'PUT')[0].body).toMatchObject({ name: 'Mio', note: 'Nota', savedId: 'x9' });
  });

  it('il team salvato non c\'è più: si sceglie un altro', async () => {
    save({ name: 'Altro', team: SABBIA });
    const { user } = await open({}, mine());
    await fromMenu(user, 'Mio', 'Modifica');
    expect(within(dialog()).queryByRole('button', { name: 'Riprendi dal team salvato' })).toBeNull();
    await user.click(within(dialog()).getByRole('button', { name: 'Un altro team' }));
    await user.click(within(dialog()).getByRole('button', { name: 'Scegli Altro' }));
    expect(order()).toEqual(['Garchomp', 'Zapdos', 'Clefable', 'Tyranitar', 'Excadrill', 'Slowking']);
    expect(within(dialog()).getByRole('textbox', { name: 'Nome del team' })).toHaveValue('Mio');
  });

  it('un team della seconda pagina: dopo Salva resta in vista, per primo', async () => {
    const teams = many(30).map((team, i) => (i === 28 ? { ...team, ...MINE } : team));
    let seen: IntersectionObserverCallback = () => {};
    vi.stubGlobal('IntersectionObserver', class { constructor(private cb: IntersectionObserverCallback) {} observe(el: Element) { if (el.classList.contains('com-more')) seen = this.cb; } disconnect() {} unobserve() {} });
    const { user } = await open({ [`PUT /api/me/teams/${codeOf(28)}`]: body => [200, { ...teams[28], ...body as object }] }, teams);
    await waitFor(() => { seen([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver); expect(screen.getByRole('heading', { name: 'Team 29' })).toBeInTheDocument(); });
    await fromMenu(user, 'Team 29', 'Modifica');
    const name = within(dialog()).getByRole('textbox', { name: 'Nome del team' });
    await user.clear(name); await user.type(name, 'Rinominato');
    await user.click(within(dialog()).getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.querySelectorAll('.com-page .com-card')).toHaveLength(25));
    expect(document.querySelector('.com-page .com-open')).toHaveTextContent('Rinominato');
  });
  it('un team che non è più legale: dice subito il motivo e non si salva così', async () => {
    const illegal = [...PUNTE.slice(0, 5), mon('Koraidon')];
    const { user } = await open({}, [published(codeOf(0), { ...MINE, name: 'Vecchio', text: exportShowdown(illegal) }), ...many(21).slice(1)]);
    await fromMenu(user, 'Vecchio', 'Modifica');
    expect(within(dialog()).getByRole('alert')).toHaveTextContent('Koraidon');
    expect(within(dialog()).getByRole('button', { name: 'Salva' })).toBeDisabled();
  });
  it('tolto da un\'altra scheda mentre lo modifichi: lo dice e sparisce dalla lista', async () => {
    const teams = many(20).map((team, i) => (i === 1 ? { ...team, ...MINE } : team));
    const { user } = await open({ [`PUT /api/me/teams/${codeOf(1)}`]: () => [404, { error: 'notFound' }] }, teams);
    await fromMenu(user, 'Team 2', 'Modifica');
    await user.click(within(dialog()).getByRole('button', { name: 'Salva' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('heading', { name: 'Team 2' })).toBeNull();
    expect(screen.getByText(/Questo team non c'è più/)).toBeInTheDocument();
  });
  it('Togli chiede conferma, poi il team sparisce dalla lista', async () => {
    const { calls, user } = await open({ [`DELETE /api/me/teams/${codeOf(0)}`]: () => [204, null] }, mine());
    await fromMenu(user, 'Mio', 'Togli');
    expect(sent(calls, 'DELETE')).toHaveLength(0);
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Togli' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Mio' })).toBeNull());
    expect(screen.getByText('Team tolto dalla Community.')).toBeInTheDocument();
  });
});

it('keepOrder: chi resta tiene il posto (anche da Mega), i nuovi in fondo', () => {
  const saved = [mon('Garchomp'), mon('Charizard', 'Charizardite Y'), mon('Heatran')];
  expect(keepOrder(saved, six('Charizard', 'Zapdos', 'Garchomp')).map(set => set.species)).toEqual(['Charizard', 'Garchomp', 'Heatran']);
});
