import { metaThreats } from './attackers';
import { breakScore, LOST_FOR_ZERO, type BreakRoute, type BreakRow, type BreakStep, type TeamBreakthrough } from './breakthrough';
import { setNumbering } from './damage';
import type { EngineData } from './data';
import { battleSpecies } from './dex';
import { metaPairs } from './metaPairs';
import { clash, clashPlans, playClash, type ClashResult, type ClashSetup, type PairLog } from './pairClash';
import { DUO_LOST_FOR_ZERO, wonderOf } from './clashRules';
import { DEFAULT_FORMAT } from './format';
import { teraAllowed } from './formats';
import type { TeamSet } from './sets';

/**
 * Il Meta del doppio: ogni minaccia gioca in coppia col suo compagno più frequente (metaPairs) contro tutte le coppie del
 * team (pairClash). Coppie vere (2026-12-17, utente): per fermarla devono cadere tutti e due. Conta quanto costa alla
 * coppia migliore, con un premio per chi ne ha una seconda. Stessa forma della prova del singolo (TeamBreakthrough):
 * voto, malus, Coaching e schermate leggono gli stessi campi.
 */

/**
 * Le regole dello scontro del Meta (regola B, 2026-12-10, utente; sul sito dal 2026-12-14, con lo scontro più veloce e
 * il Meta del doppio calcolato in sottofondo): chi dei nostri cade viene sostituito dalla panchina.
 * Sul banco e nei test di Completa team si spegne con REGOLA_B=0.
 */
const RULE_B = (typeof process !== 'undefined' ? process.env?.REGOLA_B : undefined) !== '0';
/**
 * Il conto veloce delle liste del doppio (2026-12-15, utente): lo stesso Meta senza la nostra panchina. Ogni coppia
 * si gioca una volta e vale in tutti i team: serve solo a scegliere i candidati da contare col voto vero (su 17 liste
 * di 9 team, rifatti col voto vero i primi 20 del conto veloce, i primi 5 erano sempre quelli veri). Mai nel voto.
 */
let quick = false;
export const setQuickMeta = (on: boolean) => { quick = on; };
export const isQuickMeta = () => quick;
/**
 * Il voto contro una coppia del meta (2026-12-11, utente): 70% la prima coppia, 30% una seconda coppia senza membri in
 * comune con la prima. Come le tre strade del singolo sono tre risposte diverse, qui sono due risposte indipendenti
 * (4 membri): lo stesso membro con due compagni resta una risposta sola. Sul banco vale quanto il 70/20/10 di prima.
 */
const PAIR_ROUTE_WEIGHTS = { first: 0.7, second: 0.3 } as const;


/** Il punteggio di una coppia del team dai membri persi: zero quando cadono tutti e tre (DUO_LOST_FOR_ZERO). */
export const pairScore = (lost: number): number => breakScore(lost, DUO_LOST_FOR_ZERO);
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
  /** I membri persi davvero, da mostrare (ClashResult.shownLost); `lost` è quello del voto. */
  shown?: number;
  /** Chi la manda KO (posto nel team): uno dei due, o chi è entrato dalla panchina; null se non la ferma un colpo nostro. */
  closer: number | null;
  /** La vita alla fine di chi è nei due posti (di `a` e `b`, o di chi è entrato al loro posto). */
  hp: [number, number];
  /** Chi è entrato dalla panchina al posto di `a` e di `b` (2026-12-14, regola B), se qualcuno è entrato. */
  enter?: [PairEnter | null, PairEnter | null];
}
/** Il nuovo arrivato in un posto: chi è (posto nel team), il turno in cui entra; chi c'era è caduto (`ko`) o uscito al turno `out`. */
interface PairEnter { member: number; turn: number; ko: boolean; out: number }
/** Un posto in campo di una coppia: chi parte, chi c'è alla fine (lo stesso se nessuno è entrato), la sua vita, l'arrivo. */
export interface PairSeat { start: number; end: number; hp: number; enter: PairEnter | null }
/** I due posti in campo di una coppia. */
export const seatsOf = (p: PairPlay): [PairSeat, PairSeat] => [
  { start: p.a, end: p.enter?.[0]?.member ?? p.a, hp: p.hp[0], enter: p.enter?.[0] ?? null },
  { start: p.b, end: p.enter?.[1]?.member ?? p.b, hp: p.hp[1], enter: p.enter?.[1] ?? null },
];
/** Il posto di chi la manda KO (se non la chiude un colpo nostro, il primo). */
export const closerSeat = (p: PairPlay): 0 | 1 => (p.closer !== null && seatsOf(p)[1].end === p.closer && seatsOf(p)[0].end !== p.closer ? 1 : 0);
/** Contro una coppia del meta: il compagno della minaccia e le coppie del team dalla migliore. */
export interface PairRow { partner: string | null; pairs: PairPlay[] }

