import { ownConditions } from './coverage';
import { bestHit, FIRST_HIT_ABILITIES, hasZMove, orbStatus, setKey, SPREAD_TARGETS, type FieldCondition } from './damage';
import { ONE_USE_SHARE } from './offense';
import { sustainParts } from './defense';
import { battleAbility, battleSpecies, getMove, toID } from './dex';
import { fieldSpeed } from './duel';
import type { TeamSet } from './sets';
import {
  afterHit, clampStage, dropImmune, holdsChoice, holdsSash, ifAttacked, multiHit, NO_INTIMIDATE, NO_STATUS, parSpeed, pranksterBlocked, PROTECT_MOVES,
  sleepTurns, stage, STATUS_MOVES, statusCut as statusCutOf, statusLands, tauntImmune, type StatusKind,
  hitsOf, transformedSet, trueBoosts, fieldTurns, knockedAttack, knockedDefense, moveSelfLoss, PHAZE_MOVES, phazeFails, RECOVERY_PRESSURE, removableItem, SEED_TICK, sustainOf, toxicTick, touchOf, touchProof, LOST_FOR_ZERO, REGENERATOR, STALL_COST,
  REDIRECT_MOVES,
} from './clashRules';
import { setupBoosts } from './setupBoosts';
import { enables, grounded } from './synergy';
import type { DuelEvent, DuelLog, DuelSide, HitRange } from './breakthrough';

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
   * Il cambio (2026-12-09): al turno `turn` (1, o 2 dopo aver messo lo schermo) il nostro al posto `slot` esce e entra il
   * membro `to` della panchina. Senza `pivot` esce a inizio turno e chi entra prende i colpi del turno; con `pivot` esce
   * dopo la sua mossa (U-turn, Volt Switch, Flip Turn, Teleport, Parting Shot): se è più lento chi entra arriva gratis.
   */
  swap?: { slot: 0 | 1; to: number; turn?: 1 | 2; pivot?: boolean };
  /** Logoramento (dal singolo): dal turno 2 si protegge un turno sì e uno no mentre veleno, scottatura o Leech Seed lavorano. */
  wear?: 0 | 1;
}
export interface ClashResult {
  /** La minaccia (foes[0]) è caduta entro PAIR_TURNS. */
  stopped: boolean;
  /** Membri persi da mine fino alla caduta della minaccia (KO = 1, altrimenti la vita persa); 2 se non fermata. */
  lost: number;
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
}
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
}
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
  /**
   * Come cambia le statistiche di chi la usa, a colpo andato a segno (2026-12-10): i cali (Overheat, Close Combat, Hammer
   * Arm −1 Velocità, Spin Out…) e gli aumenti sicuri (Flame Charge +1 Velocità, Power-Up Punch +1 Attacco…). Contrary li rovescia.
   */
  self: { atk: number; spa: number; def: number; spd: number; spe: number };
  /** Quanto gli costa usarla (contraccolpo; negativo se assorbe), a contatto, un pugno, quanti colpi, è Knock Off. */
  selfLoss: number; contact: boolean; punch: boolean; hits: number; knock: boolean;
  /** Fa uscire chi la usa dopo il colpo (U-turn, Volt Switch, Flip Turn). */
  pivot: boolean;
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
  /** La stessa Arena con un altro meteo e terreno (chi entra porta il suo, 2026-12-09): tenuta in memoria. */
  variant(conditions: FieldCondition[]): Arena;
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
  const fighters = sets.map((plain, at): Fighter | null => {
    if (!plain) return null;
    // Ditto con Imposter dei nostri diventa la minaccia; le rocce lo colpiscono prima (da Ditto). Già in campo quando lei
    // entra (singolo senza ingresso) resta com'era: si è trasformato nell'avversario di prima
    const copies = at !== 2 && at !== 3 && abilityOf(plain) === 'imposter' && !!setup.foes[0] && !(last === 2 && at === 0);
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
        selfLoss: moveSelfLoss(move, ability), contact: !!data.flags.contact, punch: !!data.flags.punch, hits: hitsOf(move), knock: data.id === 'knockoff', pivot: data.selfSwitch === true,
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
    const rocks = setup.rocks && at !== 2 && at !== 3 ? sustainParts(plain, 1, setup.remover ?? null, conditions).rocks : 0;
    return {
      pivotStatus: moves.find(m => m === 'teleport' || m === 'partingshot') ?? null,
      pivots: moves.some(m => m === 'teleport' || m === 'partingshot') || attacks.some(a => a.pivot),
      copies, firstHit: FIRST_HIT_ABILITIES.has(ability) || item === 'airballoon',
      z: hasZMove(set), regen, rocks: rocks > 0 && battleSpecies(set)?.baseStats.hp === 1 ? 1 : rocks,
      statuses: statusesOf(moves),
      // La minaccia con Regenerator esce e rientra: un terzo, come una mossa di recupero (dal singolo)
      heal: at === 2 || at === 3 ? Math.max(sustain.heal, regen ? REGENERATOR : 0) : sustain.heal, passive: sustain.passive, attackLoss: sustain.attackLoss, itemHeal: sustain.itemHeal,
      item, ability, poisonHeal: ability === 'poisonheal', unaware: ability === 'unaware',
      removable: removableItem(set), touch: touchOf(set), noTouch: touchProof(set, false), noTouchPunch: touchProof(set, true),
      bond: moves.includes('destinybond') && !holdsChoice(set), haze: moves.find(m => m === 'haze' || m === 'clearsmog') ?? null, phaze: moves.find(m => PHAZE_MOVES.includes(m)) ?? null,
      screen: physical || special ? { physical, special, veil, until: item === 'lightclay' ? 8 : 5 } : null,
      setup: boost && gain + Math.max(0, spe) > 0 ? { atk: boost.boosts.atk ?? 0, spa: boost.boosts.spa ?? 0, def: boost.boosts.def ?? 0, spe } : null,
      guardUp: boost && gain + Math.max(0, spe) > 0 ? { def: truly!.def, spd: truly!.spd } : { def: 0, spd: 0 },
      onePs: battleSpecies(plain)?.baseStats.hp === 1,
      fieldMove: enables(set).find(l => l.condition !== 'trickroom' && toID(l.via) !== ability && !conditions.includes(l.condition))?.condition as FieldCondition | undefined ?? null,
      id: at, at, side: at < 2 || at > 3 ? 0 : 1, slot: (at > 3 ? 0 : at % 2) as 0 | 1, set, attacks,
      speed: fieldSpeed(withoutFieldMoves(set), carriers),
      atk: 0, spa: 0,
      protects: moves.some(m => PROTECT_MOVES.has(m)), fakeOut: moves.includes('fakeout'), redirect: redirect ?? null,
      tailwind: moves.includes('tailwind'), trickRoom: moves.includes('trickroom'), prankster: ability === 'prankster',
      taunt: moves.includes('taunt'),
      takes: (id, kind, userTypes) => statusLands({ types: typesOf(set), ability, item, earth: onGround, noStatus: NO_STATUS.has(ability) || !!orbStatus(set) || item === 'lumberry' }, id, kind, userTypes, conditions),
      types: typesOf(set), guts: ability === 'guts', magicGuard: ability === 'magicguard',
      noDrop: dropImmune(set), contrary: ability === 'contrary',
      spiteful: ability === 'defiant' ? 'atk' : ability === 'competitive' ? 'spa' : null,
      debuff: debuffOf(attacks),
      choice: holdsChoice(set),
      noTaunt: tauntImmune(set, at < 4 ? sets[at ^ 1] : null),
      grounded: onGround, sash: holdsSash(set), noFlinch: NO_FLINCH.has(ability) || item === 'covertcloak',
      noPowder: typesOf(set).includes('Grass') || NO_POWDER.has(ability) || item === 'safetygoggles',
    };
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
  const tables = fighters.map(f => (f ? new Float64Array((f.attacks.length + 1) * n * W).fill(NaN) : null));
  const dmg = (a: number, idx: number, d: number, many: boolean, ups = 0, fresh = false): number => {
    const table = tables[a]!;
    const to = fighters[d]!;
    // L'effetto del primo colpo (Multiscale, Shadow Shield, Air Balloon) vale solo a vita piena (2026-12-09: preciso, non a quota)
    const full = fresh && to.firstHit;
    const i = (idx * n + d) * W + ((many ? 1 : 0) * (MAX_UPS + 1) + ups) * 2 + (full ? 1 : 0);
    let value = table[i];
    if (value !== value) {
      const from = fighters[a]!;
      const move = idx < from.attacks.length ? from.attacks[idx].move : 'Fake Out';
      const up = ups > 0 ? from.setup : null;
      const atk = Math.min(6, from.atk + (up?.atk ?? 0) * ups), spa = Math.min(6, from.spa + (up?.spa ?? 0) * ups), def = Math.min(6, (up?.def ?? 0) * ups);
      const boosts = atk || spa || def ? { atk, spa, ...(def ? { def } : {}) } : undefined;
      const target = to.firstHit && !full ? { ...to.set, noFirstHit: true } : to.set;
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
  const picks: (Attack | null | undefined)[] = new Array(n * n * (n + 1) * 4 * (MAX_UPS + 1)).fill(undefined);
  const pick = (a: number, d: number, many: boolean, noAlly: boolean, ups = 0, ally = a ^ 1): Attack | null => {
    const i = (((a * n + d) * (n + 1) + ally + 1) * 4 + (many ? 2 : 0) + (noAlly ? 1 : 0)) * (MAX_UPS + 1) + ups;
    const known = picks[i];
    if (known !== undefined) return known;
    let best: Attack | null = null, top = 0;
    for (const attack of fighters[a]!.attacks) {
      if (noAlly && attack.allAdj && hurtsAlly(a, ally)) continue;
      const x = dmg(a, attack.idx, d, many && attack.spread, ups);
      if (x > top) { top = x; best = attack; }
    }
    picks[i] = best;
    return best;
  };
  const zs = new Map<number, number>();
  const zdmg = (a: number, d: number): number => {
    const i = a * n + d;
    let value = zs.get(i);
    if (value === undefined) { value = bestHit(fighters[a]!.set, fighters[d]!.set, { conditions, z: true })?.expected ?? 0; zs.set(i, value); }
    return value;
  };
  const variants = new Map<string, Arena>();
  const self: Arena = { fighters, conditions, psychic: conditions.includes('psychicterrain'), dmg, pick, hurtsAlly, zdmg,
    variant: (next: FieldCondition[]) => {
      const key = [...next].sort().join(',');
      if (key === [...conditions].sort().join(',')) return self;
      let found = variants.get(key);
      if (!found) { found = arenaOf(setup, next); variants.set(key, found); }
      return found;
    } };
  return self;
}

const arenas = new WeakMap<ClashSetup, Arena>();
/**
 * Nel singolo l'arena è la stessa per chi entra su un colpo e chi entra gratis (conta solo chi è entrato per ultimo):
 * la si fa una volta, con la sua tabella dei danni (2026-12-10, velocità). Per contenuto, con un limite.
 */
const twins = new Map<string, Arena>();
const TWIN_LIMIT = 5000;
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
  return (both[side] ??= plansFor(setup, side));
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
  const bench = side === 0 ? arena.fighters.length - 4 : 0;
  // Al turno 1 o 2, uscendo a inizio turno o col pivot (chi ha U-turn, Teleport…)
  const swaps: SidePlan[] = own.flatMap(f => (f ? Array.from({ length: bench }, (_, to) => to).flatMap(to => ([1, 2] as const).flatMap(turn =>
    [false, ...(f.pivots ? [true] : [])].map((pivot): SidePlan => ({ target: 'first', allyHit: 'avoid', swap: { slot: f.slot, to, turn, ...(pivot ? { pivot } : {}) } })))) : []));
  // Chi ha uno strumento Scelta resterebbe bloccato sulla mossa d'aiuto: attacca e basta
  const users = (test: (f: Fighter) => boolean) => own.filter((f): f is Fighter => !!f && !f.choice && test(f)).map(f => f.slot);
  // Fake Out solo al primo turno in campo: nel singolo, solo chi è appena entrato (2026-12-10)
  const newcomer = lastIn(setup);
  const fake: (SidePlan['fakeOut'])[] = [undefined, ...users(f => f.fakeOut && (newcomer < 0 || f.at === newcomer)).flatMap(user => opp.map((_, on) => ({ user, on: on as 0 | 1 })))];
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
  const helped: SidePlan[] = [];
  for (const b of base) for (const fo of fake) for (const re of redirect) for (const tw of tailwind) for (const tr of trickRoom) for (const sc of screen) for (const fi of fields) for (const su of setupBy) for (const ta of taunts) for (const st of statuses) for (const db of debuffs) for (const we of wears) for (const kn of knocks) {
    if (!fo && re === undefined && tw === undefined && tr === undefined && sc === undefined && fi === undefined && su === undefined && !ta && !st && db === undefined && we === undefined && kn === undefined) continue;
    // Un Pokémon, una cosa al turno 1 (chi devia i colpi lo fa a ogni turno e non fa altro)
    const busy = [fo?.user, re, tw, tr, sc, fi, su, ta?.user, st?.user, db, kn].filter(x => x !== undefined);
    if (new Set(busy).size !== busy.length) continue;
    helped.push({ ...b, ...(fo ? { fakeOut: fo } : {}), ...(re !== undefined ? { redirect: re } : {}), ...(tw !== undefined ? { tailwind: tw } : {}), ...(tr !== undefined ? { trickRoom: tr } : {}),
      ...(sc !== undefined ? { screen: sc } : {}), ...(fi !== undefined ? { field: fi } : {}), ...(su !== undefined ? { setup: su } : {}), ...(ta ? { taunt: ta } : {}), ...(st ? { status: st } : {}), ...(db !== undefined ? { debuff: db } : {}), ...(we !== undefined ? { wear: we } : {}), ...(kn !== undefined ? { knock: kn } : {}) });
  }
  // Prima i piani con un aiuto solo, poi quelli che ne combinano di più: se si taglia, restano i più semplici
  const count = (p: SidePlan) => [p.fakeOut, p.redirect, p.tailwind, p.trickRoom, p.screen, p.field, p.setup, p.taunt, p.status, p.debuff, p.wear, p.knock, p.swap].filter(x => x !== undefined).length;
  // Chi mette lo schermo o il meteo al turno 1 e poi esce al turno 2 (il campo si paga, dal singolo)
  const carried = helped.filter(p => (p.screen ?? p.field) !== undefined && (p.screen === undefined || p.field === undefined)
    && [p.fakeOut, p.redirect, p.tailwind, p.trickRoom, p.setup, p.taunt, p.status, p.debuff, p.wear, p.knock].every(x => x === undefined));
  helped.push(...swaps, ...carried.flatMap(p => swaps.filter(x => x.swap!.slot === (p.screen ?? p.field) && x.swap!.turn === 2).map(x => ({ ...p, swap: x.swap }))));
  let extra = helped.map((p, k) => ({ p, k })).sort((x, y) => count(x.p) - count(y.p) || x.k - y.k).map(x => x.p);
  const room = PLAN_LIMIT - base.length;
  if (extra.length > room) extra = extra.filter(p => p.allyHit !== 'hurt');
  if (extra.length > room) extra = extra.filter(p => p.target !== 'second');
  if (extra.length > room) extra = extra.filter(p => p.target !== 'split');
  return [...base, ...extra.slice(0, Math.max(0, room))];
}

const K_NONE = 0, K_ATTACK = 1, K_FAKE = 2, K_REDIRECT = 3, K_TAILWIND = 4, K_ROOM = 5, K_PROTECT = 6, K_SCREEN = 7, K_SETUP = 8, K_TAUNT = 9, K_STATUS = 10, K_PIVOT = 11, K_FIELD = 12;
/** Le azioni che Taunt ferma. */
const isStatus = (k: number) => k === K_FIELD || k === K_PIVOT || k === K_PROTECT || k === K_REDIRECT || k === K_TAILWIND || k === K_ROOM || k === K_SCREEN || k === K_SETUP || k === K_TAUNT || k === K_STATUS;

/** Un solo scontro, coi due piani dati. */
export function playClash(setup: ClashSetup, mine: SidePlan, foes: SidePlan, start?: ClashStart): ClashResult {
  let arena = arenaFor(setup);
  const base = arena;
  /** Lo schermo vale metà in singolo, un terzo in meno in doppio. */
  const screenCut = setup.mine[1] || setup.foes[1] ? SCREEN_CUT : SCREEN_CUT_SINGLES;
  /** Il meteo e il terreno di adesso: chi entra porta il suo al posto di quello dello stesso genere (dal singolo). */
  let field = arena.conditions;
  /** I quattro in campo, per posto (0 e 1 mine, 2 la minaccia, 3 il suo compagno): chi entra dalla panchina prende il posto di chi è caduto. */
  const F = arena.fighters.slice(0, 4);
  const left = arena.fighters.slice(4) as Fighter[];
  const dmgP = (a: number, idx: number, d: number, many: boolean, ups = 0) => arena.dmg(F[a]!.id, idx, F[d]!.id, many, ups, hp[d] >= 1 - EPS);
  const pickP = (a: number, d: number, many: boolean, noAlly: boolean, ups = 0) => arena.pick(F[a]!.id, F[d]!.id, many, noAlly, ups, F[a ^ 1]?.id ?? -1);
  const hurtsP = (a: number) => arena.hurtsAlly(F[a]!.id, F[a ^ 1]?.id ?? -1);
  /** I membri di mine già usciti (caduti): ognuno conta 1 nei membri persi. */
  let spent = 0;
  const plans = [mine, foes];
  const hp = [F[0] ? 1 : 0, F[1] ? 1 : 0, F[2] ? 1 : 0, F[3] ? 1 : 0];
  /** Il diario (solo singolo, solo per la scheda Meta): gli eventi del nostro al posto 0 e della minaccia al posto 2. */
  const L = start?.log && !setup.mine[1] && !setup.foes[1] ? start.log : undefined;
  const roll = start?.roll;
  const said = (at: number) => !!L && (at === 0 || at === 2);
  const sideOf = (at: number): DuelSide => (at === 2 ? 'foe' : 'me');
  const life = () => ({ meHp: Math.max(0, hp[0]), foeHp: Math.max(0, hp[2]) });
  const say = (e: DuelEvent) => { L?.events.push(e); };
  const nameOf = (id: string) => getMove(id)?.name ?? id;
  const moveIn = (f: Fighter, test: (id: string) => boolean) => nameOf(f.set.moves.find(m => test(toID(m))) ?? '');
  /** Il danno da tiro minimo a tiro massimo di un colpo del diario (come hitRange del singolo vecchio). */
  const rangeOf = (at: number, move: string, t: number, damage: number, z = false): HitRange => {
    if (damage <= 0) return {};
    // La mossa Z (come zdmg): la migliore del set, che non manca mai
    const raw = z ? bestHit(F[at]!.set, F[t]!.set, { conditions: field, z: true }) : bestHit(oneMove(F[at]!.set, move), F[t]!.set, { conditions: field });
    if (!raw || raw.expected <= 0 || raw.max <= 0) return {};
    return { min: damage * raw.min / raw.expected, max: damage * raw.max / raw.expected, ...(raw.accuracy ? { acc: raw.accuracy } : {}) };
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
  const speedUp = (at: number) => stage(clampStage((F[at]!.setup?.spe ?? 0) * boosted[at])) / (knocked[at] && F[at]!.item === 'choicescarf' ? 1.5 : 1);
  /** Chi dei nostri è uscito col cambio: la vita con cui rientrerebbe, e quanta ne ha persa (conta finché non rientra). */
  const benchHp = new Map<number, number>();
  const away = new Map<number, number>();
  const awayLoss = () => { let total = 0; for (const v of away.values()) total += v; return total; };
  // Regenerator (dal singolo): chi resta in piedi recupera un terzo quando esce, alla fine
  const onField = (p: number) => (!F[p] ? 0 : hp[p] > EPS ? Math.max(0, 1 - hp[p] - (F[p]!.regen ? REGENERATOR : 0)) : 1);
  /** Il set con cui il nostro al posto `p` è stato dato (Ditto: prima di trasformarsi). */
  const origin = (p: number): TeamSet | null => {
    const id = F[p]?.id ?? -1;
    return id < 0 ? null : id < 2 ? setup.mine[id] : (setup.bench ?? [])[id - 4] ?? null;
  };
  /** Chi dei nostri conta come chi l'ha fermata: `closer`, o chi è in campo e in piedi (il primo posto, a pari). */
  const holder = (closer: 0 | 1 | null): TeamSet | null =>
    origin(closer ?? ([0, 1].find(p => F[p] && hp[p] > EPS) ?? 0));
  const result = (stopped: boolean, turns: number, closer: 0 | 1 | null): ClashResult => ({
    stopped, turns, closer: stopped ? closer : null, by: stopped ? holder(closer) : null, threatHp: Math.max(0, hp[2]), dealt: dealtFoe, foe: foeNow(turns), field: fieldNow(turns),
    lost: stopped ? Math.min(LOST_FOR_ZERO, spent + onField(0) + onField(1) + awayLoss()) : LOST_FOR_ZERO,
    hp: [Math.max(0, hp[0]), Math.max(0, hp[1])],
  });
  /**
   * A fine turni, minaccia e nostri in piedi: il muro tiene (STALL_COST, meno se le abbiamo tolto vita; chi si cura non
   * paga la vita persa). Il muro, chi è in campo, non paga mai più di un membro (come nel singolo vecchio).
   */
  const stalled = (turns: number): ClashResult => {
    const kept = (p: number) => (!F[p] ? 0 : hp[p] <= EPS ? 1 : F[p]!.heal > 0 ? 0 : onField(p));
    const progress = F[2]!.heal > 0 ? 0 : Math.max(0, 1 - hp[2]);
    const wall = [0, 1].find(p => F[p] && hp[p] > EPS) ?? 0;
    const share = (p: number) => (p === wall ? Math.min(1, kept(p) + STALL_COST * (1 - progress)) : kept(p));
    return { stopped: true, turns, closer: null, by: holder(null), threatHp: Math.max(0, hp[2]), hp: [Math.max(0, hp[0]), Math.max(0, hp[1])], dealt: dealtFoe, foe: foeNow(turns), field: fieldNow(turns),
      lost: Math.min(LOST_FOR_ZERO, spent + share(0) + share(1) + awayLoss()) };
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
  for (const f of F) {
    if (!f) continue;
    const plan = plans[f.side];
    aim(f);
    // Con 'use' si protegge chi prenderebbe l'area del compagno (se tutti e due, il secondo)
    const mate = F[f.at ^ 1];
    shield[f.at] = plan.allyHit === 'use' && f.protects && !!mate && hurtsP(mate.at)
      && !(f.slot === 0 && mate.protects && hurtsP(f.at));
  }
  const kind = [K_NONE, K_NONE, K_NONE, K_NONE];
  /** Taunt: l'ultimo turno in cui ognuno non può usare mosse di stato. Chi è stato fermato riprova la sua mossa quando Taunt finisce. */
  const tauntUntil = [0, 0, 0, 0];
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
  const hurt = (t: number, damage: number, multi = false, by = -1) => {
    hp[t] = afterHit(hp[t], damage, F[t]!.sash && !knocked[t] && !multi);
    if (hp[t] <= EPS && bondActive[t] && by >= 0 && F[by]!.side !== F[t]!.side) { hp[by] = 0; bondHit = t; }
  };
  /** Chi è il bersaglio di un Fake Out al turno 1 (da uno dei due piani): se ha Protect, si protegge. */
  const fakeAimed = [false, false, false, false];
  for (const f of F) {
    const fo = f && plans[f.side].fakeOut;
    if (!f || !fo || fo.user !== f.slot || !f.fakeOut) continue;
    const aim = (1 - f.side) * 2 + fo.on;
    fakeAimed[F[aim] ? aim : (1 - f.side) * 2] = true;
  }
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
    let v = dmgP(at, attack.idx, t, many, d.unaware ? 0 : boosted[at]) * (d.unaware ? 1 : weaken(at, attack.physical)) * statusCut(at, attack.physical);
    if (!f.unaware) v /= stage(guardOf(t, attack.physical));
    if (knocked[at]) v /= knockedAttack(f.item, attack.physical);
    if (knocked[t]) v *= knockedDefense(d.item, attack.physical);
    if (attack.knock && (knocked[t] || !d.removable)) v /= 1.5;
    if (roll) v *= f.side === 0 ? roll.me : roll.foe;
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
    for (const q of F[at]!.side === 0 ? [2, 3] : [0, 1]) {
      if (!F[q] || hp[q] <= EPS || sleep[q] > 0) continue;
      const a = locked[q] ?? pickP(q, at, false, false, boosted[q]);
      if (a) total += power(q, a, at, false);
    }
    return total;
  };
  /** L'attacco che `at` userebbe adesso (il bersaglio voluto, o l'altro se quello è caduto); indebolito, il migliore coi cali. */
  const attackOf = (at: number): Attack | null => {
    const x = F[at]!.side === 0 ? 2 : 0, y = x + 1;
    const target = hp[want[at]] > EPS ? want[at] : want[at] === x ? y : x;
    if (hp[target] <= EPS) return null;
    const many = hp[x] > EPS && hp[y] > EPS;
    // Bloccato dallo strumento Scelta: sempre la stessa mossa
    if (locked[at]) return locked[at];
    if (forced[at] && !(noAlly[at] && forced[at]!.allAdj && hurtsP(at))) return forced[at];
    // Sucker Punch solo su chi attacca in questo turno: chi lo ha sa cosa fa il bersaglio (2026-12-09); Destiny Bond è
    // una mossa di stato, e lo fa fallire (2026-12-10)
    const quiet = kind[target] !== K_ATTACK || bondsNow(target) || (movedNow & (1 << target)) !== 0;
    const usable = (attack: Attack) => attack.priority > 0 && !(quiet && attack.ifAttacked) && !(arena.psychic && F[target]!.grounded) && !(noAlly[at] && attack.allAdj && hurtsP(at));
    // La priorità per chiudere (dal singolo): se una mossa con priorità la manda KO adesso, quella
    for (const attack of F[at]!.attacks) if (usable(attack) && power(at, attack, target, many && attack.spread) >= hp[target] - EPS) return attack;
    // La priorità per colpire prima di cadere (2026-12-10, dal singolo vecchio): chi è più lento e cadrebbe in questo turno
    // usa la sua mossa con priorità più forte, che almeno fa danno
    // Non con Destiny Bond attivo (2026-12-10): la mossa con priorità lo spegnerebbe, meglio farsi colpire con lui acceso
    if (!bondActive[at] && F[at]!.attacks.some(usable) && danger(at) >= hp[at] - EPS && outsped(at)) {
      let quick: Attack | null = null, top = EPS;
      for (const attack of F[at]!.attacks) { if (!usable(attack)) continue; const v = power(at, attack, target, many && attack.spread); if (v > top) { top = v; quick = attack; } }
      if (quick) return quick;
    }
    if (!lowered[at][0] && !lowered[at][1]) {
      const usual = pickP(at, target, many, noAlly[at], boosted[at]);
      // Knock Off senza più lo strumento da togliere non è detto che resti la migliore (2026-12-10)
      if (!usual || ((!usual.ifAttacked || !quiet) && !(usual.knock && knocked[target]))) return usual;
    }
    let best: Attack | null = null, top = 0;
    for (const attack of F[at]!.attacks) {
      if (noAlly[at] && attack.allAdj && hurtsP(at)) continue;
      if (quiet && attack.ifAttacked) continue;
      const v = dmgP(at, attack.idx, target, many && attack.spread, boosted[at]) * weaken(at, attack.physical) / (attack.knock && knocked[target] ? 1.5 : 1);
      if (v > top) { top = v; best = attack; }
    }
    return best;
  };
  /** La velocità di `at` adesso: Tailwind, potenziamenti, paralisi, cali. */
  const speedOf = (at: number): number => {
    const f = F[at]!;
    return f.speed * (nowTurn <= tailwindUntil[f.side] ? 2 : 1) * speedUp(at) * parSpeed(par[at]) * stage(slowed[at]);
  };
  /** Un avversario sveglio e in piedi muove prima di `at` (con Trick Room, il più lento). */
  const outsped = (at: number): boolean => {
    const mine = speedOf(at);
    return (F[at]!.side === 0 ? [2, 3] : [0, 1]).some(q => F[q] && hp[q] > EPS && sleep[q] <= 0 && (roomNow ? speedOf(q) < mine : speedOf(q) > mine));
  };
  /**
   * `at` userà Whirlwind, Roar, Dragon Tail o Circle Throw in questo turno (vanno per ultimi, priorità −6), 2026-12-10: un
   * avversario si è potenziato, non ha Haze o Clear Smog (che vengono prima) e il suo attacco non chiude adesso.
   */
  const phazesNow = (at: number): boolean => {
    const f = F[at]!;
    if (!f.phaze || f.haze || f.unaware || kind[at] !== K_ATTACK || nowTurn <= tauntUntil[at] || locked[at]) return false;
    const pumped = (f.side === 0 ? [2, 3] : [0, 1]).some(q => F[q] && hp[q] > EPS && (boosted[q] > 0 || lowered[q][0] > 0 || lowered[q][1] > 0) && !phazeFails(f.phaze!, F[q]!.types));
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

  /** Quanti di mine sono caduti finora (usciti e ancora a terra nei loro posti): a LOST_FOR_ZERO lo scontro è perso. */
  const fallen = () => spent + (F[0] && hp[0] <= EPS ? 1 : 0) + (F[1] && hp[1] <= EPS ? 1 : 0);
  const beaten = () => fallen() >= LOST_FOR_ZERO || (hp[0] <= EPS && hp[1] <= EPS && !left.length);
  /**
   * Chi entra dalla panchina al posto `p` (2026-12-09): quello che contro la minaccia, così com'è adesso, perde meno vita
   * per mandarla KO; se nessuno ce la fa, quello che le lascia meno vita prima di cadere.
   */
  const enter = (p: number, turn: number, roomActive: boolean) => {
    const t = F[2]!;
    const tSpeed = t.speed * (turn <= tailwindUntil[1] ? 2 : 1) * speedUp(2) * parSpeed(par[2]) * stage(slowed[2]);
    let best = -1, top = Infinity;
    left.forEach((b, k) => {
      const out = arena.pick(b.id, t.id, false, false);
      const dealt = out ? arena.dmg(b.id, out.idx, t.id, false) / (b.unaware ? 1 : stage(guardOf(2, out.physical))) : 0;
      const back = arena.pick(t.id, b.id, false, false, boosted[2]);
      const taken = back ? arena.dmg(t.id, back.idx, b.id, false, boosted[2]) * weaken(2, back.physical) * statusCut(2, back.physical) : 0;
      const tk = dealt > EPS ? Math.ceil(hp[2] / dealt) : Infinity, tb = taken > EPS ? Math.ceil((benchHp.get(b.id) ?? 1) / taken) : Infinity;
      const s = b.speed * (turn <= tailwindUntil[0] ? 2 : 1);
      const first = roomActive ? s < tSpeed : s > tSpeed;
      const wins = first ? tk <= tb : tk < tb;
      const cost = wins ? taken * (first ? tk - 1 : tk) : 1 + (tb === Infinity ? hp[2] : Math.max(0, hp[2] - dealt * (first ? tb : tb - 1)));
      if (cost < top) { top = cost; best = k; }
    });
    spent++;
    place(p, left.splice(best, 1)[0]);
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
    for (let q = 0; q < 4; q++) if (F[q]) F[q] = { ...arena.fighters[F[q]!.id]!, at: q, slot: (q % 2) as 0 | 1, side: F[q]!.side };
  };
  /** Accende il meteo o il terreno `c` messo da `by` al posto di quello dello stesso genere; se c'è già, non cambia niente (nemmeno la durata). */
  const light = (c: FieldCondition, by: TeamSet) => {
    if (field.includes(c)) return;
    fieldEnd[kindOf(c)] = clock + fieldTurns(by, c);
    refresh([...field.filter(x => kindOf(x) !== kindOf(c)), c]);
  };
  for (const c of field) {
    const first = lastIn(setup);
    const by = F.filter((f): f is Fighter => !!f && ownConditions(f.set).includes(c)).sort((a, b) => (a.at === first ? -1 : b.at === first ? 1 : a.speed - b.speed))[0];
    fieldEnd[kindOf(c)] = by ? fieldTurns(by.set, c) : Infinity;
  }
  const rest = (end: number, t: number) => Math.max(0, end - t);
  /** Lo stato della minaccia alla fine del turno `t` (per lo scontro dopo). */
  const foeNow = (t: number): FoeState => ({
    hp: Math.max(0, hp[2]), boosted: boosted[2], lowered: [lowered[2][0], lowered[2][1]], guard: [guard[2][0], guard[2][1]], slowed: slowed[2],
    brn: brn[2], par: par[2], sleep: sleep[2], toxN: toxN[2], toxTurns: toxTurns[2], seedN: seedN[2], drowsy: drowsy[2] > t ? drowsy[2] - t : 0,
    locked: locked[2]?.move ?? null, knocked: knocked[2], taunt: rest(tauntUntil[2], t), zUsed: zUsed[2],
  });
  /** Il campo alla fine del turno `t`, coi turni che restano (quello che finisce adesso non c'è più). */
  const fieldNow = (t: number): FieldState => ({
    conditions: field.filter(c => fieldEnd[kindOf(c)] > t), weather: rest(fieldEnd.weather, t), terrain: rest(fieldEnd.terrain, t),
    tailwind: [rest(tailwindUntil[0], t), rest(tailwindUntil[1], t)], room: roomOn ? rest(roomUntil, t) : 0,
    phys: [rest(physUntil[0], t), rest(physUntil[1], t)], spec: [rest(specUntil[0], t), rest(specUntil[1], t)],
  });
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
    hp[2] = sf.hp; boosted[2] = sf.boosted; lowered[2] = [...sf.lowered]; guard[2] = [...sf.guard]; slowed[2] = sf.slowed;
    brn[2] = sf.brn; par[2] = sf.par; sleep[2] = sf.sleep; toxN[2] = sf.toxN; toxTurns[2] = sf.toxTurns;
    seedN[2] = sf.seedN; seedBy[2] = sf.seedN > 0 ? 0 : -1; drowsy[2] = sf.drowsy; knocked[2] = sf.knocked; tauntUntil[2] = sf.taunt; zUsed[2] = sf.zUsed;
    locked[2] = sf.locked ? F[2]!.attacks.find(a => a.move === sf.locked) ?? null : null;
  }
  if (start?.hp !== undefined && F[0]) hp[0] = start.hp;
  // Ditto che entra copia i potenziamenti della minaccia
  if (F[0]?.copies) { boosted[0] = boosted[2]; lowered[0] = [...lowered[2]]; }
  /** Mette in campo al posto `p` uno dei nostri dalla panchina: con la vita che aveva, le rocce (singolo), Intimidate. */
  const place = (p: number, from: Fighter) => {
    F[p] = { ...arena.fighters[from.id]!, at: p, slot: p as 0 | 1, side: 0 };
    // Il suo meteo e il suo terreno prendono il posto di quelli in campo (se non sono già gli stessi)
    for (const c of ownConditions(F[p]!.set)) light(c, F[p]!.set);
    const f = F[p]!;
    hp[p] = (benchHp.get(f.id) ?? 1) - f.rocks;
    away.delete(f.id);
    brn[p] = 0; par[p] = 0; sleep[p] = 0; drowsy[p] = 0; lowered[p] = f.copies ? [...lowered[2]] : [0, 0]; slowed[p] = 0; boosted[p] = f.copies ? boosted[2] : 0;
    tauntUntil[p] = 0; retry[p] = K_NONE; locked[p] = null; forced[p] = null; kind[p] = K_NONE; noAlly[p] = false; shield[p] = false;
    toxN[p] = 0; toxTurns[p] = 0; seedN[p] = 0; knocked[p] = false; guard[p] = [0, 0]; bondActive[p] = false; bondedLast[p] = false; lastOut[p] = 0;
    zUsed[p] = false; shielded[p] = false;
    aim(f);
    // Intimidate all'ingresso, sugli avversari in piedi
    if (abilityOf(f.set) === 'intimidate') for (const q of [2, 3]) {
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
    if (!t || hp[target] <= EPS || (sk === 'seed' ? seedN[target] > 0 : statused(target)) || (f.prankster && pranksterBlocked(t, arena.conditions))) return false;
    const lands = t.takes(id, sk, f.types);
    if (lands <= 0) return false;
    if (id === 'yawn') { if (drowsy[target] === 0) drowsy[target] = turn + 1; }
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
  // Rocce sui nostri che partono in campo (singolo); Ditto copia i potenziamenti della minaccia (all'inizio, nessuno)
  for (const p of [0, 1]) if (F[p]) hp[p] -= F[p]!.rocks;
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
      hurt(0, dealt, a.multi, q);
      if (said(q)) say({ kind: 'move', side: 'foe', move: nameOf(a.move), damage: dealt, ...life(), ...rangeOf(q, a.move, 0, dealt), onEntry: true, ...((a.physical ? physUntil[0] : specUntil[0]) >= 1 ? { screened: true as const } : {}) });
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
    if (hp[2] <= EPS) return result(true, 0, null);
    if (beaten()) return result(false, 0, null);
    if (hp[0] <= EPS && left.length) enter(0, 0, false);
  }
  /** Il nostro al posto `slot` esce (Regenerator: un terzo) ed entra il membro `to` della panchina (se c'è ancora). */
  const switchOut = (slot: number, to: number): boolean => {
    const coming = left.findIndex(b => b.id === 4 + to);
    if (!F[slot] || hp[slot] <= EPS || coming < 0) return false;
    const leaving = F[slot]!;
    const back = Math.min(1, hp[slot] + (leaving.regen ? REGENERATOR : 0));
    benchHp.set(leaving.id, back);
    away.set(leaving.id, 1 - back);
    const from = left[coming];
    left[coming] = base.fighters[leaving.id]!;
    place(slot, from);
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
    for (const q of f.side === 0 ? [2, 3] : [0, 1]) {
      const t = F[q];
      if (!t || hp[q] <= EPS) continue;
      const st = f.statuses.find(x => x.id !== 'yawn' && (x.kind === 'seed' ? seedN[q] <= 0 : !statused(q)) && t.takes(x.id, x.kind, f.types) > 0);
      if (st) { statusTo[at] = q; statusId[at] = st.id; return q; }
    }
    return -1;
  };
  const turnsN = setup.turns ?? PAIR_TURNS;
  let last = turnsN;
  for (let turn = 1; turn <= last; turn++) {
    clock = turn - 1;
    const roomActive = roomOn && turn >= roomFrom && turn <= roomUntil;
    nowTurn = turn; roomNow = roomActive;
    const odd = turn % 2 === 1;
    // Il cambio al turno 1: esce (Regenerator: un terzo) e entra quello della panchina, che prende i colpi del turno
    let switched = 0;
    /** Il diario: le righe di chi dorme vanno dopo l'apertura del turno (chi muove prima). */
    const pending: DuelEvent[] = [];
    let headed = false;
    const sw = plans[0].swap && (plans[0].swap.turn ?? 1) === turn ? plans[0].swap : undefined;
    if (sw && !sw.pivot && switchOut(sw.slot, sw.to)) switched = 1 << sw.slot;
    for (let at = 0; at < 4; at++) {
      const f = F[at];
      forced[at] = null;
      if (!f || hp[at] <= EPS || (switched & (1 << at))) { kind[at] = K_NONE; continue; }
      const plan = plans[f.side];
      const mateUp = hp[at ^ 1] > EPS;
      // Addormentato: salta il turno
      if (sleep[at] > 0) { sleep[at]--; kind[at] = K_NONE; if (said(at)) pending.push({ kind: 'sleep', side: sideOf(at) }); continue; }
      const muted = turn <= tauntUntil[at];
      if (muted) {
        kind[at] = K_ATTACK;
        noAlly[at] = mateUp && plan.allyHit !== 'hurt';
        continue;
      }
      if (retry[at] !== K_NONE) { kind[at] = retry[at]; retry[at] = K_NONE; continue; }
      const pivotNow = f.side === 0 && sw?.pivot && sw.slot === f.slot && f.pivots;
      if (pivotNow && !f.attacks.some(a => a.pivot)) kind[at] = K_PIVOT;
      else if (pivotNow) { kind[at] = K_ATTACK; forced[at] = f.attacks.find(a => a.pivot)!; noAlly[at] = mateUp; }
      else if (odd && mateUp && shield[at]) kind[at] = K_PROTECT;
      else if (turn === 1 && fakeAimed[at] && f.protects) kind[at] = K_PROTECT;
      else if (turn > 1 && plan.wear === f.slot && wearStatus(at) >= 0) {
        // Logoramento (dal singolo): lo stato a ogni avversario che non ce l'ha ancora
        kind[at] = K_STATUS;
      }
      else if (turn > 1 && f.protects && plan.wear === f.slot && !shielded[at]
        && (f.side === 0 ? [2, 3] : [0, 1]).some(q => F[q] && hp[q] > EPS && (brn[q] > 0 || toxN[q] > 0 || seedN[q] > 0))) kind[at] = K_PROTECT;
      else if (turn === 1 && f.fakeOut && plan.fakeOut?.user === f.slot) {
        kind[at] = K_FAKE;
        const x = (1 - f.side) * 2;
        fakeTo[at] = F[x + plan.fakeOut.on] ? x + plan.fakeOut.on : x;
      } else if (f.redirect && plan.redirect === f.slot) kind[at] = K_REDIRECT;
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
    const drawing = [-1, -1];
    // L'ordine si rifà dopo ogni azione: la velocità cambiata a metà turno (Tailwind) vale subito per chi deve ancora muovere
    /** L'apertura del turno nel diario: chi muove prima e perché, con le velocità di adesso; poi chi dorme. */
    const head = (first: number, prio: number[]) => {
      if (headed || !L) return;
      headed = true;
      const other = first === 0 ? 2 : 0;
      const acts = first >= 0 && kind[other] !== K_NONE && hp[other] > EPS;
      const why = first < 0 || !acts || roomNow ? 'last' as const
        : prio[first] > prio[other] ? (F[first]!.prankster && isStatus(kind[first]) ? 'prankster' as const : 'priority' as const) : 'speed' as const;
      say({ kind: 'turn', n: turn, first: first < 0 ? 'foe' : sideOf(first), why, meSpeed: Math.round(speedOf(0)), foeSpeed: Math.round(speedOf(2)) });
      for (const e of pending) say(e);
    };
    const prio = [0, 0, 0, 0];
    for (;;) {
      let next = -1, np = 0, ns = 0;
      for (let at = 0; at < 4; at++) {
        const k = kind[at];
        if (k === K_NONE || (done & (1 << at)) || hp[at] <= EPS) continue;
        const f = F[at]!;
        const p = prio[at] = k === K_PIVOT ? (f.pivotStatus === 'teleport' ? -6 : f.prankster ? 1 : 0) : k === K_PROTECT ? 4 : k === K_FAKE ? 3 : k === K_REDIRECT ? 2 : k === K_ROOM ? -7 : k === K_TAILWIND || k === K_SCREEN || k === K_FIELD || k === K_SETUP || k === K_TAUNT || k === K_STATUS ? (f.prankster ? 1 : 0) : phazesNow(at) ? -6 : bondsNow(at) ? (f.prankster ? 1 : 0) : attackOf(at)?.priority ?? 0;
        const s = speedOf(at);
        // A pari priorità e velocità muove prima il lato del meta
        if (next < 0 || p > np || (p === np && ((roomActive ? s < ns : s > ns) || (s === ns && f.side === 1 && F[next]!.side === 0)))) { next = at; np = p; ns = s; }
      }
      if (next < 0) break;
      head(next, prio);
      const at = next, f = F[at]!, k = kind[at];
      done |= 1 << at;
      movedNow = done;
      if ((flinched | asleepNow) & (1 << at)) continue;
      const me = said(at), side = sideOf(at);
      /** Il nome della mossa di stato del turno (per le righe del diario). */
      const statusMove = () => k === K_PROTECT ? moveIn(f, id => PROTECT_MOVES.has(id)) : k === K_TAILWIND ? 'Tailwind' : k === K_ROOM ? 'Trick Room'
        : k === K_FIELD ? moveIn(f, id => FIELD_MOVE_IDS.has(id)) : k === K_SETUP ? nameOf(setupBoosts(f.set)?.move ?? '') : k === K_TAUNT ? 'Taunt'
          : k === K_STATUS ? nameOf(statusId[at]) : k === K_REDIRECT ? nameOf(f.redirect ?? '') : k === K_PIVOT ? nameOf(f.pivotStatus ?? '')
            : k === K_SCREEN ? moveIn(f, id => id === 'reflect' || id === 'lightscreen' || id === 'auroraveil') : '';
      // Preso da Taunt prima di muovere in questo turno: la mossa di stato fallisce, e la riprova quando Taunt finisce
      if (isStatus(k) && turn <= tauntUntil[at]) {
        if (me) say({ kind: 'fail', side, move: statusMove() });
        if (k === K_ROOM || k === K_TAILWIND || k === K_SCREEN || k === K_FIELD || k === K_SETUP) retry[at] = k;
        continue;
      }
      if (k === K_PIVOT) {
        // Parting Shot: −1 Attacco e Attacco Speciale al bersaglio prima di uscire; Teleport esce e basta
        const t = hp[want[at]] > EPS ? want[at] : want[at] ^ 1;
        if (f.pivotStatus === 'partingshot' && F[t] && hp[t] > EPS && !(guarded & (1 << t)) && !F[t]!.noDrop) { lowered[t][0] = clampStage(lowered[t][0] - 1); lowered[t][1] = clampStage(lowered[t][1] - 1); }
        if (me) say({ kind: 'field', side, move: statusMove() });
        if (sw) switchOut(at, sw.to);
        continue;
      }
      if (k === K_TAUNT) {
        // Deviato da Follow Me o Rage Powder come ogni mossa a bersaglio singolo
        const by = drawing[1 - f.side];
        const aim = by >= 0 && hp[by] > EPS && !(F[by]!.redirect === 'ragepowder' && f.noPowder) ? by : tauntTo[at];
        const target = hp[aim] > EPS ? aim : aim ^ 1;
        const t = F[target];
        if (!t || hp[target] <= EPS || (guarded & (1 << target)) || t.noTaunt || (f.prankster && pranksterBlocked(t, arena.conditions))) { if (me) say({ kind: 'fail', side, move: 'Taunt' }); continue; }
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
      if (k === K_PROTECT) { guarded |= 1 << at; shielded[at] = true; if (me) say({ kind: 'protect', side, move: statusMove() }); continue; }
      shielded[at] = false;
      if (me && (k === K_REDIRECT || k === K_TAILWIND || k === K_FIELD || k === K_ROOM)) say({ kind: 'field', side, move: statusMove() });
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
        if (me) say({ kind: 'field', side, move: put === 'spec' ? 'Light Screen' : put === 'phys' ? 'Reflect' : statusMove() });
        continue;
      }
      if (k === K_SETUP) { boosted[at] = Math.min(MAX_UPS, boosted[at] + 1); if (me) say({ kind: 'setup', side, move: statusMove() }); continue; }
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
        if (hp[target] <= EPS || (guarded & (1 << target)) || (arena.psychic && F[target]!.grounded)) continue;
        const dealt = dmgP(at, f.attacks.length, target, false) * cutPhys * (roll ? (f.side === 0 ? roll.me : roll.foe) : 1);
        hurt(target, dealt, false, at);
        if (me) say({ kind: 'move', side, move: 'Fake Out', damage: dealt, ...life(), ...rangeOf(at, 'Fake Out', target, dealt), ...(cutPhys < 1 ? { screened: true as const } : {}) });
        if (dealt > EPS && F[target]!.touch > 0 && !f.noTouch) {
          hp[at] -= F[target]!.touch;
          if (me) say(side === 'foe' ? { kind: 'touch', source: touchName(target), foeHp: Math.max(0, hp[2]) } : { kind: 'end', side, source: touchName(target), ...life() });
        }
        if (dealt > EPS && !(done & (1 << target)) && !F[target]!.noFlinch) flinched |= 1 << target;
        if (hp[2] <= EPS) return result(true, turn, f.side === 0 ? f.slot : null);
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
      const threatens = () => !!attack && hp[aimed] > EPS && power(at, attack, aimed, false) >= RECOVERY_PRESSURE;
      if (free && f.heal > 0 && hp[at] < 1 - EPS) {
        const up = [x, y].filter(q => F[q] && hp[q] > EPS);
        const pressing = f.side === 1 || lastOut[at] >= RECOVERY_PRESSURE || threatens() || up.some(q => brn[q] > 0 || toxN[q] > 0);
        if (pressing && up.length && up.every(q => guarded & (1 << q))) { hp[at] = Math.min(1, hp[at] + f.heal); bondedLast[at] = false; if (me) say({ kind: 'heal', side, move: healName(f), ...life() }); continue; }
      }
      if (free && !closes) {
        const risk = danger(at);
        const foesUp = [x, y].filter(q => F[q] && hp[q] > EPS);
        if (f.bond && !bondedLast[at] && risk >= hp[at] - EPS) { bondActive[at] = true; bondedLast[at] = true; if (me) say({ kind: 'bond', side }); continue; }
        // Si potenzia ancora (dal singolo): né lui né il bersaglio fanno all'altro metà della vita in un colpo
        if (plans[f.side].setup === f.slot && f.setup && boosted[at] > 0 && boosted[at] < MAX_UPS && risk < hp[at] / 2
          && (!attack || hp[aimed] <= EPS || power(at, attack, aimed, false) < hp[aimed] / 2)) {
          boosted[at]++; bondedLast[at] = false;
          if (me) say({ kind: 'setup', side, move: nameOf(setupBoosts(f.set)?.move ?? '') });
          continue;
        }
        // I nostri si curano solo se mettono pressione; la minaccia sempre
        const pressing = f.side === 1 || lastOut[at] >= RECOVERY_PRESSURE || threatens() || foesUp.some(q => brn[q] > 0 || toxN[q] > 0);
        // Con quello che il suo attacco gli costa (Rough Skin, Rocky Helmet, contraccolpo, Life Orb), 2026-12-10
        const own = attack && hp[aimed] > EPS ? selfCost(at, attack, aimed) : 0;
        if (f.heal > 0 && pressing && hp[at] < 1 - EPS && hp[at] - own <= risk + EPS && Math.min(1, hp[at] + f.heal) > risk + EPS) {
          hp[at] = Math.min(1, hp[at] + f.heal); bondedLast[at] = false;
          if (me) say({ kind: 'heal', side, move: healName(f), ...life() });
          continue;
        }
        const pumped = f.unaware ? [] : foesUp.filter(q => boosted[q] > 0 || lowered[q][0] > 0 || lowered[q][1] > 0);
        const calm = (q: number) => { boosted[q] = 0; lowered[q] = [Math.min(0, lowered[q][0]), Math.min(0, lowered[q][1])]; };
        if (pumped.length && f.haze === 'haze') {
          for (let q = 0; q < 4; q++) { boosted[q] = 0; lowered[q] = [0, 0]; slowed[q] = 0; guard[q] = [0, 0]; }
          bondedLast[at] = false;
          if (me) say({ kind: 'haze', side, move: 'Haze' });
          continue;
        }
        const phazer = f.haze === 'clearsmog' ? 'clearsmog' : f.phaze;
        const on = pumped.find(q => phazer && !phazeFails(phazer, F[q]!.types) && !(guarded & (1 << q)));
        if (phazer && on !== undefined) { calm(on); bondedLast[at] = false; if (me) say({ kind: 'phaze', side, move: nameOf(phazer) }); continue; }
      }
      bondedLast[at] = false;
      if (!attack) continue;
      const wasLocked = !!locked[at];
      if (f.choice && !(knocked[at] && f.ability !== 'gorillatactics')) locked[at] = attack;
      /** Il colpo su `t`: danno, cali, Rocky Helmet e Rough Skin su chi tocca, Knock Off che toglie lo strumento. */
      const strike = (t: number, many: boolean, screen: number): number => {
        let dealt = power(at, attack, t, many) * screen, zNow = false;
        // La mossa Z una volta sola, se fa più danno (dal singolo): con gli stessi aumenti, cali e stati dell'attacco
        if (f.z && !zUsed[at] && !many && attack.priority <= 0) {
          const base = dmgP(at, attack.idx, t, false, F[t]!.unaware ? 0 : boosted[at]);
          const z = base > EPS ? arena.zdmg(f.id, F[t]!.id) * dealt / base : 0;
          if (z > dealt + EPS) { dealt = z; zUsed[at] = true; zNow = true; }
        }
        bondHit = -1;
        hurt(t, dealt, attack.multi, at);
        if (t === 2 && f.side === 0) dealtFoe += dealt;
        const logs = me && said(t);
        if (logs) {
          say({ kind: 'move', side, move: nameOf(attack.move), damage: dealt, ...life(), ...rangeOf(at, attack.move, t, dealt, zNow), ...(screen < 1 ? { screened: true as const } : {}) });
          if (bondHit >= 0) say({ kind: 'bond', side: sideOf(bondHit), both: true });
        }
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
      const screen = attack.physical ? cutPhys : cutSpec;
      let hit = 0;
      if (attack.spread) {
        const mate = at ^ 1;
        const hitsMate = attack.allAdj && hp[mate] > EPS;
        const many = (hp[x] > EPS ? 1 : 0) + (hp[y] > EPS ? 1 : 0) + (hitsMate ? 1 : 0) > 1;
        const blocked = attack.priority > 0 && arena.psychic;
        if (hp[x] > EPS && !(guarded & (1 << x)) && !(blocked && F[x]!.grounded)) hit = Math.max(hit, strike(x, many, screen));
        if (hp[y] > EPS && !(guarded & (1 << y)) && !(blocked && F[y]!.grounded)) hit = Math.max(hit, strike(y, many, screen));
        if (hitsMate && !(guarded & (1 << mate))) strike(mate, many, 1);
      } else {
        // Sucker Punch deviato su chi non attacca (Follow Me) fallisce
        const fails = attack.ifAttacked && (kind[aimed] !== K_ATTACK || bondsNow(aimed) || (done & (1 << aimed)) !== 0);
        if (!fails && !(guarded & (1 << aimed)) && !(attack.priority > 0 && arena.psychic && F[aimed]!.grounded)) hit = strike(aimed, false, screen);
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
      }
      if (hp[2] <= EPS) return result(true, turn, f.side === 0 ? f.slot : null);
      if (beaten()) return result(false, turn, null);
      // Il pivot esce dopo il colpo: chi entra prende solo i colpi che restano nel turno
      if (sw?.pivot && f.side === 0 && sw.slot === at && attack.pivot) switchOut(at, sw.to);
    }
    // Fine turno: chi ha preso Yawn il turno prima si addormenta (se non ha già uno stato), per 2 turni
    for (let t = 0; t < 4; t++) if (drowsy[t] === turn) { drowsy[t] = -1; if (hp[t] > EPS && !statused(t)) sleep[t] = 2; }
    // Fine turno: la scottatura toglie 1/16 (quanto attecchisce), non con Magic Guard
    // Con un solo PS (Shedinja) ogni danno di stato è un KO, quanto lo stato attecchisce (come nel singolo vecchio)
    if (L && !headed && pending.length) head(-1, prio);
    /** Il diario: chi dei due ha cambiato vita per `source` da `b0` (il nostro) e `b2` (la minaccia). */
    const tickLog = (source: string, b0: number, b2: number) => {
      if (!L) return;
      if (Math.abs(hp[2] - b2) > EPS) say({ kind: 'end', side: 'foe', source, ...life() });
      if (Math.abs(hp[0] - b0) > EPS) say({ kind: 'end', side: 'me', source, ...life() });
    };
    let b0 = hp[0], b2 = hp[2];
    for (let t = 0; t < 4; t++) if (brn[t] > 0 && hp[t] > EPS && !F[t]!.magicGuard) hp[t] -= F[t]!.onePs ? brn[t] : brn[t] / 16;
    tickLog('brn', b0, b2);
    // Fine turno (2026-12-09, come nel singolo): veleno grave che cresce (Poison Heal cura), Leech Seed che passa la vita a
    // chi lo ha messo, poi Leftovers, Grassy Terrain, sabbia, Flame Orb… (lo strumento tolto da Knock Off non cura più)
    for (let t = 0; t < 4; t++) {
      const f = F[t];
      if (!f || hp[t] <= EPS) continue;
      if (!f.magicGuard) {
        b0 = hp[0]; b2 = hp[2];
        if (toxN[t] > 0) { hp[t] += f.poisonHeal ? toxN[t] / 8 : f.onePs ? -toxN[t] : -toxN[t] * toxicTick(toxTurns[t]); toxTurns[t]++; }
        tickLog(f.poisonHeal ? 'Poison Heal' : 'tox', b0, b2);
        b0 = hp[0]; b2 = hp[2];
        if (seedN[t] > 0) {
          const drained = seedN[t] * SEED_TICK;
          hp[t] -= f.onePs ? seedN[t] : drained;
          const by = seedBy[t];
          if (by >= 0 && F[by] && hp[by] > EPS) hp[by] = Math.min(1, hp[by] + drained);
        }
        tickLog('seed', b0, b2);
      }
      const tick = f.passive - (knocked[t] ? f.itemHeal : 0);
      b0 = hp[0]; b2 = hp[2];
      if (hp[t] > EPS) hp[t] = f.onePs && tick < -EPS ? 0 : Math.min(1, hp[t] + tick);
      if (L) tickLog(sustainOf(f.set, field).passiveSources.filter(src => !(knocked[t] && toID(src) === f.item)).join(' + ') || 'passive', b0, b2);
    }
    if (hp[2] <= EPS) return result(true, turn, null);
    if (beaten()) return result(false, turn, null);
    // Fine turno: il meteo e il terreno arrivati alla fine si spengono
    const ended = field.filter(c => fieldEnd[kindOf(c)] <= turn);
    if (ended.length) refresh(field.filter(c => !ended.includes(c)));
    clock = turn;
    // Fine turno: chi è caduto viene sostituito dalla panchina; il nuovo arrivato ha i suoi turni
    for (const p of [0, 1]) if (F[p] && hp[p] <= EPS && left.length) { enter(p, turn, roomOn && turn + 1 >= roomFrom && turn + 1 <= roomUntil); last = Math.max(last, turn + turnsN); }
  }
  return stalled(last);
}

/** Quanto vale un esito per il team (più basso è meglio): fermata, i membri persi; non fermata, 2 più la vita che le resta. */
const worth = (r: ClashResult) => (r.stopped ? r.lost : 2 + r.threatHp);

/** Il piano migliore del team contro il piano del meta che gli fa più male. */
export function clash(setup: ClashSetup): ClashResult {
  const mine = plansOf(setup, 0), foes = plansOf(setup, 1);
  let best: ClashResult | null = null;
  for (const m of mine) {
    let worst: ClashResult | null = null;
    for (const f of foes) {
      const r = playClash(setup, m, f);
      if (!worst || worth(r) > worth(worst)) worst = r;
      // Già peggio del piano migliore trovato: inutile cercare ancora
      if (best && worth(worst) >= worth(best)) break;
    }
    if (!best || worth(worst!) < worth(best)) best = worst!;
  }
  return best!;
}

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
