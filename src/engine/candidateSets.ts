import type { RankedCandidate, RankingParams } from './candidateRanking';
import { presetSet } from './bestPreset';
import { contradictorySet, screensFit } from './coherence';
import type { EngineData } from './data';
import { teamDefense } from './defense';
import { battleName } from './dex';
import { matchesFilters } from './filters';
import { bannedParts } from './formats';
import { rulesOf } from './formatRules';
import { gameOf } from './games';
import { teamOffense } from './offense';
import { improveReplacements } from './replace';
import { scoreSets } from './scoring';
import { presetsForSet, type TeamSet } from './sets';
import { teamSpeedArea } from './speedArea';
import { compareGains, dataKey, idOf, isCollectingGains, knownGain, type GainJob } from './teamGain';

/**
 * Il set migliore dei candidati della lista (2026-12-27, utente). La lista arriva subito col set di riferimento di ogni
 * Pokémon; poi, in sottofondo, si votano i suoi altri set già pronti e resta quello col voto del team più alto. Per non votarli
 * tutti si stimano senza il Meta (tre quarti del costo di un voto) e si votano solo i SETS_VOTED migliori: su 3 team del
 * singolo il migliore si perde una volta su dieci, nel doppio (pochi set per Pokémon) mai.
 */
export const SETS_VOTED = 2;

/** Un candidato mostrato: il suo set e il posto che prende (null: si aggiunge). */
export interface ListedSet { set: TeamSet; replaceIndex: number | null }

/** Un voto da calcolare per l'altro set di un candidato. */
type Option = { name: string; set: TeamSet; key: string; tuned?: true };

const contents = (set: TeamSet) => JSON.stringify([set.item, set.ability, set.nature, set.evs, [...set.moves].filter(Boolean).sort()]);

/** I set pronti di un Pokémon diversi da quello dato, coerenti e permessi nel formato (non cambiano col team). */
const presetCache = new WeakMap<object, Map<string, { name: string; set: TeamSet }[]>>();
function otherSets(set: TeamSet, params: RankingParams, data: EngineData): { name: string; set: TeamSet }[] {
  const owner = data.presets ?? data.fallbackPresets;
  if (!owner || gameOf(params.format)) return [];
  let cache = presetCache.get(owner);
  if (!cache) presetCache.set(owner, (cache = new Map()));
  const key = `${dataKey(data)}|${JSON.stringify(params.format)}|${JSON.stringify(set)}`;
  let list = cache.get(key);
  if (!list) {
    const seen = new Set([contents(set)]);
    const name = battleName(set);
    list = presetsForSet(data, set, params.format.genLimit).map(p => ({ name: p.name, set: presetSet(set, p.set) })).filter(p => {
      const id = contents(p.set);
      if (seen.has(id)) return false;
      seen.add(id);
      const banned = bannedParts(p.set, params.format);
      return battleName(p.set) === name && !contradictorySet(p.set) && !banned.moves.length && !banned.ability && !banned.item;
    });
    if (cache.size >= 2000) cache.clear();
    cache.set(key, list);
  }
  return list;
}

/** I set ritoccati a mano dal dettaglio ("Migliora questo set"), per team, posto e Pokémon: valgono finché il team è quello. */
const tunedSets = new Map<string, TeamSet>();
const prefixOf = (params: RankingParams, data: EngineData, slot: number | null) =>
  `sets|${idOf(params.team)}|${slot}|${dataKey(data)}|${params.lang}|${params.archetype ?? ''}|`;
/** Aggiunge un set ritoccato alle scelte del suo Pokémon e dice il voto da calcolare. */
export function addTuned({ set, replaceIndex }: ListedSet, params: RankingParams, data: EngineData): GainJob {
  const prefix = prefixOf(params, data, replaceIndex);
  if (tunedSets.size >= 200) tunedSets.clear();
  tunedSets.set(prefix + battleName(set), set);
  return { key: prefix + JSON.stringify(set), team: params.team, replaceIndex, set };
}

