import { ownConditions } from './coverage';
import { bestHit, type ClashCondition } from './damage';
import { battleAbility, battleSpecies, getMove, toID } from './dex';
import type { TeamSet } from './sets';
import {
  afterHit, clampStage, NO_INTIMIDATE, parSpeed, pranksterBlocked, PROTECT_MOVES, sleepTurns, stage, STATUS_MOVES, statusCut as statusCutOf, DUO_LOST_FOR_ZERO,
  fieldTurns, knockedAttack, knockedDefense, phazeFails, RECOVERY_PRESSURE, SEED_TICK, sustainOf, toxicTick, LOST_FOR_ZERO, REGENERATOR, STALL_COST, LOST_FREE,
  RESIST_BERRIES, PINCH_HEAL_BERRIES, PINCH_BOOST_BERRIES, isClashBerry,
} from './clashRules';
import { setupBoosts } from './setupBoosts';
import { rangeFrom, type DuelEvent, type DuelLog, type DuelSide, type HitRange } from './breakthrough';
import type { SidePlan, ClashResult, ClashEntry, FoeState, FieldState, ClashStart, PairEvent, PairLog, ClashSetup } from './clashTypes';
import { MAX_UPS, oneMove, type Attack, type Fighter, type Arena, FIELD_MOVE_IDS, lastIn, setNum, arenaFor } from './clashArena';
import { plansOf } from './clashPlans';
import { type EntryScene, entryCost, saveGame, savedGames, sameGame } from './clashGames';

/**
 * Lo scontro della prova del Meta, uno per volta. Doppio (2026-12-06, utente): una coppia del team contro una minaccia e il
 * suo compagno, tutti e quattro già in campo a vita piena. È vinto quando cadono tutti e due (`duo`); dei nostri entra una
 * riserva sola, quando uno cade o esce col pivot. Singolo (2026-12-10): uno contro uno, con la minaccia che resta in campo
 * da uno scontro all'altro (la regia è in singleBreak.ts). È un modello, non una partita:
 * Protect solo per la mossa ad area che colpirebbe il compagno, per logorare e (2026-12-09, utente) al primo turno per chi è
 * il bersaglio di un Fake Out. Focus Sash: a vita piena un colpo solo lascia 1 PS.
 * Taunt (2026-12-09) al primo turno: per 3 turni il bersaglio attacca e basta; Trick Room, Tailwind, schermi e
 * potenziamento fermati si riprovano quando Taunt finisce. Mosse di stato (2026-12-09) al primo turno: sonno 2 turni
 * (1 se la mossa sbaglia spesso), scottatura e paralisi a valore atteso come nel singolo (statusMoves.ts). I colpi che
 * abbassano sempre le statistiche di chi colpiscono (Icy Wind, Electroweb, Snarl, Breaking Swipe…) le abbassano, e chi li
 * ha può aprire con loro al turno 1. Strumenti Scelta e Gorilla Tactics (2026-12-09): bloccati sul primo attacco, niente
 * mosse d'aiuto. Yawn: sonno alla fine del turno dopo. Danno medio.
 */

/** Quanti turni dura al massimo lo scontro. */
export const PAIR_TURNS = 6;

/** Sotto questa soglia due numeri sono uguali. */
const EPS = 1e-9;
/** Uno schermo in doppio toglie un terzo del danno (2732/4096), per 5 turni (8 con Light Clay). */
const SCREEN_CUT = 2732 / 4096;
/** Uno schermo in singolo dimezza il danno. */
const SCREEN_CUT_SINGLES = 0.5;
/** Cosa fa ognuno nel turno. I primi tre non sono mosse di stato: le azioni nuove vanno in fondo (vedi isStatus). */
const K_NONE = 0, K_ATTACK = 1, K_FAKE = 2, K_REDIRECT = 3, K_TAILWIND = 4, K_ROOM = 5, K_PROTECT = 6, K_SCREEN = 7, K_SETUP = 8, K_TAUNT = 9, K_STATUS = 10, K_PIVOT = 11, K_FIELD = 12;
/** Gli aiuti al compagno (doppio, 2026-12-11): Helping Hand, Coaching, la cura. */
const K_HELP = 13, K_COACH = 14, K_MEND = 15;
/** After You e Wide Guard (doppio, 2026-12-11). */
const K_AFTER = 16, K_WIDE = 17;
/** Encore e Substitute (2026-12-11). */
const K_ENCORE = 18, K_SUB = 19;
/** Le azioni che Taunt ferma: tutte le mosse di stato. */
const isStatus = (k: number) => k > K_FAKE;
/** Le azioni che Encore fa ripetere (2026-12-11): le mosse di stato, tranne il pivot. */
const repeatable = (k: number) => k > K_FAKE && k !== K_PIVOT;
/** Le abilità che fermano le mosse con priorità contro di sé e il compagno (Armor Tail, Dazzling, Queenly Majesty). */
const PRIO_WALLS = new Set(['armortail', 'dazzling', 'queenlymajesty']);
const MEND_BOTH = new Set(['lifedew', 'lunarblessing']);
/** I posti degli avversari di ogni lato. */
const FOES = [[2, 3], [0, 1]] as const;
/** Alza (o abbassa) di `by` gli stadi numero `i` della riga, fra −6 e +6. */
const bump = (row: number[], i: number, by: number) => { row[i] = clampStage(row[i] + by); };
/** Quanto costa a `f` toccare `d` con `attack`: Rocky Helmet, Rough Skin e simili. */
const touchCost = (f: Fighter, attack: Attack, d: Fighter): number =>
  (attack.contact && d.touch > 0 && !(attack.punch ? f.noTouchPunch : f.noTouch) ? d.touch * attack.hits : 0);

/**
 * Il tavolo su cui si giocano gli scontri (2026-12-17, velocità): le funzioni e gli elenchi dello stato si creano una volta
 * sola e ogni scontro li rimette a zero (`reset`). Prima nascevano da capo a ogni scontro, decine di migliaia di volte a
 * voto. Uno scontro per volta: non si può giocarne uno dentro un altro.
 */
