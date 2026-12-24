import { parries, type HeldBy } from './cores';
import { battleName, battleSpecies, toID } from './dex';
import type { TeamDefense } from './defense';
import type { TeamOffense } from './offense';
import type { TeamRoles } from './rolesArea';
import { PIVOT_MOVES } from './roles';
import type { TeamSet } from './sets';
import type { TeamSpeed } from './speedArea';
import { defensiveMultiplier, TYPES } from './types';

/**
 * Bonus "pivot rispettato" (2026-11-21, utente): una mossa pivot da sola non vale niente, vale se il team la sfrutta.
 * - Pivot lento: regge il colpo, poi esce e fa entrare un attaccante forte senza danni. In singolo (2026-12-24, utente)
 *   regge almeno un terzo dei colpi sui 18 tipi, e l'attaccante non deve essere fragile: prima Slowking-Galar valeva 5
 *   volte su 34 nei team da torneo, ora 33. In doppio resta la regola di prima (robusto sul meta + attaccante fragile).
 * - Ingresso sicuro (pivot veloce o di mezzo, cioè non lento; utente 2026-11-21): per ogni sua debolezza di tipo c'è
 *   un compagno che entra e para il colpo; in singolo deve anche resistere a quel tipo o esserne immune (2026-12-24). Un pivot di mezzo non "regge il colpo": gli vale solo l'ingresso sicuro.
 * Sul banco (National Dex OU) il pivot semplice ce l'hanno l'83% dei team da torneo e l'87% dei medi: non distingue.
 * Quello sfruttato sì: torneo 68%, buono 39%, medio 50%, brutto 11%. Provato e scartato: l'ingresso sicuro anche ai
 * pivot lenti (un muro con U-turn ha poche debolezze, quasi sempre coperte): 75 / 74 / 82 / 24, i medi sopra il torneo.
 */
export const PIVOT_POINTS = 1;
/**
 * Lento: supera da solo meno di questa quota del gruppo della Velocità (Teleport, a priorità −6, è sempre lento).
 * In singolo metà (2026-12-24, utente): sotto, di solito prende il colpo lui e poi esce; sopra esce prima e lo prende chi
 * entra. Col 35% Zapdos e Pecharunt si giudicavano da veloci. In doppio resta 35%.
 */
export const PIVOT_SLOW_BELOW = { singles: 0.5, doubles: 0.35 };
/** Regge il colpo (singolo): almeno questa quota dei colpi sui 18 tipi. */
const PIVOT_HOLDS = 100 / 3;
/** Attaccante forte: l'Offesa del membro da cui un ingresso senza danni vale la pena. */
const STRONG_OFFENSE = 61;
/** Difensivo (doppio): regge almeno un terzo delle minacce del meta (senza meta: dei colpi di tipo). */
const PIVOT_STURDY = { meta: 33, types: 43 };
/** Attaccante fragile (doppio): attacca forte e regge meno di un colpo su sei del meta (senza meta: dei tipi). */
const FRAGILE_HOLD = { meta: 17, types: 19 };



interface PivotLink {
  /** 'slow': lento, regge il colpo e fa entrare un attaccante; 'cover': non lento, i compagni parano ogni sua debolezza (ingresso sicuro). */
  kind: 'slow' | 'cover';
  /** Chi ha la mossa pivot e la mossa. */
  pivot: string;
  move: string;
  /** 'slow': gli attaccanti che fa entrare. 'cover': i compagni che parano le sue debolezze (i meno possibili). */
  partners: string[];
}

export interface PivotParts {
  offense: TeamOffense;
  defense: TeamDefense;
  speed: TeamSpeed;
  roles: TeamRoles;
}

/** I nomi che bastano a coprire ogni lista: ogni volta chi ne copre di più fra quelle rimaste (a pari, il primo del team). */
function fewest(lists: { name: string }[][]): string[] {
  const picked: string[] = [];
  let open = lists;
  while (open.length) {
    const names = [...new Set(open.flat().map(x => x.name))];
    const count = (name: string) => open.filter(list => list.some(x => x.name === name)).length;
    const best = names.reduce((a, b) => (count(b) > count(a) ? b : a));
    picked.push(best);
    open = open.filter(list => !list.some(x => x.name === best));
  }
  return picked;
}

