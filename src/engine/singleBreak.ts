import { onForget } from './memory';
import { metaThreats } from './attackers';
import { fieldTurns, REGENERATOR, STALL_COST, wonderOf } from './clashRules';
import { PIVOT_MOVES as PIVOTS } from './roles';
import { ownConditions } from './coverage';
import { bestHit, setKey, type ClashCondition } from './damage';
import type { EngineData } from './data';
import { hazardRemover } from './sustain';
import { battleSpecies, getMove, toID } from './dex';
import { teraAllowedIn } from './formats';
import { conditionsOf } from './teamField';
import { openingFacts, type OpeningFacts } from './clashArena';
import { plansOf } from './clashPlans';
import type { ClashResult, ClashSetup, ClashStart, FieldState, FoeState, SidePlan } from './clashTypes';
import { playClash } from './pairClash';
import {
  LOST_FOR_ZERO, openingOf, routeScore, roleOf, type BreakRoute, type BreakStep, type DuelEvent, type DuelFacts, type DuelLog, type HitRange, type MemberRole, rangeFrom, type OpeningKind, type RollRisk, type RouteOption,
} from './breakthrough';
import type { TeamSet } from './sets';

/**
 * Il Meta del singolo col motore unico (2026-12-10, utente: "praticamente identico a prima + le aggiunte"). La regia è
 * quella del singolo vecchio (breakthrough.ts, breakOf): il primo ingresso scelto al buio fra tutti i membri, chi porta il
 * campo prima di lui (fino a CARRIER_LIMIT, coi suoi turni e colpi), i pivot lenti, il membro già in campo che resta o
 * esce, chi entra dopo un KO, le strade per chi la chiude col sacrificio che la indebolisce. Ogni scontro fra un nostro e
 * la minaccia lo gioca il motore unico (pairClash.playClash), che riparte dallo stato in cui la minaccia è rimasta:
 * vita, potenziamenti, stati, strumento, Choice, e il campo coi turni che restano.
 * Il piano del nostro si sceglie sapendo il piano della minaccia (come il vecchio bestExchange): al buio solo il primo ingresso.
 */

const EPS = 1e-9;
/** I turni di ogni scontro, come EXCHANGE_TURNS del vecchio. */
const SINGLE_TURNS = 12;
const SCREEN_MOVES = ['reflect', 'lightscreen', 'auroraveil'];
/** Chi fa entrare un compagno gratis: i pivot dei ruoli e Baton Pass. */
const PIVOT_MOVES = new Set([...PIVOTS, 'batonpass']);
const PIVOT_LIMIT = 2;
const CARRIER_LIMIT = 3;

/** Dove sta la partita con la minaccia fra uno scontro e il prossimo; undefined = la minaccia appena arrivata, campo dei suoi. */
interface State { foe?: FoeState; field?: FieldState }
/** Da dove rigiocare lo scontro di un passo (per il diario e i roll della scheda Meta): fuori dal passo, così i passi restano uguali. */
interface Replay { setup: ClashSetup; mine: SidePlan; foe: SidePlan; start: ClashStart }
interface Outcome { kills: boolean; dies: boolean; dealt: number; hp: number; progress: number; state: State; replay: Replay }
type Mode = 'hit' | 'free' | 'front';

/** Il range di `damage` (il danno medio del diario) con la mossa `move` di `attacker` su `defender`. */
function hitRange(attacker: TeamSet, defender: TeamSet, move: string, damage: number): HitRange {
  if (damage <= 0 || !move) return {};
  return rangeFrom(bestHit({ ...attacker, moves: [move] }, defender, {}), damage);
}
/**
 * Chi entra a portare il campo (meteo, schermi) o a fare da pivot lento: la regia non gioca uno scontro, somma i colpi
 * che prende. Qui gli stessi addendi, per scriverne il diario.
 */
interface CarrierInfo {
  rocks: number; foeHp: number; entry: number | null; setup: string | null; move: string; faster: boolean; set: TeamSet; regen: number; foeSet: TeamSet;
  /** Le velocità dei due (per la riga del turno). */
  meSpeed: number; foeSpeed: number;
  extra: { kind: 'field' | 'screen' | 'pivot'; damage: number; screened: boolean }[];
}
function carrierLog(info: CarrierInfo): DuelLog {
  const move = getMove(info.move)?.name ?? info.move;
  const moves = info.set.moves.map(m => getMove(m)).filter(m => !!m);
  const fieldMove = moves.find(m => m.weather || m.terrain)?.name ?? '';
  const screens = moves.filter(m => SCREEN_MOVES.includes(m.id)).map(m => m.name);
  const pivot = moves.find(m => PIVOT_MOVES.has(m.id))?.name ?? '';
  let me = 1 - info.rocks;
  const foeHp = Math.max(0, info.foeHp);
  const events: DuelEvent[] = [{ kind: 'enter', rocks: info.rocks, meHp: Math.max(0, me), foeHp }];
  if (info.setup !== null) events.push({ kind: 'setup', side: 'foe', move: info.setup });
  const range = (damage: number) => hitRange(info.foeSet, info.set, move, damage);
  if (info.entry !== null) { me -= info.entry; events.push({ kind: 'move', side: 'foe', move, damage: info.entry, meHp: Math.max(0, me), foeHp, onEntry: true, ...range(info.entry) }); }
  let n = 0, screen = 0;
  for (const extra of info.extra) {
    if (me <= EPS) break;
    const own = extra.kind === 'field' ? fieldMove : extra.kind === 'screen' ? screens[screen++] ?? '' : pivot;
    events.push({ kind: 'turn', n: ++n, first: info.faster ? 'me' : 'foe', why: 'speed' });
    const foeHit: DuelEvent = { kind: 'move', side: 'foe', move, damage: extra.damage, meHp: Math.max(0, me - extra.damage), foeHp, ...range(extra.damage), ...(extra.screened ? { screened: true as const } : {}) };
    const mine: DuelEvent = { kind: 'field', side: 'me', move: own };
    me -= extra.damage;
    if (info.faster) events.push(mine, foeHit); else events.push(foeHit, ...(me > EPS ? [mine] : []));
  }
  return { events, conditions: [], meSpeed: info.meSpeed, foeSpeed: info.foeSpeed, regen: info.regen };
}

