import { ownConditions } from './coverage';
import { bestHit, FIRST_HIT_ABILITIES, hasZMove, orbStatus, setKey, setNumbering, SPREAD_TARGETS, type FieldCondition } from './damage';
import { ONE_USE_SHARE } from './offense';
import { sustainParts } from './defense';
import { battleAbility, battleSpecies, getMove, toID } from './dex';
import { fieldSpeed } from './duel';
import type { TeamSet } from './sets';
import {
  afterHit, clampStage, dropImmune, holdsChoice, holdsSash, ifAttacked, multiHit, NO_INTIMIDATE, NO_STATUS, parSpeed, pranksterBlocked, PROTECT_MOVES,
  sleepTurns, stage, STATUS_MOVES, statusCut as statusCutOf, statusLands, tauntImmune, type StatusKind,
  DUO_LOST_FOR_ZERO, hitsOf, transformedSet, trueBoosts, fieldTurns, knockedAttack, knockedDefense, moveSelfLoss, PHAZE_MOVES, phazeFails, RECOVERY_PRESSURE, removableItem, SEED_TICK, sustainOf, toxicTick, touchOf, touchProof, LOST_FOR_ZERO, REGENERATOR, STALL_COST,
  REDIRECT_MOVES, RESIST_BERRIES, PINCH_HEAL_BERRIES, PINCH_BOOST_BERRIES, isClashBerry,
} from './clashRules';
import { setupBoosts } from './setupBoosts';
import { enables, grounded } from './synergy';
import { rangeFrom, type DuelEvent, type DuelLog, type DuelSide, type HitRange } from './breakthrough';

/**
 * Lo scontro due contro due della prova del Meta in doppio (2026-12-06, utente). Una coppia del team contro una minaccia
 * e il suo compagno: tutti e quattro già in campo a vita piena, nessuno entra o rientra, chi cade non viene sostituito.
 * La domanda resta "chi ferma questa minaccia?": lo scontro finisce quando lei cade. È un modello, non una partita:
 * niente recupero; Protect solo per la mossa ad area che colpirebbe il compagno e (2026-12-09, utente)
 * al primo turno per chi ha Protect ed è il bersaglio di un Fake Out. Focus Sash: a vita piena un colpo solo lascia 1 PS.
 * Taunt (2026-12-09) al primo turno: per 3 turni il bersaglio attacca e basta; Trick Room, Tailwind, schermi e
 * potenziamento fermati si riprovano quando Taunt finisce. Mosse di stato (2026-12-09) al primo turno: sonno 2 turni
 * (1 se la mossa sbaglia spesso), scottatura e paralisi a valore atteso come nel singolo (statusMoves.ts). I colpi che
 * abbassano sempre le statistiche di chi colpiscono (Icy Wind, Electroweb, Snarl, Breaking Swipe…) le abbassano, e chi li
 * ha può aprire con loro al turno 1. Strumenti Scelta e Gorilla Tactics (2026-12-09): bloccati sul primo attacco, niente
 * mosse d'aiuto. Yawn: sonno alla fine del turno dopo (nello scontro nessuno cambia). Danno medio.
 */

/** Quanti turni dura al massimo lo scontro. */
export const PAIR_TURNS = 6;
/** Quante volte al massimo ci si potenzia (come il singolo). */
const MAX_UPS = 4;
/** Quanti piani al massimo prova un lato (oltre, si tolgono i meno sensati: vedi plansOf). */
export const PLAN_LIMIT = 24;

/** Chi colpire: tutti e due sul primo avversario, tutti e due sul secondo, o ognuno su quello a cui fa più male. */
type TargetPlan = 'first' | 'second' | 'split';
/**
 * La mossa ad area che colpisce anche il compagno (Terremoto, Discharge, Surf): 'use' a turni alterni, col compagno che
 * si protegge (Protect non riesce due turni di fila); 'hurt' sempre, e il compagno prende il danno; 'avoid' mai.
 */
type AllyHitPlan = 'use' | 'hurt' | 'avoid';
export interface SidePlan {
  target: TargetPlan;
  allyHit: AllyHitPlan;
  /** Chi dei due usa Fake Out al turno 1 e su quale avversario. */
  fakeOut?: { user: 0 | 1; on: 0 | 1 };
  /** Chi usa Follow Me o Rage Powder a ogni turno. */
  redirect?: 0 | 1;
  /** Chi mette Tailwind al turno 1. */
  tailwind?: 0 | 1;
  /** Chi mette Trick Room al turno 1. */
  trickRoom?: 0 | 1;
  /** Chi mette uno schermo al turno 1 (Reflect, Light Screen, Aurora Veil con la neve). */
  screen?: 0 | 1;
  /**
   * Chi si potenzia al turno 1 (Swords Dance, Calm Mind, Dragon Dance…); poi di nuovo (fino a MAX_UPS) finché né lui né il
   * suo bersaglio fanno all'altro metà della vita in un colpo (dal singolo).
   */
  setup?: 0 | 1;
  /** Chi mette il suo meteo o terreno con la mossa al turno 1 (Rain Dance, Sunny Day, Electric Terrain…), 2026-12-09. */
  field?: 0 | 1;
  /** Chi usa Taunt al turno 1 e su quale avversario (2026-12-09): per 3 turni niente mosse di stato. */
  taunt?: { user: 0 | 1; on: 0 | 1 };
  /** Chi usa quale mossa di stato (sonno, scottatura, paralisi, veleno, Leech Seed, Yawn) al turno 1 e su quale avversario (2026-12-09). */
  status?: { user: 0 | 1; on: 0 | 1; id: string };
  /** Chi apre al turno 1 col suo attacco che abbassa le statistiche degli avversari (Icy Wind, Electroweb, Snarl…), 2026-12-09. */
  debuff?: 0 | 1;
  /** Chi apre al turno 1 con Knock Off (per togliere lo strumento), anche se non è il suo colpo più forte (dal singolo). */
  knock?: 0 | 1;
  /**
   * Il cambio (2026-12-09): al turno `turn` (1, o 2 dopo aver messo lo schermo) il nostro al posto `slot` esce e entra il
   * membro `to` della panchina. Senza `pivot` esce a inizio turno e chi entra prende i colpi del turno; con `pivot` esce
   * dopo la sua mossa (U-turn, Volt Switch, Flip Turn, Teleport, Parting Shot): se è più lento chi entra arriva gratis.
   */
  swap?: { slot: 0 | 1; to: number; turn?: 1 | 2; pivot?: boolean };
  /** Logoramento (dal singolo): dal turno 2 si protegge un turno sì e uno no mentre veleno, scottatura o Leech Seed lavorano. */
  wear?: 0 | 1;
  /**
   * Chi fa da supporto al compagno (doppio, 2026-12-11): lo cura quando serve (Pollen Puff, Heal Pulse, Floral Healing,
   * Life Dew, Lunar Blessing), altrimenti al turno 1 Coaching, altrimenti Helping Hand a ogni turno.
   */
  support?: 0 | 1;
  /** Chi usa Wide Guard a ogni turno (doppio, 2026-12-11): il suo lato non prende le mosse ad area. */
  wide?: 0 | 1;
  /** Chi usa Encore (2026-12-11): dal turno 2, su chi al turno prima ha fatto una mossa che non attacca. */
  encore?: 0 | 1;
  /** Chi mette il Substitute al turno 1 (2026-12-11), se ha più di un quarto di vita. */
  sub?: 0 | 1;
}
export interface ClashResult {
  /** La minaccia (foes[0]) è caduta entro PAIR_TURNS. */
  stopped: boolean;
  /** Membri persi da mine fino alla caduta della minaccia (KO = 1, altrimenti la vita persa); 2 se non fermata (3 con `duo`). */
  lost: number;
  /**
   * I membri persi davvero, da mostrare (2026-12-15, utente: due KO devono dire 2): come `lost` ma senza il
   * costo del muro, e anche quando non la ferma. `lost` resta per il voto.
   */
  shownLost?: number;
  /** Vita rimasta (0–1) ai due di mine, nell'ordine dato. */
  hp: [number, number];
  /** Chi di mine ha dato il colpo che l'ha mandata KO (0 o 1); null se non fermata o se l'ha fatta cadere altro. */
  closer: 0 | 1 | null;
  /**
   * Il set del nostro che la chiude (2026-12-10, per le strade del singolo): chi le dà il colpo del KO; se cade per altro
   * (stati, contraccolpo) o resta in piedi fino alla fine (il muro), chi dei nostri è in campo. Null se non fermata.
   */
  by: TeamSet | null;
  turns: number;
  /** Vita rimasta alla minaccia (0 se fermata). */
  threatHp: number;
  /** Vita tolta alla minaccia coi colpi dei nostri. */
  dealt: number;
  /** Lo stato della minaccia e il campo alla fine, per lo scontro dopo (singolo). */
  foe: FoeState; field: FieldState;
  /**
   * Chi dei nostri è entrato dalla panchina, per posto (2026-12-14, per la scheda): null dove resta chi è partito.
   * `hp` e `closer` sono di chi è in quel posto alla fine.
   */
  enter?: [ClashEntry | null, ClashEntry | null];
}
/** Un posto dei nostri cambiato: chi c'è alla fine e quando è entrato; chi era partito è caduto (`ko`) o uscito, al turno `out`. */
interface ClashEntry { set: TeamSet; turn: number; ko: boolean; out: number }
/**
 * Lo stato della minaccia fra uno scontro e il prossimo (singolo, 2026-12-10): resta in campo mentre i nostri si
 * alternano. I turni sono quelli che restano dal turno 1 del prossimo scontro.
 */
export interface FoeState {
  hp: number; boosted: number; lowered: [number, number]; guard: [number, number]; slowed: number;
  brn: number; par: number; sleep: number; toxN: number; toxTurns: number; seedN: number; drowsy: number;
  /** La mossa su cui la blocca la Choice, o null; lo strumento tolto da Knock Off; i turni di Taunt che restano; la mossa Z usata. */
  locked: string | null; knocked: boolean; taunt: number; zUsed: boolean;
}
/** Il campo fra uno scontro e il prossimo: meteo e terreno coi turni che restano (Infinity: i Primal), Tailwind, Trick Room e schermi per lato (0 mine, 1 il meta). */
export interface FieldState {
  conditions: FieldCondition[]; weather: number; terrain: number;
  tailwind: [number, number]; room: number; phys: [number, number]; spec: [number, number];
}
/** Da dove riparte uno scontro (singolo): lo stato della minaccia, la vita del nostro prima delle rocce, il campo. */
export interface ClashStart {
  foe?: FoeState; hp?: number; field?: FieldState;
  /**
   * Solo per la scheda Meta (singolo, 2026-12-10), mai nel voto: il diario dello scontro, riempito qui (gli eventi del
   * nostro al posto 0 e della minaccia), col campo e le velocità al turno 1.
   */
  log?: DuelLog;
  /** I roll del danno rispetto alla media (per rollRisk): i colpi dei nostri per `me`, quelli della minaccia per `foe`. */
  roll?: { me: number; foe: number };
  /** Solo per la scheda Meta del doppio (2026-12-14), mai nel voto: il diario a quattro, riempito qui. */
  pairLog?: PairLog;
}
/**
 * Un evento del diario del doppio. I posti: 0 e 1 i nostri, 2 la minaccia, 3 il suo compagno. `before`/`after`: la vita
 * (0–1) dei quattro posti prima e dopo; chi ha perso vita in un'azione l'ha presa da lei (o se l'è tolta da solo).
 */
export type PairEvent =
  /** `field`: il meteo e il terreno a inizio turno (2026-12-15, per lo sfondo dei turni), assente se non c'è niente. */
  /** `speeds`: la Velocità di ognuno dei quattro posti a inizio turno (0 se vuoto), per il badge sotto lo sprite (2026-12-15, utente). */
  | { kind: 'turn'; n: number; field?: FieldCondition[]; speeds?: number[]; room?: boolean }
  /** Un'azione: la mossa (nome inglese), su chi (un posto, 'spread' se ad area), chi si è protetto, se è andata a vuoto (mossa vuota: nessun colpo utile). */
  | { kind: 'act'; at: number; move: string; to: number | 'spread' | null; blocked?: number[]; fail?: true; before: number[]; after: number[] }
  | { kind: 'skip'; at: number; why: 'sleep' | 'flinch' }
  /** Chi entra al posto `at`: dopo un KO (a fine turno) o con un cambio. */
  | { kind: 'enter'; at: number; species: string; hp: number; why: 'ko' | 'switch' }
  /** Fine turno: meteo, stati, strumenti (solo se qualcuno cambia vita). */
  | { kind: 'end'; before: number[]; after: number[] };
export interface PairLog { events: PairEvent[]; start: string[] }
export interface ClashSetup {
  mine: [TeamSet, TeamSet | null];
  /** foes[0] è la minaccia; foes[1] il suo compagno, o null se gioca da sola. */
  foes: [TeamSet, TeamSet | null];
  /** Gli aiuti come azioni (Fake Out, Follow Me, Tailwind, Trick Room, schermi, potenziamenti); senza, solo i piani di bersaglio e dell'area. */
  helps?: boolean;
  /**
   * La panchina di mine (2026-12-09, utente): quando uno dei nostri cade entra, a fine turno, quello che se la cava meglio
   * contro la minaccia in quel momento. Senza, chi cade non viene sostituito.
   */
  bench?: TeamSet[];
  /**
   * Coppia vera (2026-12-17, utente: "andare di coppie più che Pokémon singoli"): i due del meta contano alla pari, lo
   * scontro è vinto quando sono caduti tutti e due (si finisce il turno). Dalla panchina entra una riserva sola, la migliore
   * in quel momento, e si perde quando cadono tutti e tre i nostri. Il meta non ha riserve: chi ha Parting Shot abbassa le
   * statistiche e resta in campo, U-turn e simili sono colpi normali.
   */
  duo?: boolean;
  /**
   * Singolo (2026-12-09, utente): il primo dei nostri entra in campo sulla minaccia e prende il suo colpo (o, se lei apre
   * con lo stato o il potenziamento, entra illeso). Nel doppio la coppia parte già in campo.
   */
  entry?: boolean;
  /** Singolo: il nostro entra gratis dopo un KO (niente colpo d'entrata, ma è lui l'ultimo arrivato: il suo meteo, il suo Intimidate). */
  free?: boolean;
  /** Quanti turni dura lo scontro (singolo: 12, come il vecchio); senza, PAIR_TURNS. */
  turns?: number;
  /** Singolo: Stealth Rock all'entrata di ognuno dei nostri (dimezzata se `remover`, chi le toglie nel team). */
  rocks?: boolean;
  remover?: string | null;
  /** Il formato permette la Tera: i colpi del meta hanno ONE_USE_SHARE di quello che la Tera aggiunge (come nel singolo). */
  tera?: boolean;
  /** Wonder Guard: il colpo della minaccia su chi ce l'ha vale almeno la quota dei suoi set che lo toccano (clashRules.wonderReach). */
  wonder?: (threat: TeamSet, member: TeamSet) => number;
}