function makeTable() {
  let setup!: ClashSetup;
  let start: ClashStart | undefined;
  let arena!: Arena, base!: Arena;
  /** Lo schermo vale metà in singolo, un terzo in meno in doppio. */
  let screenCut = 1;
  /** Il meteo e il terreno di adesso: chi entra porta il suo al posto di quello dello stesso genere (dal singolo). */
  let field: ClashCondition[] = [];
  /** I quattro in campo, per posto (0 e 1 mine, 2 la minaccia, 3 il suo compagno): chi entra dalla panchina prende il posto di chi è caduto. */
  const F: (Fighter | null)[] = [null, null, null, null];
  let left: Fighter[] = [];
  /** Il turno in cui la minaccia è caduta, con `duo` tutti e due (-1 = in piedi), e chi l'ha chiusa. */
  let down = -1;
  let downBy: 0 | 1 | null = null;
  /** Coppia vera: per vincere devono cadere tutti e due (se la minaccia ha un compagno), e si finisce il turno. */
  let duo = false;
  /** I membri persi che valgono zero: con una coppia vera tre, i due in campo e la riserva. */
  let zeroAt = LOST_FOR_ZERO;
  const foesDown = () => hp[2] <= EPS && (!duo || hp[3] <= EPS);
  /** Quanta vita resta alla minaccia (coppia vera: la media dei due). */
  const foeHp = () => (duo && F[3] ? (Math.max(0, hp[2]) + Math.max(0, hp[3])) / 2 : Math.max(0, hp[2]));
  /** Il posto `q` ha un Pokémon in piedi. */
  const alive = (q: number) => !!F[q] && hp[q] > EPS;
  /** La minaccia è appena caduta: lo segna (una volta sola); true se lo scontro finisce adesso (senza finire il turno). */
  const fell = (turn: number, closer: 0 | 1 | null): boolean => {
    if (down < 0) { down = turn; downBy = closer; }
    return !duo;
  };
  const dmgP = (a: number, idx: number, d: number, many: boolean, ups = 0) => arena.dmg(F[a]!.id, idx, F[d]!.id, many, ups, hp[d] >= 1 - EPS);
  const pickP = (a: number, d: number, many: boolean, noAlly: boolean, ups = 0) => arena.pick(F[a]!.id, F[d]!.id, many, noAlly, ups, F[a ^ 1]?.id ?? -1);
  const hurtsP = (a: number) => arena.hurtsAlly(F[a]!.id, F[a ^ 1]?.id ?? -1);
  /** I membri di mine già usciti (caduti): ognuno conta 1 nei membri persi. */
  let gone = 0;
  const plans: SidePlan[] = [];
  const hp = [0.5, 0, 0, 0];
  /** Il diario (solo singolo, solo per la scheda Meta): gli eventi del nostro al posto 0 e della minaccia al posto 2. */
  let L: DuelLog | undefined;
  let roll: ClashStart['roll'];
  let PL: PairLog | undefined;
  /** Si sta scrivendo un diario. */
  let logging = false;
  /** Come la partita ha usato la panchina: chi è entrato (un bit per posto in panchina) e ogni scelta di chi far entrare. */
  let called = 0;
  let scenes: EntryScene[] | null = null;
  const said = (at: number) => (PL ? true : !!L && (at === 0 || at === 2));
  const sideOf = (at: number): DuelSide => (at === 2 ? 'foe' : 'me');
  const life = () => ({ meHp: Math.max(0, hp[0]), foeHp: Math.max(0, hp[2]) });
  /** L'azione del diario del doppio ancora aperta: si chiude (vita dopo) alla prossima, a fine azioni o alla fine. */
  let cur: Extract<PairEvent, { kind: 'act' }> | null = null;
  const snap = () => hp.map(v => Math.max(0, Math.min(1, v)));
  const closeAct = () => { if (cur) { cur.after = snap(); cur = null; } };
  const pairSay = (e: PairEvent) => { closeAct(); PL!.events.push(e); };
  // Nel doppio le righe del singolo servono solo a dare il nome alla mossa e a dire se è andata a vuoto
  const say = (e: DuelEvent) => {
    if (!PL) { L?.events.push(e); return; }
    if (!cur) return;
    // Reflect o Light Screen: quale dei due si sa solo quando si mette
    if ('move' in e && e.move && (!cur.move || e.kind === 'field')) cur.move = e.move;
    if (e.kind === 'fail') cur.fail = true;
  };
  const nameOf = (id: string) => getMove(id)?.name ?? id;
  const moveIn = (f: Fighter, test: (id: string) => boolean) => nameOf(f.set.moves.find(m => test(toID(m))) ?? '');
  /** Il danno da tiro minimo a tiro massimo di un colpo del diario (come hitRange del singolo vecchio). */
  const rangeOf = (at: number, move: string, t: number, damage: number, z = false): HitRange => {
    if (damage <= 0) return {};
    // La mossa Z (come zdmg): la migliore del set, che non manca mai
    const raw = z ? bestHit(F[at]!.set, F[t]!.set, { conditions: field, z: true }) : bestHit(oneMove(F[at]!.set, move), F[t]!.set, { conditions: field });
    return rangeFrom(raw, damage);
  };
  /** Chi ferisce chi lo tocca: Rocky Helmet o l'abilità (Rough Skin, Iron Barbs). */
  const touchName = (t: number) => (F[t]!.item === 'rockyhelmet' ? 'Rocky Helmet' : battleAbility(F[t]!.set));
  /** La causa di quello che un attacco costa a chi lo usa: assorbe, contraccolpo, Life Orb. */
  const lossName = (attack: Attack) => (attack.selfLoss < 0 ? 'drain' : attack.selfLoss > 0 ? nameOf(attack.move) : 'Life Orb');
  /** La mossa con cui si cura (la minaccia con Regenerator: esce e rientra). */
  const healName = (f: Fighter) => sustainOf(f.set, field).healMove || (f.regen ? 'Regenerator' : '');
  /** Destiny Bond andato a segno durante un colpo: si dice dopo la riga del colpo. */
  let bondHit = -1;
  /** Tailwind: l'ultimo turno in cui vale, per lato. Trick Room: acceso o spento (conta dal turno 2). */
  const tailwindUntil = [0, 0];
  /** Trick Room: dura 5 turni contando quello in cui si mette (vale dal turno dopo). */
  let roomOn = false, roomFrom = 2, roomUntil = Infinity;
  /** Vita tolta alla minaccia coi colpi dei nostri. */
  let dealtFoe = 0;
  /** Schermi: l'ultimo turno in cui valgono, per lato, sui colpi fisici e speciali. Chi si è potenziato. */
  const physUntil = [0, 0], specUntil = [0, 0];
  /** Quante volte si è potenziato ognuno (0–MAX_UPS). */
  const boosted = [0, 0, 0, 0];
  /** Il turno in corso e Trick Room attiva (per la velocità dentro attackOf). */
  let nowTurn = 1, roomNow = false;
  /** Chi ha già mosso nel turno in corso: Sucker Punch su di lui fallisce (2026-12-10). */
  let movedNow = 0;
  /** Il posto `t` è al riparo dalle mosse con priorità: Armor Tail, Dazzling o Queenly Majesty su di lui o sul compagno in campo. */
  const prioWall = (t: number): boolean => !!F[t] && (PRIO_WALLS.has(F[t]!.ability) || (alive(t ^ 1) && PRIO_WALLS.has(F[t ^ 1]!.ability)));
  /** Su chi usare Encore: l'avversario in piedi che al turno prima ha fatto una mossa che non attacca (prima la minaccia); -1 nessuno. */
  const encoreAim = (at: number): number => {
    for (const q of FOES[F[at]!.side]) if (alive(q) && repeatable(lastDone[q]) && encoreUntil[q] < nowTurn) return q;
    return -1;
  };
  /** Chi ha Helping Hand dal compagno in questo turno (un bit per posto). */
  let helpedNow = 0;
  /**
   * L'aiuto di `at` al compagno in questo turno: la cura se serve (Life Dew e Lunar Blessing se ai due manca almeno
   * metà vita in tutto, le altre se il compagno è a metà o sotto), Coaching al turno 1, Helping Hand; K_NONE: attacca.
   */
  const supportNow = (at: number, turn: number): number => {
    const f = F[at]!, m = at ^ 1;
    if (f.mend && (MEND_BOTH.has(f.mend) ? (1 - hp[at]) + (1 - hp[m]) >= 0.5 - EPS : hp[m] <= 0.5 + EPS)) return K_MEND;
    if (turn === 1 && f.coach) return K_COACH;
    // After You se il compagno muoverebbe dopo almeno un avversario
    if (f.afterYou && FOES[f.side].some(q => alive(q) && (roomNow ? speedOf(q) > speedOf(m) : speedOf(q) < speedOf(m)) === false)) return K_AFTER;
    if (f.helping) return K_HELP;
    return K_NONE;
  };
  const speedUp = (at: number) => stage(clampStage((F[at]!.setup?.spe ?? 0) * boosted[at])) / (knocked[at] && F[at]!.item === 'choicescarf' ? 1.5 : 1);
  /** Chi dei nostri è uscito col cambio: la vita con cui rientrerebbe, e quanta ne ha persa (conta finché non rientra). */
  const benchHp: number[] = [];
  const away = new Map<number, number>();
  const awayLoss = () => { let total = 0; if (away.size) for (const v of away.values()) total += v; return total; };
  // Regenerator (dal singolo): chi resta in piedi recupera un terzo quando esce, alla fine
  const onField = (p: number) => (!F[p] ? 0 : hp[p] > EPS ? Math.max(0, 1 - hp[p] - (F[p]!.regen ? REGENERATOR : 0)) : 1);
  /** I membri persi davvero (vedi ClashResult.shownLost): chi è caduto, la vita persa da chi è in campo e da chi è uscito. */
  const realLost = () => gone + onField(0) + onField(1) + awayLoss();
  /** Il set con cui il nostro al posto `p` è stato dato (Ditto: prima di trasformarsi). */
  const origin = (p: number): TeamSet | null => {
    const id = F[p]?.id ?? -1;
    return id < 0 ? null : id < 2 ? setup.mine[id] : (setup.bench ?? [])[id - 4] ?? null;
  };
  /** Chi è entrato dalla panchina, per posto (vedi ClashResult.enter). */
  const entered: [ClashEntry | null, ClashEntry | null] = [null, null];
  /** Il posto `p` dei nostri ha un nuovo arrivato, in campo dal turno `turn`; chi c'era è caduto (`ko`) o uscito al turno `out`. */
  const seated = (p: number, turn: number, ko: boolean, out: number) => {
    const set = origin(p);
    if (!set) return;
    const was = entered[p];
    entered[p] = { set, turn, ko: was ? was.ko : ko, out: was ? was.out : out };
  };
  const entries = () => (entered[0] || entered[1] ? { enter: [entered[0], entered[1]] as [ClashEntry | null, ClashEntry | null] } : {});
  const result = (stopped: boolean, turns: number, closer: 0 | 1 | null): ClashResult => (closeAct(), {
    ...entries(),
    stopped, turns, closer: stopped ? closer : null, threatHp: down >= 0 ? 0 : foeHp(), dealt: dealtFoe, foe: foeNow(turns), field: fieldNow(turns),
    lost: stopped ? Math.min(zeroAt, realLost()) : zeroAt,
    shownLost: realLost(),
    hp: [Math.max(0, hp[0]), Math.max(0, hp[1])],
  });
  /** Persi i membri per lo zero: se la minaccia era già caduta (si finiva il turno) è fermata, ma coi membri persi. */
  const lose = (turn: number): ClashResult => (down >= 0 ? result(true, down, downBy) : result(false, turn, null));
  /**
   * A fine turni, minaccia e nostri in piedi: il muro tiene (STALL_COST, meno se le abbiamo tolto vita; chi si cura non
   * paga la vita persa). Il muro, chi è in campo, non paga mai più di un membro (come nel singolo vecchio).
   */
  const stalled = (turns: number): ClashResult => {
    const kept = (p: number) => (!F[p] ? 0 : hp[p] <= EPS ? 1 : F[p]!.heal > 0 ? 0 : onField(p));
    const taken = (q: number) => (hp[q] <= EPS ? 1 : F[q]!.heal > 0 ? 0 : Math.max(0, 1 - hp[q]));
    const progress = duo && F[3] ? (taken(2) + taken(3)) / 2 : taken(2);
    const wall = [0, 1].find(alive) ?? 0;
    const share = (p: number) => (p === wall ? Math.min(1, kept(p) + STALL_COST * (1 - progress)) : kept(p));
    return { ...result(true, turns, null), lost: Math.min(zeroAt, gone + share(0) + share(1) + awayLoss()) };
  };
  // Chi vuole colpire ognuno ('split': l'avversario a cui fa più male, deciso all'inizio) e chi si protegge con 'use'
  const want = [0, 0, 0, 0];
  const shield = [false, false, false, false];
  const aim = (f: Fighter) => {
    const x = (1 - f.side) * 2, y = x + 1;
    const plan = plans[f.side];
    if (plan.target === 'first' || !F[y]) want[f.at] = x;
    else if (plan.target === 'second') want[f.at] = y;
    else {
      const dx = pickP(f.at, x, true, false), dy = pickP(f.at, y, true, false);
      want[f.at] = (dy ? dmgP(f.at, dy.idx, y, dy.spread) : 0) > (dx ? dmgP(f.at, dx.idx, x, dx.spread) : 0) ? y : x;
    }
  };
  const kind = [K_NONE, K_NONE, K_NONE, K_NONE];
  /** Per lato: chi attira i colpi a bersaglio singolo in questo turno (Follow Me, Rage Powder), o -1. */
  const drawing = [-1, -1];
  /** Taunt: l'ultimo turno in cui ognuno non può usare mosse di stato. Chi è stato fermato riprova la sua mossa quando Taunt finisce. */
  const tauntUntil = [0, 0, 0, 0];
  /** Encore (2026-12-11): fino a che turno ripete la sua mossa che non attacca, e quale; chi ha già usato Encore. */
  const encoreUntil = [0, 0, 0, 0], encoreKind = [K_NONE, K_NONE, K_NONE, K_NONE], encoreTo = [-1, -1, -1, -1];
  /** L'ultima azione fatta davvero da ognuno (per Encore). */
  const lastDone = [K_NONE, K_NONE, K_NONE, K_NONE];
  /** La vita del Substitute (in frazione della vita piena): 0 senza. */
  const subHp = [0, 0, 0, 0];
  const retry = [K_NONE, K_NONE, K_NONE, K_NONE];
  const tauntTo = [0, 0, 0, 0];
  /** Gli stati (2026-12-09), come nel singolo a valore atteso: scottatura e paralisi quanto attecchiscono (0–1), sonno in turni. */
  const brn = [0, 0, 0, 0], par = [0, 0, 0, 0], sleep = [0, 0, 0, 0];
  const statusTo = [0, 0, 0, 0];
  const statusId = ['', '', '', ''];
  /** Veleno grave (quanto attecchisce e da quanti turni), Leech Seed (quanto attecchisce e chi lo ha messo), 2026-12-09. */
  const toxN = [0, 0, 0, 0], toxTurns = [0, 0, 0, 0], seedN = [0, 0, 0, 0], seedBy = [-1, -1, -1, -1];
  /** Lo strumento tolto da Knock Off; le difese che si è tolto da solo (Close Combat); Destiny Bond attivo, usato al turno prima; l'ultimo danno fatto. */
  const knocked = [false, false, false, false];
  /** Chi ha consumato il suo strumento (bacca, Weakness Policy, Focus Sash), per lottatore: non lo ha più. */
  const used: boolean[] = [];
  const holds = (t: number): boolean => !!F[t] && !!F[t]!.item && !knocked[t] && !used[F[t]!.id];
  /** Unburden: senza più lo strumento che aveva (consumato o tolto da Knock Off), velocità doppia. */
  const unburdened = (t: number): boolean => F[t]!.ability === 'unburden' && !!F[t]!.item && (knocked[t] || used[F[t]!.id]);
  const ripe = (t: number): boolean => F[t]!.ability === 'ripen';
  /** Custap Berry mangiata: la prossima mossa va prima, a pari priorità. Cud Chew: la bacca si rimangia (id → turno). */
  const custap = [false, false, false, false];
  const cud: number[] = [];
  /** L'effetto della bacca `item` su `t` (Ripen: doppio); mangiandola per la prima volta, Cheek Pouch cura un terzo in più. */
  const berryEffect = (t: number, item: string) => {
    const r = ripe(t) ? 2 : 1, b0 = hp[t];
    if (item === 'sitrusberry') hp[t] = Math.min(1, hp[t] + 0.25 * r);
    else if (PINCH_HEAL_BERRIES.has(item)) hp[t] = Math.min(1, hp[t] + r / 3);
    else if (item in PINCH_BOOST_BERRIES) {
      const stat = PINCH_BOOST_BERRIES[item];
      if (stat === 'atk' || stat === 'spa') bump(lowered[t], stat === 'atk' ? 0 : 1, r);
      else if (stat === 'def' || stat === 'spd') bump(guard[t], stat === 'def' ? 0 : 1, r);
      else bump(slowed, t, r);
    } else if (item === 'custapberry') custap[t] = true;
    if (F[t]!.ability === 'cheekpouch') hp[t] = Math.min(1, hp[t] + 1 / 3);
    if (said(t) && Math.abs(hp[t] - b0) > EPS) {
      if (held) held.push({ t, gain: hp[t] - b0 });
      else say({ kind: 'end', side: sideOf(t), source: F[t]!.set.item, ...life() });
    }
  };
  /**
   * La bacca che scatta durante un colpo (Sitrus sotto metà) si dice DOPO la riga del colpo (2026-12-15, utente: nei turni
   * la cura usciva prima del colpo e sembrava un danno). `held` raccoglie le cure durante `hurt`; `sayHit` scrive il colpo
   * con la vita senza la cura, poi la riga della bacca. Solo il diario: la vita vera non cambia.
   */
  let held: { t: number; gain: number }[] | null = null;
  const sayHit = (make: () => DuelEvent | null) => {
    const list = held ?? [];
    held = null;
    for (const h of list) hp[h.t] -= h.gain;
    const e = make();
    if (e) say(e);
    for (const h of list) hp[h.t] += h.gain;
    for (const h of list) say({ kind: 'end', side: sideOf(h.t), source: F[h.t]!.set.item, ...life() });
  };
  /** `t` mangia la sua bacca: l'effetto, poi lo strumento non c'è più; Cud Chew la rimangia alla fine del turno dopo. */
  const eat = (t: number) => {
    const f = F[t]!;
    berryEffect(t, f.item);
    used[f.id] = true;
    if (f.ability === 'cudchew') cud[f.id] = nowTurn + 1;
  };
  /** Le bacche che scattano con la vita: Sitrus a metà, le altre a un quarto (Gluttony: a metà). */
  const ripen = (t: number) => {
    if (!holds(t) || hp[t] <= EPS) return;
    const item = F[t]!.item;
    const pinch = item in PINCH_BOOST_BERRIES || PINCH_HEAL_BERRIES.has(item) || item === 'custapberry';
    if ((item === 'sitrusberry' && hp[t] <= 0.5 + EPS) || (pinch && hp[t] <= (F[t]!.ability === 'gluttony' ? 0.5 : 0.25) + EPS)) eat(t);
  };
  /** Lum Berry: cura subito il primo stato (attecchisce e se ne va), poi non c'è più. */
  const lumNow = (t: number): boolean => {
    if (!holds(t) || F[t]!.item !== 'lumberry') return false;
    used[F[t]!.id] = true;
    if (F[t]!.ability === 'cudchew') cud[F[t]!.id] = nowTurn + 1;
    return true;
  };
  const guard = [[0, 0], [0, 0], [0, 0], [0, 0]];
  const bondActive = [false, false, false, false], bondedLast = [false, false, false, false];
  const lastOut = [0, 0, 0, 0];
  /** La mossa Z già usata; si è protetto al turno prima (logoramento). */
  const zUsed = [false, false, false, false], shielded = [false, false, false, false];
  /** Yawn: il turno alla fine del quale si addormenta (0 = no). */
  const drowsy = [0, 0, 0, 0];
  const statused = (t: number) => brn[t] > 0 || par[t] > 0 || sleep[t] > 0 || toxN[t] > 0;
  /** Quanto restano dei colpi di `at`: scottato i fisici a metà (non con Guts), paralizzato un turno su quattro perso. */
  const statusCut = (at: number, physical: boolean) => statusCutOf(physical, F[at]!.guts, brn[at], par[at]);
  /** Il colpo su `t` da `by`: con la Sash (a vita piena, colpo singolo, non tolta da Knock Off) resta a 1 PS; caduto con Destiny Bond attivo, porta giù chi l'ha colpito. */
  const hurt = (t: number, damage: number, multi = false, by = -1, idx = -1, physical = false) => {
    const before = hp[t], d = F[t]!;
    // Il Substitute prende il colpo al posto suo (tranne le mosse che lo passano): la vita non cambia
    if (by >= 0 && subHp[t] > EPS && damage > EPS && !(idx >= 0 && idx < F[by]!.attacks.length && F[by]!.attacks[idx].passSub)) { subHp[t] = Math.max(0, subHp[t] - damage); return; }
    // Friend Guard del compagno in campo: un quarto in meno sui colpi
    if (by >= 0 && alive(t ^ 1) && F[t ^ 1]!.ability === 'friendguard') damage *= 0.75;
    // Il tipo del colpo (per le bacche di resistenza e Weakness Policy): solo per gli attacchi veri, e solo se lo strumento di chi lo prende ci bada
    const kind = idx >= 0 && by >= 0 && damage > EPS && d.reacts && holds(t) ? arena.info(F[by]!.id, idx, d.id) : null;
    const resists = holds(t) ? RESIST_BERRIES[d.item] : undefined;
    if (kind && resists === kind.type && (kind.superEffective || resists === 'Normal')) { damage *= ripe(t) ? 0.25 : 0.5; eat(t); }
    const sashed = d.sash && holds(t) && !multi && before >= 1 - EPS && before - damage <= EPS;
    hp[t] = afterHit(hp[t], damage, d.sash && holds(t) && !multi);
    if (sashed) used[d.id] = true;
    if (hp[t] <= EPS && bondActive[t] && by >= 0 && F[by]!.side !== d.side) { hp[by] = 0; bondHit = t; }
    if (hp[t] <= EPS || !kind) { if (hp[t] > EPS) ripen(t); return; }
    // Dopo il colpo: Weakness Policy (+2 Attacco e Attacco Speciale su un super efficace), Kee e Maranga Berry (+1 alla difesa colpita)
    if (holds(t) && d.item === 'weaknesspolicy' && kind.superEffective) {
      bump(lowered[t], 0, 2); bump(lowered[t], 1, 2); used[d.id] = true;
    } else if (holds(t) && (d.item === 'keeberry' ? physical : d.item === 'marangaberry' && !physical)) {
      bump(guard[t], physical ? 0 : 1, ripe(t) ? 2 : 1); eat(t);
    }
    ripen(t);
  };
  /** Chi è il bersaglio di un Fake Out al turno 1 (da uno dei due piani): se ha Protect, si protegge. */
  const fakeAimed = [false, false, false, false];
  const noAlly = [false, false, false, false];
  /** Su chi va il Fake Out di ognuno (tutti e due i lati possono averne uno). */
  const fakeTo = [0, 0, 0, 0];
  /** Gli stadi di Attacco e Attacco Speciale che ognuno si è tolto da solo (Overheat, Draco Meteor…), 2026-12-09. */
  const lowered = [[0, 0], [0, 0], [0, 0], [0, 0]];
  const weaken = (at: number, physical: boolean): number => stage(lowered[at][physical ? 0 : 1]);
  /** Gli stadi di Difesa (o Difesa Speciale) di `t` adesso: quelli che si è tolto (Close Combat) più i suoi potenziamenti. */
  const guardOf = (t: number, physical: boolean): number => {
    const up = F[t]!.guardUp;
    return clampStage(guard[t][physical ? 0 : 1] + (physical ? up.def : up.spd) * boosted[t]);
  };
  /** Gli stadi di Velocità tolti dagli avversari (Icy Wind, Electroweb…). Chi apre col suo attacco che abbassa (piano debuff). */
  const slowed = [0, 0, 0, 0];
  const forced: (Attack | null)[] = [null, null, null, null];
  /** La mossa su cui è bloccato chi ha uno strumento Scelta. */
  const locked: (Attack | null)[] = [null, null, null, null];
  /** I cali dell'attacco su chi ha colpito davvero. */
  const dropOn = (t: number, attack: Attack) => {
    const d = attack.foeDrop, f = F[t]!;
    if (!d || f.noDrop || hp[t] <= EPS) return;
    const sign = f.contrary ? -1 : 1;
    bump(lowered[t], 0, sign * d.atk);
    bump(lowered[t], 1, sign * d.spa);
    bump(slowed, t, sign * d.spe);
    if (f.spiteful && !f.contrary) bump(lowered[t], f.spiteful === 'atk' ? 0 : 1, 2);
  };
  /**
   * Il danno vero dell'attacco di `at` su `t` adesso: potenziamento e cali (non contro Unaware), stati, difese che `t` si
   * è tolto (non per chi ha Unaware), strumenti tolti da Knock Off (2026-12-09, come nel singolo). Senza schermi.
   */
  const power = (at: number, attack: Attack, t: number, many: boolean): number => {
    const f = F[at]!, d = F[t]!;
    // Metà della vita che resta (Super Fang non tocca i tipo Spettro): niente potenziamenti, schermi né Helping Hand
    if (attack.halves) return toID(attack.move) === 'superfang' && d.types.includes('Ghost') ? 0 : hp[t] / 2;
    let v = dmgP(at, attack.idx, t, many, d.unaware ? 0 : boosted[at]) * (d.unaware ? 1 : weaken(at, attack.physical)) * statusCut(at, attack.physical);
    if (!f.unaware) v /= stage(guardOf(t, attack.physical));
    if (knocked[at]) v /= knockedAttack(f.item, attack.physical);
    if (knocked[t]) v *= knockedDefense(d.item, attack.physical);
    if (attack.knock && (knocked[t] || !d.removable)) v /= 1.5;
    if (roll) v *= f.side === 0 ? roll.me : roll.foe;
    if (helpedNow & (1 << at)) v *= 1.5;
    return v;
  };
  /** Quanto costa a `at` il suo attacco su `t`: chi tocca Rough Skin o Rocky Helmet, contraccolpo e Life Orb. */
  const selfCost = (at: number, attack: Attack, t: number): number =>
    touchCost(F[at]!, attack, F[t]!) + Math.max(0, F[at]!.attackLoss + attack.selfLoss);
  /** Il colpo più forte che `at` può prendere adesso: la somma dei migliori colpi degli avversari in piedi. */
  const danger = (at: number): number => {
    let total = 0;
    const x = F[at]!.side === 0 ? 2 : 0;
    for (let q = x; q < x + 2; q++) {
      if (!alive(q) || sleep[q] > 0) continue;
      const a = locked[q] ?? pickP(q, at, false, false, boosted[q]);
      if (a) total += power(q, a, at, false);
    }
    return total;
  };
  /** Il posto `q`, o quello accanto se lì non c'è più nessuno in piedi. */
  const standing = (q: number) => (hp[q] > EPS ? q : q ^ 1);
  /**
   * Chi prende adesso una mossa a bersaglio singolo di `at` voluta su `to`: chi attira i colpi (Follow Me, Rage Powder: non
   * attira i tipo Erba né Overcoat o Safety Goggles), se no `to`, o l'altro se `to` è caduto.
   */
  const aimAt = (at: number, to: number): number => {
    const f = F[at]!, by = drawing[1 - f.side];
    return by >= 0 && hp[by] > EPS && !(F[by]!.redirect === 'ragepowder' && f.noPowder) ? by : standing(to);
  };
  /** Il posto dell'avversario numero `on` di chi sta nel lato `side` (il primo, se quel posto è vuoto). */
  const foeSeat = (side: 0 | 1, on: 0 | 1): number => { const x = (1 - side) * 2; return F[x + on] ? x + on : x; };
  /** `at` può usare adesso la mossa con priorità `attack` su `target` (`quiet`: il bersaglio non attacca in questo turno). */
  const usable = (at: number, attack: Attack, target: number, quiet: boolean) => !attack.spare && attack.priority > 0 && !(quiet && attack.ifAttacked) && !(arena.psychic && F[target]!.grounded) && !prioWall(target) && !(noAlly[at] && attack.allAdj && hurtsP(at));
  /** L'attacco che `at` userebbe adesso (il bersaglio voluto, o l'altro se quello è caduto); indebolito, il migliore coi cali. */
  const attackOf = (at: number): Attack | null => {
    const x = F[at]!.side === 0 ? 2 : 0, y = x + 1;
    // La mossa si sceglie contro chi prende davvero il colpo (2026-12-11, utente): con Follow Me o Rage Powder in campo, il
    // Pokémon che attira; si sa dal set (un Amoonguss senza Rage Powder è raro), quindi anche al turno 1
    const target = aimAt(at, want[at]);
    if (hp[target] <= EPS) return null;
    const many = hp[x] > EPS && hp[y] > EPS;
    // Bloccato dallo strumento Scelta: sempre la stessa mossa
    if (locked[at]) return locked[at];
    if (forced[at] && !(noAlly[at] && forced[at]!.allAdj && hurtsP(at))) return forced[at];
    // Sucker Punch solo su chi attacca in questo turno: chi lo ha sa cosa fa il bersaglio (2026-12-09); Destiny Bond è
    // una mossa di stato, e lo fa fallire (2026-12-10)
    const quiet = kind[target] !== K_ATTACK || bondsNow(target) || (movedNow & (1 << target)) !== 0;
    const attacks = F[at]!.attacks;
    let quickers = 0;
    // La priorità per chiudere (dal singolo): se una mossa con priorità la manda KO adesso, quella
    for (let k = 0; k < attacks.length; k++) {
      const attack = attacks[k];
      if (!usable(at, attack, target, quiet)) continue;
      if (power(at, attack, target, many && attack.spread) >= hp[target] - EPS) return attack;
      quickers++;
    }
    // La priorità per colpire prima di cadere (2026-12-10, dal singolo vecchio): chi è più lento e cadrebbe in questo turno
    // usa la sua mossa con priorità più forte, che almeno fa danno
    // Non con Destiny Bond attivo (2026-12-10): la mossa con priorità lo spegnerebbe, meglio farsi colpire con lui acceso
    if (quickers && !bondActive[at] && danger(at) >= hp[at] - EPS && outsped(at)) {
      let quick: Attack | null = null, top = EPS;
      for (const attack of attacks) { if (!usable(at, attack, target, quiet)) continue; const v = power(at, attack, target, many && attack.spread); if (v > top) { top = v; quick = attack; } }
      if (quick) return quick;
    }
    if (!lowered[at][0] && !lowered[at][1] && !F[at]!.halving) {
      const usual = pickP(at, target, many, noAlly[at], boosted[at]);
      // Knock Off senza più lo strumento da togliere non è detto che resti la migliore (2026-12-10)
      if (!usual || ((!usual.ifAttacked || !quiet) && !(usual.knock && knocked[target]))) return usual;
    }
    let best: Attack | null = null, top = 0;
    for (const attack of attacks) {
      if (attack.spare) continue;
      if (noAlly[at] && attack.allAdj && hurtsP(at)) continue;
      if (quiet && attack.ifAttacked) continue;
      const v = attack.halves ? power(at, attack, target, false) : dmgP(at, attack.idx, target, many && attack.spread, boosted[at]) * weaken(at, attack.physical) / (attack.knock && knocked[target] ? 1.5 : 1);
      if (v > top) { top = v; best = attack; }
    }
    return best;
  };
  /**
   * Chi non ha un attacco che serve (doppio, 2026-12-26, utente): in questo turno usa un'altra sua mossa di supporto, a ogni
   * turno e con la stessa regola per i due lati. Trick Room solo se il compagno è più lento di un avversario e non è più
   * veloce dell'altro, Tailwind e schermi solo se non ci sono già; K_NONE: niente da usare.
   */
  const idleMove = (at: number, turn: number): number => {
    const f = F[at]!, m = at ^ 1;
    if (!duo || f.choice || f.bond || locked[at] || forced[at]) return K_NONE;
    if (!(f.trickRoom || f.tailwind || f.screen || f.fieldMove || f.redirect || f.statuses.length || f.helping || f.coach || f.mend || f.afterYou)) return K_NONE;
    if (attackOf(at) || (f.heal > 0 && hp[at] <= 0.5)) return K_NONE;
    const room = roomOn && turn <= roomUntil, mateUp = alive(m), foes = FOES[f.side].filter(alive);
    if (f.trickRoom && !room && mateUp && foes.length && foes.every(q => speedOf(q) >= speedOf(m)) && foes.some(q => speedOf(q) > speedOf(m))) return K_ROOM;
    if (f.tailwind && !room && mateUp && turn > tailwindUntil[f.side]) return K_TAILWIND;
    if (f.screen && ((f.screen.physical && turn > physUntil[f.side]) || (f.screen.special && turn > specUntil[f.side]))) return K_SCREEN;
    if (f.statuses.length && wearStatus(at) >= 0) return K_STATUS;
    if (f.fieldMove) return K_FIELD;
    if (f.redirect && mateUp) return K_REDIRECT;
    return mateUp ? supportNow(at, turn) : K_NONE;
  };
  /** La velocità di `at` adesso: Tailwind, potenziamenti, paralisi, cali. */
  const speedOf = (at: number): number => {
    const f = F[at]!;
    return f.speed * (nowTurn <= tailwindUntil[f.side] ? 2 : 1) * speedUp(at) * parSpeed(par[at]) * stage(slowed[at]) * (unburdened(at) ? 2 : 1);
  };
  /** Un avversario sveglio e in piedi muove prima di `at` (con Trick Room, il più lento). */
  const outsped = (at: number): boolean => {
    const mine = speedOf(at);
    const x = F[at]!.side === 0 ? 2 : 0;
    for (let q = x; q < x + 2; q++) if (alive(q) && sleep[q] <= 0 && (roomNow ? speedOf(q) < mine : speedOf(q) > mine)) return true;
    return false;
  };
  /**
   * `at` userà Whirlwind, Roar, Dragon Tail o Circle Throw in questo turno (vanno per ultimi, priorità −6), 2026-12-10: un
   * avversario si è potenziato, non ha Haze o Clear Smog (che vengono prima) e il suo attacco non chiude adesso.
   */
  const phazesNow = (at: number): boolean => {
    const f = F[at]!;
    if (!f.phaze || f.haze || f.unaware || kind[at] !== K_ATTACK || nowTurn <= tauntUntil[at] || locked[at]) return false;
    const pumped = FOES[f.side].some(q => alive(q) && pumpedUp(q) && !phazeFails(f.phaze!, F[q]!.types));
    if (!pumped) return false;
    const a = attackOf(at);
    const aim = standing(want[at]);
    return !a || !alive(aim) || power(at, a, aim, false) < hp[aim] - EPS;
  };
  /** `t` userà Destiny Bond in questo turno: lo ha, non l'ha usato al turno prima, può usare mosse di stato, cadrebbe e non chiude adesso. */
  const bondsNow = (t: number): boolean => {
    const f = F[t];
    if (!f || !f.bond || bondedLast[t] || hp[t] <= EPS || kind[t] !== K_ATTACK || nowTurn <= tauntUntil[t] || locked[t]) return false;
    if (danger(t) < hp[t] - EPS) return false;
    const aim = standing(want[t]);
    const a = alive(aim) ? pickP(t, aim, false, false, boosted[t]) : null;
    return !a || power(t, a, aim, false) < hp[aim] - EPS;
  };

  /** Quanti di mine sono caduti finora (usciti e ancora a terra nei loro posti): a `zeroAt` lo scontro è perso. */
  const fallen = () => gone + (F[0] && hp[0] <= EPS ? 1 : 0) + (F[1] && hp[1] <= EPS ? 1 : 0);
  const beaten = () => fallen() >= zeroAt || (hp[0] <= EPS && hp[1] <= EPS && !left.length);
  /**
   * Chi entra dalla panchina al posto `p` (2026-12-09): quello che contro la minaccia (o il suo compagno, caduta lei), così
   * com'è adesso, perde meno vita per mandarla KO; se nessuno ce la fa, quello che le lascia meno vita prima di cadere.
   */
  const enter = (p: number, turn: number, roomActive: boolean) => {
    // Contro la minaccia; caduta lei (coppia vera), contro il suo compagno
    const q = hp[2] > EPS || !F[3] || hp[3] <= EPS ? 2 : 3;
    const t = F[q]!;
    const tSpeed = t.speed * (turn <= tailwindUntil[1] ? 2 : 1) * speedUp(q) * parSpeed(par[q]) * stage(slowed[q]);
    const scene: EntryScene = {
      foe: t.id, hp: hp[q], ups: boosted[q], speed: tSpeed, field, wind: turn <= tailwindUntil[0], room: roomActive,
      guardP: stage(guardOf(q, true)), guardS: stage(guardOf(q, false)), weakP: weaken(q, true), weakS: weaken(q, false), cutP: statusCut(q, true), cutS: statusCut(q, false), top: Infinity,
    };
    let best = -1;
    for (let k = 0; k < left.length; k++) {
      const cost = entryCost(arena, left[k], benchHp[left[k].id], scene);
      if (cost < scene.top) { scene.top = cost; best = k; }
    }
    (scenes ??= []).push(scene);
    gone++;
    const coming = left.splice(best, 1)[0];
    // Coppia vera: una riserva sola, il primo che entra
    if (duo) left = [];
    place(p, coming);
    seated(p, turn + 1, true, turn);
    if (PL) pairSay({ kind: 'enter', at: p, species: F[p]!.set.species, hp: Math.max(0, hp[p]), why: 'ko' });
  };
  /**
   * Meteo e terreno (2026-12-09): quando finiscono (alla fine di quel turno; Infinity per i Primal). `clock` è il turno da
   * cui parte la durata di quello che si accende adesso: il turno prima durante un turno, il turno appena finito a fine turno.
   */
  const fieldEnd = { weather: 0, terrain: 0, gravity: 0 };
  let clock = 0;
  const kindOf = (c: ClashCondition) => (c === 'gravity' ? 'gravity' : c.endsWith('terrain') ? 'terrain' : 'weather');
  /** Le tabelle del nuovo campo, e i quattro in campo rifatti con quelle. */
  const refresh = (next: ClashCondition[]) => {
    field = next;
    arena = base.variant(next);
    for (let q = 0; q < 4; q++) if (F[q]) F[q] = arena.seat(F[q]!.id, q);
  };
  /** Accende il meteo o il terreno `c` messo da `by` al posto di quello dello stesso genere; se c'è già, non cambia niente (nemmeno la durata). */
  const light = (c: ClashCondition, by: TeamSet) => {
    if (field.includes(c)) return;
    fieldEnd[kindOf(c)] = clock + fieldTurns(by, c);
    refresh([...field.filter(x => kindOf(x) !== kindOf(c)), c]);
  };
  const rest = (end: number, t: number) => Math.max(0, end - t);
  /** Lo stato della minaccia alla fine del turno `t` (per lo scontro dopo). */
  const foeNow = (t: number): FoeState => ({
    hp: Math.max(0, hp[2]), boosted: boosted[2], lowered: [lowered[2][0], lowered[2][1]], guard: [guard[2][0], guard[2][1]], slowed: slowed[2],
    brn: brn[2], par: par[2], sleep: sleep[2], toxN: toxN[2], toxTurns: toxTurns[2], seedN: seedN[2], drowsy: drowsy[2] > t ? drowsy[2] - t : 0,
    locked: locked[2]?.move ?? null, knocked: knocked[2] || (!!F[2] && used[F[2]!.id]), taunt: rest(tauntUntil[2], t), zUsed: zUsed[2],
  });
  /** Il campo alla fine del turno `t`, coi turni che restano (quello che finisce adesso non c'è più). */
  const fieldNow = (t: number): FieldState => ({
    conditions: field.filter(c => fieldEnd[kindOf(c)] > t), weather: rest(fieldEnd.weather, t), terrain: rest(fieldEnd.terrain, t),
    tailwind: [rest(tailwindUntil[0], t), rest(tailwindUntil[1], t)], room: roomOn ? rest(roomUntil, t) : 0,
    phys: [rest(physUntil[0], t), rest(physUntil[1], t)], spec: [rest(specUntil[0], t), rest(specUntil[1], t)],
  });
  /** Il posto `p` senza niente addosso: stati, potenziamenti, blocchi. Ogni stato nuovo di chi sta in campo va azzerato qui. */
  const clearSeat = (p: number) => {
    brn[p] = 0; par[p] = 0; sleep[p] = 0; drowsy[p] = 0; toxN[p] = 0; toxTurns[p] = 0; seedN[p] = 0;
    boosted[p] = 0; lowered[p][0] = 0; lowered[p][1] = 0; guard[p][0] = 0; guard[p][1] = 0; slowed[p] = 0;
    tauntUntil[p] = 0; encoreUntil[p] = 0; encoreTo[p] = -1; lastDone[p] = K_NONE; lastOut[p] = 0; retry[p] = K_NONE; kind[p] = K_NONE;
    locked[p] = null; forced[p] = null; noAlly[p] = false; shield[p] = false; shielded[p] = false; subHp[p] = 0;
    knocked[p] = false; custap[p] = false; zUsed[p] = false; bondActive[p] = false; bondedLast[p] = false;
  };
  /** Ditto appena entrato copia gli aumenti e i cali della minaccia. */
  const copyBoosts = (p: number) => { boosted[p] = boosted[2]; lowered[p][0] = lowered[2][0]; lowered[p][1] = lowered[2][1]; };
  /** Mette in campo al posto `p` uno dei nostri dalla panchina: con la vita che aveva, le rocce (singolo), Intimidate. */
  const place = (p: number, from: Fighter) => {
    if (from.id >= 4) called |= 1 << (from.id - 4);
    F[p] = arena.seat(from.id, p);
    // Il suo meteo e il suo terreno prendono il posto di quelli in campo (se non sono già gli stessi)
    for (const c of ownConditions(F[p]!.set)) light(c, F[p]!.set);
    const f = F[p]!;
    hp[p] = benchHp[f.id] - f.rocks;
    away.delete(f.id);
    clearSeat(p);
    if (f.copies) copyBoosts(p);
    // Hospitality (doppio): entrando cura il compagno in campo di un quarto
    if (f.ability === 'hospitality' && alive(p ^ 1)) hp[p ^ 1] = Math.min(1, hp[p ^ 1] + 0.25);
    aim(f);
    // Intimidate all'ingresso, sugli avversari in piedi
    if (f.ability === 'intimidate') for (const q of FOES[0]) {
      if (!alive(q) || NO_INTIMIDATE.has(F[q]!.ability)) continue;
      const { ability } = F[q]!;
      bump(lowered[q], 0, ability === 'defiant' || ability === 'contrary' ? 1 : -1);
      if (ability === 'competitive') bump(lowered[q], 1, 2);
    }
  };
  /**
   * La mossa di stato `id` di `at` su `target` (non protetto). `moved`: il bersaglio ha già mosso in questo turno. Dice se il
   * bersaglio si addormenta subito (perde anche l'azione di questo turno).
   */
  const landStatus = (at: number, target: number, id: string, turn: number, moved: boolean): boolean => {
    const f = F[at]!, t = F[target];
    const sk = STATUS_MOVES[id].kind;
    if (!t || hp[target] <= EPS || (sk === 'seed' ? seedN[target] > 0 : statused(target)) || (f.prankster && (pranksterBlocked(t, arena.conditions) || prioWall(target)))) return false;
    const lands = t.takes(id, sk, f.types);
    if (lands <= 0) return false;
    // Il Substitute ferma le mosse di stato (tranne chi ha Infiltrator)
    if (subHp[target] > EPS && f.ability !== 'infiltrator') return false;
    if (id === 'yawn') { if (drowsy[target] === 0) drowsy[target] = turn + 1; }
    else if (sk !== 'seed' && lumNow(target)) return false;
    else if (sk === 'seed') { seedN[target] = lands; seedBy[target] = at; }
    else if (sk === 'tox') { toxN[target] = lands; toxTurns[target] = 1; }
    else if (sk === 'brn') brn[target] = lands;
    else if (sk === 'par') par[target] = lands;
    // Sonno come nel singolo: 2 turni se attecchisce quasi sempre, 1 altrimenti; chi non ha ancora mosso perde anche questo
    else {
      const turns = sleepTurns(lands);
      if (!moved) { sleep[target] = turns - 1; return true; }
      sleep[target] = turns;
    }
    return false;
  };
  /** Chi ha già usato la sua mossa di stato del turno 1 sul nostro che entrava (singolo, `entry`). */
  const opened = [false, false, false, false];
  /** Il nostro al posto `slot` esce (Regenerator: un terzo) ed entra il membro `to` della panchina (se c'è ancora). */
  const switchOut = (slot: number, to: number) => {
    const coming = left.findIndex(b => b.id === 4 + to);
    if (!alive(slot) || coming < 0) return;
    const leaving = F[slot]!;
    const back = Math.min(1, hp[slot] + (leaving.regen ? REGENERATOR : 0));
    benchHp[leaving.id] = back;
    away.set(leaving.id, 1 - back);
    const from = left[coming];
    left[coming] = base.fighters[leaving.id]!;
    // Coppia vera: una riserva sola, adesso è chi è uscito
    if (duo) left = [left[coming]];
    if (PL) closeAct();
    place(slot, from);
    seated(slot, nowTurn, false, nowTurn);
    if (PL) pairSay({ kind: 'enter', at: slot, species: F[slot]!.set.species, hp: Math.max(0, hp[slot]), why: 'switch' });
    kind[slot] = K_NONE;
  };
  /** La mossa di stato del piano attecchisce sul bersaglio (se no, si attacca: il piano vale per tutti quelli che entrano). */
  const statusFits = (f: Fighter, st: NonNullable<SidePlan['status']>): boolean => {
    const q = foeSeat(f.side, st.on), t = F[q];
    const sk = STATUS_MOVES[st.id].kind;
    return !!t && hp[q] > EPS && (sk === 'seed' ? seedN[q] <= 0 : !statused(q)) && t.takes(st.id, sk, f.types) > 0;
  };
  /** Logoramento: su chi mettere lo stato adesso (e quale), o -1. */
  const wearStatus = (at: number): number => {
    const f = F[at]!;
    for (const q of FOES[f.side]) {
      const t = F[q];
      if (!t || hp[q] <= EPS) continue;
      const st = f.statuses.find(x => x.id !== 'yawn' && (x.kind === 'seed' ? seedN[q] <= 0 : !statused(q)) && t.takes(x.id, x.kind, f.types) > 0);
      if (st) { statusTo[at] = q; statusId[at] = st.id; return q; }
    }
    return -1;
  };
  /** Il diario: le righe di chi dorme vanno dopo l'apertura del turno (chi muove prima). */
  const pending: DuelEvent[] = [];
  let headed = false;
  const prio = [0, 0, 0, 0];
  /** L'apertura del turno nel diario: chi muove prima e perché, con le velocità di adesso; poi chi dorme. */
  const head = (first: number) => {
    if (headed || !L) return;
    headed = true;
    const other = first === 0 ? 2 : 0;
    const acts = first >= 0 && kind[other] !== K_NONE && hp[other] > EPS;
    const why = first < 0 || !acts || roomNow ? 'last' as const
      : prio[first] > prio[other] ? (F[first]!.prankster && isStatus(kind[first]) ? 'prankster' as const : 'priority' as const) : 'speed' as const;
    say({ kind: 'turn', n: nowTurn, first: first < 0 ? 'foe' : sideOf(first), why, meSpeed: Math.round(speedOf(0)), foeSpeed: Math.round(speedOf(2)) });
    for (const e of pending) say(e);
  };
  /** Il nome della mossa di stato del turno (per le righe del diario). */
  const statusMove = (k: number, f: Fighter, at: number) => k === K_PROTECT ? moveIn(f, id => PROTECT_MOVES.has(id)) : k === K_TAILWIND ? 'Tailwind' : k === K_ROOM ? 'Trick Room'
    : k === K_FIELD ? moveIn(f, id => FIELD_MOVE_IDS.has(id)) : k === K_SETUP ? nameOf(setupBoosts(f.set)?.move ?? '') : k === K_TAUNT ? 'Taunt'
      : k === K_STATUS ? nameOf(statusId[at]) : k === K_REDIRECT ? nameOf(f.redirect ?? '') : k === K_PIVOT ? nameOf(f.pivotStatus ?? '')
        : k === K_SCREEN ? moveIn(f, id => id === 'reflect' || id === 'lightscreen' || id === 'auroraveil')
          : k === K_ENCORE ? 'Encore' : k === K_SUB ? 'Substitute' : k === K_AFTER ? 'After You' : k === K_HELP ? 'Helping Hand' : k === K_COACH ? 'Coaching' : k === K_MEND ? nameOf(f.mend ?? '') : '';
  /** Il diario: chi dei due ha cambiato vita per `source` da `b0` (il nostro) e `b2` (la minaccia). */
  const tickLog = (source: string, b0: number, b2: number) => {
    if (Math.abs(hp[2] - b2) > EPS) say({ kind: 'end', side: 'foe', source, ...life() });
    if (Math.abs(hp[0] - b0) > EPS) say({ kind: 'end', side: 'me', source, ...life() });
  };
  /** `q` ha aumenti che Haze, Clear Smog o Whirlwind toglierebbero. */
  const pumpedUp = (q: number) => boosted[q] > 0 || lowered[q][0] > 0 || lowered[q][1] > 0;
  /** Il colpo su `t`: danno, cali, Rocky Helmet e Rough Skin su chi tocca, Knock Off che toglie lo strumento. */
  const strike = (at: number, attack: Attack, t: number, many: boolean, screen: number): number => {
    const f = F[at]!;
    let dealt = power(at, attack, t, many) * (attack.halves ? 1 : screen), zNow = false;
    // La mossa Z una volta sola, se fa più danno (dal singolo): con gli stessi aumenti, cali e stati dell'attacco
    if (f.z && !zUsed[at] && !many && attack.priority <= 0 && !attack.halves) {
      const base = dmgP(at, attack.idx, t, false, F[t]!.unaware ? 0 : boosted[at]);
      const z = base > EPS ? arena.zdmg(f.id, F[t]!.id) * dealt / base : 0;
      if (z > dealt + EPS) { dealt = z; zUsed[at] = true; zNow = true; }
    }
    bondHit = -1;
    if (logging) held = [];
    hurt(t, dealt, attack.multi, at, attack.idx, attack.physical);
    if (t === 2 && f.side === 0 && down < 0) dealtFoe += dealt;
    const logs = logging && said(at) && said(t), side = sideOf(at);
    if (logging) sayHit(() => (logs ? { kind: 'move', side, move: nameOf(attack.move), damage: dealt, ...life(), ...rangeOf(at, attack.move, t, dealt, zNow), ...(screen < 1 ? { screened: true as const } : {}) } : null));
    if (logs && bondHit >= 0) say({ kind: 'bond', side: sideOf(bondHit), both: true });
    dropOn(t, attack);
    if (dealt > EPS) {
      const d = F[t]!;
      const touch = touchCost(f, attack, d);
      if (touch > 0) {
        hp[at] -= f.onePs ? hp[at] : touch;
        if (logs) say(side === 'foe' ? { kind: 'touch', source: touchName(t), foeHp: Math.max(0, hp[2]) } : { kind: 'end', side, source: touchName(t), ...life() });
      }
      if (attack.knock && d.removable && !knocked[t]) {
        knocked[t] = true; if (d.choice && d.ability !== 'gorillatactics') locked[t] = null;
        if (logs) say({ kind: 'knock', side, move: 'Knock Off' });
      }
    }
    return dealt;
  };
  /** Rimette il tavolo a zero per lo scontro `s`, coi due piani. */
  /** Fino a che turno durano il meteo e il terreno di partenza (di chi è in campo all'inizio). */
  const openingEnds = () => {
    const ends = { weather: 0, terrain: 0, gravity: 0 };
    const first = lastIn(setup);
    for (const c of field) {
      const by = F.filter((f): f is Fighter => !!f && (ownConditions(f.set) as ClashCondition[]).includes(c)).sort((a, b) => (a.at === first ? -1 : b.at === first ? 1 : a.speed - b.speed))[0];
      ends[kindOf(c)] = by ? fieldTurns(by.set, c) : Infinity;
    }
    return ends;
  };
  const reset = (s: ClashSetup, mine: SidePlan, foes: SidePlan, from: ClashStart | undefined) => {
    setup = s; start = from;
    arena = base = arenaFor(s);
    screenCut = s.mine[1] || s.foes[1] ? SCREEN_CUT : SCREEN_CUT_SINGLES;
    field = arena.conditions;
    const all = arena.fighters, bench = s.bench?.length ?? 0;
    left = bench ? all.slice(4, 4 + bench) as Fighter[] : [];
    duo = !!s.duo;
    zeroAt = duo ? DUO_LOST_FOR_ZERO : LOST_FOR_ZERO;
    down = -1; downBy = null; gone = 0;
    plans[0] = mine; plans[1] = foes;
    L = from?.log && !s.mine[1] && !s.foes[1] ? from.log : undefined;
    roll = from?.roll;
    PL = from?.pairLog;
    logging = !!L || !!PL;
    called = 0; scenes = null;
    cur = null; held = null; bondHit = -1;
    roomOn = false; roomFrom = 2; roomUntil = Infinity;
    dealtFoe = 0; nowTurn = 1; roomNow = false; movedNow = 0; helpedNow = 0; clock = 0;
    if (away.size) away.clear();
    entered[0] = entered[1] = null;
    fieldEnd.weather = 0; fieldEnd.terrain = 0; fieldEnd.gravity = 0;
    for (let id = 0; id < all.length; id++) { benchHp[id] = 1; used[id] = false; cud[id] = 0; }
    for (let p = 0; p < 2; p++) { tailwindUntil[p] = 0; physUntil[p] = 0; specUntil[p] = 0; drawing[p] = -1; }
    for (let p = 0; p < 4; p++) {
      F[p] = all[p];
      hp[p] = all[p] ? 1 : 0;
      clearSeat(p);
      // Quello che resta al posto anche quando entra un altro
      want[p] = 0; encoreKind[p] = K_NONE; tauntTo[p] = 0; statusTo[p] = 0; statusId[p] = ''; seedBy[p] = -1; fakeAimed[p] = false; fakeTo[p] = 0; opened[p] = false;
    }
  };

  /**
   * Singolo: il primo dei nostri entra sulla minaccia e prende il suo colpo. Se lei apre col potenziamento entra illeso (il
   * potenziamento costa il turno 1); se apre con lo stato, glielo mette mentre entra, al posto del colpo (dal singolo vecchio).
   */
  const foeOpens = () => {
    const o = F[2];
    if (!o || hp[2] <= EPS || hp[0] <= EPS || (plans[1].setup === o.slot && boosted[2] === 0)) return;
    const logs = said(2), st = plans[1].status;
    // Se sul nostro lo stato non attecchisce (immune), entrando prende il colpo come sempre
    if (st?.user === o.slot && o.statuses.some(x => x.id === st.id) && F[0]!.takes(st.id, STATUS_MOVES[st.id].kind, o.types) > 0
      && !(o.prankster && pranksterBlocked(F[0]!, arena.conditions))) {
      opened[2] = true;
      // Addormentato entrando: dorme dal turno 1, per tutti i suoi turni di sonno
      landStatus(2, 0, st.id, 0, true);
      if (logs) say({ kind: 'status', side: 'foe', move: nameOf(st.id), status: STATUS_MOVES[st.id].kind });
      return;
    }
    const a = attackOf(2);
    if (!a) return;
    if (o.choice) locked[2] = a;
    // Gli schermi già su dalla nostra parte (messi da un compagno prima) valgono anche sul colpo d'entrata (2026-12-10)
    const screened = (a.physical ? physUntil[0] : specUntil[0]) >= 1;
    const dealt = power(2, a, 0, false) * (screened ? screenCut : 1);
    if (logging) held = [];
    hurt(0, dealt, a.multi, 2, a.idx, a.physical);
    if (logging) sayHit(() => (logs ? { kind: 'move', side: 'foe', move: nameOf(a.move), damage: dealt, ...life(), ...rangeOf(2, a.move, 0, dealt), onEntry: true, ...(screened ? { screened: true as const } : {}) } : null));
    if (dealt <= EPS) return;
    const touch = touchCost(o, a, F[0]!);
    if (touch > 0) {
      hp[2] -= o.onePs ? hp[2] : touch;
      if (logs) say({ kind: 'touch', source: touchName(0), foeHp: Math.max(0, hp[2]) });
    }
    if (logs && o.choice) say({ kind: 'lock', move: nameOf(a.move) });
    const loss = Math.max(-0.2, o.attackLoss + a.selfLoss);
    hp[2] = o.onePs && loss > EPS ? 0 : Math.min(1, hp[2] - loss);
    if (logs && Math.abs(loss) > EPS) say({ kind: 'end', side: 'foe', source: lossName(a), ...life() });
  };
  /** La priorità di quello che `at` fa in questo turno (`k`). */
  const priorityOf = (at: number, k: number): number => {
    const f = F[at]!;
    switch (k) {
      case K_ATTACK: return !f.prio ? 0 : phazesNow(at) ? -6 : bondsNow(at) ? (f.prankster ? 1 : 0) : attackOf(at)?.priority ?? 0;
      case K_HELP: return 5;
      case K_PROTECT: return 4;
      case K_FAKE: case K_WIDE: return 3;
      case K_REDIRECT: return 2;
      case K_ROOM: return -7;
      case K_PIVOT: return f.pivotStatus === 'teleport' ? -6 : f.prankster ? 1 : 0;
      case K_MEND: return f.mend === 'floralhealing' && f.ability === 'triage' ? 3 : f.prankster && f.mend !== 'pollenpuff' ? 1 : 0;
      default: return f.prankster ? 1 : 0;
    }
  };

  /** Un solo scontro, coi due piani dati. */
  const play = (s: ClashSetup, mine: SidePlan, foes: SidePlan, from?: ClashStart): ClashResult => {
    reset(s, mine, foes, from);
    if (PL) PL.start = [0, 1, 2, 3].map(q => F[q]?.set.species ?? '');
    for (const f of F) {
      if (!f) continue;
      const plan = plans[f.side];
      aim(f);
      // Con 'use' si protegge chi prenderebbe l'area del compagno (se tutti e due, il secondo)
      const mate = F[f.at ^ 1];
      shield[f.at] = plan.allyHit === 'use' && f.protects && !!mate && hurtsP(mate.at)
        && !(f.slot === 0 && mate.protects && hurtsP(f.at));
    }
    for (const f of F) {
      const fo = f && plans[f.side].fakeOut;
      if (!f || !fo || fo.user !== f.slot || !f.fakeOut) continue;
      fakeAimed[foeSeat(f.side, fo.on)] = true;
    }
    if (field.length) {
      const opens = arena.opens ??= openingEnds();
      fieldEnd.weather = opens.weather; fieldEnd.terrain = opens.terrain;
    }
    // Lo scontro riparte da quello prima (singolo): il campo coi turni che restano, poi il meteo di chi è appena entrato
    if (start?.field) {
      const s0 = start.field;
      refresh(s0.conditions);
      fieldEnd.weather = s0.weather; fieldEnd.terrain = s0.terrain;
      tailwindUntil[0] = s0.tailwind[0]; tailwindUntil[1] = s0.tailwind[1];
      if (s0.room > 0) { roomOn = true; roomFrom = 1; roomUntil = s0.room; }
      physUntil[0] = s0.phys[0]; physUntil[1] = s0.phys[1]; specUntil[0] = s0.spec[0]; specUntil[1] = s0.spec[1];
      const newest = lastIn(setup);
      if (newest >= 0 && F[newest]) for (const c of ownConditions(F[newest]!.set)) light(c, F[newest]!.set);
    }
    // La minaccia come l'ha lasciata lo scontro prima
    const sf = start?.foe;
    if (sf && F[2]) {
      hp[2] = sf.hp; boosted[2] = sf.boosted; lowered[2][0] = sf.lowered[0]; lowered[2][1] = sf.lowered[1]; guard[2][0] = sf.guard[0]; guard[2][1] = sf.guard[1]; slowed[2] = sf.slowed;
      brn[2] = sf.brn; par[2] = sf.par; sleep[2] = sf.sleep; toxN[2] = sf.toxN; toxTurns[2] = sf.toxTurns;
      seedN[2] = sf.seedN; seedBy[2] = sf.seedN > 0 ? 0 : -1; drowsy[2] = sf.drowsy; knocked[2] = sf.knocked; tauntUntil[2] = sf.taunt; zUsed[2] = sf.zUsed;
      locked[2] = sf.locked ? F[2]!.attacks.find(a => a.move === sf.locked) ?? null : null;
    }
    if (start?.hp !== undefined && F[0]) hp[0] = start.hp;
    // Ditto che entra copia i potenziamenti della minaccia
    if (F[0]?.copies) copyBoosts(0);
    // Rocce sui nostri che partono in campo (singolo)
    for (let p = 0; p < 2; p++) if (F[p]) hp[p] -= F[p]!.rocks;
    if (L && F[0] && F[2]) {
      L.conditions = [...field]; L.meSpeed = Math.round(speedOf(0)); L.foeSpeed = Math.round(speedOf(2)); L.regen = F[0].regen ? REGENERATOR : 0;
      say({ kind: 'enter', rocks: F[0].rocks, ...life() });
      if (F[0].copies) {
        const up = boosted[0] && F[2].setup ? F[2].setup : null;
        say({ kind: 'transform', species: battleSpecies(F[2].set)?.name ?? F[2].set.species,
          ...(up ? { boosts: { atk: up.atk * boosted[0], spa: up.spa * boosted[0], def: up.def * boosted[0], spd: 0, spe: up.spe * boosted[0] } } : {}) });
      }
    }
    if (setup.entry) {
      foeOpens();
      if (down < 0 && foesDown() && fell(0, null)) return result(true, 0, null);
      if (beaten()) return lose(0);
      if (hp[0] <= EPS && left.length) enter(0, 0, false);
    }
    const turnsN = setup.turns ?? PAIR_TURNS;
    let last = turnsN;
    for (let turn = 1; turn <= last; turn++) {
      clock = turn - 1;
      const roomActive = roomOn && turn >= roomFrom && turn <= roomUntil;
      nowTurn = turn; roomNow = roomActive;
      if (PL) pairSay({ kind: 'turn', n: turn, ...(field.length ? { field: [...field] } : {}), ...(roomActive ? { room: true } : {}), speeds: [0, 1, 2, 3].map(q => (alive(q) ? Math.round(speedOf(q)) : 0)) });
      const odd = turn % 2 === 1;
      if (pending.length) pending.length = 0;
      headed = false;
      // Chi esce col pivot in questo turno; per il meta, chi usa Parting Shot
      const sw = plans[0].swap?.turn === turn ? plans[0].swap : undefined;
      const fsw = plans[1].swap?.turn === turn ? plans[1].swap : undefined;
      for (let at = 0; at < 4; at++) {
        const f = F[at];
        forced[at] = null;
        if (!f || hp[at] <= EPS) { kind[at] = K_NONE; continue; }
        const plan = plans[f.side];
        const mateUp = hp[at ^ 1] > EPS;
        // Addormentato: salta il turno
        if (sleep[at] > 0) { sleep[at]--; kind[at] = K_NONE; if (PL) pairSay({ kind: 'skip', at, why: 'sleep' }); else if (said(at)) pending.push({ kind: 'sleep', side: sideOf(at) }); continue; }
        const muted = turn <= tauntUntil[at];
        if (muted) {
          kind[at] = K_ATTACK;
          noAlly[at] = mateUp && plan.allyHit !== 'hurt';
          continue;
        }
        // Sotto Encore: il potenziamento si ripete, le altre mosse che non attaccano vanno a vuoto
        if (turn <= encoreUntil[at]) { kind[at] = encoreKind[at] === K_SETUP ? K_SETUP : K_NONE; continue; }
        if (retry[at] !== K_NONE) { kind[at] = retry[at]; retry[at] = K_NONE; continue; }
        const ownSw = f.side === 0 ? sw : fsw;
        if (ownSw?.slot === f.slot && f.pivots) {
          const hit = f.attacks.find(a => a.pivot);
          if (hit) { kind[at] = K_ATTACK; forced[at] = hit; noAlly[at] = mateUp; } else kind[at] = K_PIVOT;
        }
        else if (odd && mateUp && shield[at]) kind[at] = K_PROTECT;
        else if (turn === 1 && fakeAimed[at] && f.protects) kind[at] = K_PROTECT;
        else if (turn > 1 && plan.wear === f.slot && wearStatus(at) >= 0) {
          // Logoramento (dal singolo): lo stato a ogni avversario che non ce l'ha ancora
          kind[at] = K_STATUS;
        }
        else if (turn > 1 && f.protects && plan.wear === f.slot && !shielded[at]
          && FOES[f.side].some(q => alive(q) && (brn[q] > 0 || toxN[q] > 0 || seedN[q] > 0))) kind[at] = K_PROTECT;
        else if (turn === 1 && f.fakeOut && plan.fakeOut?.user === f.slot) {
          kind[at] = K_FAKE;
          fakeTo[at] = foeSeat(f.side, plan.fakeOut.on);
        } else if (turn === 1 && plan.sub === f.slot && hp[at] > 0.25 + EPS && subHp[at] <= EPS) kind[at] = K_SUB;
        else if (turn > 1 && f.encore && plan.encore === f.slot && encoreTo[at] === -1 && encoreAim(at) >= 0) { kind[at] = K_ENCORE; encoreTo[at] = encoreAim(at); }
        else if (f.redirect && plan.redirect === f.slot) kind[at] = K_REDIRECT;
        else if (plan.support === f.slot && mateUp && supportNow(at, turn) !== K_NONE) kind[at] = supportNow(at, turn);
        else if (f.wide && plan.wide === f.slot && FOES[f.side].some(q => alive(q) && F[q]!.attacks.some(a => a.spread))) kind[at] = K_WIDE;
        else if (turn === 1 && f.tailwind && plan.tailwind === f.slot) kind[at] = K_TAILWIND;
        else if (turn === 1 && f.trickRoom && plan.trickRoom === f.slot) kind[at] = K_ROOM;
        else if (turn === 1 && f.screen && plan.screen === f.slot) kind[at] = K_SCREEN;
        else if (turn === 1 && f.fieldMove && plan.field === f.slot) kind[at] = K_FIELD;
        else if (turn === 1 && f.setup && plan.setup === f.slot && boosted[at] === 0) kind[at] = K_SETUP;
        else if (turn === 1 && !opened[at] && plan.status?.user === f.slot && f.statuses.some(st => st.id === plan.status!.id) && statusFits(f, plan.status)) {
          kind[at] = K_STATUS;
          statusTo[at] = foeSeat(f.side, plan.status.on);
          statusId[at] = plan.status.id;
        } else if (turn === 1 && f.taunt && plan.taunt?.user === f.slot) {
          kind[at] = K_TAUNT;
          tauntTo[at] = foeSeat(f.side, plan.taunt.on);
        } else {
          kind[at] = K_ATTACK;
          // L'area sul compagno: con 'avoid' mai; con 'use' solo nei turni in cui il compagno si protegge
          noAlly[at] = mateUp && (plan.allyHit === 'avoid' || (plan.allyHit === 'use' && !odd));
          forced[at] = turn === 1 && plan.debuff === f.slot ? f.debuff : turn === 1 && plan.knock === f.slot ? f.attacks.find(a => a.knock) ?? null : null;
        }
      }
      if (duo) for (let at = 0; at < 4; at++) {
        if (kind[at] !== K_ATTACK || turn <= tauntUntil[at]) continue;
        const other = idleMove(at, turn);
        if (other !== K_NONE) kind[at] = other;
      }
      // Chi ha già mosso, chi è protetto, chi tentenna: un bit per posto
      let done = 0, guarded = 0, flinched = 0, asleepNow = 0;
      movedNow = 0;
      helpedNow = 0;
      let afterNext = -1, wideSide = 0;
      drawing[0] = drawing[1] = -1;
      // L'ordine si rifà dopo ogni azione: la velocità cambiata a metà turno (Tailwind) vale subito per chi deve ancora muovere
      for (;;) {
        let next = -1, np = 0, ns = 0;
        for (let at = 0; at < 4; at++) {
          const k = kind[at];
          if (k === K_NONE || (done & (1 << at)) || hp[at] <= EPS) continue;
          const f = F[at]!;
          const p = prio[at] = priorityOf(at, k);
          const s = speedOf(at);
          // Custap Berry: prima degli altri a pari priorità (una volta)
          const pc = p + (custap[at] ? 0.5 : 0);
          // A pari priorità e velocità muove prima il lato del meta
          if (next < 0 || pc > np || (pc === np && ((roomActive ? s < ns : s > ns) || (s === ns && f.side === 1 && F[next]!.side === 0)))) { next = at; np = pc; ns = s; }
        }
        // After You: il compagno muove subito dopo
        if (afterNext >= 0 && !(done & (1 << afterNext)) && kind[afterNext] !== K_NONE && hp[afterNext] > EPS) next = afterNext;
        afterNext = -1;
        if (next < 0) break;
        if (L) head(next);
        const at = next, f = F[at]!, k = kind[at];
        done |= 1 << at;
        custap[at] = false;
        movedNow = done;
        if ((flinched | asleepNow) & (1 << at)) { if (PL) pairSay({ kind: 'skip', at, why: flinched & (1 << at) ? 'flinch' : 'sleep' }); continue; }
        lastDone[at] = k;
        const me = said(at), side = sideOf(at);
        if (PL) {
          const to = k === K_STATUS ? statusTo[at] : k === K_TAUNT ? tauntTo[at] : k === K_FAKE ? fakeTo[at] : k === K_ENCORE ? encoreTo[at] : null;
          pairSay({ kind: 'act', at, move: k === K_FAKE ? 'Fake Out' : k === K_ATTACK ? '' : statusMove(k, f, at), to: to !== null && to >= 0 ? to : null, before: snap(), after: [] });
          cur = PL.events[PL.events.length - 1] as Extract<PairEvent, { kind: 'act' }>;
        }
        // Preso da Taunt prima di muovere in questo turno: la mossa di stato fallisce, e la riprova quando Taunt finisce
        if (isStatus(k) && turn <= tauntUntil[at]) {
          if (me) say({ kind: 'fail', side, move: statusMove(k, f, at) });
          if (k === K_ROOM || k === K_TAILWIND || k === K_SCREEN || k === K_FIELD || k === K_SETUP) retry[at] = k;
          continue;
        }
        if (k === K_PIVOT) {
          // Parting Shot: −1 Attacco e Attacco Speciale al bersaglio prima di uscire; Teleport esce e basta
          const t = standing(want[at]);
          if (f.pivotStatus === 'partingshot' && alive(t) && !(guarded & (1 << t)) && !F[t]!.noDrop) { bump(lowered[t], 0, -1); bump(lowered[t], 1, -1); }
          if (me) say({ kind: 'field', side, move: statusMove(k, f, at) });
          if (f.side === 0 && sw) switchOut(at, sw.to);
          continue;
        }
        if (k === K_TAUNT) {
          // Deviato da Follow Me o Rage Powder come ogni mossa a bersaglio singolo
          const target = aimAt(at, tauntTo[at]);
          const t = F[target];
          if (!t || hp[target] <= EPS || (guarded & (1 << target)) || t.noTaunt || (f.prankster && (pranksterBlocked(t, arena.conditions) || prioWall(target)))) { if (me) say({ kind: 'fail', side, move: 'Taunt' }); continue; }
          // Chi ha già mosso in questo turno lo sente per i 3 turni dopo; chi deve ancora muovere da subito
          tauntUntil[target] = done & (1 << target) ? turn + 3 : turn + 2;
          if (me) say({ kind: 'taunt', side, move: 'Taunt' });
          continue;
        }
        if (k === K_STATUS) {
          const target = aimAt(at, statusTo[at]);
          const id = statusId[at];
          if (guarded & (1 << target)) { if (me) say({ kind: 'fail', side, move: nameOf(id) }); continue; }
          const sign = () => `${brn[target]},${par[target]},${sleep[target]},${toxN[target]},${seedN[target]},${drowsy[target]}`;
          const was = me ? sign() : '';
          if (landStatus(at, target, id, turn, !!(done & (1 << target)))) asleepNow |= 1 << target;
          if (me) say(sign() !== was ? { kind: 'status', side, move: nameOf(id), status: STATUS_MOVES[id].kind } : { kind: 'fail', side, move: nameOf(id) });
          continue;
        }
        if (k === K_SUB) {
          if (hp[at] > 0.25 + EPS && subHp[at] <= EPS) { hp[at] -= 0.25; subHp[at] = 0.25; if (me) say({ kind: 'field', side, move: 'Substitute' }); }
          else if (me) say({ kind: 'fail', side, move: 'Substitute' });
          continue;
        }
        if (k === K_ENCORE) {
          const q = encoreTo[at], t = F[q];
          // Fallisce su chi si protegge, sui tipo Buio con Prankster, dietro Armor Tail con Prankster, se non ha ancora fatto niente
          if (!t || hp[q] <= EPS || (guarded & (1 << q)) || !repeatable(lastDone[q]) || (f.prankster && (pranksterBlocked(t, arena.conditions) || prioWall(q)))) { if (me) say({ kind: 'fail', side, move: 'Encore' }); continue; }
          // 3 turni: chi ha già mosso in questo turno li sente dai prossimi
          encoreUntil[q] = done & (1 << q) ? turn + 3 : turn + 2;
          encoreKind[q] = lastDone[q];
          if (me) say({ kind: 'taunt', side, move: 'Encore' });
          continue;
        }
        if (k === K_WIDE) { wideSide |= 1 << f.side; if (me) say({ kind: 'protect', side, move: 'Wide Guard' }); continue; }
        if (k === K_AFTER) { const m = at ^ 1; if (alive(m) && !(done & (1 << m))) afterNext = m; continue; }
        if (k === K_HELP || k === K_COACH || k === K_MEND) {
          const m = at ^ 1;
          if (!alive(m)) continue;
          if (k === K_HELP) helpedNow |= 1 << m;
          else if (k === K_COACH) { bump(lowered[m], 0, 1); bump(guard[m], 0, 1); }
          else if (MEND_BOTH.has(f.mend!)) {
            for (const q of [at, m]) {
              hp[q] = Math.min(1, hp[q] + 0.25);
              if (f.mend === 'lunarblessing') { brn[q] = 0; par[q] = 0; sleep[q] = 0; toxN[q] = 0; }
            }
          } else hp[m] = Math.min(1, hp[m] + (f.mend === 'floralhealing' && field.includes('grassyterrain') ? 2 / 3 : 0.5));
          continue;
        }
        if (k === K_PROTECT) { guarded |= 1 << at; shielded[at] = true; if (me) say({ kind: 'protect', side, move: statusMove(k, f, at) }); continue; }
        shielded[at] = false;
        if (me && (k === K_REDIRECT || k === K_TAILWIND || k === K_FIELD || k === K_ROOM)) say({ kind: 'field', side, move: statusMove(k, f, at) });
        if (k === K_REDIRECT) { drawing[f.side] = at; continue; }
        if (k === K_TAILWIND) { tailwindUntil[f.side] = turn + 3; continue; }
        if (k === K_FIELD) { if (f.fieldMove) light(f.fieldMove, f.set); continue; }
        if (k === K_ROOM) { if (roomOn && turn <= roomUntil) roomOn = false; else { roomOn = true; roomFrom = turn + 1; roomUntil = turn + 4; } continue; }
        if (k === K_SCREEN) {
          // Aurora Veil senza più la neve (è entrato un altro meteo): fallisce
          if (!f.screen) { if (me) say({ kind: 'fail', side, move: 'Aurora Veil' }); continue; }
          const end = turn - 1 + f.screen.until;
          const physUp = turn <= physUntil[f.side], specUp = turn <= specUntil[f.side];
          // Aurora Veil copre tutti e due i lati; Reflect e Light Screen uno a turno (2026-12-10): prima quello sui colpi
          // dell'avversario, e mai uno già su (fallisce, non si allunga)
          if (f.screen.veil) {
            if (!physUp || !specUp) { physUntil[f.side] = end; specUntil[f.side] = end; }
            if (me) say({ kind: 'field', side, move: 'Aurora Veil' });
            continue;
          }
          const q = FOES[f.side].find(alive);
          const foeHit = q !== undefined ? pickP(q, at, false, false, boosted[q]) : null;
          const order = foeHit && !foeHit.physical ? ['spec', 'phys'] : ['phys', 'spec'];
          const put = order.find(w => (w === 'phys' ? f.screen!.physical && !physUp : f.screen!.special && !specUp));
          if (put === 'phys') physUntil[f.side] = end; else if (put === 'spec') specUntil[f.side] = end;
          if (me) say({ kind: 'field', side, move: put === 'spec' ? 'Light Screen' : put === 'phys' ? 'Reflect' : statusMove(k, f, at) });
          continue;
        }
        if (k === K_SETUP) { boosted[at] = Math.min(MAX_UPS, boosted[at] + 1); if (me) say({ kind: 'setup', side, move: statusMove(k, f, at) }); continue; }
        // Lo schermo del lato avversario sui colpi di `f`
        const cutPhys = turn <= physUntil[1 - f.side] ? screenCut : 1, cutSpec = turn <= specUntil[1 - f.side] ? screenCut : 1;
        const x = (1 - f.side) * 2, y = x + 1;
        if (k === K_FAKE) {
          // Deviato come ogni colpo a bersaglio singolo; a vuoto su chi si protegge e, sul Campo Psichico, su chi tocca terra
          const target = aimAt(at, fakeTo[at]);
          if (cur) { cur.to = target; if (guarded & (1 << target)) cur.blocked = [target]; }
          if (hp[target] <= EPS || (guarded & (1 << target)) || (arena.psychic && F[target]!.grounded) || prioWall(target)) { if (cur && !cur.blocked) cur.fail = true; continue; }
          const dealt = dmgP(at, f.attacks.length, target, false) * cutPhys * (roll ? (f.side === 0 ? roll.me : roll.foe) : 1);
          const hadSub = subHp[target] > EPS;
          if (logging) held = [];
          hurt(target, dealt, false, at, f.attacks.length, true);
          if (logging) sayHit(() => (me ? { kind: 'move', side, move: 'Fake Out', damage: dealt, ...life(), ...rangeOf(at, 'Fake Out', target, dealt), ...(cutPhys < 1 ? { screened: true as const } : {}) } : null));
          if (dealt > EPS && F[target]!.touch > 0 && !f.noTouch) {
            hp[at] -= F[target]!.touch;
            if (me) say(side === 'foe' ? { kind: 'touch', source: touchName(target), foeHp: Math.max(0, hp[2]) } : { kind: 'end', side, source: touchName(target), ...life() });
          }
          if (dealt > EPS && !(done & (1 << target)) && !F[target]!.noFlinch && !hadSub) flinched |= 1 << target;
          if (down < 0 && foesDown() && fell(turn, f.side === 0 ? f.slot : null)) return result(true, turn, f.side === 0 ? f.slot : null);
          continue;
        }
        // Destiny Bond attivo fino alla sua prossima azione
        bondActive[at] = false;
        const attack = attackOf(at);
        const aimed = aimAt(at, want[at]);
        // Prima di attaccare, come nel singolo (2026-12-09): Destiny Bond, la mossa di recupero, Haze o Whirlwind contro chi si è
        // potenziato. Sono mosse di stato: non sotto Taunt né bloccato dalla Scelta; e mai se l'attacco chiude adesso
        const tricks = f.heal > 0 || f.bond || !!f.haze || !!f.phaze || (plans[f.side].setup === f.slot && !!f.setup && boosted[at] > 0);
        if (tricks && turn > tauntUntil[at] && !locked[at]) {
          const closes = !!attack && hp[aimed] > EPS && power(at, attack, aimed, false) >= hp[aimed] - EPS;
          // Mentre gli avversari in piedi si proteggono tutti, chi ha una mossa di recupero ne approfitta (dal singolo vecchio);
          // i nostri solo se mettono pressione, come sempre
          /** Mette pressione col colpo che può dare adesso (come il singolo vecchio), non solo con quello già dato. */
          const threat = !!attack && hp[aimed] > EPS && f.heal > 0 && power(at, attack, aimed, false) >= RECOVERY_PRESSURE;
          /** Chi degli avversari è in piedi, e se uno di loro sta perdendo vita per uno stato. */
          const xUp = alive(x), yUp = alive(y);
          const sick = (xUp && (brn[x] > 0 || toxN[x] > 0)) || (yUp && (brn[y] > 0 || toxN[y] > 0));
          // I nostri si curano solo se mettono pressione; la minaccia sempre
          const pressing = f.side === 1 || lastOut[at] >= RECOVERY_PRESSURE || threat || sick;
          if (f.heal > 0 && pressing && hp[at] < 1 - EPS && (xUp || yUp) && (!xUp || guarded & (1 << x)) && (!yUp || guarded & (1 << y))) {
            hp[at] = Math.min(1, hp[at] + f.heal); bondedLast[at] = false;
            if (me) say({ kind: 'heal', side, move: healName(f), ...life() });
            continue;
          }
          if (!closes) {
            const risk = danger(at);
            if (f.bond && !bondedLast[at] && risk >= hp[at] - EPS) { bondActive[at] = true; bondedLast[at] = true; if (me) say({ kind: 'bond', side }); continue; }
            // Si potenzia ancora (dal singolo): né lui né il bersaglio fanno all'altro metà della vita in un colpo
            if (plans[f.side].setup === f.slot && f.setup && boosted[at] > 0 && boosted[at] < MAX_UPS && risk < hp[at] / 2
              && (!attack || hp[aimed] <= EPS || power(at, attack, aimed, false) < hp[aimed] / 2)) {
              boosted[at]++; bondedLast[at] = false;
              if (me) say({ kind: 'setup', side, move: nameOf(setupBoosts(f.set)?.move ?? '') });
              continue;
            }
            // Con quello che il suo attacco gli costa (Rough Skin, Rocky Helmet, contraccolpo, Life Orb), 2026-12-10
            const own = attack && hp[aimed] > EPS ? selfCost(at, attack, aimed) : 0;
            if (f.heal > 0 && pressing && hp[at] < 1 - EPS && hp[at] - own <= risk + EPS && Math.min(1, hp[at] + f.heal) > risk + EPS) {
              hp[at] = Math.min(1, hp[at] + f.heal); bondedLast[at] = false;
              if (me) say({ kind: 'heal', side, move: healName(f), ...life() });
              continue;
            }
            const xPumped = !f.unaware && xUp && pumpedUp(x), yPumped = !f.unaware && yUp && pumpedUp(y);
            if ((xPumped || yPumped) && f.haze === 'haze') {
              for (let q = 0; q < 4; q++) { boosted[q] = 0; lowered[q][0] = 0; lowered[q][1] = 0; slowed[q] = 0; guard[q][0] = 0; guard[q][1] = 0; }
              bondedLast[at] = false;
              if (me) say({ kind: 'haze', side, move: 'Haze' });
              continue;
            }
            const phazer = f.haze === 'clearsmog' ? 'clearsmog' : f.phaze;
            const on = !phazer ? -1 : xPumped && !phazeFails(phazer, F[x]!.types) && !(guarded & (1 << x)) ? x : yPumped && !phazeFails(phazer, F[y]!.types) && !(guarded & (1 << y)) ? y : -1;
            if (phazer && on >= 0) { boosted[on] = 0; lowered[on][0] = Math.min(0, lowered[on][0]); lowered[on][1] = Math.min(0, lowered[on][1]); bondedLast[at] = false; if (me) say({ kind: 'phaze', side, move: nameOf(phazer) }); continue; }
          }
        }
        bondedLast[at] = false;
        // Nessun colpo che serva (immune, tutto a vuoto): nel diario resta senza mossa, a vuoto
        if (!attack) { if (cur && !cur.move) cur.fail = true; continue; }
        if (cur) {
          cur.move = nameOf(attack.move);
          cur.to = attack.spread ? 'spread' : aimed;
          const foesOf = attack.spread ? [x, y, ...(attack.allAdj ? [at ^ 1] : [])] : [aimed];
          const blocked = foesOf.filter(q => alive(q) && (guarded & (1 << q)));
          if (blocked.length) cur.blocked = blocked;
        }
        const wasLocked = !!locked[at];
        if (f.choice && !(knocked[at] && f.ability !== 'gorillatactics')) locked[at] = attack;
        const screen = attack.physical ? cutPhys : cutSpec;
        let hit = 0;
        if (attack.spread) {
          const mate = at ^ 1;
          const hitsMate = attack.allAdj && hp[mate] > EPS;
          const many = (hp[x] > EPS ? 1 : 0) + (hp[y] > EPS ? 1 : 0) + (hitsMate ? 1 : 0) > 1;
          const blocked = attack.priority > 0 && arena.psychic;
          // Wide Guard ferma le mosse ad area sul lato di chi l'ha usata
          const walled = (q: number) => (wideSide & (1 << F[q]!.side)) !== 0 || (attack.priority > 0 && prioWall(q));
          if (hp[x] > EPS && !(guarded & (1 << x)) && !(blocked && F[x]!.grounded) && !walled(x)) hit = Math.max(hit, strike(at, attack, x, many, screen));
          if (hp[y] > EPS && !(guarded & (1 << y)) && !(blocked && F[y]!.grounded) && !walled(y)) hit = Math.max(hit, strike(at, attack, y, many, screen));
          if (hitsMate && !(guarded & (1 << mate)) && !walled(mate)) strike(at, attack, mate, many, 1);
        } else {
          // Sucker Punch deviato su chi non attacca (Follow Me) fallisce
          const fails = attack.ifAttacked && (kind[aimed] !== K_ATTACK || bondsNow(aimed) || (done & (1 << aimed)) !== 0);
          if (!fails && !(guarded & (1 << aimed)) && !(attack.priority > 0 && ((arena.psychic && F[aimed]!.grounded) || prioWall(aimed)))) hit = strike(at, attack, aimed, false, screen);
          else if (me && said(aimed)) say(fails ? { kind: 'fail', side, move: nameOf(attack.move) } : { kind: 'move', side, move: nameOf(attack.move), damage: 0, ...life() });
        }
        if (me && side === 'foe' && !wasLocked && locked[at]) say({ kind: 'lock', move: nameOf(attack.move) });
        lastOut[at] = hit;
        // Dopo un colpo andato a segno: i cali di Overheat, Close Combat…; contraccolpo, Life Orb, la cura di chi assorbe
        if (hit > EPS) {
          const up = attack.self;
          bump(lowered[at], 0, up.atk); bump(lowered[at], 1, up.spa);
          bump(guard[at], 0, up.def); bump(guard[at], 1, up.spd);
          bump(slowed, at, up.spe);
          const loss = Math.max(-0.2, (knocked[at] && f.item === 'lifeorb' ? f.attackLoss - 0.1 : f.attackLoss) + attack.selfLoss);
          const before = hp[at];
          if (hp[at] > EPS) hp[at] = f.onePs && loss > EPS ? 0 : Math.min(1, hp[at] - loss);
          if (me && Math.abs(hp[at] - before) > EPS) say({ kind: 'end', side, source: lossName(attack), ...life() });
          ripen(at);
        }
        if (down < 0 && foesDown() && fell(turn, f.side === 0 ? f.slot : null)) return result(true, turn, f.side === 0 ? f.slot : null);
        if (beaten()) return lose(turn);
        // Il pivot esce dopo il colpo: chi entra prende solo i colpi che restano nel turno
        if (sw && f.side === 0 && sw.slot === at && attack.pivot) switchOut(at, sw.to);
      }
      // Fine turno: chi ha preso Yawn il turno prima si addormenta (se non ha già uno stato), per 2 turni
      for (let t = 0; t < 4; t++) if (drowsy[t] === turn) { drowsy[t] = -1; if (hp[t] > EPS && !statused(t) && !lumNow(t)) sleep[t] = 2; }
      // Fine turno: la scottatura toglie 1/16 (quanto attecchisce), non con Magic Guard
      // Con un solo PS (Shedinja) ogni danno di stato è un KO, quanto lo stato attecchisce (come nel singolo vecchio)
      if (L && !headed && pending.length) head(-1);
      closeAct();
      const endFrom = PL ? snap() : null;
      let b0 = hp[0], b2 = hp[2];
      for (let t = 0; t < 4; t++) if (brn[t] > 0 && hp[t] > EPS && !F[t]!.magicGuard) hp[t] -= F[t]!.onePs ? brn[t] : brn[t] / 16;
      if (L) tickLog('brn', b0, b2);
      // Fine turno (2026-12-09, come nel singolo): veleno grave che cresce (Poison Heal cura), Leech Seed che passa la vita a
      // chi lo ha messo, poi Leftovers, Grassy Terrain, sabbia, Flame Orb… (lo strumento tolto da Knock Off non cura più)
      for (let t = 0; t < 4; t++) {
        const f = F[t];
        if (!f || hp[t] <= EPS) continue;
        if (!f.magicGuard) {
          b0 = hp[0]; b2 = hp[2];
          if (toxN[t] > 0) { hp[t] += f.poisonHeal ? toxN[t] / 8 : f.onePs ? -toxN[t] : -toxN[t] * toxicTick(toxTurns[t]); toxTurns[t]++; }
          if (L) tickLog(f.poisonHeal ? 'Poison Heal' : 'tox', b0, b2);
          b0 = hp[0]; b2 = hp[2];
          if (seedN[t] > 0) {
            const drained = seedN[t] * SEED_TICK;
            hp[t] -= f.onePs ? seedN[t] : drained;
            const by = seedBy[t];
            if (by >= 0 && alive(by)) hp[by] = Math.min(1, hp[by] + drained);
          }
          if (L) tickLog('seed', b0, b2);
        }
        const tick = f.passive - (knocked[t] ? f.itemHeal : 0);
        b0 = hp[0]; b2 = hp[2];
        if (hp[t] > EPS) hp[t] = f.onePs && tick < -EPS ? 0 : Math.min(1, hp[t] + tick);
        if (L) tickLog(sustainOf(f.set, field).passiveSources.filter(src => !(knocked[t] && toID(src) === f.item)).join(' + ') || 'passive', b0, b2);
      }
      // Fine turno: le bacche (dopo i danni di fine turno), Harvest la ritrova (al sole sempre, altrimenti nei turni pari),
      // Cud Chew rimangia quella del turno prima
      for (let t = 0; t < 4; t++) {
        const f = F[t];
        if (!f || hp[t] <= EPS) continue;
        if (f.ability === 'harvest' && used[f.id] && isClashBerry(f.item) && !knocked[t] && (field.includes('sun') || turn % 2 === 0)) used[f.id] = false;
        if (cud[f.id] === turn) { cud[f.id] = 0; if (f.item !== 'lumberry') berryEffect(t, f.item); }
        ripen(t);
      }
      if (endFrom) { const now = snap(); if (now.some((v, q) => Math.abs(v - endFrom[q]) > EPS)) PL!.events.push({ kind: 'end', before: endFrom, after: now }); }
      if (down < 0 && foesDown() && fell(turn, null)) return result(true, turn, null);
      if (beaten()) return lose(turn);
      // Fine turno: il meteo e il terreno arrivati alla fine si spengono
      if (field.length && (fieldEnd.weather <= turn || fieldEnd.terrain <= turn || fieldEnd.gravity <= turn) && field.some(c => fieldEnd[kindOf(c)] <= turn)) refresh(field.filter(c => fieldEnd[kindOf(c)] > turn));
      clock = turn;
      // Fine turno: chi è caduto viene sostituito dalla panchina; il nuovo arrivato ha i suoi turni
      // (non se lo scontro finisce adesso: entrerebbe a cose fatte, e i membri persi sono gli stessi)
      for (let p = 0; p < 2; p++) if (down < 0 && F[p] && hp[p] <= EPS && left.length) { enter(p, turn, roomOn && turn + 1 >= roomFrom && turn + 1 <= roomUntil); last = Math.max(last, turn + turnsN); }
      if (down >= 0) return result(true, down, downBy);
    }
    return stalled(last);
  };
  /** `bench`: come l'ultima partita ha usato la panchina. */
  return { play, bench: () => ({ called, scenes }) };
}
const table = makeTable();
/** Un solo scontro, coi due piani dati. */
export function playClash(setup: ClashSetup, mine: SidePlan, foes: SidePlan, start?: ClashStart): ClashResult {
  return table.play(setup, mine, foes, start);
}

