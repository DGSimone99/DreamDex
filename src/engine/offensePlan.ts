import { TURNS, type FieldPlan } from './teamField';
import { instantCharge, type FieldCondition, type HitOptions, type Target } from './damage';
import { attacksOf, battleAbility, battleSpecies, dex, getMove, toID } from './dex';
import type { TeamSet } from './sets';

/**
 * La giocata dei primi tre turni (2026-12-19; prima due), uguale in singolo e in doppio: contro un bersaglio si prova ogni
 * sequenza di mosse, turno per turno, e il credito è quello della migliore. Nessuna quota messa a mano: danze, mosse Z e
 * Tera, precisione, danno a fine turno, meteo dei compagni e mosse speciali contano per quello che succede in quei turni.
 * A parte, sui primi due turni, se e in quanti colpi va KO: lo usano i colori delle schede, i tipi scoperti e i core.
 */
const KO_TURNS = 2;

type Boosts = HitOptions['boosts'];
type Field = FieldCondition[];

/** Il danno di un colpo in quota dei PS: fra 0 e 1. */
const capped = (d: number): number => Math.min(1, Math.max(0, d));
/** Il danno medio per turno fino al KO, guardando i primi `limit` turni; se il KO non arriva, 0 o (`alive`) la media di tutti. */
function averageDamage(turns: number[], limit: number, alive: boolean): number {
  let sum = 0, best = 0;
  for (let k = 0; k < limit; k++) {
    sum += capped(turns[k] ?? 0);
    if (sum >= 1 || (alive && k === limit - 1)) best = Math.max(best, Math.min(1, sum / (k + 1)));
  }
  return best;
}
/**
 * Il credito di una giocata dal danno di ogni turno: il danno medio per turno (se il KO arriva prima, la media fin lì quando
 * è più alta). Nessuna soglia e nessun premio: un colpo da 49% vale 0,49, uno da 51% 0,51, il KO al primo colpo 1.
 */
export const planCredit = (...turns: number[]): number => averageDamage(turns, TURNS, true);
/** Se va KO nei primi due turni: il danno medio per turno fino al KO (1 = al primo colpo), 0 se non ci arriva. */
export const koCredit = (...turns: number[]): number => averageDamage(turns, KO_TURNS, false);
/** Lo stesso colpo a ogni turno. */
const repeated = (d: number, turns = TURNS): number[] => Array(turns).fill(d);

/** Strumento Scelta: una mossa che non è la principale costa un turno in più (uscire e rientrare): il danno x, al massimo 1, vale x / (1 + x). */
export const afterSwitch = (x: number): number => capped(x) / (1 + capped(x));

/** Le trappole (Infestation, Magma Storm, Whirlpool…): oltre al colpo un ottavo dei PS a fine turno, un sesto con Binding Band. */
const isTrap = (id: string): boolean => dex.moves.get(id).volatileStatus === 'partiallytrapped';
/** Mosse che funzionano solo al primo turno in campo. */
const FIRST_TURN_MOVES = new Set(['fakeout', 'firstimpression']);
/** Mosse che dipendono dallo strumento del bersaglio (Knock Off lo toglie, Poltergeist fallisce senza). */
const ITEM_MOVES = new Set(['knockoff', 'poltergeist']);
/** Mosse che funzionano una volta: chi le usa perde il tipo. */
const ONCE_MOVES = new Set(['burnup', 'doubleshock']);
/** Mosse che colpiscono alla fine del terzo turno, contando quello in cui si usano: un colpo solo in tre turni, mai un KO nei primi due. */
const DELAYED_MOVES = new Set(['futuresight', 'doomdesire']);
/** Mosse a due turni che al turno di carica alzano l'Attacco Speciale. */
const CHARGE_BOOST = new Set(['meteorbeam', 'electroshot']);
/** Mosse di stato che fanno danno a fine turno. */
const WEAR_STATUS = new Set(['toxic', 'willowisp', 'leechseed']);

const selfKO = (m: string): boolean => !!getMove(m)?.selfdestruct;
/** Dopo il colpo chi la usa non è più in campo: va KO, o esce (U-turn, Volt Switch, Flip Turn). */
const leavesField = (move: { selfdestruct?: unknown; selfSwitch?: unknown }): boolean => !!move.selfdestruct || !!move.selfSwitch;
/** La mossa ha regole sue da giocare turno per turno. */
function isSpecial(m: string): boolean {
  const move = getMove(m);
  return !!move && (!!move.flags.charge || !!move.flags.recharge || leavesField(move) || isTrap(move.id) || move.id === 'saltcure'
    || FIRST_TURN_MOVES.has(move.id) || ITEM_MOVES.has(move.id) || ONCE_MOVES.has(move.id) || DELAYED_MOVES.has(move.id));
}

