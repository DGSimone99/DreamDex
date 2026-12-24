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
 * - Pivot lento: regge il colpo, poi esce e fa entrare un attaccante forte senza danni. Regge almeno un terzo dei colpi
 *   sui 18 tipi, e l'attaccante non deve essere fragile (2026-12-24, utente): prima Slowking-Galar valeva 5 volte su 34
 *   nei team da torneo, ora 33.
 * - Ingresso sicuro (pivot veloce o di mezzo, cioè non lento; utente 2026-11-21): per ogni sua debolezza di tipo c'è
 *   un compagno che entra e para il colpo, e che resiste a quel tipo o ne è immune (2026-12-24). Un pivot di mezzo non "regge il colpo": gli vale solo l'ingresso sicuro.
 * Una regola sola per singolo e doppio (2026-12-24, utente).
 * Sul banco (National Dex OU) il pivot semplice ce l'hanno l'83% dei team da torneo e l'87% dei medi: non distingue.
 * Quello sfruttato sì: torneo 68%, buono 39%, medio 50%, brutto 11%. Provato e scartato: l'ingresso sicuro anche ai
 * pivot lenti (un muro con U-turn ha poche debolezze, quasi sempre coperte): 75 / 74 / 82 / 24, i medi sopra il torneo.
 */
export const PIVOT_POINTS = 1;
/**
 * Lento: supera da solo meno di questa quota del gruppo della Velocità (Teleport, a priorità −6, è sempre lento).
 * Metà (2026-12-24, utente): sotto, di solito prende il colpo lui e poi esce; sopra esce prima e lo prende chi entra. Col
 * 35% Zapdos e Pecharunt si giudicavano da veloci.
 */
export const PIVOT_SLOW_BELOW = 0.5;
/** Regge il colpo: almeno questa quota dei colpi sui 18 tipi. */
const PIVOT_HOLDS = 100 / 3;
/** Attaccante forte: l'Offesa del membro da cui un ingresso senza danni vale la pena. */
const STRONG_OFFENSE = 61;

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
export function pivotLinks(team: TeamSet[], { offense, defense, speed, roles }: PivotParts): PivotLink[] {
  // Offesa, Difesa e Velocità hanno un membro per ogni specie riconosciuta, nell'ordine del team; i Ruoli uno per ogni set
  const known = team.map((set, index) => ({ set, index })).filter(x => !!battleSpecies(x.set));
  const n = known.length;
  if (!n || offense.members.length !== n || defense.members.length !== n || defense.typed.length !== n || speed.members.length !== n || roles.members.length !== team.length) return [];
  const members = known.map(({ set, index }, k) => {
    const moves = set.moves.map(toID);
    return {
      set, k, name: battleName(set),
      move: set.moves.find(m => PIVOT_MOVES.has(toID(m))) ?? null,
      teleport: moves.includes('teleport'),
      speed: speed.members[k].raw,
      sturdy: defense.members[k].hold >= PIVOT_HOLDS,
      // Chi ci guadagna a entrare senza danni
      incoming: roles.members[index].primary === 'attack' && offense.members[k].value >= STRONG_OFFENSE,
    };
  });
  const slow: PivotLink[] = [];
  const cover: PivotLink[] = [];
  for (const m of members) {
    if (!m.move) continue;
    const others = members.filter(x => x !== m);
    // Lento: vale solo se regge il colpo e c'è un attaccante da far entrare
    if (m.teleport || m.speed < PIVOT_SLOW_BELOW) {
      const incoming = others.filter(x => x.incoming);
      if (m.sturdy && incoming.length) slow.push({ kind: 'slow', pivot: m.name, move: m.move, partners: incoming.map(x => x.name) });
      continue;
    }
    // Veloce o di mezzo, ingresso sicuro: ogni debolezza di tipo ha un compagno che la para (resta in piedi dopo
    // tre colpi sul lato peggiore) e resiste a quel tipo o ne è immune
    const weak = TYPES.map((type, i) => ({ type, i })).filter(({ type }) => defensiveMultiplier(type, m.set) > 1);
    const blockers = weak.map(({ type, i }) => others.filter(x => defense.typed[x.k].cells[i]?.band === 'four' && defensiveMultiplier(type, x.set) < 1));
    if (weak.length && blockers.every(list => list.length)) cover.push({ kind: 'cover', pivot: m.name, move: m.move, partners: fewest(blockers) });
  }
  return [...slow, ...cover];
}

/** +1 in più a "Pivot sfruttato", solo in singolo (usedPivotChain). */
export const PIVOT_CHAIN_POINTS = 1;

export interface PivotChain { members: string[] }

/**
 * Pivot a catena in singolo (2026-12-24, utente): due pivot tutti e due sfruttati (`links`, da pivotLinks) e almeno uno
 * para un colpo all'altro. Dal primo si passa al secondo in sicurezza, e il secondo serve a sua volta. Prima dovevano
 * pararsi a vicenda: Slowking-Galar + Tornadus, la coppia di pivot più comune nei tornei, non valeva mai. Fra chi ha due
 * pivot la prende l'86% dei team da torneo e il 52-69% degli altri (prima 50% e 36-53%).
 * In doppio non si dà (2026-12-24, utente): i team da torneo l'hanno meno di quelli mescolati (8% contro 12%).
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