/**
 * Da dove rigiocare un passo: tenuto sul passo stesso con una chiave nascosta (2026-12-10, velocità: una WeakMap per
 * le migliaia di passi provati e scartati costava un decimo di Completa team).
 */
const REPLAY = Symbol('replay');
type WithReplay = BreakStep & { [REPLAY]?: Replay };
const carriersInfo = new WeakMap<BreakStep, CarrierInfo>();
/** Un passo con uno scontro giocato: il passo, da dove rigiocarlo e, se cade, la vita tolta alla minaccia (coi danni a fine turno). */
const played = (step: BreakStep, o: Outcome): BreakStep => {
  (step as WithReplay)[REPLAY] = o.replay;
  if (step.result === 'ko') step.dealt = Math.max(o.dealt, (o.replay.start.foe?.hp ?? 1) - (o.state.foe?.hp ?? 1));
  return step;
};

/**
 * Da dove viene un passo (lo scontro da rigiocare, o chi porta il campo). Copiando un passo fra due motori si perde: si
 * manda a parte e si rimette sulla copia (readyTeam.ts). La regola di Wonder Guard è una funzione e non si può mandare:
 * `wonder` dice che c'era, e di là si rimette la stessa, ricavata dai dati.
 */
export interface StepOrigin { replay?: Replay; wonder?: boolean; carrier?: CarrierInfo }
export function originOf(step: BreakStep): StepOrigin {
  const replay = (step as WithReplay)[REPLAY];
  return { ...(replay && { replay: { ...replay, setup: { ...replay.setup, wonder: undefined } }, wonder: !!replay.setup.wonder }), carrier: carriersInfo.get(step) };
}
export function setOrigin(step: BreakStep, { replay, wonder, carrier }: StepOrigin, data: EngineData): void {
  if (replay) (step as WithReplay)[REPLAY] = wonder ? { ...replay, setup: { ...replay.setup, wonder: wonderOf(data) } } : replay;
  if (carrier) carriersInfo.set(step, carrier);
}

/** Il diario dello scontro di un passo del singolo (solo per la scheda Meta); undefined se il passo non è di questo motore. */
export function singleDuelLog(step: BreakStep): DuelLog | null | undefined {
  const carrier = carriersInfo.get(step);
  if (carrier) return carrierLog(carrier);
  const r = (step as WithReplay)[REPLAY];
  if (!r) return undefined;
  const log: DuelLog = { events: [], conditions: [], meSpeed: 0, foeSpeed: 0, regen: 0 };
  const out = playClash(r.setup, r.mine, r.foe, { ...r.start, log });
  if (out.hp[0] <= EPS) log.regen = 0;
  return log;
}
/** I tiri più bassi e più alti rispetto alla media: i roll vanno dall'85% al 100% (media 92,5%). */
const LOW_ROLL = 0.85 / 0.925, HIGH_ROLL = 1 / 0.925;
/** Se l'esito dello scontro di un passo dipende dai roll (come rollRisk del vecchio); undefined se il passo non è di questo motore. */
export function singleRollRisk(step: BreakStep): RollRisk | null | undefined {
  if (carriersInfo.has(step)) return null;
  const r = (step as WithReplay)[REPLAY];
  if (!r) return undefined;
  const play = (roll?: { me: number; foe: number }) => playClash(r.setup, r.mine, r.foe, { ...r.start, roll });
  const mean = play(), bad = play({ me: LOW_ROLL, foe: HIGH_ROLL }), good = play({ me: HIGH_ROLL, foe: LOW_ROLL });
  const dies = (x: ClashResult) => x.hp[0] <= EPS, kills = (x: ClashResult) => x.threatHp <= EPS;
  const risk: RollRisk = {};
  if (!dies(mean) && dies(bad)) risk.unlucky = 'dies';
  else if (kills(mean) && !kills(bad)) risk.unlucky = 'noKill';
  if (!kills(mean) && kills(good)) risk.lucky = 'kills';
  else if (dies(mean) && !dies(good)) risk.lucky = 'survives';
  return risk.unlucky || risk.lucky ? risk : null;
}

