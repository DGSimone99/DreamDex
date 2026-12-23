import type { CoachProblem, ProblemCategory } from './coach';

/**
 * Un buco di coverage guida una proposta solo se il tipo è scoperto del tutto (taglia 2: nessun colpo super efficace al 33%)
 * e pesa abbastanza (`MIN_COVERAGE_WEIGHT`: allora il problema è grave). Un tipo coperto a metà (solo in tre colpi, taglia 1)
 * o leggero resta un problema minore, ma non basta da solo a consigliare un cambio.
 */
const STEP_MIN_COVERAGE_SIZE = 2;

/**
 * Un problema che può guidare una proposta del Coaching (la coverage minore finisce solo in "risolve anche").
 * Ogni problema di difesa può guidare: c'è solo sotto il livello 50 della Coverage tipi.
 */
export const leads = (p: CoachProblem) => {
  if (p.category === 'coverage') return p.severity === 'serious' && (p.size ?? 0) >= STEP_MIN_COVERAGE_SIZE;
  return true;
};

/** Le colonne dei problemi (le aree in cui il Coaching e le testate delle aree li mettono). */
type MapColumn = 'defense' | 'offense' | 'roles' | 'rules';

export function columnOf(category: ProblemCategory): MapColumn {
  switch (category) {
    // Le minacce del meta: stanno con la Difesa; le Regole da sole
    case 'defense':
    case 'meta': return 'defense';
    case 'coverage': return 'offense';
    case 'rules': return 'rules';
    default: return 'roles';
  }
}
