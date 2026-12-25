import { battleName, battleSpecies } from './dex';
import type { TeamSet } from './sets';
import { defensiveMultiplier, TYPES, weakTypes } from './types';
import type { TypeName } from './types';
import type { TypeKos } from './offense';

/** Tipi che `covered` subisce in modo super efficace e che `cover` resiste o annulla. */
export function parries(cover: TeamSet, covered: TeamSet): TypeName[] {
  return weakTypes(covered).filter(t => defensiveMultiplier(t, cover) < 1);
}

/** Tipi ordinati per moltiplicatore decrescente su `covered`; sort stabile, quindi a parità resta l'ordine di TYPES. */
function sortedTypes(covered: TeamSet, types: TypeName[]): TypeName[] {
  return [...types].sort((a, b) => defensiveMultiplier(b, covered) - defensiveMultiplier(a, covered));
}

/** Per tipo, chi lo regge davvero coi danni (la Coverage tipi della Difesa del voto, `heldBy`). */
export type HeldBy = Map<string, Set<string>>;
export const heldByOf = (rows: { type: string; heldBy: string[] }[]): HeldBy => new Map(rows.map(row => [row.type, new Set(row.heldBy)]));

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
  const weak = present.map(weakTypes);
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