const freshFoe = (): FoeState => ({ hp: 1, boosted: 0, lowered: [0, 0], guard: [0, 0], slowed: 0, brn: 0, par: 0, sleep: 0, toxN: 0, toxTurns: 0, seedN: 0, drowsy: 0, locked: null, knocked: false, taunt: 0, zUsed: false });
const noField = (): FieldState => ({ conditions: [], weather: 0, terrain: 0, tailwind: [0, 0], room: 0, phys: [0, 0], spec: [0, 0] });
const isTerrain = (c: ClashCondition) => c.endsWith('terrain');
/** La chiave di uno stato per le memorie (più leggera di JSON.stringify: si fa migliaia di volte a team). */
const stateKeys = new WeakMap<State, string>();
const stateKey = (s: State) => { let k = stateKeys.get(s); if (k === undefined) { k = stateText(s); stateKeys.set(s, k); } return k; };
const stateText = ({ foe: f, field: d }: State) => (f
  ? `${f.hp},${f.boosted},${f.lowered[0]},${f.lowered[1]},${f.guard[0]},${f.guard[1]},${f.slowed},${f.brn},${f.par},${f.sleep},${f.toxN},${f.toxTurns},${f.seedN},${f.drowsy},${f.locked},${f.knocked ? 1 : 0},${f.taunt},${f.zUsed ? 1 : 0}`
  : '-') + (d ? `|${d.conditions.join('+')},${d.weather},${d.terrain},${d.tailwind[0]},${d.tailwind[1]},${d.room},${d.phys[0]},${d.phys[1]},${d.spec[0]},${d.spec[1]}` : '|-');
const ends = (o: Outcome) => !o.dies || o.kills;
const resultOf = (o: Outcome): BreakStep['result'] => (o.kills ? 'closes' : o.dies ? 'ko' : 'stops');

interface SingleRow { species: string; set: TeamSet; lost: number; score: number; steps: BreakStep[]; front: number[]; routes: BreakRoute[] }
interface SingleBreakthrough { value: number; rows: SingleRow[] }

interface Ctx {
  team: TeamSet[]; threat: TeamSet; tera: boolean; wonder: ClashSetup['wonder']; remover: string | null;
  /** Di chi sono i dati (i colpi con Wonder Guard dipendono dal formato): le memorie sono per dati. */
  scope: object; foePlans: SidePlan[];
  /** Gli scontri già trovati di questo contesto, per membro e modo (la chiave per contenuto costa). */
  local: Map<number, ClashSetup>;
}

/**
 * Le memorie condivise fra i team (2026-12-10, velocità): lo scontro fra un membro e una minaccia, da uno stato, non
 * dipende dal resto del team (solo da chi toglie le rocce). Completa team, Consigli e il preset migliore votano tanti
 * team che cambiano un membro solo: gli scontri degli altri cinque si giocano una volta. Per scontro (setup) i risultati.
 */
const NO_DATA = {};
const SETUP_LIMIT = 5000;
/** Due giri: pieno quello di adesso diventa il vecchio, e chi si usa ancora torna in quello nuovo (2026-12-17, memoria). */
let setupCount = 0;
let setupStore = new WeakMap<object, Map<string, ClashSetup>>(), setupOld = new WeakMap<object, Map<string, ClashSetup>>();
onForget(() => { setupStore = new WeakMap(); setupOld = new WeakMap(); setupCount = 0; });
/** Per scontro, per stato della minaccia e del campo, per piano e vita all'ingresso: il risultato. */
const exchanges = new WeakMap<ClashSetup, Map<string, Map<number, { outcome: Outcome; cost: number }>>>();
/** Un numero per piano della minaccia, per contenuto (la chiave delle memorie resta corta). */
const planKeys = new WeakMap<SidePlan, number>();
const planIds = new Map<string, number>();
const planKey = (p: SidePlan) => {
  let k = planKeys.get(p);
  if (k === undefined) {
    const text = JSON.stringify(p);
    k = planIds.get(text);
    if (k === undefined) { k = planIds.size; planIds.set(text, k); }
    planKeys.set(p, k);
  }
  return k;
};

const MODE_INDEX: Record<Mode, number> = { hit: 0, free: 1, front: 2 };
const setupOf = (ctx: Ctx, k: number, mode: Mode): ClashSetup => {
  const near = ctx.local.get(k * 3 + MODE_INDEX[mode]);
  if (near) return near;
  const found = sharedSetup(ctx, k, mode);
  ctx.local.set(k * 3 + MODE_INDEX[mode], found);
  return found;
};
const sharedSetup = (ctx: Ctx, k: number, mode: Mode): ClashSetup => {
  const member = ctx.team[k];
  const key = `${setKey(member)}|${setKey(ctx.threat)}|${mode}|${ctx.remover ?? ''}|${ctx.tera ? 1 : 0}|${ctx.wonder ? 1 : 0}`;
  let store = setupStore.get(ctx.scope);
  if (!store) { store = new Map(); setupStore.set(ctx.scope, store); }
  let s = store.get(key);
  if (!s) {
    if (++setupCount > SETUP_LIMIT) { setupOld = setupStore; setupStore = new WeakMap(); setupCount = 1; store = new Map(); setupStore.set(ctx.scope, store); }
    s = setupOld.get(ctx.scope)?.get(key) ?? { mine: [member, null], foes: [ctx.threat, null], helps: true, entry: mode === 'hit', free: mode === 'free', rocks: true,
      remover: ctx.remover, tera: ctx.tera, wonder: ctx.wonder, turns: SINGLE_TURNS };
    store.set(key, s);
  }
  return s;
};

