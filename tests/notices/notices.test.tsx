import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notice } from '../../shared/notices';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { NEWS } from '../../src/notices/news';
import { communityData, communityServer, published } from '../helpers/community';
import type { Handler } from '../helpers/fakeServer';

const HOUR = 3_600_000;
const likeOf = (extra: Partial<Notice> = {}): Notice => ({ kind: 'like', code: 'aaaaaaaa', name: 'Sole', from: 'Marta', count: 1, at: Date.now() - HOUR, fresh: true, ...extra } as Notice);
const bell = (name: string | RegExp = /^Notifiche/) => screen.findByRole('button', { name });
/** Dentro la finestra delle notifiche. */
const box = () => within(screen.getByRole('dialog', { name: 'Notifiche' }));
const readNews = () => localStorage.setItem('dreamdex.news.seen', NEWS[0].date);

function start(notices: Notice[] | (() => [number, unknown]), { login = true } = {}) {
  const list: Handler = () => (typeof notices === 'function' ? notices() : [200, { notices }]);
  const calls = communityServer([published('aaaaaaaa', { name: 'Sole', mine: true })], { 'GET /api/me/notices': list, 'PUT /api/me/notices/seen': () => [204, null] }, { login });
  render(<App data={communityData} storage={localStorage} initialLang="it" />);
  return calls;
}

beforeEach(() => { localStorage.clear(); history.replaceState(null, '', '/'); });
afterEach(() => { act(() => resetAccount()); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('senza account', () => {
  it('la campanella conta le novità; aperta mostra Novità e diventano lette', async () => {
    const user = userEvent.setup();
    const calls = start([], { login: false });
    await user.click(await bell('Notifiche, 1 non letta'));
    const dialog = within(screen.getByRole('dialog', { name: 'Notifiche' }));
    expect(dialog.getByRole('tab', { name: /Novità/ })).toHaveAttribute('aria-selected', 'true');
    expect(dialog.getByRole('heading', { level: 4 })).toHaveTextContent(NEWS[0].title.it);
    expect(localStorage.getItem('dreamdex.news.seen')).toBe(NEWS[0].date);
    await user.click(dialog.getByRole('tab', { name: 'Per te' }));
    expect(dialog.getByText('Accedi per le tue notifiche')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(await bell('Notifiche')).toHaveFocus();
    expect(calls.some(c => c.path.startsWith('/api/me/notices'))).toBe(false);
  });
  it('Accedi da Per te apre la finestra di accesso', async () => {
    readNews();
    const user = userEvent.setup();
    start([], { login: false });
    await user.click(await bell('Notifiche'));
    await user.click(screen.getByRole('tab', { name: 'Per te' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Accedi' }));
    expect(screen.queryByRole('dialog', { name: 'Notifiche' })).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('Per te', () => {
  it('frasi per uno, due e tanti mi piace e per le decisioni; si segnano letti fino al più nuovo', async () => {
    readNews();
    const at = Date.now() - HOUR;
    const user = userEvent.setup();
    const calls = start([likeOf({ at }), likeOf({ code: 'aaaaaaab', name: 'Due', count: 2, at: at - 1 } as Partial<Notice>), likeOf({ code: 'aaaaaaac', name: 'Tanti', count: 5, at: at - 2, fresh: false } as Partial<Notice>),
      { kind: 'hidden', code: 'aaaaaaad', name: 'Pioggia', at: at - 3, fresh: true }, { kind: 'removed', code: 'aaaaaaae', name: 'Via', at: at - 4, fresh: false }]);
    await user.click(await bell('Notifiche, 3 non lette'));
    const rows = box().getAllByRole('listitem').map(li => li.textContent);
    expect(rows[0]).toContain('A Marta piace il tuo team “Sole”');
    expect(rows[1]).toContain('A Marta e a un altro Trainer piace il tuo team “Due”');
    expect(rows[2]).toContain('A Marta e ad altri 4 Trainer piace il tuo team “Tanti”');
    expect(rows[3]).toContain('“Pioggia” è nascosto');
    expect(rows[4]).toContain('Abbiamo tolto “Via”');
    // Un team che non c'è più non si apre
    expect(within(box().getAllByRole('listitem')[4]).queryByRole('button')).toBeNull();
    await waitFor(() => expect(calls.find(c => c.method === 'PUT' && c.path === '/api/me/notices/seen')?.body).toEqual({ at }));
    // Restano segnati come nuovi finché si guardano
    expect(screen.getAllByText('Nuovo')).toHaveLength(3);
    await user.keyboard('{Escape}');
    await bell('Notifiche');
  });
  it('un clic apre il team nella Community e chiude la finestra', async () => {
    readNews();
    const user = userEvent.setup();
    start([likeOf()]);
    await user.click(await bell('Notifiche, 1 non letta'));
    await user.click(screen.getByRole('button', { name: /A Marta piace/ }));
    expect(location.pathname).toBe('/team/aaaaaaaa');
    expect(screen.queryByRole('dialog', { name: 'Notifiche' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Community' })).toHaveAttribute('aria-selected', 'true');
  });
  it('server spento: lo dice e Riprova li carica; non sembra vuoto', async () => {
    readNews();
    let up = false;
    const user = userEvent.setup();
    start(() => (up ? [200, { notices: [likeOf()] }] : [500, {}]));
    await user.click(await bell('Notifiche'));
    await user.click(screen.getByRole('tab', { name: /Per te/ }));
    expect(await screen.findByText('Le notifiche non si caricano')).toBeInTheDocument();
    up = true;
    await user.click(screen.getByRole('button', { name: 'Riprova' }));
    expect(await box().findByText(/A Marta piace/)).toBeInTheDocument();
  });
  it('uscendo dall\'account gli avvisi e il numero spariscono', async () => {
    readNews();
    start([likeOf()]);
    await bell('Notifiche, 1 non letta');
    act(() => resetAccount());
    act(() => { window.dispatchEvent(new Event('focus')); });
    const { signedIn } = await import('../../src/account/store');
    // Entra un altro: finché il server non risponde non si vede niente di chi c'era prima
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    act(() => signedIn({ id: 'u2', email: 'b@esempio.it', emailVerified: true, name: 'Blu', username: 'blu' }));
    await bell('Notifiche');
  });
  it('tornando sulla pagina si chiede di nuovo, ma non prima di 5 minuti', async () => {
    readNews();
    const calls = start([]);
    const asked = () => calls.filter(c => c.path === '/api/me/notices').length;
    await waitFor(() => expect(asked()).toBe(1));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(asked()).toBe(1);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(asked()).toBe(2);
    vi.restoreAllMocks();
  });
});

it('le note di aggiornamento sono in ordine, dalla più nuova, con gli stessi punti nelle due lingue', () => {
  expect(NEWS.map(n => n.date)).toEqual([...NEWS.map(n => n.date)].sort().reverse());
  for (const news of NEWS) {
    expect(news.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(news.points.it).toHaveLength(news.points.en.length);
  }
});
