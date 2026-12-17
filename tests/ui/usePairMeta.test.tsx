import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureData, gholdengo, tusk } from '../fixtures/data';
import { usePairMeta, useRatingLater } from '../../src/app/usePairMeta';

/** Il Meta manca al disegno; `arrive` è la risposta del calcolo in sottofondo. */
let pending = true;
let arrive: () => void = () => undefined;
const asked = vi.fn();
vi.mock('../../src/engine/breakthrough', async original => ({ ...await original<object>(), pairMetaPending: () => pending, ratingPending: () => pending }));
vi.mock('../../src/ui/useRanking', () => ({
  pairMetaInBackground: () => true,
  pairMetaLater: () => { pending = false; return null; },
  readyLater: () => Promise.resolve(),
  ratingLater: (...args: unknown[]) => { asked(...args); return new Promise<void>(resolve => { arrive = resolve; }); },
}));
beforeEach(() => { pending = true; asked.mockClear(); });

describe('il voto preparato in sottofondo', () => {
  const team = [tusk, gholdengo];

  it('la pagina si ridisegna anche se il Meta del doppio arriva fra il disegno e l\'attesa', async () => {
    const { result } = renderHook(() => usePairMeta(team, fixtureData, 'it', true));
    await waitFor(() => expect(result.current.waiting(team, fixtureData)).toBe(false));
  });

  it('il voto di un altro team non ferma la pagina: prima il calcolo in sottofondo, poi compare', async () => {
    const { result } = renderHook(() => useRatingLater(team, fixtureData, 'it'));
    expect(result.current).toBeNull();
    expect(asked).toHaveBeenCalledTimes(1);
    pending = false;
    await act(async () => arrive());
    expect(result.current).not.toBeNull();
  });

  it('se il calcolo in sottofondo non riesce, il voto lo fa la pagina', async () => {
    const { result } = renderHook(() => useRatingLater(team, fixtureData, 'it'));
    await act(async () => arrive());
    expect(result.current).not.toBeNull();
  });
});