/** I legami pivot del team, prima i lenti e difensivi, poi gli ingressi sicuri (nell'ordine del team). Vuoto se le liste dei membri non combaciano. */
export function pivotLinks(team: TeamSet[], { offense, defense, speed, roles }: PivotParts, doubles = false): PivotLink[] {
  // Offesa, Difesa e Velocità hanno un membro per ogni specie riconosciuta, nell'ordine del team; i Ruoli uno per ogni set
  const known = team.map((set, index) => ({ set, index })).filter(x => !!battleSpecies(x.set));
  const n = known.length;
  if (!n || offense.members.length !== n || defense.members.length !== n || defense.typed.length !== n || speed.members.length !== n || roles.members.length !== team.length) return [];
  const members = known.map(({ set, index }, k) => {
    const def = defense.members[k];
    const usesMeta = def.metaHold !== null;
    const hold = def.metaHold ?? def.hold;
    const moves = set.moves.map(toID);
    const strong = roles.members[index].primary === 'attack' && offense.members[k].value >= STRONG_OFFENSE;
    return {
      set, k, name: battleName(set),
      move: set.moves.find(m => PIVOT_MOVES.has(toID(m))) ?? null,
      teleport: moves.includes('teleport'),
      speed: speed.members[k].raw,
      sturdy: doubles ? hold >= (usesMeta ? PIVOT_STURDY.meta : PIVOT_STURDY.types) : def.hold >= PIVOT_HOLDS,
      // Chi ci guadagna a entrare senza danni
      incoming: strong && (!doubles || hold <= (usesMeta ? FRAGILE_HOLD.meta : FRAGILE_HOLD.types)),
    };
  });
  const slow: PivotLink[] = [];
  const cover: PivotLink[] = [];
  for (const m of members) {
    if (!m.move) continue;
    const others = members.filter(x => x !== m);
    // Lento: vale solo se regge il colpo e c'è un attaccante da far entrare
    if (m.teleport || m.speed < (doubles ? PIVOT_SLOW_BELOW.doubles : PIVOT_SLOW_BELOW.singles)) {
      const incoming = others.filter(x => x.incoming);
      if (m.sturdy && incoming.length) slow.push({ kind: 'slow', pivot: m.name, move: m.move, partners: incoming.map(x => x.name) });
      continue;
    }
    // Veloce o di mezzo, ingresso sicuro: ogni debolezza di tipo ha un compagno che la para (resta in piedi dopo
    // tre colpi sul lato peggiore) e in singolo resiste a quel tipo o ne è immune
    const weak = TYPES.map((type, i) => ({ type, i })).filter(({ type }) => defensiveMultiplier(type, m.set) > 1);
    const blockers = weak.map(({ type, i }) => others.filter(x => defense.typed[x.k].cells[i]?.band === 'four' && (doubles || defensiveMultiplier(type, x.set) < 1)));
    if (weak.length && blockers.every(list => list.length)) cover.push({ kind: 'cover', pivot: m.name, move: m.move, partners: fewest(blockers) });
  }
  return [...slow, ...cover];
}

/**
 * Pivot a catena (2026-11-30, utente): due membri con una mossa pivot che si parano a vicenda almeno un tipo, reggendolo
 * davvero. Uno esce e l'altro entra sul colpo, e viceversa. +1 in più a "Pivot sfruttato". Fra i team da torneo lo ha il
 * 28% (i Balance il 41%), fra gli stessi set mescolati a caso il 18%.
 * In singolo (2026-12-24, utente) la regola è usedPivotChain; questa resta per il doppio.
 */
export const PIVOT_CHAIN_POINTS = 1;
const CHAIN_MOVES = new Set([...PIVOT_MOVES, 'batonpass']);

export interface PivotChain { members: string[] }

export function pivotChain(team: TeamSet[], held: HeldBy): PivotChain | null {
  const pivots = team.filter(set => !!battleSpecies(set) && set.moves.some(m => CHAIN_MOVES.has(toID(m))));
  const side = (from: TeamSet, to: TeamSet) => parries(from, to).filter(t => held.get(t)?.has(battleName(from))).length;
  let best: { members: string[]; least: number; together: number } | null = null;
  for (let a = 0; a < pivots.length; a++) {
    for (let b = a + 1; b < pivots.length; b++) {
      const ab = side(pivots[a], pivots[b]);
      const ba = side(pivots[b], pivots[a]);
      if (!ab || !ba) continue;
      // La coppia che si para di più; a parità quella che regge più tipi insieme
      const names = [battleName(pivots[a]), battleName(pivots[b])];
      const together = TYPES.filter(t => names.some(name => held.get(t)?.has(name))).length;
      const least = Math.min(ab, ba);
      if (!best || least > best.least || (least === best.least && together > best.together)) best = { members: names, least, together };
    }
  }
  return best ? { members: best.members } : null;
}

/**
 * Pivot a catena in singolo (2026-12-24, utente): due pivot tutti e due sfruttati (`links`, da pivotLinks) e almeno uno
 * para un colpo all'altro. Dal primo si passa al secondo in sicurezza, e il secondo serve a sua volta. Prima dovevano
 * pararsi a vicenda: Slowking-Galar + Tornadus, la coppia di pivot più comune nei tornei, non valeva mai. Fra chi ha due
 * pivot la prende l'86% dei team da torneo e il 52-69% degli altri (prima 50% e 36-53%).
 */
export function usedPivotChain(team: TeamSet[], links: PivotLink[], held: HeldBy): PivotChain | null {
  const pivots = links.flatMap(link => team.filter(set => !!battleSpecies(set) && battleName(set) === link.pivot).slice(0, 1));
  const side = (from: TeamSet, to: TeamSet) => parries(from, to).filter(t => held.get(t)?.has(battleName(from))).length;
  let best: { members: string[]; parried: number } | null = null;
  for (let a = 0; a < pivots.length; a++) {
    for (let b = a + 1; b < pivots.length; b++) {
      const parried = side(pivots[a], pivots[b]) + side(pivots[b], pivots[a]);
      // La coppia che si para di più; a parità la prima
      if (parried && (!best || parried > best.parried)) best = { members: [battleName(pivots[a]), battleName(pivots[b])], parried };
    }
  }
  return best && { members: best.members };
}
