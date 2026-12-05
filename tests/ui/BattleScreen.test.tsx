import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { BreakStep } from '../../src/engine/breakthrough';
import { emptySet } from '../../src/engine/sets';
import { BattleScreen, pagesOf } from '../../src/ui/meta/BattleScreen';
import { renderIt } from '../helpers/italian';

// Passi senza diario: nessuna riga di turni, solo le carte
const steps = (...names: string[]): BreakStep[] => names.map((species, i) => ({ species, result: i === names.length - 1 ? 'closes' : 'ko', hp: 0.5, cost: 1, entry: 'free' }));
const screenFor = (s: BreakStep[]) => (
  <BattleScreen steps={s} threat={emptySet('Charizard')} threatName="Charizard" setOf={() => undefined} anon={false} title="Come la fermi"
    chapter={k => ({ use: `frase di ${s[k].species}` })} />
);
const cards = () => within(screen.getByRole('list', { name: 'I passi della giocata' })).getAllByRole('button');

describe('BattleScreen: le carte del piano sono l\'unico comando (2026-12-02)', () => {
  it('una carta per passo: numero, nome, frase d\'uso, esito; niente ◀ ▶ né pagine', () => {
    renderIt(screenFor(steps('Great Tusk', 'Kingambit', 'Garchomp')));
    const buttons = cards();
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveTextContent('1');
    expect(buttons[0]).toHaveTextContent('Great Tusk');
    expect(buttons[0]).toHaveTextContent('frase di Great Tusk');
    expect(buttons[0]).toHaveTextContent('Cade');
    expect(buttons[2]).toHaveTextContent('La manda KO');
    expect(buttons[0]).toHaveAttribute('aria-current', 'step');
    expect(screen.queryByRole('button', { name: /Colpo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Pagina/ })).toBeNull();
  });

  it('toccata una carta, i turni mostrati sono quelli del suo passo', async () => {
    const user = userEvent.setup();
    renderIt(screenFor(steps('Great Tusk', 'Kingambit', 'Garchomp')));
    expect(document.querySelector('.bt-log-title')).toHaveTextContent('Passo 1 · Great Tusk');
    await user.click(cards()[2]);
    expect(cards()[2]).toHaveAttribute('aria-current', 'step');
    expect(document.querySelector('.bt-log-title')).toHaveTextContent('Passo 3 · Garchomp');
    expect(screen.getByRole('list', { name: 'Come la fermi' })).toBeInTheDocument();
  });

  it('le frecce passano da una carta all\'altra', async () => {
    const user = userEvent.setup();
    renderIt(screenFor(steps('Great Tusk', 'Kingambit')));
    cards()[0].focus();
    await user.keyboard('{ArrowRight}');
    expect(cards()[1]).toHaveAttribute('aria-current', 'step');
    expect(cards()[1]).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(cards()[0]).toHaveAttribute('aria-current', 'step');
  });

  it('cambiata la giocata (stesse specie, set diversi) si riparte dal passo 1', async () => {
    const user = userEvent.setup();
    const { rerender } = renderIt(screenFor(steps('Great Tusk', 'Kingambit', 'Garchomp')));
    await user.click(cards()[2]);
    rerender(screenFor(steps('Great Tusk', 'Kingambit')));
    expect(cards()[0]).toHaveAttribute('aria-current', 'step');
    expect(document.querySelector('.bt-log-title')).toHaveTextContent('Passo 1 · Great Tusk');
  });

  it('in cima ai turni la vita della minaccia nel passo, per esteso per chi legge lo schermo', () => {
    renderIt(screenFor(steps('Great Tusk', 'Kingambit')));
    expect(screen.getByText(/Vita di Charizard in questo passo: da 100% a/)).toBeInTheDocument();
  });
});

describe('pagesOf: i turni che non ci stanno vanno nella pagina dopo, mai un turno a metà (2026-12-04)', () => {
  const rows = (n: number, turnEvery = 2) => Array.from({ length: n }, (_, i) => ({ i, turn: i % turnEvery === 0 ? { n: i / turnEvery + 1 } : null }));
  it('se ci stanno, una pagina sola con tutto', () => {
    expect(pagesOf(rows(12))).toHaveLength(1);
    expect(pagesOf(rows(12))[0]).toHaveLength(12);
  });
  it('con poco spazio pagine di turni interi, nessuna riga persa', () => {
    const pages = pagesOf(rows(12), 5);
    expect(pages.map(p => p.length)).toEqual([4, 4, 4]);
    for (const p of pages) expect(p[0].turn).not.toBeNull();
    expect(pages.flat().map(r => r.i)).toEqual(rows(12).map(r => r.i));
  });
  it('un turno più lungo della pagina sta da solo, diviso solo se serve', () => {
    expect(pagesOf(rows(6, 6), 4).map(p => p.length)).toEqual([4, 2]);
  });
});

describe('BattleScreen: Destiny Bond (2026-12-03)', () => {
  it('chi la chiude cadendo con lei: la carta dice "Cade con lei", non "Resta allo 0%"', () => {
    const s: BreakStep[] = [{ species: 'Banette-Mega', result: 'closes', hp: 0, cost: 1, entry: 'free' }];
    renderIt(screenFor(s));
    expect(cards()[0]).toHaveTextContent('Cade con lei');
    expect(cards()[0]).not.toHaveTextContent('Resta al');
  });
});
