import { usesMeta } from './analysis';
import type { FieldCondition, Target } from './damage';
import type { EngineData } from './data';
import type { Species } from '@pkmn/dex';
import { battleAbility, battleSpecies, dex, isSelectable, toID } from './dex';
import { DEFAULT_FORMAT, type Format } from './format';
import { pokedexOf, speciesInPokedex } from './formats';
import { enables } from './synergy';
import { mostCommonSet, type TeamSet } from './sets';
import { topThreats, usageOf } from './stats';
import { TYPES } from './types';

/** Quanti Pokémon del meta, dal più usato, danno le combinazioni di tipi da coprire. */
export const TARGET_SCAN = 40;
interface CoverageTarget {
  /** Combinazione di tipi ("Water/Ground") o, senza meta, il tipo. */
  label: string;
  set: Target;
  /** Peso del bersaglio (somma 1). */
  weight: number;
}

const pools = new Map<string, Species[]>();

/** I completamente evoluti del Pokédex del formato (in National Dex anche le Mega, in Gen 9 no; niente forme Totem). */
export function dexPool(format: Format): Species[] {
  const key = pokedexOf(format);
  let pool = pools.get(key);
  if (!pool) {
    pool = dex.species.all().filter(s => s.exists && !s.nfe && s.num > 0 && isSelectable(s) && speciesInPokedex(s, format) && !s.forme.includes('Totem'));
    pools.set(key, pool);
  }
  return pool;
}

const distinctPools = new Map<string, Species[]>();

/**
 * I Pokémon delle statistiche medie (i 18 bersagli dell'Offesa, i 18 attaccanti della Difesa): quelli di dexPool, ma le forme
 * di una specie con gli stessi tipi e le stesse statistiche base contano una volta (2026-12-22). Prima i costumi di Pikachu,
 * i Minior e i Vivillon pesavano una volta per forma e abbassavano le medie del loro tipo.
 */
export function distinctPool(format: Format): Species[] {
  const key = pokedexOf(format);
  let pool = distinctPools.get(key);
  if (!pool) {
    pool = [...new Map(dexPool(format).map(s => [`${s.baseSpecies}|${s.types.join()}|${Object.values(s.baseStats).join()}`, s])).values()];
    distinctPools.set(key, pool);
  }
  return pool;
}

const typeAverages = new Map<string, { hp: number; def: number; spd: number }>();

/**
 * Difese base medie del tipo: la media dei completamente evoluti del Pokédex del formato che hanno quel tipo
 * (in National Dex anche le Mega, in Gen 9 no; niente forme Totem). Un doppio tipo conta per entrambi i suoi tipi.
 */
export function typeAverage(type: string, data: EngineData): { hp: number; def: number; spd: number } {
  const format = { ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' };
  const key = `${pokedexOf(format)}|${type}`;
  let average = typeAverages.get(key);
  if (average) return average;
  const pool = distinctPool(format).filter(s => (s.types as string[]).includes(type));
  const mean = (stat: (s: Species) => number) => Math.round(pool.reduce((acc, s) => acc + stat(s), 0) / Math.max(1, pool.length));
  average = { hp: mean(s => s.baseStats.hp), def: mean(s => s.baseStats.def), spd: mean(s => s.baseStats.spd) };
  typeAverages.set(key, average);
  return average;
}

const typeWeights = new Map<string, number>();

/**
 * Peso tipico del tipo: la mediana (non la media: Celesteela pesa 999 kg) dei completamente evoluti del Pokédex del formato
 * con quel tipo. Serve al manichino: prima era Mew, 4 kg, e Low Kick e Grass Knot facevano sempre 20 di potenza (2026-11-08).
 */
function typeWeight(type: string, data: EngineData): number {
  const format = { ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' };
  const key = `${pokedexOf(format)}|${type}`;
  let weight = typeWeights.get(key);
  if (weight) return weight;
  const weights = distinctPool(format).filter(s => (s.types as string[]).includes(type)).map(s => s.weightkg).sort((a, b) => a - b);
  weight = weights.length ? weights[Math.floor(weights.length / 2)] : 50;
  typeWeights.set(key, weight);
  return weight;
}

/**
 * Il Pokémon medio di un tipo: un solo tipo, le difese medie del tipo, 252 PS e il resto diviso fra le difese. Tiene
 * il peso tipico del tipo e uno strumento che non cambia il danno (Leftovers), come quasi tutti i Pokémon veri: Knock Off ×1,5 e Poltergeist
 * contano come in partita.
 */
function typeDummy(type: string, data: EngineData): Target {
  return { species: 'Mew', item: 'Leftovers', ability: 'Synchronize', moves: [], nature: 'Hardy', evs: { hp: 252, def: 128, spd: 128 }, types: [type], baseStats: typeAverage(type, data), weightkg: typeWeight(type, data) };
}

const targetsCache = new Map<string, CoverageTarget[]>();

/**
 * Cosa deve colpire il team. Col meta: le combinazioni di tipi dei più usati, pesate per uso, ognuna col suo Pokémon
 * più usato e il suo set più comune (difese, abilità e strumento veri). Senza meta: i 18 tipi, stesso peso, il Pokémon medio del tipo.
 */
/** Coverage di tipi (i 18 tipi, bersaglio neutro) o del meta (i Pokémon più usati). */
type CoverageKind = 'types' | 'meta';

export function coverageTargets(data: EngineData, kind: CoverageKind = usesMeta(data) ? 'meta' : 'types'): CoverageTarget[] {
  const meta = kind === 'meta' && usesMeta(data);
  const key = `${data.formatId ?? 'ou'}|${meta}|${!!data.stats}`;
  let targets = targetsCache.get(key);
  if (targets) return targets;
  if (meta) {
    const byTypes = new Map<string, { set: TeamSet; usage: number }>();
    for (const name of topThreats(data.stats, TARGET_SCAN, [])) {
      const set = mostCommonSet(data.stats, name);
      const species = set && battleSpecies(set);
      if (!set || !species) continue;
      const label = [...species.types].sort().join('/');
      const entry = byTypes.get(label);
      // Il primo trovato è il più usato con quei tipi: rappresenta la combinazione
      if (entry) entry.usage += usageOf(data.stats, name);
      else byTypes.set(label, { set, usage: usageOf(data.stats, name) });
    }
    const total = [...byTypes.values()].reduce((a, e) => a + e.usage, 0);
    targets = [...byTypes].map(([label, e]) => ({ label, set: e.set, weight: total ? e.usage / total : 0 }));
  } else {
    targets = TYPES.map(type => ({ label: type, set: typeDummy(type, data), weight: 1 / TYPES.length }));
  }
  targetsCache.set(key, targets);
  return targets;
}

/** Meteo e terreni che il set porta con la sua abilità: per lui sono sempre attivi. */
const ownCache = new WeakMap<TeamSet, FieldCondition[]>();
export function ownConditions(set: TeamSet): FieldCondition[] {
  let own = ownCache.get(set);
  if (!own) {
    const ability = toID(battleAbility(set));
    own = enables(set).filter(l => toID(l.via) === ability && l.condition !== 'trickroom').map(l => l.condition as FieldCondition);
    ownCache.set(set, own);
  }
  return own;
}
