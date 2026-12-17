import { describe, expect, it } from 'vitest';
import type { BreakRow } from '../../src/engine/breakthrough';
import { pairThreats } from '../../src/ui/meta/metaBands';

const play = (a: number, b: number, lost: number) => ({ a, b, lost, closer: lost < 3 ? a : null, hp: [1, 1] as [number, number] });
const row = (species: string, pairs: ReturnType<typeof play>[]) =>
  ({ species, pair: { partner: 'X', pairs } }) as unknown as BreakRow;

describe('pairThreats', () => {
  it('conta le minacce contro cui il membro è nella coppia migliore', () => {
    const rows = [
      row('A', [play(0, 1, 0.5), play(0, 2, 1)]),
      row('B', [play(1, 2, 1.2), play(0, 1, 1.5)]),
      row('C', [play(0, 1, 3), play(0, 2, 3), play(1, 2, 3)]),
    ];
    expect(pairThreats(rows, 0).first).toEqual(['A']);
    expect(pairThreats(rows, 1).first).toEqual(['A', 'B']);
    expect(pairThreats(rows, 2).first).toEqual(['B']);
  });

  it('la seconda coppia: senza membri in comune con la prima', () => {
    const rows = [row('A', [play(0, 1, 0.2), play(2, 3, 1), play(0, 2, 0.5)])];
    expect(pairThreats(rows, 2)).toEqual({ first: [], second: ['A'] });
    expect(pairThreats(rows, 3)).toEqual({ first: [], second: ['A'] });
    expect(pairThreats(rows, 0)).toEqual({ first: ['A'], second: [] });
  });

  it('nel singolo (righe senza coppie) non conta niente', () => {
    expect(pairThreats([{ species: 'A' } as unknown as BreakRow], 0)).toEqual({ first: [], second: [] });
  });
});
