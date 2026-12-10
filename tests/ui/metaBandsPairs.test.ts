import { describe, expect, it } from 'vitest';
import type { BreakRow } from '../../src/engine/breakthrough';
import { bestPairThreats } from '../../src/ui/meta/metaBands';

const play = (a: number, b: number, lost: number) => ({ a, b, lost, closer: lost < 2 ? a : null, hp: [1, 1] as [number, number] });
const row = (species: string, plays: ReturnType<typeof play>[][]) =>
  ({ species, pairs: plays.map(pairs => ({ partner: 'X', weight: 1 / plays.length, score: 0, pairs })) }) as unknown as BreakRow;

describe('bestPairThreats', () => {
  it('conta le minacce contro cui il membro è nella coppia migliore, contro il compagno più frequente', () => {
    const rows = [
      row('A', [[play(0, 1, 0.5), play(0, 2, 1)]]),
      row('B', [[play(1, 2, 1.2), play(0, 1, 1.5)], [play(0, 2, 0)]]),
      row('C', [[play(0, 1, 2), play(0, 2, 2), play(1, 2, 2)]]),
    ];
    expect(bestPairThreats(rows, 0)).toEqual(['A']);
    expect(bestPairThreats(rows, 1)).toEqual(['A', 'B']);
    expect(bestPairThreats(rows, 2)).toEqual(['B']);
  });

  it('nel singolo (righe senza coppie) non conta niente', () => {
    expect(bestPairThreats([{ species: 'A' } as unknown as BreakRow], 0)).toEqual([]);
  });
});