/** Quanto vale un esito per il team (più basso è meglio): i membri persi; se non fermata, anche la vita che le resta. */
const worth = (r: ClashResult) => (r.stopped ? r.lost : r.lost + r.threatHp);

/**
 * Il piano migliore del team contro il piano del meta che gli fa più male. Con `rough` (il conto veloce, che legge solo il
 * punteggio) si ferma appena il punteggio è certo: 100 sotto la franchigia, zero se nessun piano la ferma; i dettagli
 * della partita non sono allora quelli del piano migliore.
 */
export function clash(setup: ClashSetup, rough = false): ClashResult {
  const mine = plansOf(setup, 0), foes = plansOf(setup, 1);
  const games = setup.bench?.length ? savedGames(setup) : null;
  const bench = games ? setup.bench!.map(setNum) : [];
  let benchAt = -1;
  /** L'esito delle partite giocate adesso (di quelle salvate c'è solo il valore). */
  const played = new Map<number, ClashResult>();
  /** Quanto vale il nostro piano `at` contro il piano `k` del meta: dalle partite salvate, o giocandola. */
  const value = (at: number, k: number): number => {
    const id = at * 32 + k, known = games?.at.get(id);
    if (known !== undefined && sameGame(games!, known, setup, bench)) return games!.pool[known];
    const r = playClash(setup, mine[at], foes[k]);
    const w = worth(r);
    played.set(id, r);
    if (games) {
      const { called, scenes } = table.bench();
      if (benchAt < 0) benchAt = games.benches.push(bench) - 1;
      saveGame(games, id, w, called, scenes, benchAt);
    }
    return w;
  };
  let bestWorth = rough ? (setup.duo ? DUO_LOST_FOR_ZERO : LOST_FOR_ZERO) : Infinity, bestAt = -1, bestFoe = -1;
  /** La risposta che ha scartato il nostro piano più promettente. */
  let refuted = -1;
  // Il valore di un nostro piano è la risposta del meta peggiore per lui; vince il piano col valore più basso (a pari,
  // il primo dell'elenco), e fra le risposte a pari valore conta la prima dell'elenco. L'ordine in cui si provano non
  // cambia l'esito, cambia solo quante partite si possono saltare (2026-12-15, velocità):
  // - le risposte del meta, nell'ordine dell'ultimo scontro con gli stessi piani: prima quella che ha scartato un piano;
  // - ogni nostro piano gioca prima contro la risposta più forte (`lead`), poi si provano dal più promettente: trovato
  //   presto un piano buono, gli altri si scartano con quella partita sola.
  const order = foeOrder.get(foes)?.slice() ?? (rough ? likeLast(setup, foes) : foes.map((_, k) => k));
  const lead = order[0];
  const openWorth = mine.map((_, at) => value(at, lead));
  const hint = bestHint.get(mine) ?? 0;
  const tries = mine.map((_, at) => at).sort((a, b) => openWorth[a] - openWorth[b] || Number(b === hint) - Number(a === hint) || a - b);
  for (const at of tries) {
    // Già la risposta più forte lo rende peggiore del piano migliore trovato: scartato senza altre partite
    if (openWorth[at] > bestWorth || (openWorth[at] === bestWorth && at > bestAt)) continue;
    let worstWorth = openWorth[at], worstAt = lead;
    let cut = false;
    for (let n = 0; n < order.length; n++) {
      const k = order[n];
      if (k === lead) continue;
      const w = value(at, k);
      if (w > worstWorth || (w === worstWorth && k < worstAt)) { worstWorth = w; worstAt = k; }
      // Già peggio del piano migliore trovato: inutile cercare ancora
      if (worstWorth > bestWorth || (worstWorth === bestWorth && at > bestAt)) {
        if (n > 0) { order.splice(n, 1); order.unshift(k); }
        cut = true;
        if (at === tries[0]) refuted = worstAt;
        break;
      }
    }
    if (!cut && (worstWorth < bestWorth || (worstWorth === bestWorth && at < bestAt))) { bestWorth = worstWorth; bestAt = at; bestFoe = worstAt; }
    if (rough && bestWorth <= LOST_FREE) break;
  }
  if (bestAt >= 0) bestHint.set(mine, bestAt);
  // Nessun piano la ferma (solo con `rough`): una delle partite perse
  else { bestAt = tries[0]; bestFoe = refuted < 0 ? lead : refuted; }
  foeOrder.set(foes, order);
  if (rough) {
    if (lastOrder.size >= 500) lastOrder.clear();
    lastOrder.set(foesKey(setup), { foes, order });
  }
  const best = played.get(bestAt * 32 + bestFoe) ?? playClash(setup, mine[bestAt], foes[bestFoe]);
  winners.set(best, [mine[bestAt], foes[bestFoe]]);
  return best;
}
/** I due piani dello scontro scelto da `clash` (il nostro migliore, la risposta del meta peggiore per lui): per rigiocarlo. */
const winners = new WeakMap<ClashResult, [SidePlan, SidePlan]>();
export const clashPlans = (r: ClashResult): [SidePlan, SidePlan] | undefined => winners.get(r);
/** Il nostro piano che ha vinto l'ultima volta, per elenco di piani: si prova per primo. */
const bestHint = new WeakMap<SidePlan[], number>();
/** L'ordine in cui provare le risposte del meta, per elenco di piani (quella che ha scartato l'ultimo nostro piano prima). */
const foeOrder = new WeakMap<SidePlan[], number[]>();
/**
 * Lo stesso per coppia del meta, da una nostra coppia all'altra: i suoi piani sono quasi gli stessi e si riconoscono dal
 * contenuto (`planText`). Solo nel conto veloce: nel voto vero cambiare l'ordine fa riusare meno partite salvate.
 */
const lastOrder = new Map<string, { foes: SidePlan[]; order: number[] }>();
const foesKey = (setup: ClashSetup) => setup.foes.map(set => (set ? setNum(set) : '')).join('+');
const planTexts = new WeakMap<SidePlan, string>();
const planText = (plan: SidePlan): string => {
  let text = planTexts.get(plan);
  if (text === undefined) planTexts.set(plan, (text = JSON.stringify(plan)));
  return text;
};
function likeLast(setup: ClashSetup, foes: SidePlan[]): number[] {
  const last = lastOrder.get(foesKey(setup));
  const plain = foes.map((_, k) => k);
  if (!last) return plain;
  const rank = new Map(last.order.map((k, n) => [planText(last.foes[k]), n]));
  const rankOf = foes.map(plan => rank.get(planText(plan)) ?? Infinity);
  return plain.sort((a, b) => (rankOf[a] === rankOf[b] ? a - b : rankOf[a] - rankOf[b]));
}
