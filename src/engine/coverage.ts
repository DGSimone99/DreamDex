import { usesMeta } from './analysis';
import { bestHit, hasZMove, hitRange, setKey, type FieldCondition, type PctRange, type Target } from './damage';
import { hitRules } from './formatRules';
import type { EngineData } from './data';
import type { Species } from '@pkmn/dex';
import { battleAbility, battleSpecies, dex, getMove, isSelectable, toID } from './dex';
import { DEFAULT_FORMAT, type Format } from './format';
import { pokedexOf, speciesInPokedex, teraAllowed } from './formats';
import { enables } from './synergy';
import { teamFieldCombos, teamFieldSources, type FieldSource } from './partner';
import { mostCommonSet, type TeamSet } from './sets';
import { setupBoosts } from './setupBoosts';
import { topThreats, usageOf } from './stats';
import { softScore } from './scale';
import { FIELD_SHARE, MOVE_FIELD_SHARE, SETUP_SHARE } from './offense';
import { moveAttackMultiplier, TYPES } from './types';

/** Quanti Pokémon del meta, dal più usato, danno le combinazioni di tipi da coprire. */
export const TARGET_SCAN = 40;
/** Un membro copre un bersaglio se lo manda KO in due colpi. */
export const COVER_HIT = 0.5;
/** Sotto questo danno super efficace nessuno ha un vantaggio di tipo vero: è un buco (non arriva al KO in tre colpi). */
export const HOLE_HIT = 1 / 3;
/** Tera e mosse Z (una volta a partita) contano un quarto anche nella Coverage, come nel resto dell'Offesa. */
const ONE_USE_COVER = 0.25;
/** Profondità: il 1°, 2° e 3° membro che copre un bersaglio valgono 70, 20 e 10%. */
export const COVERAGE_DEPTH = [0.7, 0.2, 0.1];
/**
 * Nel meta come nei tipi, 70/20/10 (2026-11-13, era 50/30/20). Il 50/30/20 serviva quando il punto fisso per membro portava
 * un terzo dei team forti fra 95 e 100; tolto quello, su 710 team National Dex OU il livello resta quello di prima.
 */
export const META_DEPTH = [0.7, 0.2, 0.1];
/** I pesi della profondità per la misura: tipi e meta 70/20/10. */
export const depthWeights = (kind: CoverageKind): number[] => (kind === 'meta' ? META_DEPTH : COVERAGE_DEPTH);