const EPS = 1e-9;
/** Uno schermo in doppio toglie un terzo del danno (2732/4096), per 5 turni (8 con Light Clay). */
const SCREEN_CUT = 2732 / 4096;
/** Uno schermo in singolo dimezza il danno. */
const SCREEN_CUT_SINGLES = 0.5;
const NO_FLINCH = new Set(['innerfocus', 'shielddust']);
const NO_POWDER = new Set(['overcoat']);
type MoveData = { self?: { boosts?: Record<string, number> } | null; secondary?: { chance?: number; self?: { boosts?: Record<string, number> } } | null; secondaries?: { chance?: number; self?: { boosts?: Record<string, number> } }[] | null };
/** Come una mossa cambia le statistiche di chi la usa: `self` e gli effetti secondari sicuri (100%) su di sé; `sign` −1 con Contrary. */
function selfBoostsOf(data: MoveData, sign: number): Attack['self'] {
  const out = { atk: 0, spa: 0, def: 0, spd: 0, spe: 0 };
  const add = (b?: Record<string, number>) => { if (b) for (const k of Object.keys(out) as (keyof typeof out)[]) out[k] += sign * (b[k] ?? 0); };
  add(data.self?.boosts);
  // `secondaries` ripete `secondary` (il dex le dà tutte e due): si legge solo la lista
  for (const sec of data.secondaries ?? (data.secondary ? [data.secondary] : [])) if (sec?.chance === 100) add(sec.self?.boosts);
  return out;
}
function foeDropOf(data: { secondary?: { chance?: number; boosts?: Record<string, number> } | null }): Attack['foeDrop'] {
  const b = data.secondary?.chance === 100 ? data.secondary.boosts : undefined;
  if (!b) return null;
  const drop = { atk: Math.min(0, b.atk ?? 0), spa: Math.min(0, b.spa ?? 0), spe: Math.min(0, b.spe ?? 0) };
  return drop.atk || drop.spa || drop.spe ? drop : null;
}
function debuffOf(attacks: Attack[]): Attack | null {
  let best: Attack | null = null, top = 0;
  for (const a of attacks) {
    if (!a.foeDrop) continue;
    const v = (a.spread && !a.allAdj ? 4 : a.spread ? 2 : 1) * (a.foeDrop.spe ? 2 : 1);
    if (v > top) { top = v; best = a; }
  }
  return best;
}
/**
 * Gli stati che lo scontro conosce, nell'ordine in cui si preferiscono. Yawn per ultimo (2026-12-09, utente): addormenta
 * alla fine del turno dopo; nello scontro nessuno cambia, quindi chi lo prende si addormenta sempre.
 */
const STATUS_ORDER: StatusKind[] = ['slp', 'brn', 'par', 'tox', 'seed'];
const statusRank = (id: string, kind: StatusKind) => (id === 'yawn' ? STATUS_ORDER.length : STATUS_ORDER.indexOf(kind));
/** Le mosse di stato del set, dalla preferita; a pari genere la più precisa. */
function statusesOf(moves: string[]): { id: string; kind: StatusKind }[] {
  return moves.filter(id => STATUS_MOVES[id] && STATUS_ORDER.includes(STATUS_MOVES[id].kind))
    .sort((a, b) => statusRank(a, STATUS_MOVES[a].kind) - statusRank(b, STATUS_MOVES[b].kind) || STATUS_MOVES[b].accuracy - STATUS_MOVES[a].accuracy)
    .map(id => ({ id, kind: STATUS_MOVES[id].kind }));
}
/** Quante mosse di stato diverse prova ognuno nei piani. */
const STATUS_TRIES = 2;

const ids = (set: TeamSet) => set.moves.map(m => toID(m));
const typesOf = (set: TeamSet) => [...(battleSpecies(set)?.types ?? [])] as string[];
const abilityOf = (set: TeamSet) => toID(battleAbility(set));

/** Un set con una mossa sola: così bestHit dà il danno di quella mossa (tenuti in memoria, la chiave del calcolo si riusa). */
const singles = new WeakMap<TeamSet, Map<string, TeamSet>>();
function oneMove(set: TeamSet, move: string): TeamSet {
  let map = singles.get(set);
  if (!map) { map = new Map(); singles.set(set, map); }
  let one = map.get(move);
  if (!one) { one = { ...set, moves: [move] }; map.set(move, one); }
  return one;
}

/** Una mossa d'attacco di uno dei quattro, coi dati che servono a ogni turno. */
interface Attack { move: string; idx: number; priority: number; spread: boolean; allAdj: boolean; physical: boolean; multi: boolean; ifAttacked: boolean;
  /** Toglie metà della vita che resta (Ruination, Super Fang, Nature's Madness): la libreria non lo calcola. */
  halves: boolean;
  /** Passa il Substitute (mosse sonore, Infiltrator…). */
  passSub: boolean;
  /**
   * Come cambia le statistiche di chi la usa, a colpo andato a segno (2026-12-10): i cali (Overheat, Close Combat, Hammer
   * Arm −1 Velocità, Spin Out…) e gli aumenti sicuri (Flame Charge +1 Velocità, Power-Up Punch +1 Attacco…). Contrary li rovescia.
   */
  self: { atk: number; spa: number; def: number; spd: number; spe: number };
  /** Quanto gli costa usarla (contraccolpo; negativo se assorbe), a contatto, un pugno, quanti colpi, è Knock Off. */
  selfLoss: number; contact: boolean; punch: boolean; hits: number; knock: boolean;
  /** Fa uscire chi la usa dopo il colpo (U-turn, Volt Switch, Flip Turn). */
  pivot: boolean;
  /**
   * Messa da parte (2026-12-15, utente: Alomomola usava Flip Turn quattro volte contro Charizard restando in campo): una
   * mossa pivot si usa solo quando il piano è uscire, e allora si esce davvero. Se no attacca con le altre; se è il suo unico
   * attacco non attacca (usa le mosse di stato o non fa danno), anche questo come in una lotta vera.
   */
  spare: boolean;
  /** Quanto abbassa sempre (100%) le statistiche di chi colpisce: Icy Wind −1 Velocità, Snarl −1 Attacco Speciale…; o null. */
  foeDrop: { atk: number; spa: number; spe: number } | null }
/** Uno dei quattro in campo: 0 e 1 sono mine, 2 è la minaccia, 3 il suo compagno. */
interface Fighter {
  /** Il suo posto nelle tabelle dell'Arena (0–3 i quattro di partenza, poi la panchina). */
  id: number;
  at: number; side: 0 | 1; slot: 0 | 1; set: TeamSet;
  /** Le mosse d'attacco (senza Fake Out, che vale solo al primo turno ed è un'azione a parte). */
  attacks: Attack[];
  speed: number; atk: number; spa: number;
  protects: boolean; fakeOut: boolean; redirect: 'followme' | 'ragepowder' | null; tailwind: boolean; trickRoom: boolean; prankster: boolean;
  /** Ha Taunt. */
  taunt: boolean;
  /** Taunt non lo prende (clashRules.tauntImmune). */
  noTaunt: boolean;
  /** Quanto attecchisce su di lui ogni mossa di stato (0 = immune): calcolato quando serve. */
  takes: (id: string, kind: StatusKind, userTypes: string[]) => number;
  types: string[];
  /** Guts: la scottatura non gli dimezza i colpi. Magic Guard: niente danno da scottatura. */
  guts: boolean; magicGuard: boolean;
  /** I cali dagli avversari: non li prende (Clear Body, Covert Cloak…), li rovescia (Contrary), o ci guadagna +2 (Defiant, Competitive). */
  noDrop: boolean; contrary: boolean; spiteful: 'atk' | 'spa' | null;
  /** L'attacco con cui apre per abbassare le statistiche degli avversari (prima quelli ad area e sulla Velocità), o null. */
  debuff: Attack | null;
  /** Strumento Scelta o Gorilla Tactics (2026-12-09): resta sul primo attacco che usa, e non usa mosse di stato. */
  choice: boolean;
  grounded: boolean;
  /** Ha Focus Sash. */
  sash: boolean;
  /** Fake Out non lo fa tentennare (Inner Focus, Shield Dust, Covert Cloak). */
  noFlinch: boolean;
  /** Rage Powder non attira i suoi colpi (tipo Erba, Overcoat, Safety Goggles). */
  noPowder: boolean;
  /** Lo schermo che può mettere (su quali colpi vale e fino a che turno, messo al turno 1), o null. */
  screen: { physical: boolean; special: boolean; veil: boolean; until: number } | null;
  /** Il potenziamento che può fare: gli aumenti per il calcolo del danno e quanto moltiplica la velocità; o null. */
  setup: { atk: number; spa: number; def: number; spe: number } | null;
  /** Le difese che il potenziamento alza a ogni uso (Calm Mind +1 Difesa Speciale, Bulk Up +1 Difesa…), 2026-12-09. */
  guardUp: { def: number; spd: number };
  /** Ha un solo PS (Shedinja): scottatura, veleno, Leech Seed, sabbia, contraccolpo e Rocky Helmet lo mandano KO. */
  onePs: boolean;
  /** Il meteo o il terreno che mette solo con una mossa (Rain Dance, Sunny Day, Electric Terrain…): gli costa un turno. */
  fieldMove: FieldCondition | null;
  /** Ditto con Imposter: entrando diventa la minaccia e copia i suoi aumenti. Ha l'effetto del primo colpo (Multiscale, Air Balloon…). */
  copies: boolean; firstHit: boolean;
  /** La mossa di stato con cui esce (Teleport, Parting Shot), o null; ha un modo di uscire con la sua mossa. */
  pivotStatus: string | null; pivots: boolean;
  /** Le sue mosse di stato che lo scontro conosce, dalla preferita (statusesOf). */
  statuses: { id: string; kind: StatusKind }[];
  /** Cure e perdite (clashRules.sustainOf): mossa di recupero, fine turno, Life Orb, quanto ridà lo strumento. */
  heal: number; passive: number; attackLoss: number; itemHeal: number;
  item: string; ability: string; poisonHeal: boolean; unaware: boolean;
  /** Knock Off può togliergli lo strumento. Quanto toglie a chi lo tocca (Rocky Helmet, Rough Skin). */
  removable: boolean; touch: number;
  /** Non prende Rocky Helmet e Rough Skin attaccando (Magic Guard, Protective Pads…), e coi pugni (Punching Glove). */
  noTouch: boolean; noTouchPunch: boolean;
  /** Ha una mossa Z; quanto perde entrando con Stealth Rock (0 senza rocce); ha Regenerator. */
  z: boolean; rocks: number; regen: boolean;
  /** Ha Destiny Bond; Haze o Clear Smog; Whirlwind, Roar, Dragon Tail o Circle Throw. */
  bond: boolean; haze: string | null; phaze: string | null;
  /** Gli aiuti al compagno (doppio): Helping Hand, Coaching, la mossa che lo cura (o null). */
  helping: boolean; coach: boolean; mend: string | null;
  /** After You (doppio); Wide Guard. */
  afterYou: boolean; wide: boolean;
  /** Encore e Substitute (2026-12-11): mai con uno strumento Scelta. */
  encore: boolean; sub: boolean;
  /** Ha una mossa che toglie metà della vita che resta; il suo strumento reagisce al tipo del colpo (bacche di resistenza, Weakness Policy, Kee, Maranga). */
  halving: boolean; reacts: boolean;
}

/**
 * Il campo e i colpi dei quattro, calcolati una volta per scontro e riusati da tutti i piani. Tabelle a numeri: uno
 * scontro si gioca centinaia di volte (un piano contro l'altro), e ogni turno deve costare pochissimo.
 */
interface Arena {
  fighters: (Fighter | null)[];
  conditions: FieldCondition[];
  psychic: boolean;
  /** Il danno (quota dei PS) dell'attacco numero `idx` di `a` su `d` (`idx` = attacks.length: Fake Out); `many`: la mossa colpisce più bersagli (75%). */
  dmg(a: number, idx: number, d: number, many: boolean, ups?: number, fresh?: boolean): number;
  /** L'attacco migliore di `a` su `d`; `many`: i bersagli in piedi sono più d'uno; `noAlly`: senza le mosse che fanno male al compagno `ally`. */
  pick(a: number, d: number, many: boolean, noAlly: boolean, ups?: number, ally?: number): Attack | null;
  /** `a` ha una mossa ad area che farebbe danno al compagno `ally` (di partenza: a ^ 1). */
  hurtsAlly(a: number, ally?: number): boolean;
  /** Il danno della mossa Z migliore di `a` su `d`. */
  zdmg(a: number, d: number): number;
  /** Il tipo con cui l'attacco numero `idx` di `a` colpisce `d`, e se è super efficace (bacche di resistenza, Weakness Policy). */
  info(a: number, idx: number, d: number): { type: string; superEffective: boolean };
  /** La stessa Arena con un altro meteo e terreno (chi entra porta il suo, 2026-12-09): tenuta in memoria. */
  variant(conditions: FieldCondition[]): Arena;
  /** Il lottatore numero `id` seduto al posto `p` (0–3): la sua scheda con quel posto, fatta una volta e mai cambiata. */
  seat(id: number, p: number): Fighter;
}

