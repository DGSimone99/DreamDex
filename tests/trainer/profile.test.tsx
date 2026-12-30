import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { resetAccount } from '../../src/account/store';
import { avatarColors } from '../../src/trainer/Avatar';
import { PrivacyPage } from '../../src/account/PrivacyPage';
import { fixtureData } from '../fixtures/data';
import { fakeServer, profileOf } from '../helpers/fakeServer';

const USER = { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' };
const SYNC = { '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }] as [number, unknown] };

beforeEach(() => { localStorage.clear(); resetAccount(); history.replaceState(null, '', '/'); });
afterEach(() => { resetAccount(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

/** Apre /trainer/<nome>; `own` = entrato come Rosso. */
function open(name: string, profile: ReturnType<typeof profileOf>, own = false, lang: 'it' | 'en' = 'it') {
  if (own) localStorage.setItem('dreamdex.account.hint', '1');
  const calls = fakeServer({
    '/api/auth/get-session': () => [200, own ? { user: USER } : null],
    [`/api/trainer/${name}`]: () => [200, profile],
    'GET /api/community': () => [200, { teams: [], next: null, total: 0 }],
    'PATCH /api/me/profile': body => [200, { ...profile, ...body }],
    ...SYNC,
  });
  history.replaceState(null, '', `/trainer/${name}`);
  render(<App data={fixtureData} storage={localStorage} initialLang={lang} />);
  return calls;
}

describe('scheda Profilo', () => {
  it('pagina di un altro: solo le sezioni piene, niente modifiche né Impostazioni', async () => {
    open('Marta_92', profileOf('Marta_92', { mons: ['Gengar'] }));
    const mons = await screen.findByRole('region', { name: 'Pokémon preferiti' });
    expect(within(mons).getByText('Gengar')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Mi piace/ })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Team preferiti' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Modifica/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /^Account/ })).toBeNull();
    expect(screen.getByRole('tab', { name: /Profilo/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('pagina di un altro tutta vuota: una frase sola', async () => {
    open('gio_vgc', profileOf('gio_vgc'));
    expect(await screen.findByText('gio_vgc non ha ancora riempito il profilo')).toBeInTheDocument();
  });

  it('propria pagina vuota: gli inviti a riempirla', async () => {
    open('Rosso', profileOf('Rosso'), true);
    // (il team builder, nascosto dal CSS che i test non caricano, ha il suo "Aggiungi un Pokémon")
    const mons = await screen.findByRole('region', { name: 'Pokémon preferiti' });
    expect(within(mons).getByRole('button', { name: 'Aggiungi un Pokémon' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Scegli un team dai tuoi Team salvati' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aggiungi una descrizione' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Account/ })).toBeInTheDocument();
  });

  it('descrizione con HTML e link: solo testo', async () => {
    open('Marta_92', profileOf('Marta_92', { bio: '<b>ciao</b> https://a.it' }));
    expect(await screen.findByText('<b>ciao</b> https://a.it')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /a\.it/ })).toBeNull();
  });

  it('aggiungere Garchomp ai preferiti e Fatto: il server riceve la lista nuova', async () => {
    const user = userEvent.setup();
    const calls = open('Rosso', profileOf('Rosso', { mons: ['Gengar'] }), true);
    await user.click(await screen.findByRole('button', { name: 'Modifica i Pokémon preferiti' }));
    await user.type(screen.getByRole('combobox', { name: 'Aggiungi un preferito' }), 'Garchomp');
    await user.click(await screen.findByRole('option', { name: 'Garchomp' }));
    await user.click(screen.getByRole('button', { name: 'Fatto' }));
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ mons: ['Gengar', 'Garchomp'] }));
  });

  it('preferiti in modifica: i pulsanti spostano, Annulla butta via e il fuoco torna sulla matita', async () => {
    const user = userEvent.setup();
    const calls = open('Rosso', profileOf('Rosso', { mons: ['Gengar', 'Garchomp'] }), true);
    const names = () => [...document.querySelectorAll('.tr-mon .nm')].map(el => el.textContent);
    await user.click(await screen.findByRole('button', { name: 'Modifica i Pokémon preferiti' }));
    expect(document.querySelector('.tr-mon')).toHaveFocus();
    await user.click(screen.getAllByRole('button', { name: 'Sposta a destra' })[0]);
    expect(names()).toEqual(['Garchomp', 'Gengar']);
    await user.click(screen.getByRole('button', { name: 'Annulla' }));
    expect(names()).toEqual(['Gengar', 'Garchomp']);
    expect(screen.getByRole('button', { name: 'Modifica i Pokémon preferiti' })).toHaveFocus();
    expect(calls.some(c => c.method === 'PATCH')).toBe(false);
  });

  it('descrizione: Esc annulla e il fuoco torna sul pulsante', async () => {
    const user = userEvent.setup();
    open('Rosso', profileOf('Rosso'), true);
    await user.click(await screen.findByRole('button', { name: 'Aggiungi una descrizione' }));
    await user.keyboard('ciao{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Descrizione' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Aggiungi una descrizione' })).toHaveFocus();
  });

  it('con 6 preferiti la ricerca non c\'è', async () => {
    const user = userEvent.setup();
    open('Rosso', profileOf('Rosso', { mons: ['Gengar', 'Garchomp', 'Pikachu', 'Eevee', 'Ditto', 'Snorlax'] }), true);
    await user.click(await screen.findByRole('button', { name: 'Modifica i Pokémon preferiti' }));
    expect(screen.queryByRole('combobox', { name: 'Aggiungi un preferito' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Togli Gengar' })).toBeInTheDocument();
  });

  it('descrizione: al massimo 300 caratteri', async () => {
    const user = userEvent.setup();
    open('Rosso', profileOf('Rosso'), true);
    await user.click(await screen.findByRole('button', { name: 'Aggiungi una descrizione' }));
    const field = screen.getByRole('textbox', { name: 'Descrizione' });
    await user.click(field);
    await user.paste('a'.repeat(301));
    expect((field as HTMLTextAreaElement).value).toHaveLength(300);
    expect(screen.getByText('300 / 300')).toBeInTheDocument();
  });

  it('"Trainer da dicembre 2026", in inglese "Trainer since December 2026"', async () => {
    open('Marta_92', profileOf('Marta_92'));
    expect(await screen.findByText('Trainer da dicembre 2026')).toBeInTheDocument();
  });

  it('in inglese', async () => {
    open('Marta_92', profileOf('Marta_92'), false, 'en');
    expect(await screen.findByText('Trainer since December 2026')).toBeInTheDocument();
  });
});

describe('colore dell\'iniziale', () => {
  it('sempre lo stesso per un nome, diverso fra nomi diversi', () => {
    expect(avatarColors('Rosso')).toEqual(avatarColors('Rosso'));
    const names = ['Rosso', 'Marta_92', 'gio_vgc', 'Ash', 'Misty', 'Brock', 'Blu', 'Camilla'];
    expect(new Set(names.map(n => avatarColors(n).join())).size).toBeGreaterThanOrEqual(3);
  });
});

describe('Team pubblicati', () => {
  it('propria pagina: come pubblicarne uno', async () => {
    const user = userEvent.setup();
    open('Rosso', profileOf('Rosso'), true);
    await user.click(await screen.findByRole('tab', { name: /Team pubblicati/ }));
    expect(await screen.findByRole('heading', { name: 'Nessun team pubblicato' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pubblica un team' })).toBeInTheDocument();
  });

  it('pagina di un altro: quando pubblicherà', async () => {
    const user = userEvent.setup();
    open('Marta_92', profileOf('Marta_92'));
    await user.click(await screen.findByRole('tab', { name: /Team pubblicati/ }));
    expect(await screen.findByText('Quando Marta_92 pubblicherà un team nella Community lo troverai qui.')).toBeInTheDocument();
  });
});

describe('in inglese', () => {
  it('sezioni e schede; niente follower', async () => {
    open('Rosso', profileOf('Rosso', { mons: ['Gengar'] }), true, 'en');
    expect(await screen.findByRole('region', { name: 'Favourite Pokémon' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Favourite teams' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Published teams/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Liked/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Account/ })).toBeInTheDocument();
    expect(screen.queryByText(/follower|following|coming soon/i)).toBeNull();
  });
});

describe('Privacy: la Community', () => {
  it.each(['it', 'en'] as const)('%s: team pubblicati, mi piace e segnalazioni', lang => {
    render(<PrivacyPage initialLang={lang} />);
    const rows = screen.getAllByRole('row').map(row => row.textContent ?? '');
    const row = (name: string) => rows.find(text => text.startsWith(name)) ?? '';
    expect(row(lang === 'it' ? 'Team pubblicati' : 'Published teams')).toMatch(lang === 'it' ? /chiunque.*Togli/ : /anyone.*Remove/);
    expect(row(lang === 'it' ? 'Mi piace' : 'Likes')).toMatch(lang === 'it' ? /numero/ : /number/);
    expect(row(lang === 'it' ? 'Segnalazioni di un team' : 'Reports on a team')).toMatch(lang === 'it' ? /chi ha pubblicato/ : /whoever published/);
  });
});

describe('Privacy: il profilo pubblico', () => {
  it.each(['it', 'en'] as const)('%s: cosa vede chiunque, la foto copiata, dove si toglie', lang => {
    render(<PrivacyPage initialLang={lang} />);
    const section = screen.getByRole('region', { name: lang === 'it' ? 'Profilo pubblico' : 'Public profile' });
    const text = section.textContent ?? '';
    if (lang === 'it') {
      expect(text).toMatch(/nome utente/i);
      expect(text).toMatch(/immagine/i);
      expect(text).toMatch(/descrizione/i);
      expect(text).toMatch(/preferiti/i);
      expect(text).toMatch(/iscri/i);
      expect(text).toMatch(/Google o Discord/);
      expect(text).toMatch(/scheda Trainer › Account/);
    } else {
      expect(text).toMatch(/username/i);
      expect(text).toMatch(/image/i);
      expect(text).toMatch(/description/i);
      expect(text).toMatch(/favourite/i);
      expect(text).toMatch(/joined/i);
      expect(text).toMatch(/Google or Discord/);
      expect(text).toMatch(/Trainer page › Account/);
    }
  });
});
