import type { Lang } from '../i18n';
import { analyzeTeam } from './analysis';
import { noAnswer } from './breakthrough';
import { findProblems, type CoachProblem } from './coach';
import type { EngineData } from './data';
import type { TeamRating } from './rating';
import type { TeamSet } from './sets';

/** Da qui in su una minaccia del Meta è "sistemata": esce dalle Difficili (la fascia Gestibile della scheda Meta). */
export const THREAT_FIXED = 70;

/** Un problema del team come si sceglie nella lista e nei Consigli: un ruolo che manca è una cosa a sé (li riempiono Pokémon diversi). */
export interface TeamProblem {
  /** `defense:Ice`, `coverage:Steel`, `meta:Kingambit`, `role:hazards`, `threat:Zapdos` (difficile, ma con una risposta)… */
  id: string;
  /** Il problema da cui viene; assente per una minaccia difficile (non è un problema del voto). */
  problem?: CoachProblem;
  /** Il tipo, il Pokémon o il ruolo di cui parla. */
  subject?: string;
  serious: boolean;
}

/** Le debolezze in comune no: le dice già la Difesa col tipo che nessuno regge. */
const counted = (p: CoachProblem) => !p.key.startsWith('redundancy:sharedWeak:');
const missing = (p: CoachProblem) => p.key === 'roles:essential' || p.key === 'roles:important';

/** I problemi da scegliere, nell'ordine dato (dal più grave). */
export const teamProblems = (problems: CoachProblem[]): TeamProblem[] => problems.filter(counted).flatMap(problem => {
  const serious = problem.severity === 'serious';
  if (missing(problem) && problem.subjects?.length) return problem.subjects.map(subject => ({ id: `role:${subject}`, problem, subject, serious }));
  return [{ id: problem.key, problem, subject: problem.subjects?.[0], serious }];
});

/**
 * Da quanti Pokémon si parla di problemi (2026-12-27, utente): prima manca quasi tutto per forza, l'elenco non dice niente.
 */
export const PROBLEMS_FROM = 4;
/** I problemi che si mostrano: con un team appena iniziato solo quelli di regole (un Pokémon o una mossa non legale). */
export const shownProblems = (problems: CoachProblem[], members: number): TeamProblem[] =>
  teamProblems(members < PROBLEMS_FROM ? problems.filter(p => p.category === 'rules') : problems);

/** Una minaccia del Meta, senza risposta o difficile. */
export const isThreatId = (id: string) => id.startsWith('meta:') || id.startsWith('threat:');

/** Le minacce del Meta difficili ma con una risposta: nei Consigli della scheda Meta, dopo quelle senza risposta. */
export const hardThreats = (rating: TeamRating): TeamProblem[] => (rating.breakthrough?.rows ?? [])
  .filter(row => row.score < THREAT_FIXED && !noAnswer(row))
  .sort((a, b) => a.score - b.score)
  .map(row => ({ id: `threat:${row.species}`, subject: row.species, serious: false }));

/**
 * Le chiavi di quello che nel team non va: i problemi e le minacce difficili. Un cambio risolve una cosa quando la sua
 * chiave sparisce.
 */
export function problemIds(team: TeamSet[], data: EngineData, rating: TeamRating, lang: Lang): string[] {
  if (!data.format || team.length < 2) return [];
  const problems = findProblems(team, data.format, data, analyzeTeam(team, data), [], lang, rating);
  return [...new Set([...teamProblems(problems), ...hardThreats(rating)].map(p => p.id))];
}

/** Cosa risolve un cambio: una minaccia che da "senza risposta" diventa "difficile" è risolta, una difficile che peggiora no. */
export function solvedIds(before: string[], after: string[]): string[] {
  const left = new Set(after);
  return before.filter(id => !left.has(id) && !(id.startsWith('threat:') && left.has(`meta:${id.slice('threat:'.length)}`)));
}
