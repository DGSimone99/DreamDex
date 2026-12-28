import type { Lang } from '../i18n';
import { rankCandidates, solversOf, type RankedCandidate } from './candidateRanking';
import type { EngineData } from './data';
import { EMPTY_FILTERS } from './filters';
import type { Format } from './format';
import { isOneType, rulesOf } from './formatRules';
import { moveFixes, type MoveFix } from './moveFixes';
import type { TeamSet } from './sets';

/** I Consigli di Offesa, Difesa e Meta: per ogni problema del team chi lo risolve, e i cambi di mossa. */
export interface TeamTips {
  /** Problema (problems.ts) → i Pokémon che lo risolvono, dal voto più alto; `replaces` assente per un'aggiunta. */
  solvers: Record<string, RankedCandidate[]>;
  /** Team incompleto: quanti lo risolvono aggiungendosi. "Vedi tutti" apre quella lista, coi cambi solo se nessuno. */
  adds?: Record<string, number>;
  moves: MoveFix[];
  /** Il primo giro: mancano ancora i cambi di mossa. */
  partial?: true;
  /** Provati solo pochi candidati (primo giro del doppio): quanti lo risolvono non si sa ancora. */
  few?: true;
  /** La lista sta ancora cercando i set migliori: fra poco i Consigli si rifanno, e qualche Pokémon può cambiare. */
  more?: true;
}

/** Il primo giro nel doppio, dove ogni voto costa un quarto di secondo. */
const FIRST_DOUBLES = { swaps: 3, adds: 8 };

/**
 * Gli stessi candidati e gli stessi voti della scheda Pokémon senza filtri (Sostituisci tutti e, con posti liberi, Aggiungi):
 * i numeri della barra Problemi e dei Consigli tornano, e i voti già fatti per la lista si riusano.
 * `first`: solo i Pokémon, per mostrare subito qualcosa.
 */
export function teamTips(team: TeamSet[], format: Format, data: EngineData, lang: Lang, first = false): TeamTips {
  if (team.length < 2 || !data.stats) return { solvers: {}, moves: [] };
  const limit = first && isOneType(rulesOf(data)) ? FIRST_DOUBLES : undefined;
  const list = (scope: 'add' | 'all') => rankCandidates({ team, replaceIndex: null, format, scope, applied: EMPTY_FILTERS, filtering: false, lang, limit }, data).solvers;
  const swaps = list('all');
  const adds = team.length < 6 ? list('add') : {};
  const solvers = Object.fromEntries([...new Set([...Object.keys(swaps), ...Object.keys(adds)])]
    .map(id => [id, solversOf([...(adds[id] ?? []), ...(swaps[id] ?? [])])[id]]));
  const counts = Object.fromEntries(Object.entries(adds).map(([id, list]) => [id, list.length]));
  return { solvers, ...(team.length < 6 && { adds: counts }), moves: first ? [] : moveFixes(team, format, data, lang), ...(first && { partial: true as const }), ...(limit && { few: true as const }) };
}
