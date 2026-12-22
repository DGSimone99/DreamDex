import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { rateTeam } from '../../src/engine/rating';
import { emptySet } from '../../src/engine/sets';
import type { KoFocus } from '../../src/ui/AreaDetail';
import { AreaView } from '../../src/ui/AreaView';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const team = [
  { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Close Combat', 'Ice Spinner', 'Rapid Spin'], evs: { atk: 252, spe: 252 } },
  { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'], evs: { spa: 252, spe: 252 } },
];
const analysis = analyzeTeam(team, fixtureData);
const view = (area: 'strength' | 'defense' | 'speed' = 'strength', data = fixtureData) => renderIt(<AreaView rating={rateTeam(team, data, 'it')!} area={area} team={team} analysis={analysis} problems={[]} />);

// Telefono e tablet piccolo (fino a 767 px): niente da scorrere di lato
describe('Offesa sullo schermo stretto', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: ['(max-width: 767px)', '(max-width: 599px)', '(max-width: 1099px)'].includes(query), media: query, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('col Meta a sé (singolo col meta) le carte di Offesa e Difesa hanno solo la barra Tipi, il foglio solo Coverage tipi', async () => {
    const user = userEvent.setup();
    const { unmount } = view();
    expect([...screen.getByRole('region', { name: 'Team Coverage' }).querySelectorAll('.og-card-label')].map(x => x.textContent)).toEqual(['Tipi']);
    expect([...document.querySelectorAll('.og-cards > .og-card')[0].querySelectorAll('.og-card-label')].map(x => x.textContent)).toEqual(['Tipi']);
    await user.click(screen.getByRole('button', { name: 'Dettagli di Great Tusk' }));
    expect([...screen.getByRole('dialog', { name: 'Great Tusk' }).querySelectorAll('h4')].map(h => h.textContent)).toEqual(['Coverage tipi']);
    await user.keyboard('{Escape}');
    unmount();
    view('defense');
    expect([...document.querySelectorAll('.og-cards > .og-card')[0].querySelectorAll('.og-card-label')].map(x => x.textContent)).toEqual(['Tipi']);
    expect(screen.queryByRole('tab', { name: /^Coverage meta/ })).toBeNull();
  });

  it('Generale a carte: in cima la riga del team, poi una carta per membro (+N, nome, barra Tipi); la carta apre il foglio', async () => {
    const user = userEvent.setup();
    view('strength');
    const hero = screen.getByRole('region', { name: 'Team Coverage' });
    expect([...hero.querySelectorAll('.og-card-label')].map(x => x.textContent)).toEqual(['Tipi']);
    const cards = document.querySelectorAll('.og-cards > .og-card');
    expect(cards).toHaveLength(2);
    expect(cards[0].querySelector('.og-card-name')).toHaveTextContent('Great Tusk');
    expect(cards[0].querySelector('.og-share-num')).toHaveTextContent(/^\+\d+$/);
    expect([...cards[0].querySelectorAll('.og-card-label')].map(x => x.textContent)).toEqual(['Tipi']);
    // La parte alta della carta apre il foglio col dettaglio: le barre e le mosse; Esc lo chiude
    await user.click(screen.getByRole('button', { name: 'Dettagli di Great Tusk' }));
    const sheet = screen.getByRole('dialog', { name: 'Great Tusk' });
    expect(sheet).toHaveTextContent(/Porta \+\d+ all'Offesa del team/);
    expect([...sheet.querySelectorAll('h4')].map(h => h.textContent)).toEqual(['Coverage tipi']);
    expect(sheet.querySelectorAll('.mcs').length).toBe(1);
    // Sopra le pillole delle mosse cosa conta il numero
    expect([...sheet.querySelectorAll('.og-sheet-cap')].map(x => x.textContent)).toEqual(['Ogni mossa: quanti ne manda KO in due colpi']);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Great Tusk' })).toBeNull();
  });

  it('Coverage tipi a tessere: 18 tipi con la coverage del team; una tessera apre il foglio coi membri', async () => {
    const user = userEvent.setup();
    view();
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    const list = screen.getByRole('list', { name: 'Coverage tipi' });
    expect(list.querySelectorAll('.ct-tile')).toHaveLength(18);
    expect(screen.getByRole('region', { name: 'Team Coverage' })).toHaveTextContent(/\/18 tipi coperti · \d+ con un OHKO/);
    await user.click(within(list).getByRole('button', { name: /^(Fuoco|Fire): Team Coverage \d+%/ }));
    const sheet = screen.getByRole('dialog', { name: /^(Fuoco|Fire)$/ });
    expect([...sheet.querySelectorAll('.ct-sheet-name')].map(x => x.textContent)).toEqual(['Great Tusk', 'Gholdengo']);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Difesa a carte come in Offesa: Generale e tessere dei tipi', async () => {
    const user = userEvent.setup();
    view('defense');
    expect(screen.getByRole('region', { name: 'Team Coverage' })).toBeInTheDocument();
    const cards = document.querySelectorAll('.og-cards > .og-card');
    expect(cards).toHaveLength(2);
    expect([...cards[0].querySelectorAll('.og-card-label')].map(x => x.textContent)).toEqual(['Tipi']);
    await user.click(screen.getByRole('button', { name: 'Dettagli di Great Tusk' }));
    expect(screen.getByRole('dialog', { name: 'Great Tusk' })).toHaveTextContent(/Difesa del team/);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    expect(screen.getByRole('list', { name: 'Coverage tipi' }).querySelectorAll('.ct-tile')).toHaveLength(18);
    expect(screen.getByRole('region', { name: 'Team Coverage' })).toHaveTextContent(/tipi retti dal team/);
    expect(document.querySelector('.ct-tile')).not.toBeNull();
  });

  it('Velocità a carte: la riga del team con la legenda a parole, una carta per membro (Vel, % del formato superato) che apre i rivali; Distortozona spenta se nessuno la usa', async () => {
    const user = userEvent.setup();
    view('speed');
    const hero = screen.getByRole('region', { name: 'Velocità del team' });
    expect(hero).toHaveTextContent('Base');
    const cards = document.querySelectorAll('.og-cards > .sp-card');
    expect(cards).toHaveLength(2);
    expect(cards[0].querySelector('.sp-card-tag')).toHaveTextContent(/^Vel \d+/);
    expect(cards[0].querySelector('.sp-big')).toHaveTextContent(/\d+%del formato superato/);
    expect(screen.getByRole('switch', { name: /Distortozona/ })).toBeDisabled();
    // Spenta in fondo alla legenda della riga del team (non una riga sua), il perché nel fumetto
    const off = screen.getByRole('switch', { name: /Distortozona/ }).closest('.sp-room-off')!;
    expect(off.closest('.sp-legend')).not.toBeNull();
    expect(off).toHaveAttribute('data-hint', 'nessuno nel team la usa');
    // La carta apre il foglio dal basso come in Offesa e Difesa: in testa lo stesso numero della carta con le stesse parole,
    // sotto fra quanti rivali e quanti ne supera; il conteggio della lista sulle stesse specie
    await user.click(cards[0].querySelector('button.og-card-open') as HTMLElement);
    const sheet = screen.getByRole('dialog', { name: 'Great Tusk' });
    expect(sheet).toHaveClass('an-sheet');
    const pct = cards[0].querySelector('.sp-big')!.textContent!.match(/^\d+/)![0];
    expect(sheet.querySelector('.sp-dlg-total')).toHaveTextContent(`${pct}% del formato superato`);
    const base = sheet.querySelector('.sp-dlg-base')!.textContent!.match(/^Da solo \d+% \((\d+) su (\d+)\)/)!;
    expect(within(sheet).getByText(/^Supera \d+ su \d+/)).toHaveTextContent(`Supera ${base[1]} su ${base[2]}`);
    expect(within(sheet).getByRole('list', { name: /^Li supera \(\d+\)$/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

// Scheda Meta su telefono e tablet (sotto i 1100 px): solo la lista, il dettaglio in un foglio dal basso
describe('Meta sullo schermo stretto', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: ['(max-width: 767px)', '(max-width: 599px)', '(max-width: 1099px)'].includes(query), media: query, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => vi.unstubAllGlobals());
  const rating = () => rateTeam(team, fixtureData, 'it')!;
  const metaView = (initialFocus: KoFocus | null = null) =>
    renderIt(<AreaView rating={rating()} area="meta" team={team} analysis={analysis} problems={[]} data={fixtureData} initialFocus={initialFocus} />);
  const nameOf = (el: HTMLElement) => /^(.+), \d+ su 100/.exec(el.getAttribute('aria-label') ?? '')![1];

  it('solo la lista; il tocco su una minaccia apre il foglio col banner e le carte delle strade; chiuderlo torna alla lista (2026-12-05)', async () => {
    const user = userEvent.setup();
    const rows = rating().breakthrough!.rows;
    metaView();
    // Meta si apre sulla Generale: la lista sta in "Matchup"
    await user.click(screen.getByRole('tab', { name: /^Matchup/ }));
    const list = screen.getByRole('list', { name: 'Minacce del meta' });
    const items = within(list).getAllByRole('button');
    expect(items).toHaveLength(rows.length);
    // Niente dettaglio accanto alla lista
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.querySelector('.ma-detail')).toBeNull();
    const name = nameOf(items[0]);
    const row = rows.find(r => r.species === name)!;
    await user.click(items[0]);
    const sheet = screen.getByRole('dialog', { name });
    expect(sheet).toHaveClass('an-sheet');
    // In cima il banner col punteggio; sotto, in una riga, quante strade
    expect(sheet.querySelector('.rc-banner')).toHaveTextContent(new RegExp(`${Math.round(row.score)}/100`));
    expect(sheet.querySelector('.rc-psum')).toHaveTextContent(/strad/);
    // Una carta per chi la chiude: sulle carte solo membri del team
    const closes = row.steps.at(-1);
    if (closes && (closes.result === 'closes' || closes.result === 'stops')) {
      const cards = within(sheet).getByRole('list', { name: `Chi ferma ${name}` });
      const named = [...cards.querySelectorAll('.rc-nm')].map(el => el.textContent).filter(n => n !== 'Un membro qualsiasi' && n !== 'Nessuno prima');
      expect(named.length).toBeGreaterThan(0);
      for (const n of named) expect(['Great Tusk', 'Gholdengo']).toContain(n);
    } else {
      expect(within(sheet).getByText('Nessuna giocata: nessun membro la ferma')).toBeInTheDocument();
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('list', { name: 'Minacce del meta' })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Minacce del meta' })).getAllByRole('button')[0]).toHaveFocus();
  });

  it('una minaccia aperta da un link (focus metaThreat con open) apre subito il suo foglio', () => {
    const rows = rating().breakthrough!.rows;
    const name = rows[rows.length - 1].species;
    metaView({ kind: 'metaThreat', species: name, open: true });
    expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
  });
});