/**
 * Quanto cambia l'attacco di chi usa la mossa (Draco Meteor −2 Att. Sp., Superpower −1 Att., Torch Song +1 Att. Sp.,
 * Leaf Storm con Contrary +2): Contrary rovescia, Simple raddoppia, White Herb toglie il primo calo. Null se non cambia.
 */
export function selfStatChange(set: TeamSet, name: string): { atk: number; spa: number } | null {
  const move = dex.moves.get(name);
  if (!move.exists || move.category === 'Status') return null;
  const sure = [move.secondary, ...(move.secondaries ?? [])].find(s => s?.chance === 100 && s.self?.boosts);
  const raw = move.self?.boosts ?? sure?.self?.boosts;
  if (!raw) return null;
  const ability = toID(battleAbility(set));
  const k = ability === 'contrary' ? -1 : ability === 'simple' ? 2 : 1;
  const change = { atk: (raw.atk ?? 0) * k, spa: (raw.spa ?? 0) * k };
  if (toID(set.item) === 'whiteherb') { change.atk = Math.max(0, change.atk); change.spa = Math.max(0, change.spa); }
  return change.atk || change.spa ? change : null;
}

function addBoosts(a: Boosts, b: { atk?: number; spa?: number } | null | undefined): Boosts {
  if (!b) return a;
  const clamp = (x: number) => Math.max(-6, Math.min(6, x));
  return { ...a, atk: clamp((a?.atk ?? 0) + (b.atk ?? 0)), spa: clamp((a?.spa ?? 0) + (b.spa ?? 0)) };
}

/** Danno a fine turno: quanto toglie la `n`-esima volta; due dello stesso `kind` non si sommano. */
interface Residual { at: (n: number) => number; kind: string }

/** Il danno a fine turno che la mossa mette sul bersaglio (trappole e Salt Cure solo se il colpo fa danno), o null. */
function residualOf(set: TeamSet, m: string, target: Target, landed: boolean): Residual | null {
  const move = dex.moves.get(m);
  if (!move.exists) return null;
  const types: readonly string[] = target.types ?? battleSpecies(target)?.types ?? [];
  const acc = move.accuracy === true ? 1 : move.accuracy / 100;
  const flat = (x: number, kind: string): Residual => ({ at: () => x, kind });
  if (isTrap(move.id)) return landed ? flat(toID(set.item) === 'bindingband' ? 1 / 6 : 1 / 8, 'trap') : null;
  switch (move.id) {
    case 'saltcure': return landed ? flat(types.includes('Water') || types.includes('Steel') ? 1 / 4 : 1 / 8, 'salt') : null;
    case 'toxic': {
      const poisons = toID(battleAbility(set)) === 'corrosion' || (!types.includes('Poison') && !types.includes('Steel'));
      const sure = (battleSpecies(set)?.types as readonly string[] | undefined)?.includes('Poison') ? 1 : acc;
      // Il veleno grave cresce: 1/16 alla prima fine turno, 2/16 alla seconda…
      return poisons ? { at: n => (sure * Math.min(15, n)) / 16, kind: 'status' } : null;
    }
    case 'willowisp': return types.includes('Fire') ? null : flat(acc / 16, 'status');
    case 'leechseed': return types.includes('Grass') ? null : flat(acc / 8, 'seed');
    default: return null;
  }
}

/** Con cosa si apre la giocata: solo le mosse, una danza, la mossa Z al primo turno, la Tera (resta attiva nei tre turni). */
type Mode = 'none' | 'dance' | 'z' | 'tera';

/** Sotto questa differenza due crediti sono uguali (arrotondamenti del computer). */
export const EPS = 1e-9;
/** Due giocate insieme: il credito più alto, e da mostrare quella che va KO prima (a pari la prima). */
export const better = (a: Play | null, b: Play | null): Play | null => {
  if (!a || !b) return a ?? b;
  const shown = b.ko > a.ko + EPS ? b : a;
  const credit = Math.max(a.credit, b.credit);
  return shown.credit === credit ? shown : { ...shown, credit };
};