/** Il costo in membri di uno scontro, come costOf del vecchio. */
function costOf(facts: OpeningFacts, o: Outcome, hpStart: number): number {
  if (o.dies) return hpStart;
  const after = Math.min(1, o.hp + (facts.regen ? REGENERATOR : 0));
  const lost = Math.max(0, hpStart - after);
  return o.kills ? lost : Math.min(hpStart, (facts.heals ? 0 : lost) + STALL_COST * (1 - o.progress));
}
/** Il confronto dei piani del nostro, come betterOutcome del vecchio. */
const better = (o: Outcome, cost: number, top: Outcome | null, topCost: number) => !top ? true
  : o.dies !== top.dies ? !o.dies
    : o.dies ? (o.kills !== top.kills ? o.kills : o.dealt > top.dealt + EPS)
      : o.kills !== top.kills ? o.kills
        : cost < topCost - EPS;

/** Lo scontro del nostro `k` col suo piano migliore contro il piano `plan` della minaccia (come bestExchange del vecchio). */
function bestExchange(ctx: Ctx, k: number, state: State, mode: Mode, plan: number, hpStart: number): { outcome: Outcome; cost: number } {
  const setup = setupOf(ctx, k, mode);
  let byState = exchanges.get(setup);
  if (!byState) { byState = new Map(); exchanges.set(setup, byState); }
  const sk = stateKey(state);
  let cache = byState.get(sk);
  if (!cache) { cache = new Map(); byState.set(sk, cache); }
  const key = planKey(ctx.foePlans[plan]) * 20001 + Math.round(hpStart * 2e4);
  const cached = cache.get(key);
  if (cached) return cached;
  const facts = openingFacts(setup);
  const startHp = state.foe?.hp ?? 1;
  let top: Outcome | null = null, topCost = Infinity;
  const start: ClashStart = { foe: state.foe, field: state.field, hp: hpStart };
  for (const mine of plansOf(setup, 0)) {
    const r = playClash(setup, mine, ctx.foePlans[plan], start);
    const o: Outcome = {
      kills: r.threatHp <= EPS, dies: r.hp[0] <= EPS, dealt: r.dealt, hp: r.hp[0],
      progress: facts.threatHeals ? 0 : Math.min(1, Math.max(0, (startHp - r.threatHp) / startHp)), state: { foe: r.foe, field: r.field },
      replay: { setup, mine, foe: ctx.foePlans[plan], start },
    };
    const cost = costOf(facts, o, hpStart);
    if (better(o, cost, top, topCost)) { top = o; topCost = cost; }
  }
  const found = { outcome: top!, cost: topCost };
  cache.set(key, found);
  return found;
}

/** I piani della minaccia: quelli che il motore unico le dà contro ognuno dei nostri, senza doppioni. */
function foePlansOf(ctx: Ctx): SidePlan[] {
  const seen = new Map<string, SidePlan>();
  for (let k = 0; k < ctx.team.length; k++) for (const p of plansOf(setupOf(ctx, k, 'hit'), 1)) seen.set(JSON.stringify(p), p);
  return [...seen.values()];
}

type FoundRoute = { lost: number; steps: BreakStep[]; options: RouteOption[] };
interface BreakResult { lost: number; steps: BreakStep[]; plans: number[]; routes?: Map<number, FoundRoute> }

/** Quello che si sa di ogni membro senza guardare la minaccia: si prepara una volta per team (breakOf si fa 300 volte a voto). */
interface TeamPrep {
  ids: string[][]; names: string[]; screens: number[];
  /** Le condizioni di campo che mette entrando (abilità) e quelle che mette solo con la mossa; `any`: ne mette almeno una. */
  fieldParts: { ability: ClashCondition[]; move: ClashCondition[]; any: boolean }[];
}
const preps = new WeakMap<TeamSet[], TeamPrep>();
function prepOf(team: TeamSet[]): TeamPrep {
  let prep = preps.get(team);
  if (!prep) {
    const ids = team.map(set => set.moves.map(m => toID(m)));
    prep = {
      ids, names: team.map(set => battleSpecies(set)?.name ?? set.species), screens: ids.map(own => own.filter(id => SCREEN_MOVES.includes(id)).length),
      fieldParts: team.map(set => {
        const own = ownConditions(set), moveOnly = conditionsOf(set, [set]).moveOnly;
        return { ability: own.filter(c => !moveOnly.includes(c)), move: own.filter(c => moveOnly.includes(c)), any: own.length > 0 };
      }),
    };
    preps.set(team, prep);
  }
  return prep;
}

