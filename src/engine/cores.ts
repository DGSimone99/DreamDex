import { battleName, battleSpecies } from './dex';
import type { TeamSet } from './sets';
import { defensiveMultiplier, effectiveness, TYPES } from './types';
import type { TypeName } from './types';
import type { TypeKos } from './offense';

/** `from` para `type` per `to`: resiste ciò che colpirebbe forte `to` (nomi di battaglia). */
interface CoreSide {
  from: string; to: string;
  /** Il tipo parato più forte (per le frecce del triangolo). */
  type: TypeName;
  /** Tutti i tipi parati, dal moltiplicatore più alto su `to`; a parità l'ordine di TYPES. */
  types: TypeName[];
}

export interface Core {
  /** 2 o 3 nomi di battaglia; nel trio l'ordine del ciclo è members[0]→[1]→[2]→[0]. */
  members: string[];
  sides: CoreSide[];
  /** Per membro, i suoi tipi (inglese) che parano almeno un tipo del core, nell'ordine dei tipi del membro. */
  names: string[][];
  strength: number;
}

/** Tipi che `covered` subisce in modo super efficace e che `cover` resiste o annulla. */
export function parries(cover: TeamSet, covered: TeamSet): TypeName[] {
  return TYPES.filter((t) => defensiveMultiplier(t, covered) > 1 && defensiveMultiplier(t, cover) < 1);
}

/** Tipi ordinati per moltiplicatore decrescente su `covered`; sort stabile, quindi a parità resta l'ordine di TYPES. */
function sortedTypes(covered: TeamSet, types: TypeName[]): TypeName[] {
  return [...types].sort((a, b) => defensiveMultiplier(b, covered) - defensiveMultiplier(a, covered));
}

interface Side { from: number; to: number; types: TypeName[]; type: TypeName; weight: number }

/** Per tipo, chi lo regge davvero coi danni (la Coverage tipi della Difesa del voto, `heldBy`). */
export type HeldBy = Map<string, Set<string>>;
export const heldByOf = (rows: { type: string; heldBy: string[] }[]): HeldBy => new Map(rows.map(row => [row.type, new Set(row.heldBy)]));

/**
 * `held`: se c'è, un tipo parato conta solo se chi para lo regge davvero coi danni (2026-11-10, controllo 2: prima bastava
 * la tabella dei tipi e il trio lo avevano quasi tutti i team, torneo 88% con due trii, ladder 67%; così 40% e 20%),
 * e un trio deve reggere insieme almeno CORE_MIN_HELD tipi.
 */
function makeSide(team: TeamSet[], from: number, to: number, held?: HeldBy): Side {
  const types = parries(team[from], team[to]).filter(t => !held || !!held.get(t)?.has(battleName(team[from])));
  let type = types[0];
  let best = 0;
  let weight = 0;
  for (const t of types) {
    const mult = defensiveMultiplier(t, team[to]);
    weight += Math.log2(mult);
    // A parità vince il primo nell'ordine di TYPES (confronto stretto).
    if (mult > best) { best = mult; type = t; }
  }
  return { from, to, types, type, weight };
}

interface Candidate { order: number[]; sides: Side[]; strength: number }

/**
 * Un trio è un core solo se, insieme, i tre reggono davvero almeno 6 dei 18 tipi d'attacco (con `held`; 2026-11-15).
 * Esclude i core che si parano a giro un tipo a testa ma da soli non reggono quasi niente: su 428 team da torneo ne
 * toglie 4, a 9 tipi ne toglieva 44 e su 1485 partite di ladder sbagliava più che indovinare.
 */
export const CORE_MIN_HELD = 6;

const strengthOf = (sides: Side[]) => sides.reduce((sum, s) => sum + s.weight, 0);