/** Gli altri set che un candidato può prendere in questo team, con la chiave del loro voto. */
function optionsOf(item: ListedSet, params: RankingParams, data: EngineData): Option[] {
  const { team } = params;
  const mates = team.filter((_, i) => i !== item.replaceIndex);
  if (!mates.length) return [];
  const prefix = prefixOf(params, data, item.replaceIndex);
  const tuned = tunedSets.get(prefix + battleName(item.set));
  const ready = otherSets(item.set, params, data)
    // Con i filtri accesi il set deve ancora rispettarli (chi cerca un Pokémon con gli hazard li vuole nel set)
    .filter(p => screensFit(p.set, mates, rulesOf(data)) && (!params.filtering || matchesFilters({ species: battleName(p.set), set: p.set }, params.applied, data, params.format)))
    .map(p => ({ ...p, key: prefix + JSON.stringify(p.set) }));
  return tuned ? [...ready, { name: '', set: tuned, key: prefix + JSON.stringify(tuned), tuned: true as const }] : ready;
}

/** I voti che mancano per scegliere il set di questi candidati, un gruppo per Pokémon; chi ha già i suoi non torna. */
export const setJobs = (items: ListedSet[], params: RankingParams, data: EngineData): GainJob[][] => items.flatMap(item => {
  const options = optionsOf(item, params, data).filter(o => !o.tuned);
  if (!options.length || options.some(o => knownGain(o.key) !== undefined)) return [];
  return [options.map(({ key, set }) => ({ key, team: params.team, replaceIndex: item.replaceIndex, set }))];
});

/** La stima di un team senza il Meta: solo per confrontare fra loro i set dello stesso Pokémon. */
export const estimate = (team: TeamSet[], data: EngineData): number =>
  (teamOffense(team, data).value ?? 0) + (teamDefense(team, data).value ?? 0) + (teamSpeedArea(team, data).value ?? 0);

/** I set più promettenti di un gruppo, dalle loro stime. */
export const mostPromising = (group: GainJob[], values: number[]): GainJob[] =>
  group.map((job, i) => ({ job, value: values[i] })).sort((a, b) => b.value - a.value).slice(0, SETS_VOTED).map(x => x.job);

/**
 * La lista coi set migliori fra quelli già votati (senza voti pronti resta com'è: qui non se ne calcolano). `rated`: tutti i
 * set votati, per chi risolve un problema. Nell'ordine dato: a rimetterla in ordine pensa chi chiama.
 */
export function withBestSets(items: RankedCandidate[], params: RankingParams, data: EngineData): { items: RankedCandidate[]; rated: RankedCandidate[] } {
  const none = { items, rated: [] };
  if (isCollectingGains()) return none;
  // Lo stesso Pokémon può esserci due volte (il posto migliore e quello che risolve un problema): ognuna coi suoi voti
  const slotOf = (item: RankedCandidate) => item.replaces ?? params.replaceIndex;
  const found = items.flatMap((item, at) => (!item.teamGain || item.teamGain.rough ? []
    : optionsOf({ set: item.set, replaceIndex: slotOf(item) }, params, data).flatMap(option => {
      const gain = knownGain(option.key);
      return gain && gain !== 'excluded' ? [{ at, item, option, gain, slot: slotOf(item) }] : [];
    })));
  if (!found.length) return none;
  // Le ragioni e il confronto con chi esce si rifanno sul set nuovo, un posto del team per volta
  const next = [...items];
  const rated: RankedCandidate[] = [];
  for (const slot of new Set(found.map(f => f.slot))) {
    const own = found.filter(f => f.slot === slot);
    const sets = own.map(f => f.option.set);
    const scored = slot === null ? scoreSets(params.team, params.format, data, sets, params.lang)
      : improveReplacements(params.team, slot, params.format, data, Infinity, sets, params.lang, params.archetype);
    for (const { at, item, option, gain } of own) {
      const fresh = scored.find(s => s.set === option.set);
      // Chi porta il meteo che serve al team non lo lascia per un set migliore
      if (!fresh || ('keeps' in item && item.keeps && !('keeps' in fresh && fresh.keeps))) continue;
      const better: RankedCandidate = { ...fresh, species: item.species, teamGain: gain, ...(option.tuned ? { tuned: true as const } : { chosenSet: option.name }),
        ...(item.replaces !== undefined && { replaces: item.replaces }), ...(item.alternatives && { alternatives: item.alternatives }) };
      rated.push(better);
      if (compareGains(gain, next[at].teamGain) < 0) next[at] = better;
    }
  }
  return { items: next, rated };
}