/** Lo sfondamento di una minaccia, come breakOf del vecchio (vedi lì i perché di ogni passo). */
function breakOf(ctx: Ctx, front = -1, opts: { stayOnly?: boolean; routes?: boolean } = {}): BreakResult {
  const { team, threat } = ctx;
  const all = team.map((_, k) => k);
  const { ids, names, screens, fieldParts } = prepOf(team);
  const hasField = (k: number) => fieldParts[k].any;
  const screensOf = (k: number) => screens[k];
  const carriers = all.filter(k => hasField(k) || screensOf(k) > 0).slice(0, CARRIER_LIMIT);
  const bitOf = (q: number) => 1 << carriers.indexOf(q);
  const facts = (k: number) => openingFacts(setupOf(ctx, k, 'hit'));
  const name = (k: number) => names[k];
  const plans = ctx.foePlans.map((_, i) => i);
  const threatSpeed = facts(0).threatSpeed;
  const slowPivot = (q: number) => ids[q].some(id => PIVOT_MOVES.has(id)) && (ids[q].includes('teleport') || facts(q).speed <= threatSpeed);
  const pivotOnly = new Set(all.filter(k => !carriers.includes(k) && slowPivot(k)).slice(0, PIVOT_LIMIT));
  carriers.push(...pivotOnly);
  const abilityField = (q: number) => fieldParts[q].ability.length > 0;
  /** Il campo con la minaccia appena arrivata: il suo, coi suoi turni. */
  const threatField = (): FieldState => {
    const f = noField();
    const own = ownConditions(threat).filter(c => !conditionsOf(threat, [threat]).moveOnly.includes(c));
    for (const c of own) { f.conditions.push(c); if (isTerrain(c)) f.terrain = fieldTurns(threat, c); else f.weather = fieldTurns(threat, c); }
    return f;
  };

  const routes = opts.routes ? new Map<number, FoundRoute>() : undefined;
  const byConfig = new Map<string, { lost: number; steps: BreakStep[] }[]>();
  const routeByConfig = new Map<number, Map<string, { lost: number; steps: BreakStep[] }[]>>();
  let curKey = '';
  for (const [planIndex, plan] of plans.entries()) {
    const foePlan = ctx.foePlans[plan];
    const setsUp = foePlan.setup !== undefined;
    const planRoutes = new Map<number, { lost: number; steps: BreakStep[] }>();
    const planOptions = new Map<number, Map<OpeningKind, RouteOption>>();
    const record = (k: number, lost: number, steps: BreakStep[]) => {
      const kind = openingOf(steps);
      let byKind = planOptions.get(k);
      if (!byKind) { byKind = new Map(); planOptions.set(k, byKind); }
      const option = byKind.get(kind);
      if (!option || lost < option.lost - EPS) byKind.set(kind, { kind, lost, steps });
      if (kind === 'any') return;
      if (curKey) {
        let byKey = routeByConfig.get(k);
        if (!byKey) { byKey = new Map(); routeByConfig.set(k, byKey); }
        let perPlanRoute = byKey.get(curKey);
        if (!perPlanRoute) { perPlanRoute = plans.map(() => ({ lost: LOST_FOR_ZERO, steps: [] as BreakStep[] })); byKey.set(curKey, perPlanRoute); }
        if (lost < perPlanRoute[planIndex].lost - EPS) perPlanRoute[planIndex] = { lost, steps };
      }
      const had = planRoutes.get(k);
      if (!had || lost < had.lost - EPS) planRoutes.set(k, { lost, steps });
    };
    const explore = (state: State, lost: number, left: Set<number>, hp: number[], steps: BreakStep[]) => {
      if (lost >= LOST_FOR_ZERO - EPS) return;
      let chip = -1, chipQ: { outcome: Outcome; cost: number } | null = null;
      for (const k of left) {
        const q = bestExchange(ctx, k, state, 'free', plan, hp[k]);
        if (ends(q.outcome)) {
          const step = played({ species: name(k), result: resultOf(q.outcome), hp: afterOf(k, q.outcome), cost: q.cost, entry: 'free' }, q.outcome);
          record(k, lost + q.cost, [...steps, step]);
        } else if (!chipQ || q.outcome.dealt > chipQ.outcome.dealt + EPS) { chip = k; chipQ = q; }
      }
      if (!chipQ || left.size < 2) return;
      const rest = new Set(left); rest.delete(chip);
      const chipStep = played({ species: name(chip), result: 'ko', hp: 0, cost: chipQ.cost, entry: 'free' }, chipQ.outcome);
      explore(chipQ.outcome.state, lost + chipQ.cost, rest, hp, [...steps, chipStep]);
    };
    const afterOf = (k: number, o: Outcome) => (o.dies ? 0 : Math.min(1, o.hp + (facts(k).regen ? REGENERATOR : 0)));

    const order = front >= 0 ? (opts.stayOnly ? [front] : [front, ...all.filter(k => k !== front)]) : all;
    for (const first of order) for (let lead = 0; lead < 1 << carriers.length; lead++) {
      const chain = carriers.filter(q => (lead & bitOf(q)) !== 0);
      if (chain.includes(first)) continue;
      if (first === front && lead !== 0) continue;
      const last = chain[chain.length - 1];
      if (chain.some(q => pivotOnly.has(q) && q !== last)) continue;
      for (const pivots of last === undefined ? [false] : pivotOnly.has(last) ? [true] : slowPivot(last) ? [false, true] : [false]) {
        curKey = `${first}|${lead}|${pivots ? 1 : 0}`;
        let lost = 0, free = false, boosted = false;
        const hp = all.map(() => 1), left = new Set(all), steps: BreakStep[] = [];
        let state: State = {};
        if (front >= 0 && first !== front) steps.push({ species: name(front), result: 'out', hp: 1, cost: 0, entry: 'front' });
        if (first === front) free = true;
        /**
         * Il tempo dei portatori (2026-12-10: il campo dura i suoi turni). `clock`: il turno in cui il portatore entra (0 il
         * primo); il campo e gli schermi che mette finiscono a clock + i loro turni; chi viene dopo parte da `base`.
         */
        let clock = 0, base = 0;
        let field: FieldState | null = null;
        for (const q of chain) {
          const f = facts(q);
          const hit = f.hit?.damage ?? 0;
          const cut = screensOf(q) > 0 && screenCovers(team[q], f.hit?.physical ?? true);
          const pivotOut = pivots && q === last;
          /** Quanto gli costa: `entry` se entra sotto il colpo (o mentre lei si potenzia); il diario con gli stessi addendi. */
          const carry = (entry: boolean) => {
            let damage = f.rocks, setup = false;
            const info: CarrierInfo = { rocks: f.rocks, foeHp: state.foe?.hp ?? 1, entry: null, setup: null, extra: [], move: f.hit?.move ?? '', faster: f.speed > threatSpeed,
              set: team[q], regen: 0, meSpeed: Math.round(f.speed), foeSpeed: Math.round(threatSpeed), foeSet: threat };
            // La mossa Z della minaccia (2026-12-10, come in playClash): una volta sola, al primo colpo se fa più danno
            let zLeft = !state.foe?.zUsed && f.threatZ > hit + EPS, zUsed = false;
            const take = (scale: number) => { if (!zLeft) return hit * scale; zLeft = false; zUsed = true; return f.threatZ * scale; };
            if (entry) { if (setsUp && !boosted) { setup = true; info.setup = f.threatSetup; } else { const x = take(1); damage += x; info.entry = x; } }
            const fallsOnEntry = damage >= 1 - EPS;
            let turns = 0;
            if (!fallsOnEntry) {
              if (hasField(q) && !abilityField(q)) { const x = take(1); damage += x; turns++; info.extra.push({ kind: 'field', damage: x, screened: false }); }
              for (let n = 0; n < screensOf(q); n++) {
                const half = cut && (n > 0 || f.speed > threatSpeed);
                const x = take(half ? 0.5 : 1);
                damage += x; turns++;
                info.extra.push({ kind: 'screen', damage: x, screened: half });
              }
              if (pivotOut) { const x = take(cut ? 0.5 : 1); damage += x; turns++; info.extra.push({ kind: 'pivot', damage: x, screened: cut }); }
            }
            return { damage, setup, fallsOnEntry, turns, info, zUsed };
          };
          let c = carry(!free), inFront = false;
          if (!free && steps.length === 0 && c.damage >= 1 - EPS) { c = carry(false); inFront = true; }
          if (c.setup) { state = { ...state, foe: { ...(state.foe ?? freshFoe()), boosted: (state.foe?.boosted ?? 0) + 1 } }; boosted = true; }
          if (c.zUsed) state = { ...state, foe: { ...(state.foe ?? freshFoe()), zUsed: true } };
          const { damage, fallsOnEntry } = c;
          // Il campo che mette: l'abilità entrando, la mossa al primo turno, poi gli schermi uno a turno
          if (!field) field = threatField();
          const fresh = !fallsOnEntry || abilityField(q);
          if (fresh) {
            const lightAt = (cond: ClashCondition, at: number) => {
              if (field!.conditions.includes(cond)) return;
              field!.conditions = [...field!.conditions.filter(x => isTerrain(x) !== isTerrain(cond)), cond];
              const end = at + fieldTurns(team[q], cond);
              if (isTerrain(cond)) field!.terrain = end; else field!.weather = end;
            };
            for (const cond of fieldParts[q].ability) lightAt(cond, clock);
            let turn = clock;
            if (!fallsOnEntry) {
              if (fieldParts[q].move.length) { turn++; for (const cond of fieldParts[q].move) lightAt(cond, turn - 1); }
              const until = toID(team[q].item) === 'lightclay' ? 8 : 5;
              const own = ids[q];
              const veil = own.includes('auroraveil') && field.conditions.includes('snow');
              const kinds = veil ? ['veil'] : (f.hit?.physical ?? true) ? ['reflect', 'lightscreen'] : ['lightscreen', 'reflect'];
              for (const kd of kinds) {
                if (kd !== 'veil' && !own.includes(kd)) continue;
                turn++;
                const end = turn - 1 + until;
                if (kd === 'veil' || kd === 'reflect') field.phys[0] = end;
                if (kd === 'veil' || kd === 'lightscreen') field.spec[0] = end;
              }
            }
          }
          const lastTurn = clock + (fallsOnEntry ? 0 : c.turns);
          const entry: BreakStep['entry'] = inFront ? 'front' : 'field';
          if (damage >= 1 - EPS) {
            lost += 1; hp[q] = 0; left.delete(q); free = true;
            const step: BreakStep = { species: name(q), result: 'ko', hp: 0, cost: 1, carrier: true, entry };
            carriersInfo.set(step, c.info);
            steps.push(step);
            clock = lastTurn; base = lastTurn;
          } else {
            const regen = pivotOut ? Math.min(f.regen ? REGENERATOR : 0, damage) : 0;
            c.info.regen = regen;
            lost += damage - regen; hp[q] = 1 - damage + regen; free = pivotOut;
            const step: BreakStep = { species: name(q), result: pivotOnly.has(q) ? 'pivot' : 'sets', hp: hp[q], cost: damage - regen, carrier: true, entry };
            carriersInfo.set(step, c.info);
            steps.push(step);
            // Col pivot chi viene dopo entra gratis a fine turno; senza, entra al turno dopo sotto il colpo
            clock = pivotOut ? lastTurn : lastTurn + 1; base = clock;
          }
        }
        // Il campo dei portatori per il primo che combatte, coi turni che restano da `base`
        if (field) {
          const shift = (end: number) => Math.max(0, end - base);
          const kept = field.conditions.filter(c => (isTerrain(c) ? field!.terrain : field!.weather) - base > 0);
          state = { ...state, field: { ...field, conditions: kept, weather: shift(field.weather), terrain: shift(field.terrain), phys: [shift(field.phys[0]), 0], spec: [shift(field.spec[0]), 0] } };
        }
        let current = first, mode: Mode = free ? 'free' : 'hit', explored = false;
        if (first === front && steps.length === 0) mode = 'front';
        for (;;) {
          left.delete(current);
          let { outcome, cost } = bestExchange(ctx, current, state, mode, plan, hp[current]);
          let inFront = mode === 'front';
          if (mode === 'hit' && steps.length === 0 && outcome.dies) {
            const stay = bestExchange(ctx, current, state, 'front', plan, hp[current]);
            if (stay.outcome.dies && (stay.outcome.kills || !outcome.kills)) { ({ outcome, cost } = stay); mode = 'front'; inFront = true; }
          }
          lost += cost;
          steps.push(played({ species: name(current), result: resultOf(outcome), hp: afterOf(current, outcome), cost, entry: inFront ? 'front' : mode === 'hit' ? 'hit' : 'free' }, outcome));
          if (ends(outcome)) {
            if (routes && !explored) record(current, lost, [...steps]);
            break;
          }
          state = outcome.state; mode = 'free';
          if (routes && !explored) { explored = true; explore(state, lost, left, hp, [...steps]); }
          if (!left.size) { lost = Math.max(lost, LOST_FOR_ZERO); break; }
          if (lost >= LOST_FOR_ZERO - EPS) break;
          let next = -1, nextCost = Infinity, nextDealt = -1, nextEnds = false;
          for (const candidate of left) {
            const q = bestExchange(ctx, candidate, state, 'free', plan, hp[candidate]);
            const closes = ends(q.outcome);
            if (closes ? (!nextEnds || q.cost < nextCost - EPS) : (!nextEnds && q.outcome.dealt > nextDealt + EPS)) { next = candidate; nextCost = q.cost; nextDealt = q.outcome.dealt; nextEnds = closes; }
          }
          current = next;
        }
        let perPlanCost = byConfig.get(curKey);
        if (!perPlanCost) { perPlanCost = plans.map(() => ({ lost: Infinity, steps: [] as BreakStep[] })); byConfig.set(curKey, perPlanCost); }
        perPlanCost[planIndex] = { lost, steps };
      }
    }
    curKey = '';
    if (routes) {
      if (all.length > 1) {
        for (const k of planRoutes.keys()) {
          const q = bestExchange(ctx, k, {}, 'free', plan, 1);
          if (!ends(q.outcome)) continue;
          const anon: BreakStep = { species: '', result: 'ko', hp: 0, cost: 1, entry: 'front', anon: true };
          const step = played({ species: name(k), result: resultOf(q.outcome), hp: afterOf(k, q.outcome), cost: q.cost, entry: 'free' }, q.outcome);
          record(k, 1 + q.cost, [anon, step]);
        }
      }
      for (const k of all) {
        const mine = planRoutes.get(k) ?? { lost: LOST_FOR_ZERO, steps: [] };
        const had = routes.get(k);
        const options = [...(planOptions.get(k)?.values() ?? [])].sort((a, b) => a.lost - b.lost);
        if (!had || mine.lost > had.lost) routes.set(k, { lost: Math.min(mine.lost, LOST_FOR_ZERO), steps: mine.steps, options });
      }
    }
  }
  let worst = { lost: LOST_FOR_ZERO, steps: [] as BreakStep[] };
  let perPlan = plans.map(() => LOST_FOR_ZERO);
  if (byConfig.size) {
    let top: { lost: number; steps: BreakStep[] }[] | null = null, topMax = Infinity;
    for (const perPlanCost of byConfig.values()) {
      const max = Math.max(...perPlanCost.map(c => c.lost));
      if (max < topMax - EPS) { top = perPlanCost; topMax = max; }
    }
    const worstPlan = top!.reduce((a, b) => (b.lost > a.lost ? b : a));
    worst = { lost: Math.min(worstPlan.lost, LOST_FOR_ZERO), steps: worstPlan.steps };
    perPlan = top!.map(c => c.lost);
    if (routes) {
      for (const [k, byKey] of routeByConfig) {
        let best: { lost: number; steps: BreakStep[] } | null = null;
        for (const perPlanRoute of byKey.values()) {
          const w = perPlanRoute.reduce((a, b) => (b.lost > a.lost ? b : a));
          if (!best || w.lost < best.lost - EPS) best = w;
        }
        const had = routes.get(k)!;
        routes.set(k, { ...had, lost: Math.min(best!.lost, LOST_FOR_ZERO), steps: best!.steps });
      }
      for (const k of all) if (!routeByConfig.has(k)) { const had = routes.get(k)!; routes.set(k, { ...had, lost: LOST_FOR_ZERO }); }
    }
  }
  return { ...worst, plans: perPlan, routes };
}

