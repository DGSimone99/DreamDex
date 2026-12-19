import { instantCharge, type FieldCondition, type HitOptions, type Target } from './damage';
import { attacksOf, battleAbility, battleSpecies, dex, getMove, toID } from './dex';
import type { TeamSet } from './sets';

/**
 * La giocata dei primi due turni (2026-12-18), uguale in singolo e in doppio: contro un bersaglio si prova ogni sequenza di
 * mosse, turno per turno, e il credito è quello della migliore. Nessuna quota messa a mano: danze, mosse Z e Tera,
 * precisione, danno a fine turno, meteo dei compagni e mosse speciali contano per quello che succede in quei due turni.
 */
const PLAN_TURNS = 2;

type Boosts = HitOptions['boosts'];
type Field = FieldCondition[];

/**
 * Il credito di una giocata dal danno di ogni turno: il danno medio per turno fin dove il bersaglio è KO, 0 se in due turni
 * non ci arriva. Un KO al primo colpo vale 1; una danza è un turno senza danno, danza + KO vale 0,5.
 */
export function planCredit(...turns: number[]): number {
  let sum = 0, best = 0;
  turns.slice(0, PLAN_TURNS).forEach((d, k) => {
    sum += Math.min(1, Math.max(0, d));
    if (sum >= 1) best = Math.max(best, Math.min(1, sum / (k + 1)));
  });
  return best;
}
/** Lo stesso colpo a ogni turno. */
const repeated = (d: number, turns = PLAN_TURNS): number[] => Array(turns).fill(d);

/** Strumento Scelta: una mossa che non è la principale costa un turno in più (uscire e rientrare): il danno x, al massimo 1, vale x / (1 + x). */
export const afterSwitch = (x: number): number => { const hit = Math.min(1, Math.max(0, x)); return hit / (1 + hit); };

/** Le trappole (Infestation, Magma Storm, Whirlpool…): oltre al colpo un ottavo dei PS a fine turno, un sesto con Binding Band. */
const isTrap = (id: string): boolean => dex.moves.get(id).volatileStatus === 'partiallytrapped';
/** Mosse che funzionano solo al primo turno in campo. */
const FIRST_TURN_MOVES = new Set(['fakeout', 'firstimpression']);
/** Mosse che dipendono dallo strumento del bersaglio (Knock Off lo toglie, Poltergeist fallisce senza). */
const ITEM_MOVES = new Set(['knockoff', 'poltergeist']);
/** Mosse che funzionano una volta: chi le usa perde il tipo. */
const ONCE_MOVES = new Set(['burnup', 'doubleshock']);
/** Mosse che colpiscono alla fine del terzo turno, contando quello in cui si usano: nei due turni valgono 0. */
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

/** Con cosa si apre la giocata: solo le mosse, una danza, la mossa Z al primo turno, la Tera (resta attiva nei due turni). */
type Mode = 'none' | 'dance' | 'z' | 'tera';

/** Sotto questa differenza due crediti sono uguali (arrotondamenti del computer). */
export const EPS = 1e-9;
/** La giocata col credito più alto; a pari credito la prima. */
export const better = (a: Play | null, b: Play | null): Play | null => (!a || (b && b.credit > a.credit + EPS) ? b : a);

/** Com'è messa la giocata all'inizio di un turno. */
interface State {
  boosts: Boosts; dmgs: number[]; active: (Residual & { from: number })[];
  /** La mossa in carica, il turno di ricarica, e se chi attacca non è più in campo. */
  pending: string | null; rest: boolean; gone: boolean;
  itemGone: boolean; herb: boolean; used: string[];
  /** Protean, Libero: il tipo preso con la prima mossa. */
  ptype: string | null;
}

/** Il colpo di una mossa sull'i-esimo bersaglio: danno quando colpisce (al massimo 1) e precisione. */
type PlanHit = (move: string, i: number, options: { boosts?: Boosts; tera?: boolean; noItem?: boolean; field: Field }) => { d: number; acc: number };

