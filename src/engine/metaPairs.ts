import { metaThreats } from './attackers';
import type { EngineData } from './data';
import { getMove, getSpecies, toID } from './dex';
import { mostCommonSet, type TeamSet } from './sets';
import { statsEntry } from './stats';

/**
 * Le coppie del meta per la prova del doppio (2026-12-06, utente): ogni minaccia gioca con uno dei suoi compagni di
 * squadra più frequenti, presi dalle statistiche d'uso senza filtri. Sui replay da torneo la frequenza rispecchia chi
 * sta davvero in campo insieme meglio di ogni criterio provato (aiuti, core). La lista è un dato in ingresso della
 * prova: chi cambia criterio cambia solo questo file.
 */
export const PARTNERS = 3;

export interface MetaPair {
  threat: TeamSet;
  /** Null solo se la minaccia non ha nessun compagno con un set utilizzabile: gioca da sola. */
  partner: TeamSet | null;
  /** Quota del compagno fra quelli della minaccia: la somma per minaccia fa 1. */
  weight: number;
}

const usable = (set: TeamSet | null): set is TeamSet => !!set && !!getSpecies(set.species) && set.moves.some(m => !!getMove(m));

const cache = new WeakMap<object, MetaPair[][]>();

/** Per ogni minaccia di metaThreats(data), nello stesso ordine: le sue coppie (da 1 a PARTNERS), dal compagno più frequente. */
export function metaPairs(data: EngineData): MetaPair[][] {
  const threats = metaThreats(data);
  const cached = cache.get(threats);
  if (cached) return cached;
  const result = threats.map(({ set: threat }): MetaPair[] => {
    const mates = Object.entries(statsEntry(data.stats, threat.species)?.teammates ?? {})
      .filter(([name]) => toID(name) !== toID(threat.species))
      .sort((a, b) => b[1] - a[1]);
    const found: { partner: TeamSet; share: number }[] = [];
    for (const [name, share] of mates) {
      if (found.length >= PARTNERS) break;
      const partner = mostCommonSet(data.stats, name, true);
      if (usable(partner) && share > 0) found.push({ partner, share });
    }
    if (!found.length) return [{ threat, partner: null, weight: 1 }];
    const total = found.reduce((acc, f) => acc + f.share, 0);
    return found.map(f => ({ threat, partner: f.partner, weight: f.share / total }));
  });
  cache.set(threats, result);
  return result;
}
