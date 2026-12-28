import type { Lang } from '../i18n';
import type { Archetype } from './archetype';
import { screensFit } from './coherence';
import type { EngineData } from './data';
import type { Format } from './format';
import { rulesOf } from './formatRules';
import { improveReplacements, type Replacement } from './replace';
import { suggest, type Suggestion } from './scoring';
import type { TeamSet } from './sets';
import { dataKey, idOf, isCollectingGains, rankByTeamGain, type SwapReport, type TeamGain } from './teamGain';

/**
 * Classifiche di Sostituisci già calcolate: le usano la scheda Pokémon (vista per membro e Aggiungi, senza filtri) e
 * i Consigli, così un team si valuta una volta sola. Chiave: team e dati (per identità), formato, lingua, tipo di team,
 * membro (o aggiunta) e quanti candidati. Oltre il limite si svuota.
 */
const rankings = new Map<string, { items: unknown[]; excluded: number }>();
const RANKING_LIMIT = 50;
let misses = 0;
/** Quante classifiche si sono calcolate davvero (per i test della cache). */
export const rankingMisses = () => misses;

function cachedRanking<T>(key: string, make: (report: SwapReport) => T[], report?: SwapReport): T[] {
  let entry = rankings.get(key);
  // Mentre si raccolgono i voti da calcolare (collectGainJobs) la classifica è incompleta: non si salva
  if (!entry && isCollectingGains()) {
    const own: SwapReport = { excluded: 0 };
    return make(own);
  }
  if (!entry) {
    misses += 1;
    const own: SwapReport = { excluded: 0 };
    entry = { items: make(own), excluded: own.excluded };
    if (rankings.size >= RANKING_LIMIT) rankings.clear();
    rankings.set(key, entry);
  }
  if (report) report.excluded += entry.excluded;
  return entry.items as T[];
}

const rankingKey = (kind: string, team: TeamSet[], format: Format, data: EngineData, lang: Lang, archetype: Archetype | undefined, pool: number) =>
  `${kind}|${idOf(team)}|${dataKey(data)}|${JSON.stringify(format)}|${lang}|${archetype ?? ''}|${pool}`;

/** I sostituti del membro `index` col voto che darebbero al team, dal più alto (come la vista per membro di Sostituisci). */
export function rankedReplacements(team: TeamSet[], index: number, format: Format, data: EngineData, pool: number, lang: Lang, archetype?: Archetype, report?: SwapReport) {
  return cachedRanking<Replacement & { teamGain?: TeamGain }>(rankingKey(`swap${index}`, team, format, data, lang, archetype, pool),
    own => rankByTeamGain(improveReplacements(team, index, format, data, pool, undefined, lang, archetype)
      .filter(c => screensFit(c.set, team.filter((_, i) => i !== index), rulesOf(data))), team, index, data, lang, true, archetype, own), report);
}

/** Le aggiunte col voto che darebbero al team, dal più alto (come la modalità Aggiungi). */
export function rankedAdditions(team: TeamSet[], format: Format, data: EngineData, pool: number, lang: Lang, archetype?: Archetype, report?: SwapReport) {
  return cachedRanking<Suggestion & { teamGain?: TeamGain }>(rankingKey('add', team, format, data, lang, archetype, pool),
    own => rankByTeamGain(suggest(team, format, data, pool, lang).filter(c => screensFit(c.set, team, rulesOf(data))), team, null, data, lang, true, archetype, own), report);
}
