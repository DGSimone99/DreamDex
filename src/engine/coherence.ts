import { battleAbility, getMove, isDefined, toID } from './dex';
import { isOneType, type FormatRules } from './formatRules';
import { detectRoles, hasSetup, isFast } from './roles';
import { CHOICE_ITEMS, TRICK_MOVES } from './lockedMoves';
import type { TeamSet } from './sets';
import { defensiveMultiplier, TYPES, type TypeName } from './types';

/** Un buco di coerenza in un team da 6: manca un compito o troppi sono deboli allo stesso tipo. */
export type Gap =
  | { kind: 'hazards' }
  | { kind: 'removal' }
  | { kind: 'weakness'; type: TypeName; count: number };

/**
 * Controlli di coerenza di un team completo: nessuno mette le trappole, nessuno le toglie,
 * tre o più membri deboli allo stesso tipo senza nessuno che lo resista o ne sia immune.
 * Ha senso solo con 6 membri: con meno restituisce [].
 * In doppio (tipo unico) le trappole non sono un buco: il controllo hazard lì non conta e gli hazard sono solo un ruolo minore.
 */
export function coherenceGaps(team: TeamSet[], rules: FormatRules): Gap[] {
  if (team.length < 6) return [];
  const gaps: Gap[] = [];
  const roles = team.map(s => detectRoles(s, rules) as string[]);
  if (!isOneType(rules)) {
    if (!roles.some(r => r.includes('hazards'))) gaps.push({ kind: 'hazards' });
    if (!roles.some(r => r.includes('removal'))) gaps.push({ kind: 'removal' });
  }
  for (const type of TYPES) {
    const mults = team.map(s => defensiveMultiplier(type, s));
    const count = mults.filter(m => m > 1).length;
    if (count >= 3 && !mults.some(m => m < 1)) gaps.push({ kind: 'weakness', type, count });
  }
  return gaps;
}


/**
 * Set che si contraddice: strumento Choice con una mossa di stato (tranne Trick/Switcheroo; le mosse
 * di setup sono di stato, quindi contano) oppure Gilet d'assalto con qualunque mossa di stato.
 */
export function contradictorySet(set: TeamSet): boolean {
  const item = toID(set.item);
  const status = set.moves.map(getMove).filter(isDefined).filter(m => m.category === 'Status');
  if (item === 'assaultvest') return status.length > 0;
  if (!CHOICE_ITEMS.has(item)) return false;
  return status.some(m => !TRICK_MOVES.has(m.id));
}

/** Quanti meteo diversi mette il set con le sue mosse: due si annullano a vicenda (Rain Dance e Sunny Day). */
export const weatherMoves = (set: TeamSet): number =>
  new Set(set.moves.map(getMove).filter(isDefined).flatMap(m => (m.category === 'Status' && m.weather ? [toID(m.weather)] : []))).size;

const SCREENS = new Set(['reflect', 'lightscreen', 'auroraveil']);
const isScreen = (move: string): boolean => SCREENS.has(toID(move));
const hasScreens = (set: TeamSet) => set.moves.some(isScreen);
/** Compagni con una danza da cui, in singolo, conviene mettere gli schermi (2026-12-22: i team da torneo che li usano ne hanno 4 in media, gli altri 1). */
const SCREEN_SETUP_MATES = 3;

/**
 * Un set che il sito può consigliare a quel team, per gli schermi (il voto li conta sempre): li mette chi è veloce o ha
 * Prankster, e in singolo solo se servono a far danzare almeno tre compagni. In doppio le danze non contano: lì chi li usa
 * ne ha una o due. `before`: il set di adesso; se li ha già non si toglie niente. Che il Pokémon li usi davvero lo dicono le
 * mosse da cui vengono i consigli (le più usate e i preset).
 */
export function screensFit(set: TeamSet, mates: TeamSet[], rules: FormatRules, before?: TeamSet): boolean {
  if (!hasScreens(set) || (before && hasScreens(before))) return true;
  if (!isFast(set) && toID(battleAbility(set)) !== 'prankster') return false;
  return isOneType(rules) || mates.filter(hasSetup).length >= SCREEN_SETUP_MATES;
}
