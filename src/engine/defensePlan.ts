import type { FieldCondition } from './damage';
import { EPS } from './offensePlan';
import { TURNS } from './teamField';

/** La mossa di cura si usa dopo questo colpo: al terzo turno, prima del colpo. */
const HEAL_AFTER = 2;

export interface HoldInput {
  /** Turno per turno: il campo, quanto cura la mossa di recupero (0 senza), e le cure meno le perdite passive a fine turno. */
  turns: { field: FieldCondition[]; heal: number; tick: number }[];
  hasDance: boolean;
  /** Il danno del colpo: danze già fatte, a PS pieni (Multiscale), primo turno (bacca che dimezza, Air Balloon). */
  hit: (field: FieldCondition[], dances: number, full: boolean, first: boolean) => number;
  /** Quanto cura la bacca, una volta, sotto metà PS. */
  berry: number;
}

/** `credit`: la vita media a fine turno (0–1). `ko`: a che colpo cade senza mosse di cura (1–3; 4 = è ancora in piedi). */
export interface HoldPlay { credit: number; ko: number }

/**
 * I tre turni della Difesa, in singolo e in doppio (2026-12-20), gli stessi dell'Attacco (offensePlan.ts): il membro è in campo e prende
 * un colpo a turno. Dopo il colpo può usare una danza difensiva; la mossa di cura solo una volta, prima del terzo colpo (chi
 * cade in due colpi non si salva con Recover). Il credito è la vita che gli resta in media alla fine di ogni turno, 0 da KO.
 * Nessuna soglia: senza cure un colpo da 20% vale 0,6, uno da 40% (KO in tre) 0,27, uno da 50% 0,17, il KO al primo colpo 0.
 */
export function holdPlay({ turns, hasDance, hit, berry }: HoldInput): HoldPlay {
  let credit = 0, ko = 1;
  const run = (turn: number, hp: number, dances: number, berryLeft: boolean, healed: boolean, sum: number): void => {
    const close = (fallen: number) => { credit = Math.max(credit, sum / TURNS); if (!healed) ko = Math.max(ko, fallen); };
    if (turn > TURNS) return close(TURNS + 1);
    const { field, heal, tick } = turns[turn - 1];
    let left = hp - Math.min(1, hit(field, dances, hp >= 1 - EPS, turn === 1));
    if (left <= EPS) return close(turn);
    const eats = berryLeft && left <= 0.5;
    if (eats) left = Math.min(1, left + berry);
    const next = (life: number, newDances: number, withHeal: boolean): void => {
      const end = Math.min(1, life + tick);
      if (end <= EPS) return close(turn);
      run(turn + 1, end, newDances, berryLeft && !eats, withHeal, sum + end);
    };
    next(left, dances, healed);
    if (hasDance && turn < TURNS) next(left, dances + 1, healed);
    const cure = turn === HEAL_AFTER ? heal : 0;
    if (cure) next(Math.min(1, left + cure), dances, true);
  };
  run(1, 1, 0, berry > 0, false, 0);
  return { credit, ko };
}
