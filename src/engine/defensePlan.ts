import type { FieldCondition } from './damage';
import { EPS } from './offensePlan';
import { TURNS } from './teamField';

/** I turni in cui, dopo il colpo, può usare la mossa di cura (2026-12-22, scelta dell'utente; prima 2 e 3). */
const HEAL_TURNS = [1, 2];
/** Wish si usa in questo turno e cura alla fine del successivo. */
const WISH_TURN = 1;

export interface HoldInput {
  /**
   * Turno per turno: il campo, quanto cura la mossa di recupero (0 senza), e le cure meno le perdite passive a fine turno.
   * `cut`: quanto passa del danno con uno schermo (1 senza); `busy`: il turno se ne va a metterne uno, o a mettere il meteo con una mossa (niente cura né danza).
   */
  turns: { field: FieldCondition[]; heal: number; tick: number; cut?: number; busy?: boolean }[];
  hasDance: boolean;
  /** Il danno del colpo: danze già fatte, a PS pieni (Multiscale), primo turno (bacca che dimezza, Air Balloon). */
  hit: (field: FieldCondition[], dances: number, full: boolean, first: boolean) => number;
  /** Quanto cura la bacca, una volta, sotto metà PS. */
  berry: number;
  /** Quante volte può usare la mossa di cura: 2; 1 con Rest (poi dorme) o con la Choice (resta bloccato). */
  healUses: number;
  /** Quanto cura Wish (0 senza). */
  wish?: number;
  /** Quanto cura Regenerator, come se il membro uscisse alla fine del terzo turno (0 senza). */
  regen?: number;
}

/** `credit`: la vita media a fine turno (0–1). `ko`: a che colpo cade senza mosse di cura (1–3; 4 = è ancora in piedi). */
export interface HoldPlay { credit: number; ko: number }

/**
 * I tre turni della Difesa, in singolo e in doppio (2026-12-20), gli stessi dell'Attacco (offensePlan.ts): il membro è in campo e prende
 * un colpo a turno. Dopo il colpo può usare una danza difensiva (non al terzo turno), oppure al primo e al secondo turno la mossa di
 * cura (healUses volte); Wish si usa al primo e cura alla fine del secondo, Regenerator alla fine del terzo se è ancora in piedi. Il credito è la vita che gli resta in media alla fine di ogni turno, 0 da KO; nessuna soglia: 100 solo a vita piena.
 * Senza cure un colpo da 20% vale 0,6, uno da 40% (KO in tre) 0,27, uno da 50% 0,17, il KO al primo colpo 0.
 */
export function holdPlay({ turns, hasDance, hit, berry, healUses, wish = 0, regen = 0 }: HoldInput): HoldPlay {
  let credit = 0, ko = 1;
  const run = (turn: number, hp: number, dances: number, berryLeft: boolean, heals: number, sum: number, wished = false): void => {
    // `ko` è la fascia senza mosse di cura
    const close = (fallen: number, healed: number) => { credit = Math.max(credit, sum / TURNS); if (!healed) ko = Math.max(ko, fallen); };
    if (turn > TURNS) return close(TURNS + 1, heals);
    const { field, heal, tick, cut = 1, busy } = turns[turn - 1];
    let left = hp - Math.min(1, cut * hit(field, dances, hp >= 1 - EPS, turn === 1));
    if (left <= EPS) return close(turn, heals);
    const eats = berryLeft && left <= 0.5;
    if (eats) left = Math.min(1, left + berry);
    const next = (life: number, newDances: number, newHeals: number, wishing = false): void => {
      let end = Math.min(1, life + tick);
      if (end <= EPS) return close(turn, newHeals);
      if (wished && turn === WISH_TURN + 1) end = Math.min(1, end + wish);
      if (turn === TURNS) end = Math.min(1, end + regen);
      run(turn + 1, end, newDances, berryLeft && !eats, newHeals, sum + end, wishing);
    };
    next(left, dances, heals);
    if (busy) return;
    if (wish && turn === WISH_TURN) next(left, dances, heals + 1, true);
    if (hasDance && turn < TURNS) next(left, dances + 1, heals);
    if (heal && HEAL_TURNS.includes(turn) && heals < healUses) next(Math.min(1, left + heal), dances, heals + 1);
  };
  run(1, 1, 0, berry > 0, 0, 0);
  return { credit, ko };
}