/** Le mosse che mettono ogni meteo e terreno; un portatore finto per ognuno, per la velocità sotto quel campo (fieldSpeed). */
const FIELD_MOVES: Record<FieldCondition, string> = {
  sun: 'Sunny Day', rain: 'Rain Dance', sand: 'Sandstorm', snow: 'Snowscape',
  electricterrain: 'Electric Terrain', psychicterrain: 'Psychic Terrain', grassyterrain: 'Grassy Terrain', mistyterrain: 'Misty Terrain',
};
const FIELD_CARRIERS = Object.fromEntries(Object.entries(FIELD_MOVES).map(([c, move]) =>
  [c, { species: 'Smeargle', item: '', ability: 'Own Tempo', moves: [move], nature: 'Serious', evs: {} } satisfies TeamSet])) as Record<FieldCondition, TeamSet>;
const FIELD_MOVE_IDS = new Set(['sunnyday', 'raindance', 'sandstorm', 'snowscape', 'hail', 'chillyreception', 'electricterrain', 'psychicterrain', 'grassyterrain', 'mistyterrain']);
const stripped = new WeakMap<TeamSet, TeamSet>();
const unberried = new WeakMap<TeamSet, TeamSet>();
/** Il set senza la bacca di resistenza (il calcolo la conterebbe su ogni colpo). */
function bare(set: TeamSet): TeamSet {
  if (!(toID(set.item) in RESIST_BERRIES)) return set;
  let s = unberried.get(set);
  if (!s) { s = { ...set, item: '' }; unberried.set(set, s); }
  return s;
}
/** Il set senza le mosse che mettono il meteo o il terreno (per la velocità: contano solo quando le usa). */
function withoutFieldMoves(set: TeamSet): TeamSet {
  if (!set.moves.some(m => FIELD_MOVE_IDS.has(toID(m)))) return set;
  let s = stripped.get(set);
  if (!s) { s = { ...set, moves: set.moves.filter(m => !FIELD_MOVE_IDS.has(toID(m))) }; stripped.set(set, s); }
  return s;
}

/**
 * Nel singolo, chi entra per ultimo (2026-12-10): con `entry` il nostro (entra sulla minaccia), senza la minaccia (entra
 * sul nostro già in campo). Il suo meteo e il suo terreno prendono il posto di quelli dell'altro, e solo il suo Intimidate
 * conta. -1 in doppio: i quattro partono insieme.
 */
const lastIn = (setup: ClashSetup): number => (setup.mine[1] || setup.foes[1] ? -1 : setup.entry || setup.free ? 0 : 2);

function arenaOf(setup: ClashSetup, fixed?: FieldCondition[]): Arena {
  const sets = [setup.mine[0], setup.mine[1], setup.foes[0], setup.foes[1], ...(setup.bench ?? [])];
  const sideAt = (at: number): 0 | 1 => (at === 2 || at === 3 ? 1 : 0);
  const last = lastIn(setup);
  // Meteo e terreno: solo dei quattro in campo. Nel singolo vince chi è entrato per ultimo (2026-12-10, dal singolo vecchio);
  // in doppio, fra due dello stesso genere, resta quello del più lento (a pari, il nostro)
  const raw = sets.map(set => (set ? fieldSpeed(set, [set]) : 0));
  const keep = (kind: (c: FieldCondition) => boolean): { condition: FieldCondition; by: TeamSet } | null => {
    let best: { condition: FieldCondition; by: TeamSet; speed: number } | null = null;
    sets.forEach((set, at) => {
      if (!set || at > 3) return;
      for (const condition of ownConditions(set)) {
        if (!kind(condition)) continue;
        const speed = at === last ? -Infinity : raw[at];
        if (!best || speed < best.speed) best = { condition, by: set, speed };
      }
    });
    return best;
  };
  const lit = [keep(c => !c.endsWith('terrain')), keep(c => c.endsWith('terrain'))].filter((x): x is { condition: FieldCondition; by: TeamSet } => !!x);
  // Con `fixed` il campo è dato (cambiato da chi è entrato); chi lo porta, per la velocità (Swift Swim…), è chi ce l'ha di suo
  const conditions = fixed ?? lit.map(x => x.condition);
  // La velocità col campo acceso davvero: chi lo porta è un portatore finto con la sua mossa (FIELD_CARRIERS); le mosse di
  // campo del set stesso non contano finché non le usa
  const carriers = conditions.map(c => FIELD_CARRIERS[c]);
  const grassy = conditions.includes('grassyterrain');
  const build = (plain: TeamSet, at: number, copies: boolean): Fighter => {
    const set = copies ? transformedSet(plain, setup.foes[0]) as TeamSet : plain;
    const moves = ids(set);
    const redirect = moves.find(m => REDIRECT_MOVES.has(m)) as Fighter['redirect'] | undefined;
    const ability = abilityOf(set), item = toID(set.item);
    const onGround = grounded(set);
    const attacks: Attack[] = [];
    for (const move of set.moves) {
      const data = getMove(move);
      if (!data || data.category === 'Status' || data.id === 'fakeout') continue;
      const self = selfBoostsOf(data, ability === 'contrary' ? -1 : 1);
      attacks.push({
        move, idx: attacks.length, priority: data.priority + (data.id === 'grassyglide' && grassy && onGround ? 1 : 0),
        spread: SPREAD_TARGETS.has(data.target), allAdj: data.target === 'allAdjacent', physical: data.category === 'Physical', multi: multiHit(move), self, ifAttacked: ifAttacked(move), foeDrop: foeDropOf(data),
        halves: HALVING.has(data.id), passSub: !!data.flags.sound || !!data.flags.bypasssub || ability === 'infiltrator',
        selfLoss: moveSelfLoss(move, ability), contact: !!data.flags.contact, punch: !!data.flags.punch, hits: hitsOf(move), knock: data.id === 'knockoff', pivot: data.selfSwitch === true, spare: data.selfSwitch === true,
      });
    }
    // Schermi: Aurora Veil solo con la neve in campo; Light Clay li allunga
    const veil = moves.includes('auroraveil') && conditions.includes('snow');
    const physical = veil || moves.includes('reflect'), special = veil || moves.includes('lightscreen');
    // Potenziamento: gli aumenti di Attacco, Attacco Speciale (e Difesa con Body Press); la velocità dalla mossa stessa
    const boost = attacks.length ? setupBoosts(set) : null;
    const truly = boost ? trueBoosts(boost.move) : null;
    const spe = truly?.spe ?? 0;
    const gain = boost ? (boost.boosts.atk ?? 0) + (boost.boosts.spa ?? 0) + (boost.boosts.def ?? 0) : 0;
    const sustain = sustainOf(set, conditions);
    const regen = ability === 'regenerator';
    const rocks = setup.rocks && sideAt(at) === 0 ? sustainParts(plain, 1, setup.remover ?? null, conditions).rocks : 0;
    return {
      halving: attacks.some(a => a.halves), reacts: item in RESIST_BERRIES || item === 'weaknesspolicy' || item === 'keeberry' || item === 'marangaberry',
      pivotStatus: moves.find(m => m === 'teleport' || m === 'partingshot') ?? null,
      pivots: moves.some(m => m === 'teleport' || m === 'partingshot') || attacks.some(a => a.pivot),
      copies, firstHit: FIRST_HIT_ABILITIES.has(ability) || item === 'airballoon',
      z: hasZMove(set), regen, rocks: rocks > 0 && battleSpecies(set)?.baseStats.hp === 1 ? 1 : rocks,
      statuses: statusesOf(moves),
      // La minaccia con Regenerator esce e rientra: un terzo, come una mossa di recupero (dal singolo)
      heal: sideAt(at) === 1 ? Math.max(sustain.heal, regen ? REGENERATOR : 0) : sustain.heal, passive: sustain.passive, attackLoss: sustain.attackLoss, itemHeal: sustain.itemHeal,
      item, ability, poisonHeal: ability === 'poisonheal', unaware: ability === 'unaware',
      removable: removableItem(set), touch: touchOf(set), noTouch: touchProof(set, false), noTouchPunch: touchProof(set, true),
      afterYou: moves.includes('afteryou'), wide: moves.includes('wideguard'),
      encore: moves.includes('encore') && !holdsChoice(set), sub: moves.includes('substitute') && !holdsChoice(set),
      helping: moves.includes('helpinghand'), coach: moves.includes('coaching'), mend: moves.find(m => MEND_MOVES.has(m)) ?? null,
      bond: moves.includes('destinybond') && !holdsChoice(set), haze: moves.find(m => m === 'haze' || m === 'clearsmog') ?? null, phaze: moves.find(m => PHAZE_MOVES.includes(m)) ?? null,
      screen: physical || special ? { physical, special, veil, until: item === 'lightclay' ? 8 : 5 } : null,
      setup: boost && gain + Math.max(0, spe) > 0 ? { atk: boost.boosts.atk ?? 0, spa: boost.boosts.spa ?? 0, def: boost.boosts.def ?? 0, spe } : null,
      guardUp: boost && gain + Math.max(0, spe) > 0 ? { def: truly!.def, spd: truly!.spd } : { def: 0, spd: 0 },
      onePs: battleSpecies(plain)?.baseStats.hp === 1,
      fieldMove: enables(set).find(l => l.condition !== 'trickroom' && toID(l.via) !== ability && !conditions.includes(l.condition))?.condition as FieldCondition | undefined ?? null,
      id: at, at, side: sideAt(at), slot: (at > 3 ? 0 : at % 2) as 0 | 1, set, attacks,
      speed: fieldSpeed(withoutFieldMoves(set), carriers),
      atk: 0, spa: 0,
      protects: moves.some(m => PROTECT_MOVES.has(m)), fakeOut: moves.includes('fakeout'), redirect: redirect ?? null,
      tailwind: moves.includes('tailwind'), trickRoom: moves.includes('trickroom'), prankster: ability === 'prankster',
      taunt: moves.includes('taunt'),
      takes: (id, kind, userTypes) => statusLands({ types: typesOf(set), ability, item, earth: onGround, noStatus: NO_STATUS.has(ability) || !!orbStatus(set) }, id, kind, userTypes, conditions),
      types: typesOf(set), guts: ability === 'guts', magicGuard: ability === 'magicguard',
      noDrop: dropImmune(set), contrary: ability === 'contrary',
      spiteful: ability === 'defiant' ? 'atk' : ability === 'competitive' ? 'spa' : null,
      debuff: debuffOf(attacks),
      choice: holdsChoice(set),
      noTaunt: tauntImmune(set, at < 4 ? sets[at ^ 1] : null),
      grounded: onGround, sash: holdsSash(set), noFlinch: NO_FLINCH.has(ability) || item === 'covertcloak',
      noPowder: typesOf(set).includes('Grass') || NO_POWDER.has(ability) || item === 'safetygoggles',
    };
  };
  // La scheda di un lottatore dipende solo dal set, dal campo, dal lato e dalle rocce: si fa una volta e si copia in ogni
  // arena col suo posto (2026-12-15, velocità: prima si rifaceva per ogni scontro). Ogni arena ha le sue copie
  // (Intimidate cambia atk e spa)
  const fieldKey = conditions.join(',');
  const fighters = sets.map((plain, at): Fighter | null => {
    if (!plain) return null;
    // Ditto con Imposter dei nostri diventa la minaccia; le rocce lo colpiscono prima (da Ditto). Già in campo quando lei
    // entra (singolo senza ingresso) resta com'era: si è trasformato nell'avversario di prima
    const copies = sideAt(at) === 0 && abilityOf(plain) === 'imposter' && !!setup.foes[0] && !(last === 2 && at === 0);
    const side = sideAt(at);
    const key = `${setNum(plain)}|${copies ? setNum(setup.foes[0]!) : '-'}|${fieldKey}|${side}|${side === 0 && setup.rocks ? `r${setup.remover ?? ''}` : ''}`;
    let base = fighterParts.get(key);
    if (!base) {
      base = build(plain, at, copies);
      if (fighterParts.size >= FIGHTER_LIMIT) fighterParts.clear();
      fighterParts.set(key, base);
    }
    const stays = !!setup.duo && side === 1 && base.attacks.some(a => a.spare);
    return { ...base, ...(stays ? { attacks: base.attacks.map(a => (a.spare ? { ...a, spare: false } : a)) } : {}), id: at, at, side, slot: (at > 3 ? 0 : at % 2) as 0 | 1, atk: 0, spa: 0, noTaunt: tauntImmune(base.set, at < 4 ? sets[at ^ 1] : null) };
  });
  // Intimidate: all'inizio, sui due avversari. Nel singolo solo quello di chi entra per ultimo: l'altro era già in campo
  for (const f of fighters.slice(0, 4)) {
    if (!f || abilityOf(f.set) !== 'intimidate' || (last >= 0 && f.at !== last)) continue;
    for (const t of fighters.slice(0, 4)) {
      if (!t || t.side === f.side) continue;
      const ability = abilityOf(t.set);
      if (NO_INTIMIDATE.has(ability)) continue;
      t.atk += ability === 'defiant' || ability === 'contrary' ? 1 : -1;
      if (ability === 'competitive') t.spa += 2;
    }
  }
  // Danni: per ogni lottatore una tabella [attacco × bersaglio × uno o più bersagli], riempita quando serve
  const n = fighters.length;
  // [attacco × bersaglio × uno o più bersagli × potenziamenti 0–MAX_UPS × a vita piena o no]
  const W = 2 * (MAX_UPS + 1) * 2;
  // Le tabelle sono per coppia attaccante → bersaglio e condivise fra gli scontri (2026-12-14, velocità): le stesse due
  // squadre si incontrano in tante coppie e tante arene, e i danni non cambiano
  const tables: (Float64Array | undefined)[] = new Array(n * n);
  const infoLists: (PairInfo[] | undefined)[] = new Array(n * n);
  const condKey = conditions.length ? [...conditions].sort().join(',') : '';
  const shareOf = (a: number, d: number): SharedPair => {
    const from = fighters[a]!, to = fighters[d]!;
    const tera = setup.tera && from.side === 1 && !!from.set.teraType;
    const wonder = setup.wonder && from.side === 1 && to.side === 0 && to.ability === 'wonderguard' ? wonderId(setup.wonder) : 0;
    const key = `${setNum(from.set)}>${setNum(to.set)}|${condKey}|${from.atk},${from.spa}|${tera ? 1 : 0}|${wonder}`;
    let shared = sharedTables.get(key);
    if (!shared) {
      if (sharedTables.size >= TABLE_LIMIT) sharedTables.clear();
      shared = { table: new Float64Array((from.attacks.length + 1) * W).fill(NaN), infos: [] };
      sharedTables.set(key, shared);
    }
    tables[a * n + d] = shared.table;
    infoLists[a * n + d] = shared.infos;
    return shared;
  };
  const tableOf = (a: number, d: number): Float64Array => tables[a * n + d] ?? shareOf(a, d).table;
  const dmg = (a: number, idx: number, d: number, many: boolean, ups = 0, fresh = false): number => {
    const table = tableOf(a, d);
    const to = fighters[d]!;
    // L'effetto del primo colpo (Multiscale, Shadow Shield, Air Balloon) vale solo a vita piena (2026-12-09: preciso, non a quota)
    const full = fresh && to.firstHit;
    const i = idx * W + ((many ? 1 : 0) * (MAX_UPS + 1) + ups) * 2 + (full ? 1 : 0);
    let value = table[i];
    if (value !== value) {
      const from = fighters[a]!;
      const move = idx < from.attacks.length ? from.attacks[idx].move : 'Fake Out';
      const up = ups > 0 ? from.setup : null;
      const atk = Math.min(6, from.atk + (up?.atk ?? 0) * ups), spa = Math.min(6, from.spa + (up?.spa ?? 0) * ups), def = Math.min(6, (up?.def ?? 0) * ups);
      const boosts = atk || spa || def ? { atk, spa, ...(def ? { def } : {}) } : undefined;
      // La bacca di resistenza vale solo sul primo colpo (2026-12-11): la tabella è senza, lo scontro la applica una volta
      const plain = bare(to.set);
      const target = to.firstHit && !full ? { ...plain, noFirstHit: true } : plain;
      const opts = { conditions, doubles: many, ...(boosts ? { boosts } : {}), ...(full ? { firstHitShare: 1 } : {}) };
      const one = oneMove(from.set, move);
      value = bestHit(one, target, opts)?.expected ?? 0;
      // La Tera del meta: una volta a partita, ONE_USE_SHARE di quello che aggiunge (come nel singolo)
      if (setup.tera && from.side === 1 && from.set.teraType) value += ONE_USE_SHARE * Math.max(0, (bestHit(one, target, { ...opts, tera: true })?.expected ?? 0) - value);
      // Wonder Guard: almeno la quota dei set della minaccia che lo toccano
      if (setup.wonder && from.side === 1 && to.side === 0 && abilityOf(to.set) === 'wonderguard' && value < 1) value = Math.max(value, setup.wonder(from.set, to.set));
      table[i] = value;
    }
    return value;
  };
  const hurts: (boolean | undefined)[] = new Array(n * (n + 1)).fill(undefined);
  const hurtsAlly = (a: number, ally = a ^ 1): boolean => {
    const i = a * (n + 1) + ally + 1;
    let value = hurts[i];
    if (value === undefined) {
      const mate = ally >= 0 && ally < n ? fighters[ally] : null;
      value = !!mate && fighters[a]!.attacks.some(m => m.allAdj && dmg(a, m.idx, mate.id, true) > EPS);
      hurts[i] = value;
    }
    return value;
  };
  // La mossa scelta come numero: 0 non ancora cercata, 1 nessuna, poi l'attacco + 2 (un Int8Array nasce già a zero)
  const picks = new Int8Array(n * n * (n + 1) * 4 * (MAX_UPS + 1));
  const pick = (a: number, d: number, many: boolean, noAlly: boolean, ups = 0, ally = a ^ 1): Attack | null => {
    const i = (((a * n + d) * (n + 1) + ally + 1) * 4 + (many ? 2 : 0) + (noAlly ? 1 : 0)) * (MAX_UPS + 1) + ups;
    const known = picks[i];
    if (known) return known === 1 ? null : fighters[a]!.attacks[known - 2];
    let best: Attack | null = null, top = 0;
    for (const attack of fighters[a]!.attacks) {
      if (attack.spare) continue;
      if (noAlly && attack.allAdj && hurtsAlly(a, ally)) continue;
      const x = dmg(a, attack.idx, d, many && attack.spread, ups);
      if (x > top) { top = x; best = attack; }
    }
    picks[i] = best ? best.idx + 2 : 1;
    return best;
  };
  const zs = new Map<number, number>();
  const zdmg = (a: number, d: number): number => {
    const i = a * n + d;
    let value = zs.get(i);
    if (value === undefined) { value = bestHit(fighters[a]!.set, fighters[d]!.set, { conditions, z: true })?.expected ?? 0; zs.set(i, value); }
    return value;
  };
  const info = (a: number, idx: number, d: number) => {
    const infos = infoLists[a * n + d] ?? shareOf(a, d).infos;
    let value = infos[idx];
    if (!value) {
      const from = fighters[a]!;
      const hit = idx < from.attacks.length ? bestHit(oneMove(from.set, from.attacks[idx].move), bare(fighters[d]!.set), { conditions }) : null;
      value = { type: hit?.type ?? 'Normal', superEffective: !!hit?.superEffective };
      infos[idx] = value;
    }
    return value;
  };
  const variants = new Map<string, Arena>();
  const seats: (Fighter | undefined)[] = new Array(n * 4);
  const seat = (id: number, p: number): Fighter => (seats[id * 4 + p] ??= { ...fighters[id]!, at: p, slot: (p % 2) as 0 | 1, side: p >= 2 ? 1 : 0 });
  const self: Arena = { fighters, seat, conditions, psychic: conditions.includes('psychicterrain'), dmg, pick, hurtsAlly, zdmg, info,
    variant: (next: FieldCondition[]) => {
      const key = [...next].sort().join(',');
      if (key === [...conditions].sort().join(',')) return self;
      let found = variants.get(key);
      if (!found) { found = arenaOf(setup, next); variants.set(key, found); }
      return found;
    } };
  return self;
}

