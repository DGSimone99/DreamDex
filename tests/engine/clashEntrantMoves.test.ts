import { describe, expect, it } from 'vitest';
import type { PairLog, SidePlan } from '../../src/engine/clashTypes';
import { playClash } from '../../src/engine/pairClash';
import type { TeamSet } from '../../src/engine/sets';

const mk = (species: string, ability: string, moves: string[], item = ''): TeamSet => ({ species, ability, moves, item, nature: 'Serious', evs: {} });
const P = (plan: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...plan });
/** Le mosse usate da ogni nostro Pokémon nel posto 0, col nome di chi c'era in quel momento. */
const movesAtSeat0 = (log: PairLog) => {
  let who = log.start[0];
  const out: string[] = [];
  for (const e of log.events) {
    if (e.kind === 'enter' && e.at === 0) who = e.species;
    if (e.kind === 'act' && e.at === 0) out.push(`${who}: ${e.move}`);
  }
  return out;
};

describe('chi entra dalla panchina usa solo le mosse che ha', () => {
  const run = (move: string, plan: Partial<SidePlan>) => {
    const log: PairLog = { events: [], start: [] };
    playClash({
      mine: [mk('Smeargle', 'Own Tempo', [move, 'Tackle']), mk('Blissey', 'Natural Cure', ['Seismic Toss'])],
      foes: [mk('Garchomp', 'Rough Skin', ['Rock Slide', 'Dragon Claw']), mk('Dusclops', 'Frisk', ['Will-O-Wisp', 'Protect', 'Trick Room', 'Night Shade'])],
      helps: true, bench: [mk('Corviknight', 'Pressure', ['Brave Bird'])],
    }, P(plan), P({ trickRoom: 1 }), { pairLog: log });
    return movesAtSeat0(log);
  };
  it.each([['Wide Guard', { wide: 0 }], ['Encore', { encore: 0 }]] as const)('%s', (move, plan) => {
    const moves = run(move, plan);
    expect(moves.some(m => m.startsWith('Corviknight'))).toBe(true);
    expect(moves).not.toContain(`Corviknight: ${move}`);
  });
});