export interface CoverageTarget {
  /** Combinazione di tipi ("Water/Ground") o, senza meta, il tipo. */
  label: string;
  set: Target;
  /** Peso nella Coverage (somma 1). */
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
  const pool = dexPool(format).filter(s => (s.types as string[]).includes(type));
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
export function typeWeight(type: string, data: EngineData): number {
  const format = { ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' };
  const key = `${pokedexOf(format)}|${type}`;
  let weight = typeWeights.get(key);
  if (weight) return weight;
  const weights = dexPool(format).filter(s => (s.types as string[]).includes(type)).map(s => s.weightkg).sort((a, b) => a - b);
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
export type CoverageKind = 'types' | 'meta';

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

export interface TeamCoverage {
  /** 0–100: quota pesata dei bersagli coperti, con la profondità 70/20/10 nei tipi e nel meta. */
  value: number;
  /** Bersagli che nessuno porta al 33%. */
  holes: string[];
  /** Quota pesata (0–100) dei bersagli che ogni membro manda KO in due colpi (nell'ordine del team). */
  perMember: number[];
  /** Per ogni bersaglio: tipi, il Pokémon che lo rappresenta, il peso, quanto è coperto e chi lo copre (con quale mossa). */
  rows: CoverageRow[];
}

export interface CoverageRow {
  label: string;
  species: string;
  weight: number;
  /**
   * Quanto è coperto (0–100). Nel meta: i danni di chi lo manda KO in due colpi (0 sotto il 50%) coi pesi 70/20/10;
   * nei tipi: 0, 70, 90 o 100 (1°, 2° e 3° membro che lo copre).
   */
  level: number;
  /** `partial`: superefficace ma solo da 3HKO (fra il 33% e il 50%): copre a metà (mai nel meta). */
  /** `credit`: quanto conta il colpo nella profondità (nel meta il danno stesso, al massimo 1; nei tipi 1 o 0,5). */
  coveredBy: { species: string; move: string; pct: number; partial: boolean; credit: number }[];
  /** Il set del bersaglio (nel meta: il set più usato della minaccia), per la carta del Pokémon. */
  set: TeamSet;
  /**
   * Solo nel meta, una casella per membro nell'ordine del team: danno % del colpo semplice (senza Tera, Z e setup;
   * -1 se il motore non conosce il membro) e dopo una danza (null senza mossa di potenziamento). Null nei tipi.
   * `mult`: il moltiplicatore di tipo della mossa che fa il danno della casella (Pixilate & co. compresi; null senza mosse o se sconosciuto).
   * `move`: la mossa del colpo semplice migliore (null se nessuna lo colpisce o se sconosciuto).
   * `teamPct` / `teamVia`: il colpo migliore col meteo o il campo di un compagno (o una mossa meteo del membro), e da chi
   * arriva; null se il team non ne porta o non fa di più. `teamMove`: la mossa di quel colpo. `comboPct` / `comboMove`: dopo la
   * danza e col meteo del team insieme. Nel credito entrano come nei tipi: setup un terzo, meteo del compagno metà (un quarto
   * se arriva solo da una mossa).
   * `range` / `setupRange` / `teamRange` / `comboRange`: la forbice dei tiri (da minimo a massimo, in % dei PS, anche oltre
   * 100) del colpo vero dietro `pct`, `setupPct`, `teamPct` e `comboPct`; null senza quel colpo, se il membro è sconosciuto
   * o se il numero è una stima (precisione sotto 100, Multiscale a quota, sconto di Band/Specs: hitRange).
   */
  cells: { pct: number; setupPct: number | null; mult: number | null; move: string | null; teamPct: number | null; teamVia: FieldSource[] | null; teamMove: string | null; comboPct: number | null; comboMove: string | null;
    range: PctRange | null; setupRange: PctRange | null; teamRange: PctRange | null; comboRange: PctRange | null }[] | null;
}

/** Colpo migliore del set contro ogni bersaglio: danno (in quota dei PS, al massimo 1) e mossa; per contenuto del set. */
interface CoverHit { x: number; move: string; plain: number; setup: number | null; team: number | null; teamVia: FieldSource[] | null; teamMove: string | null; combo: number | null; comboMove: string | null;
  /** Le forbici dei tiri dei colpi dietro `plain`, `setup`, `team` e `combo` (solo da mostrare). */
  range: PctRange | null; setupRange: PctRange | null; teamRange: PctRange | null; comboRange: PctRange | null }
const hitsCache = new Map<string, CoverHit[]>();
const HITS_LIMIT = 5000;
function hitsOf(set: TeamSet, data: EngineData, targets: CoverageTarget[], kind: CoverageKind, team: TeamSet[] = [set]): CoverHit[] {
  // Nel meta anche il colpo col meteo e i campi del team (entrano nel credito): chi li porta entra nella chiave
  const sources = kind === 'meta' ? teamFieldSources(set, team) : [];
  const key = `${setKey(set)}|${data.formatId ?? 'ou'}|${kind}|${!!data.stats}|${sources.map(s => `${s.condition}:${s.species}:${s.via}`).join(',')}`;
  let hits = hitsCache.get(key);
  if (hits) return hits;
  if (hitsCache.size >= HITS_LIMIT) hitsCache.clear();
  // Nei tipi copre chi ha il vantaggio di tipo (solo i colpi super efficaci); nel meta conta il colpo migliore di qualunque tipo.
  // Come nel resto dell'Offesa: il meteo che il membro porta con la sua abilità è sempre attivo, Tera e mosse Z contano un quarto
  const conditions = ownConditions(set);
  const teraOk = teraAllowed({ ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' }) && !!set.teraType;
  const zOk = hasZMove(set);
  const superEffectiveOnly = kind !== 'meta';
  // Doppio: le mosse a più bersagli fanno meno danno (in ogni colpo qui sotto)
  const rules = hitRules(data);
  // La danza c'è solo nel meta (la tabella la mostra, il credito ne prende un terzo)
  const setup = kind === 'meta' ? setupBoosts(set) : null;
  hits = targets.map(target => {
    const base = bestHit(set, target.set, { superEffectiveOnly, conditions, ...rules });
    const once = [teraOk && bestHit(set, target.set, { superEffectiveOnly, conditions, tera: true, ...rules }), zOk && bestHit(set, target.set, { superEffectiveOnly, conditions, z: true, ...rules })]
      .filter((hit): hit is NonNullable<typeof base> => !!hit);
    const x = Math.min(1, base?.expected ?? 0);
    const boosted = Math.max(x, ...once.map(hit => Math.min(1, hit.expected)));
    // Tera e mossa Z una volta a partita: un quarto di quello che aggiungono
    const dancedHit = setup ? bestHit(set, target.set, { superEffectiveOnly, conditions, boosts: setup.boosts, ...rules }) : null;
    const danced = setup ? Math.max(x, Math.min(1, dancedHit?.expected ?? 0)) : null;
    // Dopo la danza il colpo col setup, se non fa meno di quello semplice (come `danced`)
    const setupRange = setup ? hitRange(Math.min(1, dancedHit?.expected ?? 0) >= x ? dancedHit : base) : null;
    // Col meteo o il campo del team: la combinazione che fa di più, solo se fa di più del colpo semplice
    let team: number | null = null;
    let teamVia: FieldSource[] | null = null;
    let teamMove: string | null = null;
    let combo: number | null = null;
    let comboMove: string | null = null;
    let teamRange: PctRange | null = null;
    let comboRange: PctRange | null = null;
    for (const c of teamFieldCombos(conditions, sources)) {
      const found = bestHit(set, target.set, { superEffectiveOnly, conditions: c.conditions, ...rules });
      const hit = Math.min(1, found?.expected ?? 0);
      if (hit > x && hit > (team ?? 0)) { team = hit; teamVia = sources.filter(s => c.added.includes(s.condition)); teamMove = found?.move ?? null; teamRange = hitRange(found); }
      // Danza e meteo del team insieme
      if (setup) {
        const both = bestHit(set, target.set, { superEffectiveOnly, conditions: c.conditions, boosts: setup.boosts, ...rules });
        if ((both?.expected ?? 0) > (combo ?? 0)) { combo = Math.min(1, both!.expected); comboMove = both!.move ?? null; comboRange = hitRange(both); }
      }
    }
    // Nel credito del meta, come nei tipi (2026-11-15, prima solo da mostrare): il meteo o il campo del compagno vale metà
    // del colpo (un quarto se arriva solo da una mossa), poi un terzo di quello che aggiunge la danza
    let counted = x;
    if (kind === 'meta') {
      const shareOf = (added: FieldCondition[]) => (sources.some(s => added.includes(s.condition) && getMove(s.via)) ? MOVE_FIELD_SHARE : FIELD_SHARE);
      const withTeam = (boosts?: NonNullable<typeof setup>['boosts']) => {
        const off = boosts ? Math.min(1, bestHit(set, target.set, { superEffectiveOnly, conditions, boosts, ...rules })?.expected ?? 0) : x;
        let best = off;
        for (const c of teamFieldCombos(conditions, sources)) {
          const hit = Math.min(1, bestHit(set, target.set, { superEffectiveOnly, conditions: c.conditions, ...(boosts && { boosts }), ...rules })?.expected ?? 0);
          const share = shareOf(c.added);
          best = Math.max(best, (1 - share) * off + share * hit);
        }
        return best;
      };
      const field = withTeam();
      const dancedField = setup ? Math.max(field, withTeam(setup.boosts)) : field;
      counted = Math.min(1, field + SETUP_SHARE * (dancedField - field));
    }
    return { x: Math.min(1, counted + ONE_USE_COVER * (boosted - x)), move: base?.move ?? once[0]?.move ?? '', plain: x, setup: danced, team, teamVia, teamMove, combo, comboMove,
      range: hitRange(base), setupRange, teamRange, comboRange };
  });
  hitsCache.set(key, hits);
  return hits;
}

/**
 * Quanto copre un colpo. Nel meta il danno stesso dal KO in due colpi, 0 sotto (come il pacchetto dei tipi dell'Offesa;
 * 2026-11-15, era 1 da 2HKO). Nei tipi pieno da 2HKO, a metà da 3HKO.
 */
const creditOf = (x: number, kind: CoverageKind) => (kind === 'meta' ? (x >= COVER_HIT ? Math.min(1, x) : 0) : x >= COVER_HIT ? 1 : kind === 'types' && x >= HOLE_HIT ? 0.5 : 0);
/** Profondità: i crediti dei membri dal più alto, al 70, 20 e 10%. */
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

const depthOf = (credits: number[], kind: CoverageKind) => [...credits].sort((a, b) => b - a).reduce((acc, c, i) => acc + (depthWeights(kind)[i] ?? 0) * c, 0);

/** Coverage del team: chi manda KO in due colpi ogni bersaglio, con la profondità; i buchi per nome. */
export function teamCoverage(team: TeamSet[], data: EngineData, asked: CoverageKind = usesMeta(data) ? 'meta' : 'types'): TeamCoverage {
  // Senza meta la Coverage "meta" è quella di tipi (bersagli, regola e memoria dei calcoli): una sola misura per tipo
  const kind: CoverageKind = asked === 'meta' && usesMeta(data) ? 'meta' : 'types';
  const targets = coverageTargets(data, kind);
  const hits = team.map(set => hitsOf(set, data, targets, kind, team));
  let value = 0;
  const holes: string[] = [];
  // Nel meta è un buco chi nessuno manda KO in due colpi; nei tipi chi nessuno porta al 33% super efficace
  const holeBelow = kind === 'meta' ? COVER_HIT : HOLE_HIT;
  targets.forEach((target, i) => {
    value += target.weight * depthOf(hits.map(h => creditOf(h[i].x, kind)), kind);
    if (Math.max(0, ...hits.map(h => h[i].x)) < holeBelow) holes.push(target.label);
  });
  const known = team.map(set => !!battleSpecies(set));
  const pctOf = (x: number) => Math.floor(100 * Math.min(1, x));
  return {
    // Lineare: ogni bersaglio coperto tre volte vale 100
    value: softScore(value),
    holes,
    perMember: hits.map(h => Math.round(100 * targets.reduce((acc, target, i) => acc + creditOf(h[i].x, kind) * target.weight, 0))),
    rows: targets.map((target, i) => {
      const coveredBy = team.flatMap((set, m) => (creditOf(hits[m][i].x, kind) > 0
        ? [{ species: battleSpecies(set)?.name ?? set.species, move: hits[m][i].move, pct: Math.floor(100 * hits[m][i].x), partial: hits[m][i].x < COVER_HIT, credit: creditOf(hits[m][i].x, kind) }]
        : []));
      const targetTypes = target.set.types ?? battleSpecies(target.set)?.types ?? [];
      const targetAbility = battleAbility(target.set);
      const cells = kind === 'meta'
        ? hits.map((h, m) => (known[m]
          ? { pct: pctOf(h[i].plain), setupPct: h[i].setup === null ? null : pctOf(h[i].setup), mult: h[i].move ? moveAttackMultiplier(team[m], h[i].move, targetTypes, targetAbility) : null, move: h[i].move || null,
            teamPct: h[i].team === null ? null : pctOf(h[i].team), teamVia: h[i].teamVia, teamMove: h[i].teamMove,
            comboPct: h[i].combo === null ? null : pctOf(h[i].combo), comboMove: h[i].comboMove,
            range: h[i].range, setupRange: h[i].setupRange, teamRange: h[i].teamRange, comboRange: h[i].comboRange }
          : { pct: -1, setupPct: null, mult: null, move: null, teamPct: null, teamVia: null, teamMove: null, comboPct: null, comboMove: null,
            range: null, setupRange: null, teamRange: null, comboRange: null }))
        : null;
      return { label: target.label, species: target.set.species, set: target.set, weight: target.weight, level: Math.round(100 * depthOf(hits.map(h => creditOf(h[i].x, kind)), kind)), coveredBy, cells };
    }),
  };
}