/** Le schede dei lottatori già fatte (vedi arenaOf), per set, campo, lato e rocce, con un limite. */
const fighterParts = new Map<string, Fighter>();
const FIGHTER_LIMIT = 20_000;
const arenas = new WeakMap<ClashSetup, Arena>();
/**
 * Nel singolo l'arena è la stessa per chi entra su un colpo e chi entra gratis (conta solo chi è entrato per ultimo):
 * la si fa una volta, con la sua tabella dei danni (2026-12-10, velocità). Per contenuto, con un limite.
 */
const twins = new Map<string, Arena>();
const TWIN_LIMIT = 5000;
/** Le tabelle dei danni condivise fra le arene (vedi arenaOf), per contenuto, con un limite. */
const sharedTables = new Map<string, SharedPair>();
/** Il tipo di un attacco e se è superefficace (per il diario e le bacche). */
interface PairInfo { type: string; superEffective: boolean }
/** Quello che si condivide per attaccante → bersaglio: i danni e i tipi dei colpi. */
interface SharedPair { table: Float64Array; infos: PairInfo[] }
const TABLE_LIMIT = 200_000;
/** Ogni set col suo numero (dal contenuto): le chiavi delle tabelle restano corte. */
const setNum = setNumbering(50_000);
const wonderIds = new WeakMap<object, number>();
let wonderNext = 1;
const wonderId = (w: ClashSetup['wonder']) => {
  if (!w) return 0;
  let id = wonderIds.get(w);
  if (id === undefined) { id = wonderNext++; wonderIds.set(w, id); }
  return id;
};
const arenaFor = (setup: ClashSetup): Arena => {
  let arena = arenas.get(setup);
  if (arena) return arena;
  if (setup.mine[0] && setup.foes[0] && !setup.mine[1] && !setup.foes[1] && !setup.bench?.length) {
    const key = `${setKey(setup.mine[0])}|${setKey(setup.foes[0])}|${lastIn(setup)}|${setup.rocks ? 1 : 0}|${setup.remover ?? ''}|${setup.tera ? 1 : 0}|${wonderId(setup.wonder)}`;
    arena = twins.get(key);
    if (!arena) {
      if (twins.size >= TWIN_LIMIT) twins.clear();
      arena = arenaOf(setup);
      twins.set(key, arena);
    }
  } else arena = arenaOf(setup);
  arenas.set(setup, arena);
  return arena;
};

/**
 * I piani di un lato (0 = mine, 1 = il meta). Bersaglio × mossa ad area sul compagno × (con `helps`) ogni aiuto acceso o
 * spento. Lo stesso Pokémon non fa due cose al turno 1. Sopra PLAN_LIMIT si tolgono prima i piani 'hurt', poi quelli
 * 'second' con aiuti; i piani senza aiuti restano sempre.
 */
const planStore = new WeakMap<ClashSetup, [SidePlan[] | null, SidePlan[] | null]>();
/** I piani di un lato (tenuti per scontro: la regia del singolo li chiede a ogni scontro giocato). */
export function plansOf(setup: ClashSetup, side: 0 | 1): SidePlan[] {
  let both = planStore.get(setup);
  if (!both) { both = [null, null]; planStore.set(setup, both); }
  return (both[side] ??= sharedPlans(setup, side));
}
/**
 * I piani dipendono solo da chi è in campo (e da quanti in panchina): fra gli scontri con gli stessi quattro si
 * riusano (2026-12-14, velocità). Per contenuto, con un limite.
 */
