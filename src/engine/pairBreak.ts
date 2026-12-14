import { metaThreats } from './attackers';
import { LOST_FOR_ZERO, type BreakRoute, type BreakRow, type BreakStep, type TeamBreakthrough } from './breakthrough';
import { setKey } from './damage';
import type { EngineData } from './data';
import { battleSpecies } from './dex';
import { metaPairs } from './metaPairs';
import { clash, clashPlans, playClash, type ClashResult, type ClashSetup, type PairLog } from './pairClash';
import { LOST_FREE, wonderOf } from './clashRules';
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
 * Membri persi che non costano niente: la stessa franchigia del singolo (2026-12-13, utente). Nel singolo paga il colpo
 * d'entrata e le rocce; qui i colpi che arrivano comunque da due attaccanti insieme. Sul banco (semi 31337/4242) il Meta
 * dei team veri va da 65,9 a 77,2 e il voto da 77,2 a 81,2 (singolo ~80/82); vero>mescolato 63,1/62,4% → 64,9/64,0%.
 */
export const PAIR_LOST_FREE = LOST_FREE;
/**
 * Le regole dello scontro del Meta (regola B, 2026-12-10, utente; sul sito dal 2026-12-14, con lo scontro più veloce e
 * il Meta del doppio calcolato in sottofondo): chi dei nostri cade viene sostituito dalla panchina;
 * la riserva del meta (un altro compagno frequente) sostituisce il compagno della minaccia finché lei è in piedi; caduta
 * la minaccia si finisce il turno in corso; la vita che il compagno toglie ai nostri pesa metà nei membri persi.
 * Sul banco si spegne con REGOLA_B=0; ognuna a parte con PANCHINA=0|1, RISERVA=0|compagno|1 (1: al posto del primo che
 * cade), DOPO=n (0: finisce il turno; vuoto: niente turni in più), COMPAGNO=x.
 */
const env0 = (name: string): string | undefined => (typeof process !== 'undefined' ? process.env?.[name] : undefined);
const RULE_B = env0('REGOLA_B') !== '0';
const BENCH = RULE_B ? env0('PANCHINA') !== '0' : env0('PANCHINA') === '1';
const FOE_BENCH_ENV = env0('RISERVA') ?? (RULE_B ? 'compagno' : '0');
const FOE_BENCH = FOE_BENCH_ENV !== '0';
const FOE_BENCH_FOR = FOE_BENCH_ENV === '1' ? 'first' as const : 'partner' as const;
const AFTER_ENV = env0('DOPO');
const AFTER = AFTER_ENV === undefined ? (RULE_B ? 0 : undefined) : AFTER_ENV === '' ? undefined : +AFTER_ENV;
const MATE_ENV = env0('COMPAGNO');
const MATE = MATE_ENV === undefined ? (RULE_B ? 0.5 : undefined) : MATE_ENV === '' ? undefined : +MATE_ENV;
/**
 * Il voto contro una coppia del meta (2026-12-11, utente): 70% la prima coppia, 30% una seconda coppia senza membri in
 * comune con la prima. Come le tre strade del singolo sono tre risposte diverse, qui sono due risposte indipendenti
 * (4 membri): lo stesso membro con due compagni resta una risposta sola. Sul banco vale quanto il 70/20/10 di prima.
 */
export const PAIR_ROUTE_WEIGHTS = { first: 0.7, second: 0.3 } as const;

const env = env0;
/** Gli aiuti come azioni dentro lo scontro (Fake Out, Follow Me, Tailwind, Trick Room). */
export const PAIR_HELPS = true;
/** Solo per le misure sul banco: PAIR_HELPS=0|1. */
const HELPS = env('PAIR_HELPS') ? env('PAIR_HELPS') === '1' : PAIR_HELPS;

/** Il punteggio dai membri persi: 100 fino a PAIR_LOST_FREE, 0 da LOST_FOR_ZERO, in mezzo in linea. */
export const pairScore = (lost: number): number => 100 * (1 - Math.min(1, Math.max(0, lost - PAIR_LOST_FREE) / (LOST_FOR_ZERO - PAIR_LOST_FREE)));

/** Il voto contro una coppia del meta dai membri persi di ogni coppia del team (`a`, `b`: i posti dei due membri): le due coppie separate che rendono di più. */
export function pairRouteScore(pairs: { a: number; b: number; lost: number }[]): number {
  return pairPick(pairs).score;
}

/**
 * Le due coppie che fanno il voto (quelle della scheda): la prima e la seconda senza membri in comune che insieme
 * rendono di più. `first` null se nessuna coppia la ferma, `second` null se nessun'altra coppia separata la ferma.
 */
