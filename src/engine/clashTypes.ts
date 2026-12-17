import type { FieldCondition } from './damage';
import type { TeamSet } from './sets';
import type { DuelLog } from './breakthrough';

/**
 * Le forme dello scontro del Meta (pairClash.ts): come si prepara, i piani dei due lati, l'esito, il diario.
 */

/** Chi colpire: tutti e due sul primo avversario, tutti e due sul secondo, o ognuno su quello a cui fa più male. */
export type TargetPlan = 'first' | 'second' | 'split';
/**
 * La mossa ad area che colpisce anche il compagno (Terremoto, Discharge, Surf): 'use' a turni alterni, col compagno che
 * si protegge (Protect non riesce due turni di fila); 'hurt' sempre, e il compagno prende il danno; 'avoid' mai.
 */
export type AllyHitPlan = 'use' | 'hurt' | 'avoid';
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
   * L'uscita col pivot (2026-12-09): al turno `turn` (1, o 2 dopo aver messo lo schermo) il nostro al posto `slot` esce dopo la
   * sua mossa (U-turn, Volt Switch, Flip Turn, Teleport, Parting Shot) ed entra il membro `to` della panchina: se chi esce è
   * più lento, chi entra arriva gratis. Per il meta (`duo`) è solo Parting Shot: `to` non conta, chi la usa resta in campo.
   */
  swap?: { slot: 0 | 1; to: number; turn: 1 | 2 };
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
  /** Fermata: caduta (con `duo` tutti e due del meta), o ancora in piedi alla fine dei turni contro un nostro che regge. */
  stopped: boolean;
  /** Membri persi da mine fino alla caduta della minaccia (KO = 1, altrimenti la vita persa); 2 se non fermata (3 con `duo`). */
  lost: number;
  /**
   * I membri persi davvero, da mostrare (2026-12-15, utente: due KO devono dire 2): come `lost` ma senza il
   * costo del muro, e anche quando non la ferma. `lost` resta per il voto.
   */
  shownLost: number;
  /** Vita rimasta (0–1) ai due di mine, nell'ordine dato. */
  hp: [number, number];
  /** Chi di mine ha dato il colpo che l'ha mandata KO (0 o 1); null se non fermata o se l'ha fatta cadere altro. */
  closer: 0 | 1 | null;
  turns: number;
  /** Vita rimasta alla minaccia (0 se fermata; con `duo` la media dei due). */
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
export interface ClashEntry { set: TeamSet; turn: number; ko: boolean; out: number }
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