const planShare = new Map<string, SidePlan[]>();
const PLAN_SHARE_LIMIT = 50_000;
function sharedPlans(setup: ClashSetup, side: 0 | 1): SidePlan[] {
  const num = (set: TeamSet | null | undefined) => (set ? setNum(set) : '-');
  const key = `${side}|${setup.helps ? 1 : 0}|${lastIn(setup)}|${setup.tera ? 1 : 0}|${num(setup.mine[0])},${num(setup.mine[1])},${num(setup.foes[0])},${num(setup.foes[1])}`
    + `|${side === 0 ? setup.bench?.length ?? 0 : setup.duo ? 1 : 0}`;
  let plans = planShare.get(key);
  if (!plans) {
    if (planShare.size >= PLAN_SHARE_LIMIT) planShare.clear();
    plans = plansFor(setup, side);
    planShare.set(key, plans);
  }
  return plans;
}
function plansFor(setup: ClashSetup, side: 0 | 1): SidePlan[] {
  const arena = arenaFor(setup);
  const own = [arena.fighters[side * 2], arena.fighters[side * 2 + 1]];
  const opp = [arena.fighters[(1 - side) * 2], arena.fighters[(1 - side) * 2 + 1]].filter(Boolean);
  const targets: TargetPlan[] = opp.length > 1 ? ['first', 'second', 'split'] : ['first'];
  const ally: AllyHitPlan[] = ['avoid'];
  const hurter = own.find(f => f && arena.hurtsAlly(f.at));
  if (hurter) {
    ally.push('hurt');
    if (own.some(f => f && f.protects && arena.hurtsAlly(f.at ^ 1))) ally.push('use');
  }
  const base: SidePlan[] = targets.flatMap(target => ally.map(allyHit => ({ target, allyHit })));
  if (!setup.helps) return base;
  // Il cambio al turno 1: ognuno dei nostri in campo con ognuno della panchina
  const bench = side === 0 ? setup.bench?.length ?? 0 : 0;
  // Il meta non cambia mai. Coppia vera: Parting Shot senza nessuno che entri (abbassa le statistiche e resta)
  const stays = (f: Fighter) => side === 1 && !!setup.duo && f.pivotStatus === 'partingshot' && !f.attacks.some(a => a.pivot);
  const outs = (f: Fighter): number[] => (side === 0 ? Array.from({ length: bench }, (_, to) => to) : stays(f) ? [0] : []);
  // Al turno 1 o 2, solo col pivot (chi ha U-turn, Teleport, Parting Shot…): si esce dal campo solo cadendo o così
  // (2026-12-14, utente: "il cambio è solo se cade o in caso di pivot")
  const swaps: SidePlan[] = own.flatMap(f => (f && f.pivots ? outs(f).flatMap(to => ([1, 2] as const).flatMap(turn =>
    [true].map((pivot): SidePlan => ({ target: 'first', allyHit: 'avoid', swap: { slot: f.slot, to, turn, ...(pivot ? { pivot } : {}) } })))) : []));
  // Chi ha uno strumento Scelta resterebbe bloccato sulla mossa d'aiuto: attacca e basta
  const users = (test: (f: Fighter) => boolean) => own.filter((f): f is Fighter => !!f && !f.choice && test(f)).map(f => f.slot);
  // Fake Out solo al primo turno in campo: nel singolo, solo chi è appena entrato (2026-12-10)
  const newcomer = lastIn(setup);
  // Mai su chi non lo sente (tipo Spettro, Psychic Surge a parte): niente danno, niente tentennamento (2026-12-14, Rillaboom
  // tirava Fake Out a Flutter Mane)
  const fakeHits = (user: 0 | 1, o: Fighter) => arena.dmg(own[user]!.id, own[user]!.attacks.length, o.id, false, 0, true) > 0;
  const fake: (SidePlan['fakeOut'])[] = [undefined, ...users(f => f.fakeOut && (newcomer < 0 || f.at === newcomer)).flatMap(user => opp.map((o, on) => (fakeHits(user, o!) ? { user, on: on as 0 | 1 } : undefined)).filter(x => !!x))];
  const redirect: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.redirect)];
  const tailwind: (0 | 1 | undefined)[] = [undefined, ...users(f => f.tailwind)];
  const trickRoom: (0 | 1 | undefined)[] = [undefined, ...users(f => f.trickRoom)];
  const screen: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.screen)];
  const fields: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.fieldMove)];
  const setupBy: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.setup)];
  // Taunt solo su chi ha una mossa di stato che conta qui (Follow Me, Tailwind, Trick Room, schermi, potenziamento, Protect)
  const statusUser = (f: Fighter | null | undefined) => !!f && (!!f.redirect || !!f.fieldMove || f.tailwind || f.trickRoom || !!f.screen || !!f.setup || f.protects || f.heal > 0 || f.statuses.length > 0);
  const taunts: (SidePlan['taunt'])[] = [undefined, ...users(f => f.taunt).flatMap(user => opp.map((o, on) => (statusUser(o) ? { user, on: on as 0 | 1 } : undefined)).filter(x => !!x))];
  // La mossa di stato solo su chi la prende
  const statuses: (SidePlan['status'])[] = [undefined, ...users(f => f.statuses.length > 0).flatMap(user => own[user]!.statuses.slice(0, STATUS_TRIES).flatMap(st => opp.map((o, on) =>
    (o && o.takes(st.id, st.kind, own[user]!.types) > 0 ? { user, on: on as 0 | 1, id: st.id } : undefined))).filter(x => !!x))];
  const debuffs: (0 | 1 | undefined)[] = [undefined, ...users(f => !!f.debuff)];
  const wears: (0 | 1 | undefined)[] = [undefined, ...users(f => f.statuses.length > 0)];
  const knocks: (0 | 1 | undefined)[] = [undefined, ...users(f => f.attacks.some(a => a.knock) && opp.some(o => !!o && o.removable))];
  // Il supporto al compagno: solo in doppio
  const supports: (0 | 1 | undefined)[] = [undefined, ...(own[0] && own[1] ? users(f => f.helping || f.coach || !!f.mend || f.afterYou) : [])];
  // Wide Guard solo contro chi ha mosse ad area
  const wides: (0 | 1 | undefined)[] = [undefined, ...(opp.some(o => o && o.attacks.some(a => a.spread)) ? users(f => f.wide) : [])];
  // Encore solo contro chi ha una mossa che non attacca; Substitute per chi ce l'ha
  const encores: (0 | 1 | undefined)[] = [undefined, ...(opp.some(o => statusUser(o)) ? users(f => f.encore) : [])];
  const subs: (0 | 1 | undefined)[] = [undefined, ...users(f => f.sub)];
  const helped: SidePlan[] = [];
  // Ogni scelta con le sue possibilità (la prima è "niente"): si combinano tutte, nell'ordine dell'elenco. Si tengono solo
  // quelle che questo lato ha davvero (2026-12-17, velocità)
  const choices = ([['fakeOut', fake], ['redirect', redirect], ['tailwind', tailwind], ['trickRoom', trickRoom], ['screen', screen], ['field', fields], ['setup', setupBy], ['taunt', taunts], ['status', statuses],
    ['debuff', debuffs], ['wear', wears], ['knock', knocks], ['support', supports], ['wide', wides], ['encore', encores], ['sub', subs]] as [keyof SidePlan, (0 | 1 | { user: 0 | 1 } | undefined)[]][]).filter(([, list]) => list.length > 1);
  const combine = (plan: SidePlan, k: number, busy: number, any: boolean) => {
    if (k === choices.length) { if (any) helped.push(plan); return; }
    const [key, list] = choices[k];
    for (const x of list) {
      if (x === undefined) { combine(plan, k + 1, busy, any); continue; }
      // Un Pokémon, una cosa al turno 1 (chi devia i colpi lo fa a ogni turno e non fa altro); il logoramento viene dopo
      const bit = key === 'wear' ? 0 : 1 << (typeof x === 'object' ? x.user : x);
      if (!(busy & bit)) combine({ ...plan, [key]: x }, k + 1, busy | bit, true);
    }
  };
  for (const b of base) combine(b, 0, 0, false);
  // Prima i piani con un aiuto solo, poi quelli che ne combinano di più: se si taglia, restano i più semplici
  const count = (p: SidePlan) => [p.fakeOut, p.redirect, p.tailwind, p.trickRoom, p.screen, p.field, p.setup, p.taunt, p.status, p.debuff, p.wear, p.knock, p.swap, p.support, p.wide, p.encore, p.sub].filter(x => x !== undefined).length;
  // Chi mette lo schermo o il meteo al turno 1 e poi esce al turno 2 (il campo si paga, dal singolo)
  const carried = helped.filter(p => (p.screen ?? p.field) !== undefined && (p.screen === undefined || p.field === undefined)
    && [p.fakeOut, p.redirect, p.tailwind, p.trickRoom, p.setup, p.taunt, p.status, p.debuff, p.wear, p.knock, p.support, p.wide, p.encore, p.sub].every(x => x === undefined));
  // Coppia vera: Fake Out al turno 1 e Parting Shot al turno 2 (Incineroar)
  const opened = helped.filter(p => p.fakeOut && count(p) === 1 && own[p.fakeOut.user] && stays(own[p.fakeOut.user]!));
  helped.push(...opened.flatMap(p => swaps.filter(x => x.swap!.slot === p.fakeOut!.user && x.swap!.turn === 2).map(x => ({ ...p, swap: x.swap }))));
  helped.push(...swaps, ...carried.flatMap(p => swaps.filter(x => x.swap!.slot === (p.screen ?? p.field) && x.swap!.turn === 2).map(x => ({ ...p, swap: x.swap }))));
  let extra = helped.map((p, k) => ({ p, k, n: count(p) })).sort((x, y) => x.n - y.n || x.k - y.k).map(x => x.p);
  const room = PLAN_LIMIT - base.length;
  if (extra.length > room) extra = extra.filter(p => p.allyHit !== 'hurt');
  if (extra.length > room) extra = extra.filter(p => p.target !== 'second');
  if (extra.length > room) extra = extra.filter(p => p.target !== 'split');
  return [...base, ...extra.slice(0, Math.max(0, room))];
}

const K_NONE = 0, K_ATTACK = 1, K_FAKE = 2, K_REDIRECT = 3, K_TAILWIND = 4, K_ROOM = 5, K_PROTECT = 6, K_SCREEN = 7, K_SETUP = 8, K_TAUNT = 9, K_STATUS = 10, K_PIVOT = 11, K_FIELD = 12;
/** Gli aiuti al compagno (doppio, 2026-12-11): Helping Hand, Coaching, la cura. */
const K_HELP = 13, K_COACH = 14, K_MEND = 15;
/** After You e Wide Guard (doppio, 2026-12-11). */
const K_AFTER = 16, K_WIDE = 17;
/** Encore e Substitute (2026-12-11). */
const K_ENCORE = 18, K_SUB = 19;
/** Le mosse che tolgono metà della vita che resta. */
const HALVING = new Set(['ruination', 'superfang', 'naturesmadness']);
/** Le azioni che non attaccano: quelle che Encore fa ripetere (2026-12-11). */
const NOT_ATTACK = new Set([K_REDIRECT, K_TAILWIND, K_ROOM, K_PROTECT, K_SCREEN, K_SETUP, K_TAUNT, K_STATUS, K_FIELD, K_HELP, K_COACH, K_MEND, K_AFTER, K_WIDE, K_ENCORE, K_SUB]);
/** Le abilità che fermano le mosse con priorità contro di sé e il compagno (Armor Tail, Dazzling, Queenly Majesty). */
const PRIO_WALLS = new Set(['armortail', 'dazzling', 'queenlymajesty']);
/** Le mosse con cui si cura il compagno: Pollen Puff, Heal Pulse e Floral Healing solo lui (metà); Life Dew e Lunar Blessing tutti e due (un quarto). */
const MEND_MOVES = new Set(['pollenpuff', 'healpulse', 'floralhealing', 'lifedew', 'lunarblessing']);
const MEND_BOTH = new Set(['lifedew', 'lunarblessing']);
/** Le azioni che Taunt ferma. */
const isStatus = (k: number) => k === K_ENCORE || k === K_SUB || k === K_AFTER || k === K_WIDE || k === K_HELP || k === K_COACH || k === K_MEND || k === K_FIELD || k === K_PIVOT || k === K_PROTECT || k === K_REDIRECT || k === K_TAILWIND || k === K_ROOM || k === K_SCREEN || k === K_SETUP || k === K_TAUNT || k === K_STATUS;

/** I posti degli avversari di ogni lato. */
const FOES = [[2, 3], [0, 1]] as const;

/**
 * Com'era la lotta quando uno dei nostri è caduto e si è scelto chi entra (2026-12-17, velocità): quello che serve a
 * `entryCost` per dire quanto costerebbe far entrare un altro, e il costo di chi è entrato (`top`).
 */