/**
 * Le strade contro la minaccia e il suo compagno: per ogni membro che la chiude la sua coppia migliore, dalla più economica.
 * Se la minaccia cade senza un colpo nostro (il Terremoto del suo compagno), la chiude per convenzione il primo della coppia.
 */
export function pairRoutes(pair: PairRow, names: string[]): BreakRoute[] {
  const routes: BreakRoute[] = [];
  for (const play of pair.pairs) {
    if (play.lost >= DUO_LOST_FOR_ZERO) continue;
    const seats = seatsOf(play);
    const at = closerSeat(play);
    const closer = seats[at].end, mate = seats[1 - at];
    if (routes.some(r => r.member === closer)) continue;
    const mateStep: BreakStep = { species: names[mate.end], result: mate.hp > 0 ? 'ally' : 'ko', hp: mate.hp, cost: 1 - mate.hp, entry: 'front' };
    const closerStep: BreakStep = { species: names[closer], result: 'closes', hp: seats[at].hp, cost: 1 - seats[at].hp, entry: 'front' };
    routes.push({ member: closer, species: names[closer], lost: play.lost, ...(play.shown !== undefined ? { shown: play.shown } : {}), steps: [mateStep, closerStep], options: [] });
  }
  return routes;
}

/**
 * Gli scontri già giocati, per coppia del team e coppia del meta: due team che differiscono di un membro (i cambi del
 * Coaching) hanno in comune 10 coppie su 15, che così non si rigiocano.
 */
const CLASH_LIMIT = 50_000;
/** Ogni set col suo numero: le chiavi degli scontri restano corte. */
const setId = setNumbering(20_000);
const clashCache = new WeakMap<object, Map<string, Played>>();
/** Di uno scontro si tiene solo quello che le righe leggono: lo stato finale della minaccia e del campo occuperebbe memoria per niente. */
type Played = Pick<ClashResult, 'lost' | 'shownLost' | 'closer' | 'hp' | 'enter'>;
const playedOf = ({ lost, shownLost, closer, hp, enter }: ClashResult): Played => ({ lost, closer, hp, ...(shownLost !== undefined ? { shownLost } : {}), ...(enter ? { enter } : {}) });
const nameOf = (set: TeamSet) => battleSpecies(set)?.name ?? set.species;
/** Lo scontro della coppia `a`+`b` del team contro la minaccia e il compagno, con le regole del Meta (la nostra panchina, la coppia vera). */
function pairSetup(known: TeamSet[], a: number, b: number, set: TeamSet, partner: TeamSet | null, tera: boolean, wonder: ReturnType<typeof wonderOf>): ClashSetup {
  const bench = RULE_B && !quick ? known.filter((_, q) => q !== a && q !== b) : [];
  return { mine: [known[a], known[b]], foes: [set, partner], helps: true, duo: true, tera, wonder, ...(bench.length ? { bench } : {}) };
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
    const { partner } = meta[i];
    const plays: PairPlay[] = [];
    for (let a = 0; a < known.length; a++) {
      for (let b = a + 1; b < known.length; b++) {
        const id = `${i}|${keys[a]}|${keys[b]}${RULE_B && !quick ? `|${keys.filter((_, q) => q !== a && q !== b).sort().join(',')}` : ''}`;
        let r = played!.get(id);
        if (!r) {
          r = playedOf(clash(pairSetup(known, a, b, set, partner, tera, wonder)));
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
        plays.push({ a, b, lost: r.lost, ...(r.shownLost !== undefined ? { shown: r.shownLost } : {}), closer: r.closer === null ? null : ends[r.closer], hp: r.hp, ...(enter[0] || enter[1] ? { enter } : {}) });
      }
    }
    plays.sort((x, y) => x.lost - y.lost);
    const pair: PairRow = { partner: partner ? nameOf(partner) : null, pairs: plays };
    const score = pairRouteScore(plays);
    const routes = pairRoutes(pair, known.map(nameOf));
    // `lost` si ricava dal voto, sulla scala del singolo: LOST_FOR_ZERO (senza risposta) solo quando nessuna coppia la ferma
    const lost = LOST_FOR_ZERO * (1 - score / 100);
    return { species: set.species, set, weight, lost, score, steps: routes[0]?.steps ?? [], front: [], routes, ...(pair.partner ? { partner: pair.partner } : {}), pair };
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
  const mate = metaPairs(data)[i].partner;
  if ((mate ? nameOf(mate) : null) !== partner) return null;
  const setup = pairSetup(known, a, b, threats[i].set, mate, teraAllowed({ ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' }), wonderOf(data));
  const plans = clashPlans(clash(setup));
  if (!plans) return null;
  const log: PairLog = { events: [], start: [] };
  const result = playClash(setup, plans[0], plans[1], { pairLog: log });
  return { log, result };
}
