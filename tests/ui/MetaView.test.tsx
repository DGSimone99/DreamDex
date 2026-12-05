import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { KoFocus } from '../../src/ui/AreaDetail';
import type { AreaContext } from '../../src/ui/AreaDetail';
import type { TeamRating } from '../../src/engine/rating';
import { MetaView } from '../../src/ui/meta/MetaView';
import { renderIt } from '../helpers/italian';

type Step = { species: string; result: 'ko' | 'closes' | 'stops' | 'sets'; hp: number; entry: 'hit' | 'free' | 'field' };
const step = (species: string, result: Step['result'], hp: number, entry: Step['entry'] = 'free') => ({ species, result, hp, cost: 0, entry });
const threat = (species: string, score: number, steps: Step[] = []) =>
  ({ species, score, lost: 1, steps, set: { species, item: '', moves: [] }, weight: 1, front: [], routes: [] });
/** Un voto finto con le sole righe della prova di sfondamento e i malus. */
const fakeRating = (rows: ReturnType<typeof threat>[], malus: { key: string; points: number }[] = []) =>
  ({ breakthrough: { value: 50, rows }, penalty: { items: malus } }) as unknown as TeamRating;
const ctx = (focus: KoFocus | null = null) => ({ team: [], analysis: {}, focus }) as unknown as AreaContext;
const ROWS = [threat('Great Tusk', 20), threat('Kingambit', 40), threat('Gholdengo', 60, [step('Garchomp', 'closes', 0.83)])];

const list = () => screen.getByRole('listbox', { name: 'Minacce del meta' });
const selected = () => within(list()).getByRole('option', { selected: true });

describe('MetaView: la minaccia chiesta da fuori', () => {
  it('ctx.focus apre la scheda su quella minaccia', () => {
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx({ kind: 'metaThreat', species: 'Kingambit' } as KoFocus)} />);
    expect(selected()).toHaveAccessibleName(/^Kingambit, /);
    expect(screen.getByRole('region', { name: 'Kingambit' })).toBeInTheDocument();
  });

  it('la stessa minaccia chiesta di nuovo (un focus nuovo) torna scelta anche dopo una scelta a mano', async () => {
    const user = userEvent.setup();
    const rating = fakeRating(ROWS);
    const { rerender } = renderIt(<MetaView rating={rating} ctx={ctx({ kind: 'metaThreat', species: 'Kingambit' } as KoFocus)} />);
    selected().focus();
    await user.keyboard('{Home}');
    expect(selected()).toHaveAccessibleName(/^Great Tusk, /);
    rerender(<MetaView rating={rating} ctx={ctx({ kind: 'metaThreat', species: 'Kingambit' } as KoFocus)} />);
    expect(selected()).toHaveAccessibleName(/^Kingambit, /);
  });

  it('il nome chiesto si confronta come id (maiuscole, spazi, trattini)', () => {
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx({ kind: 'metaThreat', species: 'kingambit' } as KoFocus)} />);
    expect(selected()).toHaveAccessibleName(/^Kingambit, /);
  });
});