export function teamCores(team: TeamSet[], max = 2, held?: HeldBy): Core[] {
  const present = team.map((_, i) => i).filter((i) => battleSpecies(team[i]) !== null);
  const sideCache = new Map<string, Side>();
  const side = (from: number, to: number): Side => {
    const key = `${from}>${to}`;
    let cached = sideCache.get(key);
    if (!cached) {
      cached = makeSide(team, from, to, held);
      sideCache.set(key, cached);
    }
    return cached;
  };

  const trios: Candidate[] = [];
  const pairs: Candidate[] = [];
  for (let a = 0; a < present.length; a++) {
    for (let b = a + 1; b < present.length; b++) {
      const i = present[a];
      const j = present[b];
      const ij = side(i, j);
      const ji = side(j, i);
      if (ij.types.length && ji.types.length) pairs.push({ order: [i, j], sides: [ij, ji], strength: strengthOf([ij, ji]) });
      for (let c = b + 1; c < present.length; c++) {
        const k = present[c];
        // Le due orientazioni del ciclo: i→j→k→i e i→k→j→i; tengo la migliore.
        let best: Candidate | null = null;
        for (const order of [[i, j, k], [i, k, j]]) {
          const sides = [side(order[0], order[1]), side(order[1], order[2]), side(order[2], order[0])];
          if (!sides.every((s) => s.types.length)) continue;
          const strength = strengthOf(sides);
          if (!best || strength > best.strength) best = { order, sides, strength };
        }
        // Con `held`: i tipi che almeno uno dei tre regge davvero, almeno CORE_MIN_HELD
        const heldTypes = held ? TYPES.filter(t => [i, j, k].some(m => held.get(t)?.has(battleName(team[m])))).length : TYPES.length;
        if (best && heldTypes >= CORE_MIN_HELD) trios.push(best);
      }
    }
  }

  // Dal più forte; a parità decidono i nomi, così il risultato non dipende dall'ordine dei membri
  const nameKey = (x: Candidate) => x.order.map((m) => battleName(team[m])).sort().join('/');
  const byStrength = (x: Candidate, y: Candidate) => y.strength - x.strength || nameKey(x).localeCompare(nameKey(y));
  trios.sort(byStrength);
  pairs.sort(byStrength);
  const chosen: Candidate[] = [];
  const used = new Set<number>();
  // Due trii senza membri in comune valgono più del trio più forte da solo: se ci sono, si prendono quelli
  // (prima il trio più forte poteva rubare un membro al secondo, e l'ordine dei membri cambiava il risultato)
  const disjoint = (x: Candidate, y: Candidate) => !x.order.some((m) => y.order.includes(m));
  let bestPair: [Candidate, Candidate] | null = null;
  if (max >= 2) {
    for (let x = 0; x < trios.length; x++) {
      for (let y = x + 1; y < trios.length; y++) {
        if (!disjoint(trios[x], trios[y])) continue;
        if (!bestPair || trios[x].strength + trios[y].strength > bestPair[0].strength + bestPair[1].strength) bestPair = [trios[x], trios[y]];
      }
    }
  }
  const order = bestPair ? [...bestPair, ...pairs] : [...trios, ...pairs];
  for (const cand of order) {
    if (chosen.length >= max) break;
    if (cand.order.some((m) => used.has(m))) continue;
    chosen.push(cand);
    cand.order.forEach((m) => used.add(m));
  }

  return chosen.map((cand) => {
    const members = cand.order.map((m) => battleName(team[m]));
    const names = cand.order.map((m) => {
      const mine = cand.sides.filter((s) => s.from === m).flatMap((s) => s.types);
      const speciesTypes: string[] = [...(battleSpecies(team[m])?.types ?? [])];
      const own = speciesTypes.filter((t) => mine.some((T) => effectiveness(T, [t]) < 1));
      // Para solo grazie all'abilità: ripiego sul tipo primario.
      return own.length ? own : speciesTypes.slice(0, 1);
    });
    return {
      members,
      sides: cand.sides.map((s) => ({ from: battleName(team[s.from]), to: battleName(team[s.to]), type: s.type, types: sortedTypes(team[s.to], s.types) })),
      names,
      strength: cand.strength,
    };
  });
}