/** Com'è messa la giocata all'inizio di un turno. */
interface State {
  boosts: Boosts; dmgs: number[]; active: (Residual & { from: number })[];
  /** La mossa in carica, il turno di ricarica, e se chi attacca non è più in campo. */
  pending: string | null; rest: boolean; gone: boolean;
  itemGone: boolean; herb: boolean; used: string[];
  /** Protean, Libero: il tipo preso con la prima mossa. */
  ptype: string | null;
}

/** Il valore di una giocata: il credito del voto e il KO nei primi due turni. Ognuno ha la sua giocata migliore. */
interface Worth { credit: number; ko: number }
/** Quanto vale una sequenza dal danno dei suoi turni. */
const worthOf = (turns: number[]): Worth => ({ credit: planCredit(...turns), ko: koCredit(...turns) });
const most = (a: Worth, b: Worth): Worth => ({ credit: Math.max(a.credit, b.credit), ko: Math.max(a.ko, b.ko) });
/** La media fra il colpo che arriva e quello che manca. */
const blend = (acc: number, hit: Worth, miss: Worth): Worth => ({ credit: acc * hit.credit + (1 - acc) * miss.credit, ko: acc * hit.ko + (1 - acc) * miss.ko });

/** Il colpo di una mossa sull'i-esimo bersaglio: danno quando colpisce (al massimo 1) e precisione. */
type PlanHit = (move: string, i: number, options: { boosts?: Boosts; tera?: boolean; noItem?: boolean; field: Field }) => { d: number; acc: number };

interface PlanInput {
  set: TeamSet;
  targets: readonly { set: Target; weight: number }[];
  /** Le condizioni che il membro porta da sé. */
  own: Field;
  /** I campi possibili, ognuno col campo di ogni turno: se sono più d'uno il membro usa quello che gli conviene. */
  fields: FieldPlan[];
  /** Il campo arriva da un compagno: si gioca sempre turno per turno. */
  teamField: boolean;
  /** Strumento Scelta (o Gorilla Tactics): resta sulla mossa che sceglie. */
  locked: boolean;
  setup: Boosts | null;
  /** Il danno del colpo migliore su ogni bersaglio: semplice, dopo la danza, con la Tera (null se non ce l'ha). */
  plain: number[]; danced: number[] | null; tera: number[] | null;
  /** Il danno della mossa Z sull'i-esimo bersaglio col campo del turno (null se non ce l'ha). */
  z: ((i: number, field: Field) => number) | null;
  hit: PlanHit;
}

/** La giocata migliore su un bersaglio: il credito del voto e, da mostrare, il KO nei primi due turni col colpo che lo apre. */
export interface Play {
  credit: number;
  /** `koCredit` della giocata che va KO prima: 1 al primo colpo, 0 se in due turni non ci arriva. */
  ko: number;
  mode: Mode;
  /** Il campo del primo turno (del secondo, se al primo mette il meteo con una mossa). */
  field: Field;
  /** La mossa d'attacco che apre; null: il colpo migliore del set. */
  move: string | null;
  /** Strumento Scelta: non è la principale, il danno vale col turno del cambio (`afterSwitch`). */
  switched: boolean;
}
/** Le giocate migliori: senza niente, con la mossa Z o la Tera, con una danza al primo turno (null se il membro non ce l'ha). */
export interface Plays { base: Play; one: Play | null; dance: Play | null }

