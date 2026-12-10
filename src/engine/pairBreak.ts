import { metaThreats } from './attackers';
import { LOST_FOR_ZERO, type BreakRoute, type BreakRow, type BreakStep, type TeamBreakthrough } from './breakthrough';
import { setKey } from './damage';
import type { EngineData } from './data';
import { battleSpecies } from './dex';
import { metaPairs } from './metaPairs';
import { clash, type ClashResult } from './pairClash';
import { wonderOf } from './clashRules';
import { DEFAULT_FORMAT } from './format';
import { teraAllowed } from './formats';
import type { TeamSet } from './sets';

/**
 * Il Meta del doppio (2026-12-06, utente): ogni minaccia gioca con ognuno dei suoi compagni più frequenti (metaPairs)
 * contro tutte le coppie del team (pairClash); conta quanto costa fermarla alla coppia migliore, con un premio per chi
 * ha più coppie che ci riescono. Stessa forma della prova del singolo (TeamBreakthrough): voto, malus, Coaching e
 * schermate leggono gli stessi campi.
 */

/**
 * Membri persi che non costano niente. Nel singolo c'è una franchigia perché chi la ferma entra sotto un colpo e paga le
 * rocce; qui i quattro sono già in campo e le rocce non ci sono: si parte da zero, da regolare sul banco.
 */
export const PAIR_LOST_FREE = 0;
/** Prova (2026-12-09): chi cade viene sostituito dalla panchina. */
const BENCH = typeof process !== 'undefined' && process.env?.PANCHINA === '1';
/** Il voto contro una coppia del meta: 70% la miglior coppia del team, 20% la seconda, 10% la terza. */
export const PAIR_ROUTE_WEIGHTS = { best: 0.7, second: 0.2, third: 0.1 } as const;
/**
 * 'best': il 70% alla miglior coppia. 'members': il 70% alla media, sui membri, della miglior coppia che contiene quel
 * membro (più vicino al singolo, dove conta chi è già in campo); il 20% e il 10% alla seconda e alla terza coppia.
 */
export type RouteMode = 'best' | 'members';

const env = (name: string): string | undefined => (typeof process !== 'undefined' ? process.env?.[name] : undefined);
/** Solo per le misure sul banco: PAIR_ROUTE_MODE=members, PAIR_HELPS=0|1. */
const DEFAULT_MODE: RouteMode = env('PAIR_ROUTE_MODE') === 'members' ? 'members' : 'best';
/** Gli aiuti come azioni dentro lo scontro (Fake Out, Follow Me, Tailwind, Trick Room). */
export const PAIR_HELPS = true;
const HELPS = env('PAIR_HELPS') ? env('PAIR_HELPS') === '1' : PAIR_HELPS;

/** Il punteggio dai membri persi: 100 fino a PAIR_LOST_FREE, 0 da LOST_FOR_ZERO, in mezzo in linea. */
export const pairScore = (lost: number): number => 100 * (1 - Math.min(1, Math.max(0, lost - PAIR_LOST_FREE) / (LOST_FOR_ZERO - PAIR_LOST_FREE)));

/** Il voto contro una coppia del meta dai membri persi di ogni coppia del team (`a`, `b`: i posti dei due membri). */
export function pairRouteScore(pairs: { a: number; b: number; lost: number }[], members: number, mode: RouteMode = 'best'): number {
  const scores = pairs.map(p => pairScore(p.lost)).sort((x, y) => y - x);
  const { best, second, third } = PAIR_ROUTE_WEIGHTS;
  let top = scores[0] ?? 0;
  if (mode === 'members' && members > 0) {
    let total = 0;
    for (let k = 0; k < members; k++) total += Math.max(0, ...pairs.filter(p => p.a === k || p.b === k).map(p => pairScore(p.lost)));
    top = total / members;
  }
  return best * top + second * (scores[1] ?? 0) + third * (scores[2] ?? 0);
}

/** Una coppia del team contro una coppia del meta. */
export interface PairPlay { a: number; b: number; lost: number; closer: number | null; hp: [number, number] }
/** Contro una coppia del meta: il compagno della minaccia, il suo peso, il voto, e le coppie del team dalla migliore. */
export interface PairRow { partner: string | null; weight: number; score: number; pairs: PairPlay[] }

/** Il compagno della minaccia da mostrare: il primo (dal più frequente) contro cui almeno una coppia del team la ferma. */
export const shownPair = (pairs: PairRow[]): PairRow | undefined => pairs.find(p => (p.pairs[0]?.lost ?? LOST_FOR_ZERO) < LOST_FOR_ZERO);

/**
 * Le strade contro un compagno della minaccia: per ogni membro che la chiude la sua coppia migliore, dalla più economica.
 * Se la minaccia cade senza un colpo nostro (il Terremoto del suo compagno), la chiude per convenzione il primo della coppia.
 */