/**
 * Il core difensivo del voto in singolo (2026-11-30, utente): uno solo per team.
 * - Trio: tre membri che insieme reggono davvero almeno 12 tipi su 18, con almeno metà delle loro debolezze parate da un
 *   compagno che quel tipo lo regge. Niente giro chiuso: i core da manuale (Mega Venusaur + Heatran + Quagsire) non lo
 *   chiudono, e senza il giro la regola separa i team da torneo dagli altri due o tre volte meglio (94% contro 80% dei
 *   team mescolati; col giro 100 contro 91). Ma ognuno dei tre para almeno una debolezza di un compagno (2026-12-24,
 *   utente): chi non para niente a nessuno non fa parte del core.
 * - Senza trio, una coppia: si parano a vicenda almeno un tipo a testa, reggono insieme almeno 8 tipi, metà delle
 *   debolezze parate.
 */
export const DEF_TRIO_MIN_HELD = 12;
export const DEF_PAIR_MIN_HELD = 8;
const DEF_CORE_PARRIED = 0.5;

/** `from` para a `to` questi tipi reggendoli davvero (dal più pericoloso per `to`). Solo i versi con almeno un tipo. */
interface CoreParry { from: string; to: string; types: TypeName[] }

export interface DefensiveCore {
  kind: 'trio' | 'pair';
  /** Nomi di battaglia, nell'ordine del team. */
  members: string[];
  /** Tipi che almeno uno dei membri regge davvero. */
  held: number;
  /** Quota (0–1) delle debolezze dei membri parate da un compagno: `covered / weak` (1 senza debolezze). */
  parried: number;
  /** Debolezze dei membri in tutto, e quante parate da un compagno. */
  weak: number;
  covered: number;
  /** Chi para cosa a chi (per il disegno: una freccia per verso). */
  sides: CoreParry[];
}

const EPS = 1e-9;

export function defensiveCore(team: TeamSet[], held: HeldBy): DefensiveCore | null {
  const present = team.filter(set => battleSpecies(set) !== null);
  const names = present.map(battleName);
  const holds = (i: number, type: TypeName) => !!held.get(type)?.has(names[i]);
  // Per coppia ordinata, i tipi che `from` para a `to` reggendoli davvero
  const sides = present.map((from, i) => present.map((to, j) => (i === j ? [] : parries(from, to).filter(t => holds(i, t)))));
  const weak = present.map(set => TYPES.filter(t => defensiveMultiplier(t, set) > 1));
  const study = (group: number[]) => {
    let all = 0;
    let covered = 0;
    for (const to of group) {
      for (const type of weak[to]) {
        all++;
        if (group.some(from => from !== to && sides[from][to].includes(type))) covered++;
      }
    }
    return { group, held: TYPES.filter(t => group.some(i => holds(i, t))).length, parried: all ? covered / all : 1, weak: all, covered,
      everyoneParries: group.every(from => group.some(to => to !== from && sides[from][to].length > 0)) };
  };
  type Study = ReturnType<typeof study>;
  // Il migliore: più tipi retti, poi più debolezze parate, poi i nomi (non dipende dall'ordine del team)
  const key = (x: Study) => x.group.map(i => names[i]).sort().join('/');
  const better = (a: Study, b: Study | null) => !b || a.held > b.held || (a.held === b.held && (a.parried > b.parried + EPS || (Math.abs(a.parried - b.parried) <= EPS && key(a) < key(b))));
  let trio: Study | null = null;
  let pair: Study | null = null;
  for (let a = 0; a < present.length; a++) {
    for (let b = a + 1; b < present.length; b++) {
      const two = study([a, b]);
      if (sides[a][b].length && sides[b][a].length && two.held >= DEF_PAIR_MIN_HELD && two.parried >= DEF_CORE_PARRIED - EPS && better(two, pair)) pair = two;
      for (let c = b + 1; c < present.length; c++) {
        const three = study([a, b, c]);
        if (three.everyoneParries && three.held >= DEF_TRIO_MIN_HELD && three.parried >= DEF_CORE_PARRIED - EPS && better(three, trio)) trio = three;
      }
    }
  }
  const found = trio ?? pair;
  if (!found) return null;
  const parrySides = found.group.flatMap(from => found.group.filter(to => to !== from && sides[from][to].length)
    .map(to => ({ from: names[from], to: names[to], types: sortedTypes(present[to], sides[from][to]) })));
  return { kind: trio ? 'trio' : 'pair', members: found.group.map(i => names[i]), held: found.held, parried: found.parried, weak: found.weak, covered: found.covered, sides: parrySides };
}

