import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useTeamState } from '../../src/app/teamEdits';
import { DEFAULT_CHOICE } from '../../src/engine/formatChoice';
import { emptySet } from '../../src/engine/sets';

describe('teamLoad: quando il team è un altro', () => {
  it('svuotarlo conta (Svuota team o l\'ultimo membro tolto), aggiungere o togliere no', () => {
    const { result } = renderHook(() => useTeamState(undefined, DEFAULT_CHOICE, null, null));
    const set = (...names: string[]) => act(() => { result.current.changeTeam(names.map(emptySet)); });
    set('Garchomp', 'Zapdos');
    const start = result.current.teamLoad;
    set('Garchomp');
    set('Garchomp', 'Kingambit');
    expect(result.current.teamLoad).toBe(start);
    set();
    expect(result.current.teamLoad).toBe(start + 1);
  });
});
