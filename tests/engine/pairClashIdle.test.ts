import { describe, expect, it } from 'vitest';
import { bestHit } from '../../src/engine/damage';
import type { ClashSetup, PairLog, SidePlan } from '../../src/engine/clashTypes';
import { playClash } from '../../src/engine/pairClash';
import { emptySet, type TeamSet } from '../../src/engine/sets';

const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Sassy', evs: TeamSet['evs'] = { hp: 252, def: 128, spd: 128 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const P: SidePlan = { target: 'first', allyHit: 'avoid' };
const bronzong = mk('Bronzong', 'Levitate', ['Trick Room', 'Light Screen', 'Reflect', 'Gravity'], 'Covert Cloak');
const ursaluna = mk('Ursaluna', 'Guts', ['Facade'], '', 'Brave');
const blissey = mk('Blissey', 'Natural Cure', ['Seismic Toss']);
const garchomp = mk('Garchomp', 'Rough Skin', ['Dragon Claw'], '', 'Jolly', { hp: 252, spe: 252 });

const movesOf = (setup: ClashSetup, at: number) => {
  const pairLog: PairLog = { events: [], start: [] };
  playClash(setup, P, P, { pairLog });
  return pairLog.events.flatMap(e => (e.kind === 'act' && e.at === at ? [e.move] : []));
};

describe('chi non ha attacchi usa le altre mosse di supporto (doppio, 2026-12-26)', () => {
  it('Bronzong del meta: Trick Room, i due schermi (col loro nome) e Gravity, una per turno', () => {
    const moves = movesOf({ mine: [garchomp, blissey], foes: [ursaluna, bronzong], helps: true, duo: true }, 3);
    expect(moves[0]).toBe('Trick Room');
    expect([...moves.slice(1, 3)].sort()).toEqual(['Light Screen', 'Reflect']);
    expect(moves[3]).toBe('Gravity');
  });

  it('la stessa regola per il nostro', () => {
    const moves = movesOf({ mine: [ursaluna, bronzong], foes: [garchomp, blissey], helps: true, duo: true }, 1);
    expect(moves[0]).toBe('Trick Room');
    expect([...moves.slice(1, 3)].sort()).toEqual(['Light Screen', 'Reflect']);
  });

  it('Gravity: Terra colpisce Levitate, le mosse sono più precise, High Jump Kick non si usa', () => {
    const quake = mk('Garchomp', 'Rough Skin', ['Earthquake']);
    expect(bestHit(quake, bronzong, {})?.expected ?? 0).toBe(0);
    expect(bestHit(quake, bronzong, { conditions: ['gravity'] })!.expected).toBeGreaterThan(0);
    const blast = mk('Heatran', 'Flash Fire', ['Magma Storm']);
    expect(bestHit(blast, garchomp, { conditions: ['gravity'] })!.expected).toBeGreaterThan(bestHit(blast, garchomp, {})!.expected);
    expect(bestHit(mk('Blaziken', 'Blaze', ['High Jump Kick']), blissey, { conditions: ['gravity'] })).toBeNull();
  });
});