/** Lo schermo del portatore copre il colpo della minaccia (Aurora Veil tutto). */
const screenCovers = (set: TeamSet, physical: boolean) => {
  const ids = set.moves.map(m => toID(m));
  return ids.includes('auroraveil') || (physical && ids.includes('reflect')) || (!physical && ids.includes('lightscreen'));
};

/** I contesti di un team contro le minacce (uno per minaccia, con le sue memorie): li usano la prova e i ruoli. */
function contexts(known: TeamSet[], data: EngineData): (threat: TeamSet) => Ctx {
  const tera = teraAllowedIn(data.formatId);
  const wonder = wonderOf(data);
  const remover = hazardRemover(known);
  return threat => {
    const ctx: Ctx = { team: known, threat, tera, wonder, remover, scope: data, foePlans: [], local: new Map() };
    ctx.foePlans = foePlansOf(ctx);
    return ctx;
  };
}

/** I fatti del ruolo di un membro contro una minaccia (vedi memberRoles): il ruolo da solo e i due scambi che lo danno. */
interface SingleRoleFacts { role: Exclude<MemberRole, 'inPlay' | 'chip'>; onHit: DuelFacts; free: DuelFacts; faster: boolean; priority: boolean; freeAfter: number }
const ROLE_ORDER: Exclude<MemberRole, 'inPlay' | 'chip'>[] = ['counter', 'wall', 'revenge', 'check', 'avoid'];
const factsOf = (o: Outcome): DuelFacts => ({ dies: o.dies, kills: o.kills, hp: o.hp, dealt: o.dealt });
/**
 * I ruoli da soli col motore unico: ogni membro col solo campo suo, entrando sotto il colpo (s) e gratis contro la minaccia
 * intatta (g); fra i piani della minaccia il ruolo peggiore (come memberRoles del vecchio). Per minaccia, per membro.
 */