export function pairPick<P extends { a: number; b: number; lost: number }>(pairs: P[]): { first: P | null; second: P | null; score: number } {
  const { first, second } = PAIR_ROUTE_WEIGHTS;
  const scores = pairs.map(p => pairScore(p.lost));
  let top = 0, best = -1, other = -1;
  pairs.forEach((p, i) => {
    let k2 = -1;
    pairs.forEach((q, k) => { if (k !== i && q.a !== p.a && q.a !== p.b && q.b !== p.a && q.b !== p.b && (k2 < 0 || scores[k] > scores[k2])) k2 = k; });
    const value = first * scores[i] + second * (k2 < 0 ? 0 : scores[k2]);
    if (value > top) { top = value; best = i; other = k2; }
  });
  const stops = (k: number) => k >= 0 && scores[k] > 0;
  return { first: stops(best) ? pairs[best] : null, second: stops(other) ? pairs[other] : null, score: top };
}

/** Una coppia del team contro una coppia del meta. */
export interface PairPlay {
  a: number; b: number; lost: number;
  /** Chi la manda KO (posto nel team): uno dei due, o chi è entrato dalla panchina; null se non la ferma un colpo nostro. */
  closer: number | null;
  /** La vita alla fine di chi è nei due posti (di `a` e `b`, o di chi è entrato al loro posto). */
  hp: [number, number];
  /** Chi è entrato dalla panchina al posto di `a` e di `b` (2026-12-14, regola B), se qualcuno è entrato. */
  enter?: [PairEnter | null, PairEnter | null];
}
/** Il nuovo arrivato in un posto: chi è (posto nel team), il turno in cui entra; chi c'era è caduto (`ko`) o uscito al turno `out`. */
export interface PairEnter { member: number; turn: number; ko: boolean; out: number }
/** Un posto in campo di una coppia: chi parte, chi c'è alla fine (lo stesso se nessuno è entrato), la sua vita, l'arrivo. */
export interface PairSeat { start: number; end: number; hp: number; enter: PairEnter | null }
/** I due posti in campo di una coppia. */
export const seatsOf = (p: PairPlay): [PairSeat, PairSeat] => [
  { start: p.a, end: p.enter?.[0]?.member ?? p.a, hp: p.hp[0], enter: p.enter?.[0] ?? null },
  { start: p.b, end: p.enter?.[1]?.member ?? p.b, hp: p.hp[1], enter: p.enter?.[1] ?? null },
];
/** Il posto di chi la manda KO (se non la chiude un colpo nostro, il primo). */
export const closerSeat = (p: PairPlay): 0 | 1 => (p.closer !== null && seatsOf(p)[1].end === p.closer && seatsOf(p)[0].end !== p.closer ? 1 : 0);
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
    const seats = seatsOf(play);
    const at = closerSeat(play);
    const closer = seats[at].end, mate = seats[1 - at];
    if (routes.some(r => r.member === closer)) continue;
    const mateStep: BreakStep = { species: names[mate.end], result: mate.hp > 0 ? 'ally' : 'ko', hp: mate.hp, cost: 1 - mate.hp, entry: 'front' };
    const closerStep: BreakStep = { species: names[closer], result: 'closes', hp: seats[at].hp, cost: 1 - seats[at].hp, entry: 'front' };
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
/** Lo scontro della coppia `a`+`b` del team contro la minaccia e il compagno, con le regole del Meta (panchina, riserva…). */
function pairSetup(known: TeamSet[], a: number, b: number, set: TeamSet, partner: TeamSet | null, foeBench: TeamSet | null, tera: boolean, wonder: ReturnType<typeof wonderOf>): ClashSetup {
  const bench = BENCH ? known.filter((_, q) => q !== a && q !== b) : [];
  return { mine: [known[a], known[b]], foes: [set, partner], helps: HELPS, tera, wonder, ...(bench.length ? { bench } : {}), ...(foeBench ? { foeBench, foeBenchFor: FOE_BENCH_FOR } : {}), ...(AFTER !== undefined ? { after: AFTER } : {}), ...(MATE !== undefined ? { mateWeight: MATE } : {}) };
}

/**
 * La prova del Meta in doppio contro le minacce e i loro compagni; null senza meta o senza membri conosciuti. Con `only`
 * solo quelle minacce (i loro numeri, in quell'ordine): così la prova si divide fra i calcoli in sottofondo (2026-12-14).
 */
