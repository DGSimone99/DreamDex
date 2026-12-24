import { battleAbility, getMove, toID } from './dex';
import type { TeamSet } from './sets';
import type { Lang } from '../i18n';
import { gameName } from '../i18n/game';

/** Gli strumenti Choice: bloccano su una mossa finché il membro non esce. */
export const CHOICE_ITEMS = new Set(['choiceband', 'choicespecs', 'choicescarf']);
/** Con Trick o Switcheroo la Choice passa all'avversario: dopo, tutte le mosse si usano. */
export const TRICK_MOVES = new Set(['trick', 'switcheroo']);
/** Gorilla Tactics blocca come una Choice, ma viene dall'abilità: Trick non la toglie. */
const gorilla = (set: TeamSet): boolean => toID(battleAbility(set)) === 'gorillatactics';
/** Con Klutz lo strumento non ha effetto, quindi non blocca niente. */
const klutz = (set: TeamSet): boolean => toID(battleAbility(set)) === 'klutz';
/** Il membro resta bloccato sulla mossa che usa: ha Gorilla Tactics, o una Choice che funziona e che non può passare. */
export const choiceLocked = (set: TeamSet): boolean =>
  gorilla(set) || (CHOICE_ITEMS.has(toID(set.item)) && !klutz(set) && !set.moves.some(m => TRICK_MOVES.has(toID(m))));
/** Strumento Scelta o Gorilla Tactics: resta sul primo attacco che usa (anche con Trick, a differenza di `choiceLocked`). */
export const holdsChoice = (set: TeamSet): boolean => CHOICE_ITEMS.has(toID(set.item)) || gorilla(set);
/**
 * Potenziamenti che i dati non descrivono come aumenti su di sé (`boosts`), e Substitute: chi resta bloccato lì non attacca
 * (2026-12-24). Tidy Up no: toglie anche gli hazard.
 */
const EXTRA_SETUP = new Set(['bellydrum', 'stockpile', 'curse', 'substitute', 'focusenergy', 'laserfocus', 'howl', 'takeheart', 'acupressure']);

/** Mossa che con la Choice non serve: potenziarsi e restare bloccati sul potenziamento, o Protect/Detect (falliscono di fila). */
function uselessWhenLocked(move: NonNullable<ReturnType<typeof getMove>>): boolean {
  if (move.stallingMove) return true;
  if (EXTRA_SETUP.has(move.id)) return true;
  return move.target === 'self' && !!move.boosts && Object.values(move.boosts).some(v => (v ?? 0) > 0);
}

/**
 * Le mosse di stato che non servono al membro:
 * - con l'Assault Vest tutte (nel gioco non si possono usare);
 * - con la Choice (se il set non ha Trick o Switcheroo) o Gorilla Tactics, i potenziamenti, Substitute e Protect/Detect. Le altre (Defog, hazard,
 *   stati, Aromatherapy, Recover…) si usano una volta e poi si cambia: sul banco le portano il 16% dei team da torneo.
 * Con Klutz lo strumento non fa niente: nessuna mossa è bloccata.
 * Nel voto valgono come se non ci fossero, e costano un malus (rating.ts).
 */
export function lockedStatusMoves(set: TeamSet): string[] {
  const vest = toID(set.item) === 'assaultvest' && !klutz(set);
  if (!vest && !choiceLocked(set)) return [];
  return set.moves.filter(name => {
    const move = getMove(name);
    return move?.category === 'Status' && (vest || uselessWhenLocked(move));
  });
}

/** Il nome di ciò che blocca le mosse, per i testi: lo strumento, o Gorilla Tactics se lo strumento non c'entra. */
export function lockName(set: TeamSet, lang: Lang): string {
  const item = toID(set.item);
  return item === 'assaultvest' || CHOICE_ITEMS.has(item) || !gorilla(set) ? gameName('item', set.item, lang) : gameName('ability', battleAbility(set), lang);
}

const usable = new WeakMap<TeamSet, TeamSet>();
/** Il set senza le mosse di stato inutilizzabili; lo stesso oggetto se non ne ha (le cache per set restano buone). */
export function withUsableMoves(set: TeamSet): TeamSet {
  const locked = lockedStatusMoves(set);
  if (!locked.length) return set;
  let clean = usable.get(set);
  if (!clean) {
    clean = { ...set, moves: set.moves.filter(m => !locked.includes(m)) };
    usable.set(set, clean);
  }
  return clean;
}
