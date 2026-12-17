import { metaThreats } from './attackers';
import type { EngineData } from './data';
import { getMove, getSpecies, toID } from './dex';
import { mostCommonSet, type TeamSet } from './sets';
import { statsEntry } from './stats';

/**
 * Le coppie del meta per la prova del doppio (2026-12-17, utente: "invece di un Pokémon minaccia con 3 compagni, doppi
 * Pokémon"): ogni minaccia, dalla più usata, gioca col compagno con cui si vede più spesso nelle statistiche d'uso. Se
 * quella coppia c'è già (Rillaboom + Charizard dopo Charizard + Rillaboom) si passa al compagno dopo, così ogni coppia
 * si gioca una volta e ogni minaccia ha la sua. Chi cambia criterio cambia solo questo file.
 */
interface MetaPair {
  threat: TeamSet;
  /** Null solo se la minaccia non ha nessun compagno con un set utilizzabile: gioca da sola. */
  partner: TeamSet | null;
}

const usable = (set: TeamSet | null): set is TeamSet => !!set && !!getSpecies(set.species) && set.moves.some(m => !!getMove(m));

const cache = new WeakMap<object, MetaPair[]>();

/** La coppia di ogni minaccia di metaThreats(data), nello stesso ordine. */
export function metaPairs(data: EngineData): MetaPair[] {
  const threats = metaThreats(data);
  const cached = cache.get(threats);
  if (cached) return cached;
  const taken = new Set<string>();
  const result = threats.map(({ set: threat }): MetaPair => {
    const mates = Object.entries(statsEntry(data.stats, threat.species)?.teammates ?? {})
      .filter(([name, share]) => share > 0 && toID(name) !== toID(threat.species))
      .sort((a, b) => b[1] - a[1]);
    let first: TeamSet | null = null;
    for (const [name] of mates) {
      const partner = mostCommonSet(data.stats, name, true);
      if (!usable(partner)) continue;
      first ??= partner;
      const key = [toID(threat.species), toID(partner.species)].sort().join('+');
      if (taken.has(key)) continue;
      taken.add(key);
      return { threat, partner };
    }
    // Tutte le sue coppie ci sono già: resta col compagno più frequente, per non perdere la minaccia
    return { threat, partner: first };
  });
  cache.set(threats, result);
  return result;
}
