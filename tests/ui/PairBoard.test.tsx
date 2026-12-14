import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BreakRow } from '../../src/engine/breakthrough';
import type { PairPlay, PairRow } from '../../src/engine/pairBreak';
import type { TeamSet } from '../../src/engine/sets';
import { PairBoard } from '../../src/ui/meta/PairBoard';
import { renderIt } from '../helpers/italian';

const set = (species: string): TeamSet => ({ species, item: '', ability: '', moves: [], nature: '', evs: {} } as unknown as TeamSet);
const names = ['Incineroar', 'Rillaboom', 'Iron Hands', 'Landorus-Therian'];
const play = (a: number, b: number, lost: number, closer: number | null, hp: [number, number]): PairPlay => ({ a, b, lost, closer, hp });
const mate = (partner: string, weight: number, score: number, pairs: PairPlay[]): PairRow => ({ partner, weight, score, pairs });
const row = (pairs: PairRow[]): BreakRow => ({ species: 'Raging Bolt', set: set('Raging Bolt'), weight: 1, lost: 1, score: 41, steps: [], front: [], routes: [], pairs } as unknown as BreakRow);

const ROW = row([
  // Con Incineroar: solo Rillaboom + Landorus la fermano
  mate('Incineroar', 0.4, 44, [play(1, 3, 0.95, 1, [0.9, 0.15]), play(0, 2, 2, null, [0, 0])]),
  // Con Ogerpon: due coppie separate
  mate('Ogerpon-Wellspring', 0.3, 30, [play(1, 2, 1.4, 1, [0.53, 0]), play(0, 3, 1.5, 3, [1, 0.44]), play(1, 3, 2, null, [0, 0])]),
]);

const board = (r = ROW) => renderIt(<PairBoard row={r} names={names} setOf={s => set(s)} lead={null} score={<b>41</b>} level="Difficile" levelTone="bad" />);

describe('PairBoard: la scheda Matchup del doppio', () => {
  it('una linguetta per compagno col peso e il voto; si apre sul primo', () => {
    board();
    const tabs = within(screen.getByRole('group', { name: 'Entra con' })).getAllByRole('button');
    expect(tabs.map(b => b.getAttribute('aria-label'))).toEqual(['Con Incineroar: pesa 40%, voto 44', 'Con Ogerpon-Wellspring: pesa 30%, voto 30']);
    expect(tabs[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('senza seconda coppia: la migliore e il posto vuoto che dice perché', () => {
    board();
    const list = screen.getByRole('list', { name: 'Chi ferma Raging Bolt' });
    expect(within(list).getAllByRole('group')).toHaveLength(1);
    expect(within(list).getByRole('group')).toHaveAccessibleName('Migliore. Rillaboom: la manda KO, resta al 90%. Landorus-Therian: In campo, resta al 15%');
    expect(list).toHaveTextContent("Nessun'altra coppia la ferma");
    expect(list).toHaveTextContent('Senza Rillaboom e Landorus-Therian perdi entrambi i membri');
    expect(document.body).toHaveTextContent('1 coppia per fermarla');
  });

  it('la coppia migliore la ferma ma perde quasi tutto: "La ferma a malapena", non "1 coppia"', () => {
    board(row([mate('Flutter Mane', 1, 2, [play(1, 3, 1.95, 1, [0.29, 0]), play(0, 2, 2, null, [0, 0])])]));
    expect(document.body).toHaveTextContent('La ferma a malapena');
    expect(document.body).not.toHaveTextContent('1 coppia per fermarla');
  });

  it('cambiando compagno: le due coppie separate, la seconda col suo nome', () => {
    board();
    fireEvent.click(screen.getByRole('button', { name: /^Con Ogerpon-Wellspring/ }));
    const groups = within(screen.getByRole('list', { name: 'Chi ferma Raging Bolt' })).getAllByRole('group');
    expect(groups.map(g => g.getAttribute('aria-label'))).toEqual([
      'Migliore. Rillaboom: la manda KO, resta al 53%. Iron Hands: cade',
      'Seconda coppia. Landorus-Therian: la manda KO, resta al 44%. Incineroar: In campo, resta al 100%',
    ]);
    expect(document.body).toHaveTextContent('2 coppie per fermarla');
    expect(document.body).not.toHaveTextContent("Nessun'altra coppia la ferma");
  });

  it('nessuna coppia la ferma', () => {
    board(row([mate('Incineroar', 1, 0, [play(0, 1, 2, null, [0, 0])])]));
    expect(document.body).toHaveTextContent('Nessuna giocata: nessun membro la ferma');
    expect(document.body).toHaveTextContent('Nessuna coppia la ferma');
  });

  it('chi entra dalla panchina: la riga del cambio dice chi è caduto e chi è entrato al suo posto', () => {
    // Incineroar cade al turno 1, entra Iron Hands che resta al 45%; Rillaboom la manda KO
    const swapped: PairPlay = { ...play(0, 1, 1.95, 1, [0.45, 0.29]), enter: [{ member: 2, turn: 2, ko: true, out: 1 }, null] };
    board(row([mate('Incineroar', 1, 2, [swapped])]));
    const card = within(screen.getByRole('list', { name: 'Chi ferma Raging Bolt' })).getByRole('group');
    expect(card).toHaveAccessibleName('Migliore. Rillaboom: la manda KO, resta al 29%. Incineroar: cade al turno 1; Iron Hands: entra al turno 2, In campo, resta al 45%');
    expect(card).toHaveTextContent('Cade al turno 1');
    expect(card).toHaveTextContent('Entra al turno 2');
    // Il riassunto nomina la coppia che parte
    expect(document.body).toHaveTextContent('La coppia migliore: Rillaboom e Incineroar');
  });

  it('il bottone Turni sulla carta rigioca la coppia giusta col compagno scelto', () => {
    const asked: unknown[] = [];
    renderIt(<PairBoard row={ROW} names={names} setOf={s => set(s)} lead={null} score={<b>41</b>} level="Difficile" levelTone="bad"
      turnsOf={(partner, a, b) => { asked.push([partner, a, b]); return null; }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vedi i turni: come la fermano Rillaboom e Landorus-Therian' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Come la fermano Rillaboom e Landorus-Therian');
    return new Promise<void>(done => requestAnimationFrame(() => { expect(asked).toEqual([['Incineroar', 1, 3]]); done(); }));
  });
});