export function singleRoleFacts(team: TeamSet[], data: EngineData): SingleRoleFacts[][] | null {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!threats.length || !known.length) return null;
  const ctxOf = contexts(known, data);
  return threats.map(({ set }) => {
    const ctx = ctxOf(set);
    return known.map((_, k): SingleRoleFacts => {
      const facts = openingFacts(setupOf(ctx, k, 'hit'));
      let worst = -1, top: SingleRoleFacts | null = null;
      for (let plan = 0; plan < ctx.foePlans.length; plan++) {
        const s = bestExchange(ctx, k, {}, 'hit', plan, 1).outcome;
        const g = bestExchange(ctx, k, {}, 'free', plan, 1).outcome;
        const role = roleOf(factsOf(s), factsOf(g), facts.rocks);
        if (ROLE_ORDER.indexOf(role) > worst) {
          worst = ROLE_ORDER.indexOf(role);
          top = { role, onHit: factsOf(s), free: factsOf(g), faster: facts.speed > facts.threatSpeed, priority: facts.priority,
            freeAfter: g.dies ? 0 : Math.min(1, g.hp + (facts.regen ? REGENERATOR : 0)) };
        }
      }
      return top!;
    });
  });
}

/** Il Meta del singolo col motore unico: la stessa forma della prova vecchia (teamBreakthrough). */
export function singleBreakthrough(team: TeamSet[], data: EngineData, only?: readonly number[]): SingleBreakthrough | null {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!threats.length || !known.length) return null;
  const ctxOf = contexts(known, data);
  const picked = only ? only.map(i => threats[i]) : threats;
  let total = 0;
  const rows = picked.map(({ set }): SingleRow => {
    const ctx = ctxOf(set);
    const { lost, steps, plans, routes: found } = breakOf(ctx, -1, { routes: true });
    const front = known.map((_, k) => {
      const stay = breakOf(ctx, k, { stayOnly: true }).plans;
      return Math.min(Math.max(...plans), Math.max(...stay));
    });
    const routes = [...found!.entries()].filter(([, r]) => r.lost < LOST_FOR_ZERO)
      .map(([k, r]): BreakRoute => ({ member: k, species: battleSpecies(known[k])?.name ?? known[k].species, lost: r.lost, steps: r.steps, options: r.options }))
      .sort((a, b) => a.lost - b.lost);
    const score = routeScore(front, routes.map(r => r.lost));
    total += score / picked.length;
    return { species: set.species, set, lost, score, steps, front, routes };
  });
  return { value: total, rows };
}

/** Per i test: una minaccia contro il team, senza dati del formato. */
function bareCtx(team: TeamSet[], threat: TeamSet, tera = false): Ctx {
  const ctx: Ctx = { team, threat, tera, wonder: undefined, remover: hazardRemover(team), scope: NO_DATA, foePlans: [], local: new Map() };
  ctx.foePlans = foePlansOf(ctx);
  return ctx;
}
/** Per i test: lo sfondamento di una minaccia col motore unico. */
export function singleBreakAgainst(team: TeamSet[], threat: TeamSet, opts: { tera?: boolean } = {}): { lost: number; steps: BreakStep[] } {
  const { lost, steps } = breakOf(bareCtx(team, threat, opts.tera));
  return { lost, steps };
}

/** Per i test: le strade contro una minaccia col motore unico (per ogni membro che la chiude, il costo e la giocata). */
export function singleRoutesAgainst(team: TeamSet[], threat: TeamSet, opts: { tera?: boolean } = {}): { lost: number; steps: BreakStep[]; routes: Map<number, FoundRoute> } {
  const r = breakOf(bareCtx(team, threat, opts.tera), -1, { routes: true });
  return { lost: r.lost, steps: r.steps, routes: r.routes! };
}