interface PlanInput {
  set: TeamSet;
  targets: readonly { set: Target; weight: number }[];
  /** Le condizioni che il membro porta da sé. */
  own: Field;
  /** I campi possibili, ognuno col campo di ogni turno: se sono più d'uno il membro usa quello che gli conviene. */
  fields: Field[][];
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

/** La giocata migliore di un tipo: il credito e il colpo che la apre, per mostrare il danno dietro il voto. */
export interface Play {
  credit: number; mode: Mode;
  /** Il campo del primo turno. */
  field: Field;
  /** La mossa d'attacco che apre; null: il colpo migliore del set. */
  move: string | null;
  /** Strumento Scelta: non è la principale, il danno vale col turno del cambio (`afterSwitch`). */
  switched: boolean;
}
/** Le giocate migliori: senza niente, con la mossa Z o la Tera, con una danza al primo turno (null se il membro non ce l'ha). */
export interface Plays { base: Play; one: Play | null; dance: Play | null }

/** Per ogni bersaglio, le giocate migliori nei primi due turni. */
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
    const repeat = (mode: Mode, ...turns: number[]): Play => ({ credit: planCredit(...turns), mode, field: own, move: null, switched: false });
    return targets.map((_, i) => ({
      base: repeat('none', ...repeated(plain[i])),
      one: better(z && repeat('z', z(i, own), ...repeated(plain[i], PLAN_TURNS - 1)), tera && repeat('tera', ...repeated(tera[i]))),
      dance: danced && repeat('dance', 0, ...repeated(danced[i], PLAN_TURNS - 1)),
    }));
  }

  /**
   * Il credito della giocata migliore sul bersaglio `i`. `lock`: la mossa su cui resta con uno strumento Scelta; `switched`:
   * non è la principale. Precisione: ogni colpo arriva o manca, il credito è la media dei due casi, e al turno dopo si
   * sceglie la mossa sapendo com'è andata. `sacrifice`: può usare le mosse che mandano KO chi le usa (Explosion…).
   */
  const play = (i: number, mode: Mode, field: Field[], lock: string | null, switched: boolean, sacrifice: boolean): Play => {
    const out: Play = { credit: 0, mode, field: field[0], move: null, switched };
    if (lock && selfKO(lock) && !sacrifice) return out;
    let opening = 0;
    const run = (turn: number, st: State): number => {
      if (turn > PLAN_TURNS) return planCredit(...st.dmgs);
      const now = field[turn - 1];
      // Chiude il turno: il danno del colpo più quello a fine turno, poi il turno dopo
      const end = (d: number, next: Partial<State> = {}, residual: Residual | null = null): number => {
        const all = residual && !st.active.some(a => a.kind === residual.kind) ? [...st.active, { ...residual, from: turn }] : st.active;
        // La trappola finisce se chi la tiene non è più in campo
        const active = (next.gone ?? st.gone) ? all.filter(a => a.kind !== 'trap') : all;
        return run(turn + 1, { ...st, ...next, active, dmgs: [...st.dmgs, d + active.reduce((acc, a) => acc + a.at(turn - a.from + 1), 0)] });
      };
      // Turni obbligati: fuori dal campo, ricarica, la danza o la mossa Z del primo turno (la mossa Z non manca mai)
      if (st.gone || st.rest) return end(0, { rest: false });
      if (mode === 'dance' && turn === 1) return end(0, { boosts: addBoosts(st.boosts, setup ?? {}) });
      if (mode === 'z' && turn === 1) return end(z ? z(i, now) : 0);

      // La mossa che apre la giocata migliore; a pari credito quella che fa più danno
      const open = (m: string, credit: number, d: number) => {
        if (!credit || credit < out.credit - EPS || (credit < out.credit + EPS && d <= opening)) return;
        out.credit = credit; out.move = m; opening = d;
      };
      /** Il credito usando `m` in questo turno; null se non si può usare. */
      const use = (m: string): number | null => {
        const move = getMove(m)!;
        if (WEAR_STATUS.has(move.id)) return end(0, {}, residualOf(set, m, targets[i].set, true));
        const charges = !st.pending && !!move.flags.charge && !instantCharge(move.id, now, '');
        const charged = addBoosts(st.boosts, charges && CHARGE_BOOST.has(move.id) ? { spa: 1 } : null);
        // Due turni: al primo carica, al secondo colpisce; con la Power Herb colpisce subito, una volta
        if (charges && !st.herb) {
          const credit = end(0, { pending: m, boosts: charged });
          if (turn === 1) open(m, credit, 0);
          return credit;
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
        const credit = acc < 1 ? acc * landed + (1 - acc) * end(0, after) : landed;
        if (turn === 1) open(m, credit, d * acc);
        return credit;
      };
      const choices = (st.pending ? [st.pending] : lock ? [lock] : [...attacks, ...wearMoves]).filter(m => sacrifice || !selfKO(m));
      const credits = choices.map(use).filter((c): c is number => c !== null);
      return credits.length ? Math.max(...credits) : end(0);
    };
    const credit = run(1, { boosts: undefined, dmgs: [], active: [], pending: null, rest: false, gone: false, itemGone: false, herb: toID(set.item) === 'powerherb', used: [], ptype: null });
    // Se apre meglio una mossa di stato (Toxic…) il danno da mostrare è quello del colpo migliore
    return out.credit < credit - EPS ? { ...out, credit, move: null } : { ...out, credit };
  };

  // Strumento Scelta: la principale è la mossa col credito medio più alto, le altre valgono col turno del cambio
  const lockedPlays = new Map<string, Play[]>();
  const playLocked = (i: number, mode: Mode, f: number, sacrifice: boolean): Play => {
    const key = `${mode}|${f}|${sacrifice}`;
    let plays = lockedPlays.get(key);
    if (!plays) {
      const moves = attacks.length ? attacks : [null];
      const perMove = moves.map(m => targets.map((_, k) => play(k, mode, fields[f], m, false, sacrifice)));
      const average = perMove.map(c => targets.reduce((acc, target, k) => acc + target.weight * c[k].credit, 0));
      const main = average.indexOf(Math.max(...average));
      plays = targets.map((_, k) => moves.reduce((best, m, n) => (n === main ? best : better(best, play(k, mode, fields[f], m, true, sacrifice))!), perMove[main][k]));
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
    return anySacrifice && !safe.base.credit && !safe.one?.credit && !safe.dance?.credit ? playsAt(i, true) : safe;
  });
}