export function teamPairBreakthrough(team: TeamSet[], data: EngineData, only?: readonly number[]): TeamBreakthrough | null {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!threats.length || !known.length) return null;
  const meta = metaPairs(data);
  const weight = 1 / threats.length;
  let played = clashCache.get(threats);
  if (!played) { played = new Map(); clashCache.set(threats, played); }
  const keys = known.map(setId);
  const slotOf = new Map(keys.map((key, q) => [key, q]));
  // Le regole del singolo che dipendono dal formato: la Tera del meta, Wonder Guard coi set della minaccia
  const tera = teraAllowed({ ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' });
  const wonder = wonderOf(data);
  const picked = only ?? threats.map((_, i) => i);
  const rows = picked.map((i): BreakRow => {
    const { set } = threats[i];
    const pairs = meta[i].map((pair, k): PairRow => {
      const plays: PairPlay[] = [];
      // La riserva del meta: il compagno più frequente della minaccia che non è già in campo
      const foeBench = FOE_BENCH ? meta[i].find((_, q) => q !== k)?.partner ?? null : null;
      for (let a = 0; a < known.length; a++) {
        for (let b = a + 1; b < known.length; b++) {
          const id = `${i}|${k}|${HELPS ? 1 : 0}|${keys[a]}|${keys[b]}${BENCH ? `|${keys.filter((_, q) => q !== a && q !== b).sort().join(',')}` : ''}|${foeBench ? FOE_BENCH_FOR : 0}|${AFTER ?? ''}|${MATE ?? ''}`;
          let r = played!.get(id);
          if (!r) {
            r = clash(pairSetup(known, a, b, set, pair.partner, foeBench, tera, wonder));
            if (played!.size >= CLASH_LIMIT) played!.clear();
            played!.set(id, r);
          }
          // Chi è entrato dalla panchina, come posto nel team (dal contenuto del set: lo scontro può venire da un team uguale)
          const entry = (k: 0 | 1): PairEnter | null => {
            const e = r!.enter?.[k];
            const member = e ? slotOf.get(setId(e.set)) : undefined;
            return e && member !== undefined ? { member, turn: e.turn, ko: e.ko, out: e.out } : null;
          };
          const enter: [PairEnter | null, PairEnter | null] = [entry(0), entry(1)];
          const ends = [enter[0]?.member ?? a, enter[1]?.member ?? b];
          plays.push({ a, b, lost: r.lost, closer: r.closer === null ? null : ends[r.closer], hp: r.hp, ...(enter[0] || enter[1] ? { enter } : {}) });
        }
      }
      plays.sort((x, y) => x.lost - y.lost);
      return { partner: pair.partner ? nameOf(pair.partner) : null, weight: pair.weight, score: pairRouteScore(plays), pairs: plays };
    });
    const score = pairs.reduce((acc, p) => acc + p.weight * p.score, 0);
    // Le strade della scheda: contro il primo compagno (dal più frequente) contro cui almeno una coppia la ferma
    const shown = shownPair(pairs);
    const routes = shown ? pairRoutes(shown, known.map(nameOf)) : [];
    // I membri persi si ricavano dal voto: 2 (senza risposta) solo quando nessuna coppia la ferma contro nessun compagno
    const lost = LOST_FOR_ZERO * (1 - score / 100);
    return { species: set.species, set, weight, lost, score, steps: routes[0]?.steps ?? [], front: [], routes, ...(shown?.partner ? { partner: shown.partner } : {}), pairs };
  });
  const result: TeamBreakthrough = { value: rows.length ? rows.reduce((acc, row) => acc + row.score, 0) / rows.length : 0, rows };
  return result;
}

/**
 * Il diario a quattro di una carta della scheda (2026-12-14, solo da mostrare, mai nel voto): rigioca lo scontro della
 * coppia `a`+`b` del team contro la minaccia `species` e il compagno `partner` (null: da sola), coi piani scelti dal
 * Meta. Null se la minaccia o il compagno non ci sono più nel meta. `result`: com'è finita (uguale al Meta).
 */
export function pairPlayLog(team: TeamSet[], data: EngineData, species: string, partner: string | null, a: number, b: number): { log: PairLog; result: ClashResult } | null {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  const i = threats.findIndex(x => x.set.species === species);
  if (i < 0 || !known[a] || !known[b]) return null;
  const mates = metaPairs(data)[i];
  const k = mates.findIndex(p => (p.partner ? nameOf(p.partner) : null) === partner);
  if (k < 0) return null;
  const foeBench = FOE_BENCH ? mates.find((_, q) => q !== k)?.partner ?? null : null;
  const setup = pairSetup(known, a, b, threats[i].set, mates[k].partner, foeBench, teraAllowed({ ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' }), wonderOf(data));
  const plans = clashPlans(clash(setup));
  if (!plans) return null;
  const log: PairLog = { events: [], start: [] };
  const result = playClash(setup, plans[0], plans[1], { pairLog: log });
  return { log, result };
}