/**
 * Il core offensivo del voto in singolo (2026-11-30, utente): uno solo, da due. Un membro "gestisce" un tipo se manda KO
 * in due colpi il bersaglio di quel tipo dell'Offesa (la giocata del voto senza danza né Tera/Z; anche chi non ha il ruolo d'attacco) e non
 * gli è debole; i tipi che non gestisce lo "fermano". È un core quando ognuno gestisce almeno il 40% dei tipi che fermano
 * l'altro (OFF_CORE_COVER) e almeno uno dei due è un attaccante: due muri non sono un core offensivo. Sui tipi e non sul meta, come il core difensivo; riconosce le coppie da manuale di Smogon (Keldeo + Mega
 * Metagross, Mega Gallade + Diggersby).
 * 2026-12-24 (utente): dal 50 al 40%. Col 50 restavano fuori coppie di attaccanti forti, fermati da pochi tipi (Mega
 * Lopunny + Raging Bolt battono insieme 14 tipi su 18); lo hanno 194 team da torneo su 205, prima 175.
 */
export const OFF_CORE_COVER = 0.4;

/** Un verso del core offensivo: i tipi che fermano `to`, e quelli fra questi che `from` attacca (gestisce). */
interface OffenseWay { from: string; to: string; stops: TypeName[]; attacks: TypeName[] }

export interface OffensiveCore {
  members: string[];
  /** La più bassa delle due quote: quanti dei tipi che fermano uno li gestisce l'altro (0–1). */
  cover: number;
  /** I due versi, nell'ordine di `members`: il primo attacca per il secondo, poi il contrario. */
  ways: [OffenseWay, OffenseWay];
}

/** Per ogni membro, tipo per tipo: lo "gestisce" se lo manda KO in due colpi (giocata base) e non gli è debole. */
export const handledTypes = (present: TeamSet[], offense: TypeKos): boolean[][] =>
  present.map((set, k) => offense.members[k].hits.map(hit => hit.ko.base !== null && defensiveMultiplier(hit.label as TypeName, set) <= 1));

/** `attackers`: per ogni set del team, se il suo ruolo principale è l'attacco. Vuoto se i membri dell'Offesa non combaciano con le specie riconosciute. */
export function offensiveCore(team: TeamSet[], offense: TypeKos, attackers: boolean[]): OffensiveCore | null {
  const present = team.filter(set => battleSpecies(set) !== null);
  if (offense.members.length !== present.length) return null;
  const handles = handledTypes(present, offense);
  const attacks = attackers.filter((_, i) => battleSpecies(team[i]) !== null);
  const share = (x: boolean[], y: boolean[]) => {
    const stopped = x.filter(v => !v).length;
    return stopped ? x.filter((v, i) => !v && y[i]).length / stopped : 1;
  };
  let best: { a: number; b: number; cover: number } | null = null;
  const key = (x: { a: number; b: number }) => [battleName(present[x.a]), battleName(present[x.b])].sort().join('/');
  for (let a = 0; a < present.length; a++) {
    for (let b = a + 1; b < present.length; b++) {
      if (!attacks[a] && !attacks[b]) continue;
      const cover = Math.min(share(handles[a], handles[b]), share(handles[b], handles[a]));
      if (cover < OFF_CORE_COVER - EPS) continue;
      const cand = { a, b, cover };
      if (!best || cover > best.cover + EPS || (Math.abs(cover - best.cover) <= EPS && key(cand) < key(best))) best = cand;
    }
  }
  if (!best) return null;
  const labels = offense.members[0].hits.map(hit => hit.label as TypeName);
  const way = (from: number, to: number): OffenseWay => {
    const stops = labels.filter((_, i) => !handles[to][i]);
    return { from: battleName(present[from]), to: battleName(present[to]), stops, attacks: stops.filter(t => handles[from][labels.indexOf(t)]) };
  };
  return { members: [battleName(present[best.a]), battleName(present[best.b])], cover: best.cover, ways: [way(best.a, best.b), way(best.b, best.a)] };
}