describe('MetaView: testi', () => {
  it('il banner: punteggio, fascia e quante strade; una carta per strada con chi la chiude e la vita che gli resta (2026-12-05)', () => {
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx({ kind: 'metaThreat', species: 'Gholdengo' } as KoFocus)} />);
    const region = screen.getByRole('region', { name: 'Gholdengo' });
    const banner = region.querySelector('.rc-banner')!;
    expect(banner).toHaveTextContent('60/100');
    expect(banner).toHaveTextContent('1 strada per fermarla');
    const cards = within(within(region).getByRole('list', { name: 'Chi ferma Gholdengo' })).getAllByRole('listitem');
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByRole('group', { name: /Garchomp: La manda KO, resta al 83%$/ })).toBeInTheDocument();
    expect(cards[0]).toHaveTextContent('Migliore');
    expect(within(region).queryByText('conta nel voto')).toBeNull();
  });

  it('nella lista niente parole: il numero ha il colore della fascia (2026-12-04, utente); la fascia resta per i lettori di schermo', () => {
    renderIt(<MetaView rating={fakeRating([threat('Great Tusk', 20), { ...threat('Kingambit', 92), lost: 0.2 }, { ...threat('Gholdengo', 60), lost: 2 }, threat('Zapdos', 80)])} ctx={ctx()} />);
    const item = (name: string) => within(list()).getByRole('option', { name: new RegExp(`^${name}, `) });
    expect(list().querySelector('.ma-level')).toBeNull();
    expect(item('Great Tusk').querySelector('.ma-score')).toHaveClass('tone-warn');
    expect(item('Zapdos').querySelector('.ma-score')).toHaveClass('tone-plain');
    expect(item('Kingambit').querySelector('.ma-score')).toHaveClass('tone-good');
    expect(item('Gholdengo').querySelector('.ma-score')).toHaveClass('tone-bad');
    expect(item('Great Tusk')).toHaveAccessibleName(/Difficile/);
  });

  it('senza ruoli (niente dati) la carta mostra comunque chi la chiude', () => {
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx({ kind: 'metaThreat', species: 'Gholdengo' } as KoFocus)} />);
    const region = screen.getByRole('region', { name: 'Gholdengo' });
    expect(within(region).getByRole('list', { name: 'Chi ferma Gholdengo' })).toHaveTextContent('Garchomp');
    expect(within(region).getByRole('list', { name: 'Chi ferma Gholdengo' })).toHaveTextContent('Nessuno prima');
  });

  it('giocata vuota: niente schermo, la riga "Nessuna giocata"', () => {
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx({ kind: 'metaThreat', species: 'Kingambit' } as KoFocus)} />);
    const region = screen.getByRole('region', { name: 'Kingambit' });
    expect(within(region).getByText('Nessuna giocata: nessun membro la ferma')).toBeInTheDocument();
    expect(region.querySelector('.bt')).toBeNull();
  });

  it('il malus "Senza risposta": il segno −N nella lista e nella testata, detto per intero ai lettori di schermo', () => {
    renderIt(<MetaView rating={fakeRating(ROWS, [{ key: 'unanswered:meta:Great Tusk', points: 4 }])} ctx={ctx()} />);
    const tusk = within(list()).getByRole('option', { name: /^Great Tusk, / });
    expect(tusk).toHaveAccessibleName('Great Tusk, 20 su 100, Difficile, malus Senza risposta −4 sul voto');
    expect(tusk.querySelector('.ma-malus')).toHaveTextContent('−4');
    const king = within(list()).getByRole('option', { name: /^Kingambit, / });
    expect(king).toHaveAccessibleName('Kingambit, 40 su 100, Difficile');
    expect(king.querySelector('.ma-malus')).toBeNull();
    const head = screen.getByRole('region', { name: 'Great Tusk' }).querySelector('.ma-top-line')!;
    expect(head.querySelector('.ma-malus')).toHaveTextContent('−4');
    expect(head).toHaveTextContent('malus Senza risposta −4 sul voto');
  });
});

describe('MetaView: il banner e le carte delle strade (2026-12-05)', () => {
  const VROWS = [threat('Tapu Lele', 56, [step('Great Tusk', 'ko', 0, 'hit'), step('Kingambit', 'closes', 0.97)])];
  const open = () => {
    renderIt(<MetaView rating={fakeRating(VROWS)} ctx={ctx({ kind: 'metaThreat', species: 'Tapu Lele' } as KoFocus)} />);
    return screen.getByRole('region', { name: 'Tapu Lele' });
  };

  it('il banner: punteggio, fascia, chi perdi con la migliore; la carta: chi entra prima cade, chi la chiude resta al 97%', () => {
    const region = open();
    const banner = region.querySelector('.rc-banner')!;
    expect(banner.querySelector('.ma-top-score')).toHaveTextContent('56/100');
    expect(banner.querySelector('.rc-level')).toHaveTextContent(/^Difficile$/);
    expect(banner).toHaveTextContent('La migliore: perdi Great Tusk');
    const card = within(region).getByRole('group', { name: 'Great Tusk: Cade senza ferirla. Kingambit: La manda KO, resta al 97%' });
    // Chi entra prima cade: la X rossa sul suo sprite
    expect(card.querySelector('.rc-first .rc-mark.ko')).not.toBeNull();
    expect(card.querySelector('.rc-closer .rc-left')).toHaveTextContent('Resta al 97%');
    // Niente più verdetto né schermo di lotta sotto
    expect(region.querySelector('.ma-verdict, .bt')).toBeNull();
  });

  it('i turni non stanno sotto la carta: "Turni" li apre in una finestra, Esc la chiude', async () => {
    const user = userEvent.setup();
    const region = open();
    await user.click(within(region).getByRole('button', { name: 'Vedi i turni: come la ferma Kingambit' }));
    const turns = screen.getByRole('dialog', { name: 'Come la ferma Kingambit' });
    expect(turns).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Come la ferma Kingambit' })).toBeNull();
  });
});
