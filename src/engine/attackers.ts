import { usesMeta } from './analysis';
import type { EngineData } from './data';
import { metaIsSeparate } from './formatRules';
import { getMove } from './dex';
import { mostCommonSet, type TeamSet } from './sets';
import { topThreats, usageOf, type StatsData } from './stats';

/** Quante minacce del meta si mostrano nei testi delle schede ("i primi 40"): da rivedere con le schermate. */
export const THREATS = 40;
/**
 * Chi è "comune" nel formato: uso di almeno il 4,52%, la soglia di Smogon per l'OU (più di metà delle probabilità di
 * incontrarlo in 15 partite). La lista delle minacce prende tutti quelli sopra, mai meno di 30 e mai più di 50.
 */
export const COMMON_USAGE = 0.0452;
export const THREATS_MIN = 30;
export const THREATS_MAX = 50;

/** Quante minacce conta il formato: i Pokémon comuni (COMMON_USAGE), fra THREATS_MIN e THREATS_MAX. */
export function threatCount(stats: StatsData | null): number {
  const common = Object.values(stats?.pokemon ?? {}).filter(entry => entry.usage >= COMMON_USAGE).length;
  return Math.min(THREATS_MAX, Math.max(THREATS_MIN, common));
}

const damaging = (set: TeamSet) => set.moves.filter(m => (getMove(m)?.category ?? 'Status') !== 'Status').length;

const threatsCache = new Map<string, { set: TeamSet; weight: number }[]>();

/** Le minacce del meta per la Coverage difensiva: i Pokémon comuni del formato (threatCount) con almeno una mossa d'attacco, pesati per uso. */
export function metaThreats(data: EngineData): { set: TeamSet; weight: number }[] {
  if (!usesMeta(data)) return [];
  // Col Meta a sé (singolo) il set parte dalle mosse più usate: i muri restano muri (sets.ts mostCommonSet)
  const movesFirst = metaIsSeparate(data);
  const key = `${data.formatId ?? 'ou'}|${movesFirst}`;
  const cachedThreats = threatsCache.get(key);
  if (cachedThreats) return cachedThreats;
  const sets = topThreats(data.stats, threatCount(data.stats), [])
    .map(name => mostCommonSet(data.stats, name, movesFirst))
    .filter((set): set is TeamSet => !!set && damaging(set) > 0);
  const total = sets.reduce((acc, set) => acc + usageOf(data.stats, set.species), 0);
  const threats = sets.map(set => ({ set, weight: total ? usageOf(data.stats, set.species) / total : 1 / sets.length }));
  threatsCache.set(key, threats);
  return threats;
}