export function pairRoutes(pair: PairRow, names: string[]): BreakRoute[] {
  const routes: BreakRoute[] = [];
  for (const play of pair.pairs) {
    if (play.lost >= LOST_FOR_ZERO) continue;
    const closer = play.closer ?? play.a;
    if (routes.some(r => r.member === closer)) continue;
    const mate = closer === play.a ? play.b : play.a;
    const hpOf = (k: number) => (k === play.a ? play.hp[0] : play.hp[1]);
    const mateStep: BreakStep = { species: names[mate], result: hpOf(mate) > 0 ? 'ally' : 'ko', hp: hpOf(mate), cost: 1 - hpOf(mate), entry: 'front' };
    const closerStep: BreakStep = { species: names[closer], result: 'closes', hp: hpOf(closer), cost: 1 - hpOf(closer), entry: 'front' };
    routes.push({ member: closer, species: names[closer], lost: play.lost, steps: [mateStep, closerStep], options: [] });
  }
  return routes;
}

/**
 * Gli scontri già giocati, per coppia del team e coppia del meta: due team che differiscono di un membro (i cambi del
 * Coaching) hanno in comune 10 coppie su 15, che così non si rigiocano.
 */
const CLASH_LIMIT = 50_000;
/** Ogni set col suo numero: le chiavi degli scontri restano corte. */
const setIds = new Map<string, number>();
let nextSetId = 0;
const setId = (set: TeamSet): number => {
  const key = setKey(set);
  let id = setIds.get(key);
  // I numeri non si riusano mai: svuotare l'elenco non confonde gli scontri già in memoria
  if (id === undefined) { if (setIds.size >= 20_000) setIds.clear(); id = nextSetId++; setIds.set(key, id); }
  return id;
};
const clashCache = new WeakMap<object, Map<string, ClashResult>>();
const nameOf = (set: TeamSet) => battleSpecies(set)?.name ?? set.species;

/** La prova del Meta in doppio contro le minacce e i loro compagni; null senza meta o senza membri conosciuti. */
export function teamPairBreakthrough(team: TeamSet[], data: EngineData, mode: RouteMode = DEFAULT_MODE): TeamBreakthrough | null {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!threats.length || !known.length) return null;
  const meta = metaPairs(data);
  const weight = 1 / threats.length;
  let played = clashCache.get(threats);
  if (!played) { played = new Map(); clashCache.set(threats, played); }
  const keys = known.map(setId);
  // Le regole del singolo che dipendono dal formato: la Tera del meta, Wonder Guard coi set della minaccia
  const tera = teraAllowed({ ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' });
  const wonder = wonderOf(data);
  const rows = threats.map(({ set }, i): BreakRow => {
    const pairs = meta[i].map((pair, k): PairRow => {
      const plays: PairPlay[] = [];
      for (let a = 0; a < known.length; a++) {
        for (let b = a + 1; b < known.length; b++) {
          const bench = BENCH ? known.filter((_, q) => q !== a && q !== b) : [];
          const id = `${i}|${k}|${HELPS ? 1 : 0}|${keys[a]}|${keys[b]}${BENCH ? `|${keys.filter((_, q) => q !== a && q !== b).sort().join(',')}` : ''}`;
          let r = played!.get(id);
          if (!r) {
            r = clash({ mine: [known[a], known[b]], foes: [set, pair.partner], helps: HELPS, tera, wonder, ...(bench.length ? { bench } : {}) });
            if (played!.size >= CLASH_LIMIT) played!.clear();
            played!.set(id, r);
          }
          plays.push({ a, b, lost: r.lost, closer: r.closer === null ? null : r.closer === 0 ? a : b, hp: r.hp });
        }
      }
      plays.sort((x, y) => x.lost - y.lost);
      return { partner: pair.partner ? nameOf(pair.partner) : null, weight: pair.weight, score: pairRouteScore(plays, known.length, mode), pairs: plays };
    });
    const score = pairs.reduce((acc, p) => acc + p.weight * p.score, 0);
    // Le strade della scheda: contro il primo compagno (dal più frequente) contro cui almeno una coppia la ferma
    const shown = shownPair(pairs);
    const routes = shown ? pairRoutes(shown, known.map(nameOf)) : [];
    // I membri persi si ricavano dal voto: 2 (senza risposta) solo quando nessuna coppia la ferma contro nessun compagno
    const lost = LOST_FOR_ZERO * (1 - score / 100);
    return { species: set.species, set, weight, lost, score, steps: routes[0]?.steps ?? [], front: [], routes, ...(shown?.partner ? { partner: shown.partner } : {}), pairs };
  });
  const result: TeamBreakthrough = { value: rows.reduce((acc, row) => acc + row.score, 0) / rows.length, rows };
  return result;
}