interface EntryScene {
  /** Il numero dell'avversario contro cui si sceglie, la sua vita, i suoi potenziamenti e la sua velocità. */
  foe: number; hp: number; ups: number; speed: number;
  /** Il meteo e il terreno; Tailwind dalla nostra parte; Trick Room dal turno dopo. */
  field: FieldCondition[]; wind: boolean; room: boolean;
  /** Le sue difese, i suoi cali e i suoi stati, sui colpi fisici e speciali. */
  guardP: number; guardS: number; weakP: number; weakS: number; cutP: number; cutS: number;
  top: number;
}
/** Quanto costa far entrare `b` (con la vita `life`) in quella scena: la vita persa per mandare KO l'avversario; se non ce la fa, 1 più la vita che gli lascia. */
function entryCost(arena: Arena, b: Fighter, life: number, c: EntryScene): number {
  const out = arena.pick(b.id, c.foe, false, false);
  const dealt = out ? arena.dmg(b.id, out.idx, c.foe, false) / (b.unaware ? 1 : out.physical ? c.guardP : c.guardS) : 0;
  const back = arena.pick(c.foe, b.id, false, false, c.ups);
  const taken = back ? arena.dmg(c.foe, back.idx, b.id, false, c.ups) * (back.physical ? c.weakP : c.weakS) * (back.physical ? c.cutP : c.cutS) : 0;
  const tk = dealt > EPS ? Math.ceil(c.hp / dealt) : Infinity, tb = taken > EPS ? Math.ceil(life / taken) : Infinity;
  const s = b.speed * (c.wind ? 2 : 1);
  const first = c.room ? s < c.speed : s > c.speed;
  const wins = first ? tk <= tb : tk < tb;
  return wins ? taken * (first ? tk - 1 : tk) : 1 + (tb === Infinity ? c.hp : Math.max(0, c.hp - dealt * (first ? tb : tb - 1)));
}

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
  let field: FieldCondition[] = [];
  /** I quattro in campo, per posto (0 e 1 mine, 2 la minaccia, 3 il suo compagno): chi entra dalla panchina prende il posto di chi è caduto. */
  const F: (Fighter | null)[] = [null, null, null, null];
  let left: Fighter[] = [];
  /** Il turno in cui la minaccia è caduta (-1 = in piedi) e chi l'ha chiusa. */
  let down = -1;
  let downBy: 0 | 1 | null = null;
  /** Coppia vera: per vincere devono cadere tutti e due (se la minaccia ha un compagno), e si finisce il turno. */
  let duo = false;
  /** I membri persi che valgono zero: con una coppia vera tre, i due in campo e la riserva. */
  let zeroAt = LOST_FOR_ZERO;
  const foesDown = () => hp[2] <= EPS && (!duo || hp[3] <= EPS);
  /** Quanta vita resta alla minaccia (coppia vera: la media dei due). */
  const foeHp = () => (duo && F[3] ? (Math.max(0, hp[2]) + Math.max(0, hp[3])) / 2 : Math.max(0, hp[2]));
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
    if (!cur.move && 'move' in e && e.move) cur.move = e.move;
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
  const prioWall = (t: number): boolean => !!F[t] && (PRIO_WALLS.has(F[t]!.ability) || (!!F[t ^ 1] && hp[t ^ 1] > EPS && PRIO_WALLS.has(F[t ^ 1]!.ability)));
  /** Su chi usare Encore: l'avversario in piedi che al turno prima ha fatto una mossa che non attacca (prima la minaccia); -1 nessuno. */
  const encoreAim = (at: number): number => {
    for (const q of FOES[F[at]!.side]) if (F[q] && hp[q] > EPS && NOT_ATTACK.has(lastDone[q]) && encoreUntil[q] < nowTurn) return q;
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
    if (f.afterYou && FOES[f.side].some(q => F[q] && hp[q] > EPS && (roomNow ? speedOf(q) > speedOf(m) : speedOf(q) < speedOf(m)) === false)) return K_AFTER;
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
  /** Chi dei nostri conta come chi l'ha fermata: `closer`, o chi è in campo e in piedi (il primo posto, a pari). */
  const holder = (closer: 0 | 1 | null): TeamSet | null =>
    origin(closer ?? ([0, 1].find(p => F[p] && hp[p] > EPS) ?? 0));
  /** Chi è entrato dalla panchina, per posto (vedi ClashResult.enter). */
  const entered: [ClashEntry | null, ClashEntry | null] = [null, null];
  /** Il posto `p` dei nostri ha un nuovo arrivato, in campo dal turno `turn`; chi c'era è caduto (`ko`) o uscito al turno `out`. */
  const seated = (p: number, turn: number, ko: boolean, out: number) => {
    const set = origin(p);
    if (!set || p > 1) return;
    const was = entered[p];
    entered[p] = { set, turn, ko: was ? was.ko : ko, out: was ? was.out : out };
  };
  const entries = () => (entered[0] || entered[1] ? { enter: [entered[0], entered[1]] as [ClashEntry | null, ClashEntry | null] } : {});
  const result = (stopped: boolean, turns: number, closer: 0 | 1 | null): ClashResult => (closeAct(), {
    ...entries(),
    stopped, turns, closer: stopped ? closer : null, by: stopped ? holder(closer) : null, threatHp: down >= 0 ? 0 : foeHp(), dealt: dealtFoe, foe: foeNow(turns), field: fieldNow(turns),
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
    closeAct();
    const kept = (p: number) => (!F[p] ? 0 : hp[p] <= EPS ? 1 : F[p]!.heal > 0 ? 0 : onField(p));
    const taken = (q: number) => (hp[q] <= EPS ? 1 : F[q]!.heal > 0 ? 0 : Math.max(0, 1 - hp[q]));
    const progress = duo && F[3] ? (taken(2) + taken(3)) / 2 : taken(2);
    const wall = [0, 1].find(p => F[p] && hp[p] > EPS) ?? 0;
    const share = (p: number) => (p === wall ? Math.min(1, kept(p) + STALL_COST * (1 - progress)) : kept(p));
    return { ...entries(), stopped: true, turns, closer: null, by: holder(null), threatHp: foeHp(), hp: [Math.max(0, hp[0]), Math.max(0, hp[1])], dealt: dealtFoe, foe: foeNow(turns), field: fieldNow(turns),
      lost: Math.min(zeroAt, gone + share(0) + share(1) + awayLoss()), shownLost: realLost() };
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
      if (stat === 'atk' || stat === 'spa') lowered[t][stat === 'atk' ? 0 : 1] = clampStage(lowered[t][stat === 'atk' ? 0 : 1] + r);
      else if (stat === 'def' || stat === 'spd') guard[t][stat === 'def' ? 0 : 1] = clampStage(guard[t][stat === 'def' ? 0 : 1] + r);
      else slowed[t] = clampStage(slowed[t] + r);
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
    if (by >= 0 && F[t ^ 1] && hp[t ^ 1] > EPS && F[t ^ 1]!.ability === 'friendguard') damage *= 0.75;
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
      lowered[t][0] = clampStage(lowered[t][0] + 2); lowered[t][1] = clampStage(lowered[t][1] + 2); used[d.id] = true;
    } else if (holds(t) && (d.item === 'keeberry' ? physical : d.item === 'marangaberry' && !physical)) {
      guard[t][physical ? 0 : 1] = clampStage(guard[t][physical ? 0 : 1] + (ripe(t) ? 2 : 1)); eat(t);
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
    lowered[t][0] = clampStage(lowered[t][0] + sign * d.atk);
    lowered[t][1] = clampStage(lowered[t][1] + sign * d.spa);
    slowed[t] = clampStage(slowed[t] + sign * d.spe);
    if (f.spiteful && !f.contrary) lowered[t][f.spiteful === 'atk' ? 0 : 1] = clampStage(lowered[t][f.spiteful === 'atk' ? 0 : 1] + 2);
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
  const selfCost = (at: number, attack: Attack, t: number): number => {
    const f = F[at]!, d = F[t]!;
    const touch = attack.contact && d.touch > 0 && !(attack.punch ? f.noTouchPunch : f.noTouch) ? d.touch * attack.hits : 0;
    return touch + Math.max(0, f.attackLoss + attack.selfLoss);
  };
  /** Il colpo più forte che `at` può prendere adesso: la somma dei migliori colpi degli avversari in piedi. */
  const danger = (at: number): number => {
    let total = 0;
    const x = F[at]!.side === 0 ? 2 : 0;
    for (let q = x; q < x + 2; q++) {
      if (!F[q] || hp[q] <= EPS || sleep[q] > 0) continue;
      const a = locked[q] ?? pickP(q, at, false, false, boosted[q]);
      if (a) total += power(q, a, at, false);
    }
    return total;
  };
  /** `at` può usare adesso la mossa con priorità `attack` su `target` (`quiet`: il bersaglio non attacca in questo turno). */
  const usable = (at: number, attack: Attack, target: number, quiet: boolean) => !attack.spare && attack.priority > 0 && !(quiet && attack.ifAttacked) && !(arena.psychic && F[target]!.grounded) && !prioWall(target) && !(noAlly[at] && attack.allAdj && hurtsP(at));
  /** L'attacco che `at` userebbe adesso (il bersaglio voluto, o l'altro se quello è caduto); indebolito, il migliore coi cali. */
  const attackOf = (at: number): Attack | null => {
    const x = F[at]!.side === 0 ? 2 : 0, y = x + 1;
    // La mossa si sceglie contro chi prende davvero il colpo (2026-12-11, utente): con Follow Me o Rage Powder in campo, il
    // Pokémon che attira; si sa dal set (un Amoonguss senza Rage Powder è raro), quindi anche al turno 1
    const by = drawing[1 - F[at]!.side];
    const target = by >= 0 && hp[by] > EPS && !(F[by]!.redirect === 'ragepowder' && F[at]!.noPowder) ? by : hp[want[at]] > EPS ? want[at] : want[at] === x ? y : x;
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
  /** La velocità di `at` adesso: Tailwind, potenziamenti, paralisi, cali. */
  const speedOf = (at: number): number => {
    const f = F[at]!;
    return f.speed * (nowTurn <= tailwindUntil[f.side] ? 2 : 1) * speedUp(at) * parSpeed(par[at]) * stage(slowed[at]) * (unburdened(at) ? 2 : 1);
  };
  /** Un avversario sveglio e in piedi muove prima di `at` (con Trick Room, il più lento). */
  const outsped = (at: number): boolean => {
    const mine = speedOf(at);
    const x = F[at]!.side === 0 ? 2 : 0;
    for (let q = x; q < x + 2; q++) if (F[q] && hp[q] > EPS && sleep[q] <= 0 && (roomNow ? speedOf(q) < mine : speedOf(q) > mine)) return true;
    return false;
  };
  /**
   * `at` userà Whirlwind, Roar, Dragon Tail o Circle Throw in questo turno (vanno per ultimi, priorità −6), 2026-12-10: un
   * avversario si è potenziato, non ha Haze o Clear Smog (che vengono prima) e il suo attacco non chiude adesso.
   */
  const phazesNow = (at: number): boolean => {
    const f = F[at]!;
    if (!f.phaze || f.haze || f.unaware || kind[at] !== K_ATTACK || nowTurn <= tauntUntil[at] || locked[at]) return false;
    const pumped = FOES[f.side].some(q => F[q] && hp[q] > EPS && (boosted[q] > 0 || lowered[q][0] > 0 || lowered[q][1] > 0) && !phazeFails(f.phaze!, F[q]!.types));
    if (!pumped) return false;
    const a = attackOf(at);
    const aim = hp[want[at]] > EPS ? want[at] : want[at] ^ 1;
    return !a || !F[aim] || hp[aim] <= EPS || power(at, a, aim, false) < hp[aim] - EPS;
  };
  /** `t` userà Destiny Bond in questo turno: lo ha, non l'ha usato al turno prima, può usare mosse di stato, cadrebbe e non chiude adesso. */
  const bondsNow = (t: number): boolean => {
    const f = F[t];
    if (!f || !f.bond || bondedLast[t] || hp[t] <= EPS || kind[t] !== K_ATTACK || nowTurn <= tauntUntil[t] || locked[t]) return false;
    if (danger(t) < hp[t] - EPS) return false;
    const aim = hp[want[t]] > EPS ? want[t] : want[t] ^ 1;
    const a = F[aim] && hp[aim] > EPS ? pickP(t, aim, false, false, boosted[t]) : null;
    return !a || power(t, a, aim, false) < hp[aim] - EPS;
  };

  /** Quanti di mine sono caduti finora (usciti e ancora a terra nei loro posti): a `zeroAt` lo scontro è perso. */
  const fallen = () => gone + (F[0] && hp[0] <= EPS ? 1 : 0) + (F[1] && hp[1] <= EPS ? 1 : 0);
  const beaten = () => fallen() >= zeroAt || (hp[0] <= EPS && hp[1] <= EPS && !left.length);
  /**
   * Chi entra dalla panchina al posto `p` (2026-12-09): quello che contro la minaccia, così com'è adesso, perde meno vita
   * per mandarla KO; se nessuno ce la fa, quello che le lascia meno vita prima di cadere.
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
  const fieldEnd = { weather: 0, terrain: 0 };
  let clock = 0;
  const kindOf = (c: FieldCondition) => (c.endsWith('terrain') ? 'terrain' : 'weather');
  /** Le tabelle del nuovo campo, e i quattro in campo rifatti con quelle. */
  const refresh = (next: FieldCondition[]) => {
    field = next;
    arena = base.variant(next);
    for (let q = 0; q < 4; q++) if (F[q]) F[q] = arena.seat(F[q]!.id, q);
  };
  /** Accende il meteo o il terreno `c` messo da `by` al posto di quello dello stesso genere; se c'è già, non cambia niente (nemmeno la durata). */
  const light = (c: FieldCondition, by: TeamSet) => {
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
  /** Mette in campo al posto `p` uno dei nostri dalla panchina: con la vita che aveva, le rocce (singolo), Intimidate. */
  const place = (p: number, from: Fighter) => {
    const side: 0 | 1 = p >= 2 ? 1 : 0;
    if (side === 0 && from.id >= 4) called |= 1 << (from.id - 4);
    F[p] = arena.seat(from.id, p);
    // Il suo meteo e il suo terreno prendono il posto di quelli in campo (se non sono già gli stessi)
    for (const c of ownConditions(F[p]!.set)) light(c, F[p]!.set);
    const f = F[p]!;
    hp[p] = side === 1 ? benchHp[f.id] : benchHp[f.id] - f.rocks;
    away.delete(f.id);
    brn[p] = 0; par[p] = 0; sleep[p] = 0; drowsy[p] = 0; lowered[p][0] = f.copies ? lowered[2][0] : 0; lowered[p][1] = f.copies ? lowered[2][1] : 0; slowed[p] = 0; boosted[p] = f.copies ? boosted[2] : 0;
    tauntUntil[p] = 0; encoreUntil[p] = 0; encoreTo[p] = -1; lastDone[p] = K_NONE; subHp[p] = 0; retry[p] = K_NONE; locked[p] = null; forced[p] = null; kind[p] = K_NONE; noAlly[p] = false; shield[p] = false;
    toxN[p] = 0; toxTurns[p] = 0; seedN[p] = 0; knocked[p] = false; guard[p][0] = 0; guard[p][1] = 0; bondActive[p] = false; bondedLast[p] = false; lastOut[p] = 0;
    custap[p] = false;
    // Hospitality (doppio): entrando cura il compagno in campo di un quarto
    if (f.ability === 'hospitality' && F[p ^ 1] && hp[p ^ 1] > EPS) hp[p ^ 1] = Math.min(1, hp[p ^ 1] + 0.25);
    zUsed[p] = false; shielded[p] = false;
    aim(f);
    // Intimidate all'ingresso, sugli avversari in piedi
    if (abilityOf(f.set) === 'intimidate') for (const q of FOES[side]) {
      const o = F[q];
      if (!o || hp[q] <= EPS) continue;
      const ability = abilityOf(o.set);
      if (NO_INTIMIDATE.has(ability)) continue;
      lowered[q][0] = clampStage(lowered[q][0] + (ability === 'defiant' || ability === 'contrary' ? 1 : -1));
      if (ability === 'competitive') lowered[q][1] = clampStage(lowered[q][1] + 2);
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
  const switchOut = (slot: number, to: number): boolean => {
    const coming = left.findIndex(b => b.id === 4 + to);
    if (!F[slot] || hp[slot] <= EPS || coming < 0) return false;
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
    return true;
  };
  /** La mossa di stato del piano attecchisce sul bersaglio (se no, si attacca: il piano vale per tutti quelli che entrano). */
  const statusFits = (f: Fighter, st: NonNullable<SidePlan['status']>): boolean => {
    const x = (1 - f.side) * 2;
    const q = F[x + st.on] ? x + st.on : x;
    const t = F[q];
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
      if (attack.contact && d.touch > 0 && !(attack.punch ? f.noTouchPunch : f.noTouch)) {
        hp[at] -= f.onePs ? hp[at] : d.touch * attack.hits;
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
    fieldEnd.weather = 0; fieldEnd.terrain = 0;
    for (let id = 0; id < all.length; id++) { benchHp[id] = 1; used[id] = false; cud[id] = 0; }
    for (let p = 0; p < 2; p++) { tailwindUntil[p] = 0; physUntil[p] = 0; specUntil[p] = 0; drawing[p] = -1; }
    for (let p = 0; p < 4; p++) {
      F[p] = all[p];
      hp[p] = all[p] ? 1 : 0;
      boosted[p] = 0; want[p] = 0; shield[p] = false; kind[p] = K_NONE;
      tauntUntil[p] = 0; encoreUntil[p] = 0; encoreKind[p] = K_NONE; encoreTo[p] = -1; lastDone[p] = K_NONE; subHp[p] = 0; retry[p] = K_NONE; tauntTo[p] = 0;
      brn[p] = 0; par[p] = 0; sleep[p] = 0; statusTo[p] = 0; statusId[p] = ''; toxN[p] = 0; toxTurns[p] = 0; seedN[p] = 0; seedBy[p] = -1;
      knocked[p] = false; custap[p] = false; guard[p][0] = 0; guard[p][1] = 0; bondActive[p] = false; bondedLast[p] = false; lastOut[p] = 0;
      zUsed[p] = false; shielded[p] = false; drowsy[p] = 0; fakeAimed[p] = false; noAlly[p] = false; fakeTo[p] = 0;
      lowered[p][0] = 0; lowered[p][1] = 0; slowed[p] = 0; forced[p] = null; locked[p] = null; opened[p] = false;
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
      const aim = (1 - f.side) * 2 + fo.on;
      fakeAimed[F[aim] ? aim : (1 - f.side) * 2] = true;
    }
    for (const c of field) {
      const first = lastIn(setup);
      const by = F.filter((f): f is Fighter => !!f && ownConditions(f.set).includes(c)).sort((a, b) => (a.at === first ? -1 : b.at === first ? 1 : a.speed - b.speed))[0];
      fieldEnd[kindOf(c)] = by ? fieldTurns(by.set, c) : Infinity;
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
    if (F[0]?.copies) { boosted[0] = boosted[2]; lowered[0][0] = lowered[2][0]; lowered[0][1] = lowered[2][1]; }
    // Rocce sui nostri che partono in campo (singolo); Ditto copia i potenziamenti della minaccia (all'inizio, nessuno)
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
    // Singolo: il primo entra sulla minaccia e prende il suo colpo. Se lei apre col potenziamento entra illeso (il
    // potenziamento costa il turno 1); se apre con lo stato, glielo mette mentre entra, al posto del colpo (dal singolo vecchio)
    if (setup.entry) {
      for (const q of [2, 3]) {
        const o = F[q];
        if (!o || hp[q] <= EPS || hp[0] <= EPS || (plans[1].setup === o.slot && boosted[q] === 0)) continue;
        const st = plans[1].status;
        // Se sul nostro lo stato non attecchisce (immune), entrando prende il colpo come sempre
        if (st?.user === o.slot && o.statuses.some(x => x.id === st.id) && F[0]!.takes(st.id, STATUS_MOVES[st.id].kind, o.types) > 0
          && !(o.prankster && pranksterBlocked(F[0]!, arena.conditions))) {
          opened[q] = true;
          // Addormentato entrando: dorme dal turno 1, per tutti i suoi turni di sonno
          landStatus(q, 0, st.id, 0, true);
          if (said(q)) say({ kind: 'status', side: 'foe', move: nameOf(st.id), status: STATUS_MOVES[st.id].kind });
          continue;
        }
        const a = attackOf(q);
        if (!a) continue;
        if (o.choice) locked[q] = a;
        // Gli schermi già su dalla nostra parte (messi da un compagno prima) valgono anche sul colpo d'entrata (2026-12-10)
        const dealt = power(q, a, 0, false) * ((a.physical ? physUntil[0] : specUntil[0]) >= 1 ? screenCut : 1);
        if (logging) held = [];
        hurt(0, dealt, a.multi, q, a.idx, a.physical);
        if (logging) sayHit(() => (said(q) ? { kind: 'move', side: 'foe', move: nameOf(a.move), damage: dealt, ...life(), ...rangeOf(q, a.move, 0, dealt), onEntry: true, ...((a.physical ? physUntil[0] : specUntil[0]) >= 1 ? { screened: true as const } : {}) } : null));
        if (dealt > EPS) {
          if (a.contact && F[0]!.touch > 0 && !(a.punch ? o.noTouchPunch : o.noTouch)) {
            hp[q] -= o.onePs ? hp[q] : F[0]!.touch * a.hits;
            if (said(q)) say({ kind: 'touch', source: touchName(0), foeHp: Math.max(0, hp[q]) });
          }
          if (said(q) && o.choice) say({ kind: 'lock', move: nameOf(a.move) });
          const loss = Math.max(-0.2, o.attackLoss + a.selfLoss);
          hp[q] = o.onePs && loss > EPS ? 0 : Math.min(1, hp[q] - loss);
          if (said(q) && Math.abs(loss) > EPS) say({ kind: 'end', side: 'foe', source: lossName(a), ...life() });
        }
      }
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
      if (PL) pairSay({ kind: 'turn', n: turn, ...(field.length ? { field: [...field] } : {}), ...(roomActive ? { room: true } : {}), speeds: [0, 1, 2, 3].map(q => (F[q] && hp[q] > EPS ? Math.round(speedOf(q)) : 0)) });
      const odd = turn % 2 === 1;
      // Il cambio al turno 1: esce (Regenerator: un terzo) e entra quello della panchina, che prende i colpi del turno
      let switched = 0;
      if (pending.length) pending.length = 0;
      headed = false;
      const sw = plans[0].swap && (plans[0].swap.turn ?? 1) === turn ? plans[0].swap : undefined;
      if (sw && !sw.pivot && switchOut(sw.slot, sw.to)) switched = 1 << sw.slot;
      const fsw = plans[1].swap && (plans[1].swap.turn ?? 1) === turn ? plans[1].swap : undefined;
      for (let at = 0; at < 4; at++) {
        const f = F[at];
        forced[at] = null;
        if (!f || hp[at] <= EPS || (switched & (1 << at))) { kind[at] = K_NONE; continue; }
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
        const pivotNow = ownSw?.pivot && ownSw.slot === f.slot && f.pivots;
        if (pivotNow && !f.attacks.some(a => a.pivot)) kind[at] = K_PIVOT;
        else if (pivotNow) { kind[at] = K_ATTACK; forced[at] = f.attacks.find(a => a.pivot)!; noAlly[at] = mateUp; }
        else if (odd && mateUp && shield[at]) kind[at] = K_PROTECT;
        else if (turn === 1 && fakeAimed[at] && f.protects) kind[at] = K_PROTECT;
        else if (turn > 1 && plan.wear === f.slot && wearStatus(at) >= 0) {
          // Logoramento (dal singolo): lo stato a ogni avversario che non ce l'ha ancora
          kind[at] = K_STATUS;
        }
        else if (turn > 1 && f.protects && plan.wear === f.slot && !shielded[at]
          && FOES[f.side].some(q => F[q] && hp[q] > EPS && (brn[q] > 0 || toxN[q] > 0 || seedN[q] > 0))) kind[at] = K_PROTECT;
        else if (turn === 1 && f.fakeOut && plan.fakeOut?.user === f.slot) {
          kind[at] = K_FAKE;
          const x = (1 - f.side) * 2;
          fakeTo[at] = F[x + plan.fakeOut.on] ? x + plan.fakeOut.on : x;
        } else if (turn === 1 && plan.sub === f.slot && hp[at] > 0.25 + EPS && subHp[at] <= EPS) kind[at] = K_SUB;
        else if (turn > 1 && f.encore && plan.encore === f.slot && encoreTo[at] === -1 && encoreAim(at) >= 0) { kind[at] = K_ENCORE; encoreTo[at] = encoreAim(at); }
        else if (f.redirect && plan.redirect === f.slot) kind[at] = K_REDIRECT;
        else if (plan.support === f.slot && mateUp && supportNow(at, turn) !== K_NONE) kind[at] = supportNow(at, turn);
        else if (f.wide && plan.wide === f.slot && FOES[f.side].some(q => F[q] && hp[q] > EPS && F[q]!.attacks.some(a => a.spread))) kind[at] = K_WIDE;
        else if (turn === 1 && f.tailwind && plan.tailwind === f.slot) kind[at] = K_TAILWIND;
        else if (turn === 1 && f.trickRoom && plan.trickRoom === f.slot) kind[at] = K_ROOM;
        else if (turn === 1 && f.screen && plan.screen === f.slot) kind[at] = K_SCREEN;
        else if (turn === 1 && f.fieldMove && plan.field === f.slot) kind[at] = K_FIELD;
        else if (turn === 1 && f.setup && plan.setup === f.slot && boosted[at] === 0) kind[at] = K_SETUP;
        else if (turn === 1 && !opened[at] && plan.status?.user === f.slot && f.statuses.some(st => st.id === plan.status!.id) && statusFits(f, plan.status)) {
          kind[at] = K_STATUS;
          const x = (1 - f.side) * 2;
          statusTo[at] = F[x + plan.status.on] ? x + plan.status.on : x;
          statusId[at] = plan.status.id;
        } else if (turn === 1 && f.taunt && plan.taunt?.user === f.slot) {
          kind[at] = K_TAUNT;
          const x = (1 - f.side) * 2;
          tauntTo[at] = F[x + plan.taunt.on] ? x + plan.taunt.on : x;
        } else {
          kind[at] = K_ATTACK;
          // L'area sul compagno: con 'avoid' mai; con 'use' solo nei turni in cui il compagno si protegge
          noAlly[at] = mateUp && (plan.allyHit === 'avoid' || (plan.allyHit === 'use' && !odd));
          forced[at] = turn === 1 && plan.debuff === f.slot ? f.debuff : turn === 1 && plan.knock === f.slot ? f.attacks.find(a => a.knock) ?? null : null;
        }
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
          const p = prio[at] = k === K_ENCORE || k === K_SUB ? (f.prankster ? 1 : 0) : k === K_HELP ? 5 : k === K_WIDE ? 3 : k === K_AFTER ? (f.prankster ? 1 : 0) : k === K_MEND ? (f.mend === 'floralhealing' && f.ability === 'triage' ? 3 : f.prankster && f.mend !== 'pollenpuff' ? 1 : 0) : k === K_COACH ? (f.prankster ? 1 : 0) : k === K_PIVOT ? (f.pivotStatus === 'teleport' ? -6 : f.prankster ? 1 : 0) : k === K_PROTECT ? 4 : k === K_FAKE ? 3 : k === K_REDIRECT ? 2 : k === K_ROOM ? -7 : k === K_TAILWIND || k === K_SCREEN || k === K_FIELD || k === K_SETUP || k === K_TAUNT || k === K_STATUS ? (f.prankster ? 1 : 0) : phazesNow(at) ? -6 : bondsNow(at) ? (f.prankster ? 1 : 0) : attackOf(at)?.priority ?? 0;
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
          const t = hp[want[at]] > EPS ? want[at] : want[at] ^ 1;
          if (f.pivotStatus === 'partingshot' && F[t] && hp[t] > EPS && !(guarded & (1 << t)) && !F[t]!.noDrop) { lowered[t][0] = clampStage(lowered[t][0] - 1); lowered[t][1] = clampStage(lowered[t][1] - 1); }
          if (me) say({ kind: 'field', side, move: statusMove(k, f, at) });
          if (f.side === 0 && sw) switchOut(at, sw.to);
          continue;
        }
        if (k === K_TAUNT) {
          // Deviato da Follow Me o Rage Powder come ogni mossa a bersaglio singolo
          const by = drawing[1 - f.side];
          const aim = by >= 0 && hp[by] > EPS && !(F[by]!.redirect === 'ragepowder' && f.noPowder) ? by : tauntTo[at];
          const target = hp[aim] > EPS ? aim : aim ^ 1;
          const t = F[target];
          if (!t || hp[target] <= EPS || (guarded & (1 << target)) || t.noTaunt || (f.prankster && (pranksterBlocked(t, arena.conditions) || prioWall(target)))) { if (me) say({ kind: 'fail', side, move: 'Taunt' }); continue; }
          // Chi ha già mosso in questo turno lo sente per i 3 turni dopo; chi deve ancora muovere da subito
          tauntUntil[target] = done & (1 << target) ? turn + 3 : turn + 2;
          if (me) say({ kind: 'taunt', side, move: 'Taunt' });
          continue;
        }
        if (k === K_STATUS) {
          const by = drawing[1 - f.side];
          const aim = by >= 0 && hp[by] > EPS && !(F[by]!.redirect === 'ragepowder' && f.noPowder) ? by : statusTo[at];
          const target = hp[aim] > EPS ? aim : aim ^ 1;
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
          if (!t || hp[q] <= EPS || (guarded & (1 << q)) || !NOT_ATTACK.has(lastDone[q]) || (f.prankster && (pranksterBlocked(t, arena.conditions) || prioWall(q)))) { if (me) say({ kind: 'fail', side, move: 'Encore' }); continue; }
          // 3 turni: chi ha già mosso in questo turno li sente dai prossimi
          encoreUntil[q] = done & (1 << q) ? turn + 3 : turn + 2;
          encoreKind[q] = lastDone[q];
          if (me) say({ kind: 'taunt', side, move: 'Encore' });
          continue;
        }
        if (k === K_WIDE) { wideSide |= 1 << f.side; if (me) say({ kind: 'protect', side, move: 'Wide Guard' }); continue; }
        if (k === K_AFTER) { const m = at ^ 1; if (F[m] && hp[m] > EPS && !(done & (1 << m))) afterNext = m; continue; }
        if (k === K_HELP || k === K_COACH || k === K_MEND) {
          const m = at ^ 1;
          if (!F[m] || hp[m] <= EPS) continue;
          if (k === K_HELP) helpedNow |= 1 << m;
          else if (k === K_COACH) { lowered[m][0] = clampStage(lowered[m][0] + 1); guard[m][0] = clampStage(guard[m][0] + 1); }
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
          const q = [(1 - f.side) * 2, (1 - f.side) * 2 + 1].find(o => F[o] && hp[o] > EPS);
          const foeHit = q !== undefined ? pickP(q, at, false, false, boosted[q]) : null;
          const order = foeHit && !foeHit.physical ? ['spec', 'phys'] : ['phys', 'spec'];
          const put = order.find(w => (w === 'phys' ? f.screen!.physical && !physUp : f.screen!.special && !specUp));
          if (put === 'phys') physUntil[f.side] = end; else if (put === 'spec') specUntil[f.side] = end;
          if (me) say({ kind: 'field', side, move: put === 'spec' ? 'Light Screen' : put === 'phys' ? 'Reflect' : statusMove(k, f, at) });
          continue;
        }
        if (k === K_SETUP) { boosted[at] = Math.min(MAX_UPS, boosted[at] + 1); if (me) say({ kind: 'setup', side, move: statusMove(k, f, at) }); continue; }
        // Lo schermo del lato avversario sui colpi di `f`
        const foeSide = 1 - f.side;
        const cutPhys = turn <= physUntil[foeSide] ? screenCut : 1, cutSpec = turn <= specUntil[foeSide] ? screenCut : 1;
        const x = (1 - f.side) * 2, y = x + 1;
        // Chi attira i colpi a bersaglio singolo di `f` (Rage Powder non attira i tipo Erba né Overcoat o Safety Goggles)
        const by = drawing[1 - f.side];
        const drawn = by >= 0 && hp[by] > EPS && !(F[by]!.redirect === 'ragepowder' && f.noPowder) ? by : -1;
        if (k === K_FAKE) {
          // Deviato come ogni colpo a bersaglio singolo; a vuoto su chi si protegge e, sul Campo Psichico, su chi tocca terra
          const aim = fakeTo[at];
          const target = drawn >= 0 ? drawn : hp[aim] > EPS ? aim : aim === x ? y : x;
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
        const aimed = drawn >= 0 ? drawn : hp[want[at]] > EPS ? want[at] : want[at] === x ? y : x;
        // Prima di attaccare, come nel singolo (2026-12-09): Destiny Bond, la mossa di recupero, Haze o Whirlwind contro chi si è
        // potenziato. Sono mosse di stato: non sotto Taunt né bloccato dalla Scelta; e mai se l'attacco chiude adesso
        const free = turn > tauntUntil[at] && !locked[at];
        const closes = !!attack && hp[aimed] > EPS && power(at, attack, aimed, false) >= hp[aimed] - EPS;
        // Mentre gli avversari in piedi si proteggono tutti, chi ha una mossa di recupero ne approfitta (dal singolo vecchio);
        // i nostri solo se mettono pressione, come sempre
        /** Mette pressione col colpo che può dare adesso (come il singolo vecchio), non solo con quello già dato. */
        const threat = !!attack && hp[aimed] > EPS && f.heal > 0 && power(at, attack, aimed, false) >= RECOVERY_PRESSURE;
        /** Chi degli avversari è in piedi, e se uno di loro sta perdendo vita per uno stato. */
        const xUp = !!F[x] && hp[x] > EPS, yUp = !!F[y] && hp[y] > EPS;
        const sick = (xUp && (brn[x] > 0 || toxN[x] > 0)) || (yUp && (brn[y] > 0 || toxN[y] > 0));
        if (free && f.heal > 0 && hp[at] < 1 - EPS) {
          const pressing = f.side === 1 || lastOut[at] >= RECOVERY_PRESSURE || threat || sick;
          if (pressing && (xUp || yUp) && (!xUp || guarded & (1 << x)) && (!yUp || guarded & (1 << y))) { hp[at] = Math.min(1, hp[at] + f.heal); bondedLast[at] = false; if (me) say({ kind: 'heal', side, move: healName(f), ...life() }); continue; }
        }
        if (free && !closes) {
          const risk = danger(at);
          if (f.bond && !bondedLast[at] && risk >= hp[at] - EPS) { bondActive[at] = true; bondedLast[at] = true; if (me) say({ kind: 'bond', side }); continue; }
          // Si potenzia ancora (dal singolo): né lui né il bersaglio fanno all'altro metà della vita in un colpo
          if (plans[f.side].setup === f.slot && f.setup && boosted[at] > 0 && boosted[at] < MAX_UPS && risk < hp[at] / 2
            && (!attack || hp[aimed] <= EPS || power(at, attack, aimed, false) < hp[aimed] / 2)) {
            boosted[at]++; bondedLast[at] = false;
            if (me) say({ kind: 'setup', side, move: nameOf(setupBoosts(f.set)?.move ?? '') });
            continue;
          }
          // I nostri si curano solo se mettono pressione; la minaccia sempre
          const pressing = f.side === 1 || lastOut[at] >= RECOVERY_PRESSURE || threat || sick;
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
        bondedLast[at] = false;
        // Nessun colpo che serva (immune, tutto a vuoto): nel diario resta senza mossa, a vuoto
        if (!attack) { if (cur && !cur.move) cur.fail = true; continue; }
        if (cur) {
          cur.move = nameOf(attack.move);
          cur.to = attack.spread ? 'spread' : aimed;
          const foesOf = attack.spread ? [x, y, ...(attack.allAdj ? [at ^ 1] : [])] : [aimed];
          const blocked = foesOf.filter(q => F[q] && hp[q] > EPS && (guarded & (1 << q)));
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
          lowered[at][0] = clampStage(lowered[at][0] + up.atk);
          lowered[at][1] = clampStage(lowered[at][1] + up.spa);
          guard[at][0] = clampStage(guard[at][0] + up.def);
          guard[at][1] = clampStage(guard[at][1] + up.spd);
          slowed[at] = clampStage(slowed[at] + up.spe);
          const loss = Math.max(-0.2, (knocked[at] && f.item === 'lifeorb' ? f.attackLoss - 0.1 : f.attackLoss) + attack.selfLoss);
          const before = hp[at];
          if (hp[at] > EPS) hp[at] = f.onePs && loss > EPS ? 0 : Math.min(1, hp[at] - loss);
          if (me && Math.abs(hp[at] - before) > EPS) say({ kind: 'end', side, source: lossName(attack), ...life() });
          ripen(at);
        }
        if (down < 0 && foesDown() && fell(turn, f.side === 0 ? f.slot : null)) return result(true, turn, f.side === 0 ? f.slot : null);
        if (beaten()) return lose(turn);
        // Il pivot esce dopo il colpo: chi entra prende solo i colpi che restano nel turno
        if (sw?.pivot && f.side === 0 && sw.slot === at && attack.pivot) switchOut(at, sw.to);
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
            if (by >= 0 && F[by] && hp[by] > EPS) hp[by] = Math.min(1, hp[by] + drained);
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
      if (field.length && (fieldEnd.weather <= turn || fieldEnd.terrain <= turn) && field.some(c => fieldEnd[kindOf(c)] <= turn)) refresh(field.filter(c => fieldEnd[kindOf(c)] > turn));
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
 * Le partite già giocate fra gli stessi quattro (2026-12-17, velocità). Nelle liste e nel Coaching cambia un membro alla
 * volta: 10 coppie su 15 sono sempre le stesse e cambia solo chi sta in panchina. Se chi è cambiato non è entrato, e non
 * sarebbe entrato nemmeno il nuovo, la partita è la stessa e il suo valore si riusa. Il controllo è esatto
 * (`sameGame`): nel dubbio si rigioca.
 */
interface SavedGames {
  /** Per partita (nostro piano × 32 + piano del meta), dove inizia in `pool`. */
  at: Map<number, number>;
  /**
   * Le partite come numeri in fila (gli oggetti occupavano troppa memoria): il valore, chi è entrato dalla panchina, quale
   * panchina era (`benches`), quante scelte di chi far entrare, poi SCENE_SIZE numeri per scelta.
   */
  pool: Float64Array; used: number;
  benches: number[][];
}
const GAME_HEAD = 4, SCENE_SIZE = 14;
/** I campi (meteo e terreno) delle scene, ognuno col suo numero. */
const skies: FieldCondition[][] = [];
const skyIds = new Map<string, number>();
function skyId(field: FieldCondition[]): number {
  const key = field.join(',');
  let id = skyIds.get(key);
  if (id === undefined) { id = skies.push(field) - 1; skyIds.set(key, id); }
  return id;
}
/** Salva la partita `id` appena giocata, al posto di quella di prima se ci sta. */
function saveGame(games: SavedGames, id: number, value: number, called: number, scenes: EntryScene[] | null, bench: number) {
  const n = scenes?.length ?? 0, old = games.at.get(id);
  let at = old !== undefined && games.pool[old + 3] >= n ? old : games.used;
  if (at === games.used) {
    games.used += GAME_HEAD + n * SCENE_SIZE;
    if (games.used > games.pool.length) { const bigger = new Float64Array(Math.max(games.used, games.pool.length * 1.5 | 0)); bigger.set(games.pool); games.pool = bigger; }
    games.at.set(id, at);
  }
  const P = games.pool;
  P[at++] = value; P[at++] = called; P[at++] = bench; P[at++] = n;
  if (scenes) for (const c of scenes) {
    P[at++] = c.foe; P[at++] = c.hp; P[at++] = c.ups; P[at++] = c.speed; P[at++] = skyId(c.field); P[at++] = c.wind ? 1 : 0; P[at++] = c.room ? 1 : 0;
    P[at++] = c.guardP; P[at++] = c.guardS; P[at++] = c.weakP; P[at++] = c.weakS; P[at++] = c.cutP; P[at++] = c.cutS; P[at++] = c.top;
  }
}
/** La scena salvata da `at` (sempre lo stesso oggetto, riempito ogni volta). */
const sceneRead: EntryScene = { foe: 0, hp: 0.5, ups: 0, speed: 0.5, field: [], wind: false, room: false, guardP: 0.5, guardS: 0.5, weakP: 0.5, weakS: 0.5, cutP: 0.5, cutS: 0.5, top: 0.5 };
function sceneAt(P: Float64Array, at: number): EntryScene {
  const c = sceneRead;
  c.foe = P[at]; c.hp = P[at + 1]; c.ups = P[at + 2]; c.speed = P[at + 3]; c.field = skies[P[at + 4]]; c.wind = P[at + 5] === 1; c.room = P[at + 6] === 1;
  c.guardP = P[at + 7]; c.guardS = P[at + 8]; c.weakP = P[at + 9]; c.weakS = P[at + 10]; c.cutP = P[at + 11]; c.cutS = P[at + 12]; c.top = P[at + 13];
  return c;
}
/**
 * In due metà, per non occupare troppa memoria: piena quella di adesso diventa quella vecchia (e la vecchia si butta). Chi
 * serve ancora torna in quella di adesso. La prima volta si segna solo che quei quattro si sono visti (null): le partite si
 * salvano dalla seconda, perché le coppie col candidato di solito non si rivedono.
 */
let gamesNow = new Map<string, SavedGames | null>(), gamesOld = new Map<string, SavedGames | null>();
const GAMES_LIMIT = 1800;
function savedGames(setup: ClashSetup): SavedGames | null {
  const num = (set: TeamSet | null | undefined) => (set ? setNum(set) : '-');
  const key = `${num(setup.mine[0])},${num(setup.mine[1])},${num(setup.foes[0])},${num(setup.foes[1])}|${setup.bench!.length}|${setup.helps ? 1 : 0}${setup.tera ? 1 : 0}${setup.entry ? 1 : 0}${setup.free ? 1 : 0}${setup.rocks ? 1 : 0}|${setup.duo ? 1 : 0}|${setup.turns ?? ''}|${setup.remover ?? ''}|${wonderId(setup.wonder)}`;
  let games = gamesNow.get(key);
  if (!games) {
    const seen = games === null || gamesOld.has(key);
    games = gamesOld.get(key) ?? (seen ? { at: new Map<number, number>(), pool: new Float64Array(192), used: 0, benches: [] } : null);
    if (gamesNow.size >= GAMES_LIMIT) { gamesOld = gamesNow; gamesNow = new Map(); }
    gamesNow.set(key, games);
  }
  return games;
}
/** Con la panchina `bench` (i set come numeri) la partita salvata da `at` andrebbe allo stesso modo. */
function sameGame(games: SavedGames, at: number, setup: ClashSetup, bench: number[]): boolean {
  const P = games.pool, called = P[at + 1], n = P[at + 3];
  // La panchina non è mai servita
  if (!called && !n) return true;
  const was = games.benches[P[at + 2]];
  for (let k = 0; k < bench.length; k++) {
    if (bench[k] === was[k]) continue;
    if (called & (1 << k)) return false;
    // Il nuovo a ogni scelta: deve costare più di chi è entrato (a pari conta l'ordine: si rigioca)
    for (let s = 0; s < n; s++) {
      const scene = sceneAt(P, at + GAME_HEAD + s * SCENE_SIZE);
      const arena = arenaFor(setup).variant(scene.field);
      if (!(entryCost(arena, arena.fighters[4 + k]!, 1, scene) > scene.top)) return false;
    }
  }
  return true;
}

/** Il piano migliore del team contro il piano del meta che gli fa più male. */
export function clash(setup: ClashSetup): ClashResult {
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
  let bestWorth = Infinity, bestAt = -1, bestFoe = -1;
  // Il valore di un nostro piano è la risposta del meta peggiore per lui; vince il piano col valore più basso (a pari,
  // il primo dell'elenco), e fra le risposte a pari valore conta la prima dell'elenco. L'ordine in cui si provano non
  // cambia l'esito, cambia solo quante partite si possono saltare (2026-12-15, velocità):
  // - le risposte del meta, nell'ordine dell'ultimo scontro con gli stessi piani: prima quella che ha scartato un piano;
  // - ogni nostro piano gioca prima contro la risposta più forte (`lead`), poi si provano dal più promettente: trovato
  //   presto un piano buono, gli altri si scartano con quella partita sola.
  const order = foeOrder.get(foes)?.slice() ?? foes.map((_, k) => k);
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
        break;
      }
    }
    if (!cut && (worstWorth < bestWorth || (worstWorth === bestWorth && at < bestAt))) { bestWorth = worstWorth; bestAt = at; bestFoe = worstAt; }
  }
  if (bestAt >= 0) bestHint.set(mine, bestAt);
  foeOrder.set(foes, order);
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
 * Quello che la regia del singolo (singleBreak.ts) sa di un nostro contro la minaccia prima di giocare: rocce, velocità,
 * Regenerator, mossa di recupero, e il colpo migliore della minaccia su di lui a vita piena (quello che prende entrando).
 */
const factsStore = new WeakMap<ClashSetup, OpeningFacts>();
/** Quello che serve alla regia del singolo prima di giocare (tenuto per scontro). */
export function openingFacts(setup: ClashSetup): OpeningFacts {
  let found = factsStore.get(setup);
  if (!found) { found = factsOf(setup); factsStore.set(setup, found); }
  return found;
}
export interface OpeningFacts {
  rocks: number; speed: number; regen: boolean; heals: boolean; threatSpeed: number; threatHeals: boolean;
  /** Il nostro ha una mossa con priorità; la mossa con cui la minaccia si potenzia (per il diario di chi porta il campo). */
  priority: boolean; threatSetup: string;
  /** Il colpo della minaccia con la sua mossa Z su di lui (0 se non ne ha): una volta a scontro, come in playClash. */
  threatZ: number;
  hit: { damage: number; move: string; physical: boolean } | null;
}
function factsOf(setup: ClashSetup): OpeningFacts {
  const arena = arenaFor(setup);
  const m = arena.fighters[0]!, t = arena.fighters[2]!;
  const a = arena.pick(2, 0, false, false);
  const up = setupBoosts(t.set)?.move ?? '';
  return {
    priority: m.attacks.some(x => x.priority > 0), threatSetup: getMove(up)?.name ?? up, threatZ: t.z ? arena.zdmg(2, 0) : 0,
    rocks: m.rocks, speed: m.speed, regen: m.regen, heals: m.heal > 0, threatSpeed: t.speed, threatHeals: t.heal > 0,
    hit: a ? { damage: arena.dmg(2, a.idx, 0, false, 0, true), move: a.move, physical: a.physical } : null,
  };
}
