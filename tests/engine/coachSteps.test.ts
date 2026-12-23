import { describe, expect, it } from 'vitest';
import type { CoachProblem, ProblemCategory } from '../../src/engine/coach';
import { columnOf, leads } from '../../src/engine/coachSteps';

describe('columnOf', () => {
  it('colonna della mappa per categoria', () => {
    // Le minacce del meta: in Difesa; le Regole da sole
    for (const c of ['defense', 'meta'] as const) expect(columnOf(c)).toBe('defense');
    expect(columnOf('coverage')).toBe('offense');
    for (const c of ['roles', 'conditions', 'redundancy'] as const) expect(columnOf(c)).toBe('roles');
    expect(columnOf('rules')).toBe('rules');
  });
});

describe('leads', () => {
  const problem = (category: ProblemCategory, severity: CoachProblem['severity'], size?: number): CoachProblem =>
    ({ severity, category, text: '', fixes: [], key: category, size });

  it('ogni problema di difesa guida, anche un minore; della coverage solo un tipo scoperto del tutto e pesante', () => {
    expect(leads(problem('defense', 'minor', 10))).toBe(true);
    expect(leads(problem('coverage', 'serious', 2))).toBe(true);
    // Tipo leggero, tipo coperto a metà
    expect(leads(problem('coverage', 'minor', 2))).toBe(false);
    expect(leads(problem('coverage', 'serious', 1))).toBe(false);
  });
});