/** Per ogni bersaglio, le giocate migliori nei primi turni. */
export function planPlays(input: PlanInput): Plays[] {
  const { set, targets, own, fields, locked, setup, plain, danced, z, tera, hit } = input;
  const attacks = attacksOf(set);
  const wearMoves = set.moves.filter(m => WEAR_STATUS.has(toID(m)));
  const changes = new Map(attacks.map(m => [m, selfStatChange(set, m)] as const));
  const protean = ['protean', 'libero'].includes(toID(battleAbility(set)));
  // Senza niente da giocare turno per turno è il colpo migliore ripetuto: stesso credito, molti meno conti
  const simple = !input.teamField && !wearMoves.length && !attacks.some(m => changes.get(m) || isSpecial(m)) && !(protean && attacks.length > 1)
    && !targets.some((_, i) => attacks.some(m => hit(m, i, { field: own }).acc < 1));
  if (simple) {
    const repeat = (mode: Mode, ...turns: number[]): Play => ({ ...worthOf(turns), mode, field: own, move: null, switched: false });
    return targets.map((_, i) => ({
      base: repeat('none', ...repeated(plain[i])),
      one: better(z && repeat('z', z(i, own), ...repeated(plain[i], TURNS - 1)), tera && repeat('tera', ...repeated(tera[i]))),
      dance: danced && repeat('dance', 0, ...repeated(danced[i], TURNS - 1)),
    }));
  }

  /**
   * Il credito della giocata migliore sul bersaglio `i`. `lock`: la mossa su cui resta con uno strumento Scelta; `switched`:
   * non è la principale. Precisione: ogni colpo arriva o manca, il credito è la media dei due casi, e al turno dopo si
   * sceglie la mossa sapendo com'è andata. `sacrifice`: può usare le mosse che mandano KO chi le usa (Explosion…).
   */
  const play = (i: number, mode: Mode, { turns: field, sets }: FieldPlan, lock: string | null, switched: boolean, sacrifice: boolean): Play => {
    // Chi mette il meteo o il campo con una mossa ci passa il primo turno: danza, mossa Z e attacchi dal secondo
    const first = sets ? 2 : 1;
    const out: Play = { credit: 0, ko: 0, mode, field: field[first - 1], move: null, switched };
    if (lock && selfKO(lock) && !sacrifice) return out;
    let opening = 0;
    const run = (turn: number, st: State): Worth => {
      if (turn > TURNS) return worthOf(st.dmgs);
      const now = field[turn - 1];
      // Chiude il turno: il danno del colpo più quello a fine turno, poi il turno dopo
      const end = (d: number, next: Partial<State> = {}, residual: Residual | null = null): Worth => {
        const all = residual && !st.active.some(a => a.kind === residual.kind) ? [...st.active, { ...residual, from: turn }] : st.active;
        // La trappola finisce se chi la tiene non è più in campo
        const active = (next.gone ?? st.gone) ? all.filter(a => a.kind !== 'trap') : all;
        return run(turn + 1, { ...st, ...next, active, dmgs: [...st.dmgs, d + active.reduce((acc, a) => acc + a.at(turn - a.from + 1), 0)] });
      };
      // Turni obbligati: fuori dal campo, ricarica, la danza o la mossa Z del primo turno (la mossa Z non manca mai)
      if (turn < first || st.gone || st.rest) return end(0, { rest: false });
      if (mode === 'dance' && turn === first) return end(0, { boosts: addBoosts(st.boosts, setup ?? {}) });
      if (mode === 'z' && turn === first) return end(z ? z(i, now) : 0);

      // La mossa che apre la giocata che va KO prima; a pari merito quella che fa più danno
      const open = (m: string, { ko }: Worth, d: number) => {
        if (!ko || ko < out.ko - EPS || (ko < out.ko + EPS && d <= opening)) return;
        out.ko = ko; out.move = m; opening = d;
      };
      /** Quanto vale usare `m` in questo turno; null se non si può usare. */
      const use = (m: string): Worth | null => {
        const move = getMove(m)!;
        if (WEAR_STATUS.has(move.id)) return end(0, {}, residualOf(set, m, targets[i].set, true));
        const charges = !st.pending && !!move.flags.charge && !instantCharge(move.id, now, '');
        const charged = addBoosts(st.boosts, charges && CHARGE_BOOST.has(move.id) ? { spa: 1 } : null);
        // Due turni: al primo carica, al secondo colpisce; con la Power Herb colpisce subito, una volta
        if (charges && !st.herb) {
          const worth = end(0, { pending: m, boosts: charged });
          if (turn === first) open(m, worth, 0);
          return worth;
        }
        const after: Partial<State> = { pending: null, herb: st.herb && !charges, boosts: charged };
        const { d: full, acc } = hit(m, i, { boosts: charged, tera: mode === 'tera', noItem: st.itemGone, field: now });
        if (DELAYED_MOVES.has(move.id)) return st.active.some(a => a.kind === 'future') ? null : end(0, {}, { at: n => (n === 3 ? full : 0), kind: 'future' });
        const fails = (FIRST_TURN_MOVES.has(move.id) && turn > 1) || (move.id === 'poltergeist' && st.itemGone) || st.used.includes(move.id);
        let d = fails ? 0 : full;
        // Protean, Libero: il tipo cambia alla prima mossa; dopo, una mossa d'altro tipo non ha più lo STAB
        if (protean && mode !== 'tera' && st.ptype && move.type !== st.ptype) d /= 1.5;
        if (switched) d = afterSwitch(d);
        // Chi si sacrifica lo fa solo per un KO in un colpo, non per finire un bersaglio già colpito
        if (move.selfdestruct && d < 1) return null;
        const landed = end(d, {
          ...after,
          boosts: addBoosts(charged, changes.get(m)),
          rest: d > 0 && !!move.flags.recharge,
          gone: d > 0 && leavesField(move),
          itemGone: st.itemGone || (move.id === 'knockoff' && d > 0),
          used: ONCE_MOVES.has(move.id) ? [...st.used, move.id] : st.used,
          ptype: st.ptype ?? (protean ? move.type : null),
        }, residualOf(set, m, targets[i].set, d > 0));
        // Se manca il turno è andato (la mossa caricata pure), senza effetti
        const worth = acc < 1 ? blend(acc, landed, end(0, after)) : landed;
        if (turn === first) open(m, worth, d * acc);
        return worth;
      };
      const choices = (st.pending ? [st.pending] : lock ? [lock] : [...attacks, ...wearMoves]).filter(m => sacrifice || !selfKO(m));
      let best: Worth | null = null;
      for (const m of choices) { const worth = use(m); if (worth) best = best ? most(best, worth) : worth; }
      return best ?? end(0);
    };
    const { credit, ko } = run(1, { boosts: undefined, dmgs: [], active: [], pending: null, rest: false, gone: false, itemGone: false, herb: toID(set.item) === 'powerherb', used: [], ptype: null });
    // Se apre meglio una mossa di stato (Toxic…) il danno da mostrare è quello del colpo migliore
    return out.ko < ko - EPS ? { ...out, credit, ko, move: null } : { ...out, credit, ko };
  };

  // Strumento Scelta: la principale è la mossa col credito medio più alto, le altre valgono col turno del cambio
  const lockedPlays = new Map<string, Play[]>();
  const playLocked = (i: number, mode: Mode, f: number, sacrifice: boolean): Play => {
    const key = `${mode}|${f}|${sacrifice}`;
    let plays = lockedPlays.get(key);
    if (!plays) {
      const moves = attacks.length ? attacks : [null];
      const perMove = moves.map(m => targets.map((_, k) => play(k, mode, fields[f], m, false, sacrifice)));
      const other = moves.map((m, n) => (moves.length > 1 ? targets.map((_, k) => play(k, mode, fields[f], m, true, sacrifice)) : perMove[n]));
      // La principale si sceglie per il voto e, a parte, per il KO da mostrare
      const withMain = (of: (p: Play) => number): Play[] => {
        const average = perMove.map(c => targets.reduce((acc, target, k) => acc + target.weight * of(c[k]), 0));
        const main = average.indexOf(Math.max(...average));
        return targets.map((_, k) => moves.reduce((best, _m, n) => (n === main ? best : better(best, other[n][k])!), perMove[main][k]));
      };
      const voted = withMain(p => p.credit), shown = withMain(p => p.ko);
      plays = shown.map((p, k) => ({ ...p, credit: voted[k].credit }));
      lockedPlays.set(key, plays);
    }
    return plays[i];
  };
  const bestOf = (i: number, mode: Mode, sacrifice: boolean): Play =>
    fields.map((field, f) => (locked ? playLocked(i, mode, f, sacrifice) : play(i, mode, field, null, false, sacrifice))).reduce((a, b) => better(a, b)!);
  const playsAt = (i: number, sacrifice: boolean): Plays => ({
    base: bestOf(i, 'none', sacrifice),
    one: better(z && bestOf(i, 'z', sacrifice), tera && bestOf(i, 'tera', sacrifice)),
    dance: setup ? bestOf(i, 'dance', sacrifice) : null,
  });
  // Explosion, Self-Destruct, Final Gambit: contano solo se senza di loro nessuna giocata manda KO il bersaglio
  const anySacrifice = attacks.some(selfKO);
  return targets.map((_, i) => {
    const safe = playsAt(i, false);
    return anySacrifice && !safe.base.ko && !safe.one?.ko && !safe.dance?.ko ? playsAt(i, true) : safe;
  });
}
