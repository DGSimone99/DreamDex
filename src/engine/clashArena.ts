import { onForget } from './memory';
import { ownConditions } from './coverage';
import { bestHit, freshHit, SPREAD_SHARE, FIRST_HIT_ABILITIES, hasZMove, orbStatus, setKey, setNumbering, SPREAD_TARGETS, type ClashCondition } from './damage';
import { ONE_USE_SHARE } from './offense';
import { sustainParts } from './sustain';
import { battleAbility, battleSpecies, getMove, toID } from './dex';
import { fieldSpeed } from './duel';
import type { TeamSet } from './sets';
import {
  dropImmune, holdsChoice, holdsSash, ifAttacked, multiHit, NO_INTIMIDATE, NO_STATUS, PROTECT_MOVES, STATUS_MOVES, statusLands, tauntImmune,
  type StatusKind, hitsOf, transformedSet, trueBoosts, moveSelfLoss, PHAZE_MOVES, removableItem, sustainOf, touchOf, touchProof, REGENERATOR,
  REDIRECT_MOVES, RESIST_BERRIES,
} from './clashRules';
import { setupBoosts } from './setupBoosts';
import { enables, grounded } from './synergy';
import type { ClashSetup } from './clashTypes';

/**
 * L'arena di uno scontro del Meta (pairClash.ts): le schede dei lottatori, il campo, le velocità e la tabella dei danni, calcolati
 * una volta e riusati da tutti i piani e da tutti gli scontri con gli stessi Pokémon.
 */

/** Sotto questa soglia due numeri sono uguali. */
const EPS = 1e-9;
/** Quante volte al massimo ci si potenzia (come il singolo). */
export const MAX_UPS = 4;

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
 * alla fine del turno dopo; chi lo prende si addormenta sempre (nel modello nessuno esce per evitarlo).
 */
const STATUS_ORDER: StatusKind[] = ['slp', 'brn', 'par', 'tox', 'seed'];
const statusRank = (id: string, kind: StatusKind) => (id === 'yawn' ? STATUS_ORDER.length : STATUS_ORDER.indexOf(kind));
/** Le mosse di stato del set, dalla preferita; a pari genere la più precisa. */
function statusesOf(moves: string[]): { id: string; kind: StatusKind }[] {
  return moves.filter(id => STATUS_MOVES[id] && STATUS_ORDER.includes(STATUS_MOVES[id].kind))
    .sort((a, b) => statusRank(a, STATUS_MOVES[a].kind) - statusRank(b, STATUS_MOVES[b].kind) || STATUS_MOVES[b].accuracy - STATUS_MOVES[a].accuracy)
    .map(id => ({ id, kind: STATUS_MOVES[id].kind }));
}

const ids = (set: TeamSet) => set.moves.map(m => toID(m));
const typesOf = (set: TeamSet) => [...(battleSpecies(set)?.types ?? [])] as string[];
const abilityOf = (set: TeamSet) => toID(battleAbility(set));

/** Un set con una mossa sola: così bestHit dà il danno di quella mossa (tenuti in memoria, la chiave del calcolo si riusa). */
const singles = new WeakMap<TeamSet, Map<string, TeamSet>>();
export function oneMove(set: TeamSet, move: string): TeamSet {
  let map = singles.get(set);
  if (!map) { map = new Map(); singles.set(set, map); }
  let one = map.get(move);
  if (!one) { one = { ...set, moves: [move] }; map.set(move, one); }
  return one;
}

/** Una mossa d'attacco di uno dei quattro, coi dati che servono a ogni turno. */
export interface Attack { move: string; idx: number; priority: number; spread: boolean; allAdj: boolean; physical: boolean; multi: boolean; ifAttacked: boolean;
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
export interface Fighter {
  /** Il suo posto nelle tabelle dell'Arena (0–3 i quattro di partenza, poi la panchina). */
  id: number;
  at: number; side: 0 | 1; slot: 0 | 1; set: TeamSet;
  /** Le mosse d'attacco (senza Fake Out, che vale solo al primo turno ed è un'azione a parte). */
  attacks: Attack[];
  /** Attaccando può muovere con una priorità diversa da zero (mossa con priorità, Destiny Bond, Whirlwind…): se no non la si cerca. */
  prio: boolean;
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
  fieldMove: ClashCondition | null;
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

/** La scheda di un lottatore senza quello che dipende dal suo posto: si tiene in memoria e si copia in ogni arena. */
type FighterCard = Omit<Fighter, 'id' | 'at' | 'side' | 'slot' | 'atk' | 'spa' | 'noTaunt'>;

/**
 * Il campo e i colpi dei quattro, calcolati una volta per scontro e riusati da tutti i piani. Tabelle a numeri: uno
 * scontro si gioca centinaia di volte (un piano contro l'altro), e ogni turno deve costare pochissimo.
 */
export interface Arena {
  fighters: (Fighter | null)[];
  conditions: ClashCondition[];
  /** Fino a che turno durano il meteo e il terreno di partenza (pairClash.ts li calcola la prima volta). */
  opens?: { weather: number; terrain: number };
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
  variant(conditions: ClashCondition[]): Arena;
  /** Il lottatore numero `id` seduto al posto `p` (0–3): la sua scheda con quel posto, fatta una volta e mai cambiata. */
  seat(id: number, p: number): Fighter;
}

/** Le mosse che mettono ogni meteo e terreno; un portatore finto per ognuno, per la velocità sotto quel campo (fieldSpeed). */
const FIELD_MOVES: Record<ClashCondition, string> = {
  sun: 'Sunny Day', rain: 'Rain Dance', sand: 'Sandstorm', snow: 'Snowscape',
  electricterrain: 'Electric Terrain', psychicterrain: 'Psychic Terrain', grassyterrain: 'Grassy Terrain', mistyterrain: 'Misty Terrain',
  gravity: 'Gravity',
};
const FIELD_CARRIERS = Object.fromEntries(Object.entries(FIELD_MOVES).map(([c, move]) =>
  [c, { species: 'Smeargle', item: '', ability: 'Own Tempo', moves: [move], nature: 'Serious', evs: {} } satisfies TeamSet])) as Record<ClashCondition, TeamSet>;
export const FIELD_MOVE_IDS = new Set(['sunnyday', 'raindance', 'sandstorm', 'snowscape', 'hail', 'chillyreception', 'electricterrain', 'psychicterrain', 'grassyterrain', 'mistyterrain', 'gravity']);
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
export const lastIn = (setup: ClashSetup): number => (setup.mine[1] || setup.foes[1] ? -1 : setup.entry || setup.free ? 0 : 2);

/** Fuori da arenaOf: la scheda resta in memoria, e non deve tenere con sé tutta l'arena in cui è nata. */
const takesOf = (target: Parameters<typeof statusLands>[0], conditions: ClashCondition[]): Fighter['takes'] =>
  (id, kind, userTypes) => statusLands(target, id, kind, userTypes, conditions);

function arenaOf(setup: ClashSetup, fixed?: ClashCondition[]): Arena {
  const sets = [setup.mine[0], setup.mine[1], setup.foes[0], setup.foes[1], ...(setup.bench ?? [])];
  const sideAt = (at: number): 0 | 1 => (at === 2 || at === 3 ? 1 : 0);
  const last = lastIn(setup);
  // Meteo e terreno: solo dei quattro in campo. Nel singolo vince chi è entrato per ultimo (2026-12-10, dal singolo vecchio);
  // in doppio, fra due dello stesso genere, resta quello del più lento (a pari, il nostro)
  const speedAt = (at: number) => (at === last ? -Infinity : fieldSpeed(sets[at]!, [sets[at]!]));
  const keep = (terrain: boolean): ClashCondition[] => {
    let best: ClashCondition | null = null, by = -1;
    for (let at = 0; at < 4; at++) {
      if (!sets[at]) continue;
      for (const condition of ownConditions(sets[at]!)) {
        if (condition.endsWith('terrain') === terrain && (by < 0 || speedAt(at) < speedAt(by))) { best = condition; by = at; }
      }
    }
    return best ? [best] : [];
  };
  // Con `fixed` il campo è dato (cambiato da chi è entrato); chi lo porta, per la velocità (Swift Swim…), è chi ce l'ha di suo
  const conditions = fixed ?? [...keep(false), ...keep(true)];
  // La velocità col campo acceso davvero: chi lo porta è un portatore finto con la sua mossa (FIELD_CARRIERS); le mosse di
  // campo del set stesso non contano finché non le usa
  const carriers = conditions.map(c => FIELD_CARRIERS[c]);
  const grassy = conditions.includes('grassyterrain');
  const build = (plain: TeamSet, side: 0 | 1, copies: boolean): FighterCard => {
    const set = copies ? transformedSet(plain, setup.foes[0]) as TeamSet : plain;
    const moves = ids(set);
    const redirect = moves.find(m => REDIRECT_MOVES.has(m)) as Fighter['redirect'] | undefined;
    const ability = abilityOf(set), item = toID(set.item);
    const onGround = grounded(set) || conditions.includes('gravity');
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
    const bond = moves.includes('destinybond') && !holdsChoice(set), phaze = moves.find(m => PHAZE_MOVES.includes(m)) ?? null;
    const rocks = setup.rocks && side === 0 ? sustainParts(plain, setup.remover ?? null, conditions).rocks : 0;
    return {
      halving: attacks.some(a => a.halves), reacts: item in RESIST_BERRIES || item === 'weaknesspolicy' || item === 'keeberry' || item === 'marangaberry',
      pivotStatus: moves.find(m => m === 'teleport' || m === 'partingshot') ?? null,
      pivots: moves.some(m => m === 'teleport' || m === 'partingshot') || attacks.some(a => a.pivot),
      copies, firstHit: FIRST_HIT_ABILITIES.has(ability) || item === 'airballoon',
      z: hasZMove(set), regen, rocks: rocks > 0 && battleSpecies(set)?.baseStats.hp === 1 ? 1 : rocks,
      statuses: statusesOf(moves),
      // La minaccia con Regenerator esce e rientra: un terzo, come una mossa di recupero (dal singolo)
      heal: side === 1 ? Math.max(sustain.heal, regen ? REGENERATOR : 0) : sustain.heal, passive: sustain.passive, attackLoss: sustain.attackLoss, itemHeal: sustain.itemHeal,
      item, ability, poisonHeal: ability === 'poisonheal', unaware: ability === 'unaware',
      removable: removableItem(set), touch: touchOf(set), noTouch: touchProof(set, false), noTouchPunch: touchProof(set, true),
      afterYou: moves.includes('afteryou'), wide: moves.includes('wideguard'),
      encore: moves.includes('encore') && !holdsChoice(set), sub: moves.includes('substitute') && !holdsChoice(set),
      helping: moves.includes('helpinghand'), coach: moves.includes('coaching'), mend: moves.find(m => MEND_MOVES.has(m)) ?? null,
      bond, haze: moves.find(m => m === 'haze' || m === 'clearsmog') ?? null, phaze, prio: bond || !!phaze || attacks.some(a => a.priority !== 0),
      screen: physical || special ? { physical, special, veil, until: item === 'lightclay' ? 8 : 5 } : null,
      setup: boost && gain + Math.max(0, spe) > 0 ? { atk: boost.boosts.atk ?? 0, spa: boost.boosts.spa ?? 0, def: boost.boosts.def ?? 0, spe } : null,
      guardUp: boost && gain + Math.max(0, spe) > 0 ? { def: truly!.def, spd: truly!.spd } : { def: 0, spd: 0 },
      onePs: battleSpecies(plain)?.baseStats.hp === 1,
      fieldMove: enables(set).find(l => l.condition !== 'trickroom' && toID(l.via) !== ability && !conditions.includes(l.condition))?.condition as ClashCondition | undefined ?? null,
      set, attacks,
      speed: fieldSpeed(withoutFieldMoves(set), carriers),
      protects: moves.some(m => PROTECT_MOVES.has(m)), fakeOut: moves.includes('fakeout'), redirect: redirect ?? null,
      tailwind: moves.includes('tailwind'), trickRoom: moves.includes('trickroom'), prankster: ability === 'prankster',
      taunt: moves.includes('taunt'),
      takes: takesOf({ types: typesOf(set), ability, item, earth: onGround, noStatus: NO_STATUS.has(ability) || !!orbStatus(set) }, conditions),
      types: typesOf(set), guts: ability === 'guts', magicGuard: ability === 'magicguard',
      noDrop: dropImmune(set), contrary: ability === 'contrary',
      spiteful: ability === 'defiant' ? 'atk' : ability === 'competitive' ? 'spa' : null,
      debuff: debuffOf(attacks),
      choice: holdsChoice(set),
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
    const side = sideAt(at);
    const copies = side === 0 && abilityOf(plain) === 'imposter' && !(last === 2 && at === 0);
    const key = `${setNum(plain)}|${copies ? setNum(setup.foes[0]) : '-'}|${fieldKey}|${side}|${side === 0 && setup.rocks ? `r${setup.remover ?? ''}` : ''}`;
    let base = fighterParts.get(key);
    if (!base) {
      base = build(plain, side, copies);
      if (fighterParts.size >= FIGHTER_LIMIT) fighterParts.clear();
      fighterParts.set(key, base);
    }
    const stays = !!setup.duo && side === 1 && base.attacks.some(a => a.spare);
    // Gravity (doppio, 2026-12-26): si mette con la mossa, come il meteo
    const pulls = !!setup.duo && !base.fieldMove && !conditions.includes('gravity') && ids(base.set).includes('gravity');
    return { ...base, ...(pulls ? { fieldMove: 'gravity' as const } : {}), ...(stays ? { attacks: base.attacks.map(a => (a.spare ? { ...a, spare: false } : a)) } : {}), id: at, at, side, slot: (at > 3 ? 0 : at % 2) as 0 | 1, atk: 0, spa: 0, noTaunt: tauntImmune(base.set, at < 4 ? sets[at ^ 1] : null) };
  });
  // Intimidate: all'inizio, sui due avversari. Nel singolo solo quello di chi entra per ultimo: l'altro era già in campo
  for (const f of fighters.slice(0, 4)) {
    if (!f || f.ability !== 'intimidate' || (last >= 0 && f.at !== last)) continue;
    for (const t of fighters.slice(0, 4)) {
      if (!t || t.side === f.side) continue;
      if (NO_INTIMIDATE.has(t.ability)) continue;
      t.atk += t.ability === 'defiant' || t.ability === 'contrary' ? 1 : -1;
      if (t.ability === 'competitive') t.spa += 2;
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
  const condKey = [...conditions].sort().join(',');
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
  const cell = (idx: number, many: boolean, ups: number, full: boolean) => idx * W + ((many ? 1 : 0) * (MAX_UPS + 1) + ups) * 2 + (full ? 1 : 0);
  const dmg = (a: number, idx: number, d: number, many: boolean, ups = 0, fresh = false): number => {
    const table = tableOf(a, d);
    const to = fighters[d]!;
    // L'effetto del primo colpo (Multiscale, Shadow Shield, Air Balloon) vale solo a vita piena (2026-12-09: preciso, non a quota)
    const full = fresh && to.firstHit;
    const i = cell(idx, many, ups, full);
    let value = table[i];
    if (value !== value) {
      const from = fighters[a]!;
      const attack = idx < from.attacks.length ? from.attacks[idx] : null;
      const up = ups > 0 ? from.setup : null;
      const atk = Math.min(6, from.atk + (up?.atk ?? 0) * ups), spa = Math.min(6, from.spa + (up?.spa ?? 0) * ups), def = Math.min(6, (up?.def ?? 0) * ups);
      const boosts = atk || spa || def ? { atk, spa, ...(def ? { def } : {}) } : undefined;
      // La bacca di resistenza vale solo sul primo colpo (2026-12-11): la tabella è senza, lo scontro la applica una volta
      const plain = bare(to.set);
      const target = to.firstHit && !full ? { ...plain, noFirstHit: true } : plain;
      const opts = { conditions, ...(boosts ? { boosts } : {}), ...(full ? { firstHitShare: 1 } : {}) };
      const one = oneMove(from.set, attack?.move ?? 'Fake Out');
      const base = freshHit(one, target, opts)?.expected ?? 0;
      // La Tera del meta: una volta a partita, ONE_USE_SHARE di quello che aggiunge (come nel singolo)
      const tera = setup.tera && from.side === 1 && from.set.teraType ? freshHit(one, target, { ...opts, tera: true })?.expected ?? 0 : base;
      // Wonder Guard: almeno la quota dei set della minaccia che lo toccano
      const reach = setup.wonder && from.side === 1 && to.side === 0 && to.ability === 'wonderguard' ? setup.wonder(from.set, to.set) : 0;
      const fill = (share: number) => {
        const x = base * share + ONE_USE_SHARE * Math.max(0, tera * share - base * share);
        return x < 1 ? Math.max(x, reach) : x;
      };
      // Su più bersagli una mossa ad area fa SPREAD_SHARE del danno: stesso calcolo, si riempiono tutte e due le caselle
      table[cell(idx, false, ups, full)] = fill(1);
      table[cell(idx, true, ups, full)] = fill(attack?.spread ? SPREAD_SHARE : 1);
      value = table[i];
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
    variant: (next: ClashCondition[]) => {
      const key = [...next].sort().join(',');
      if (key === condKey) return self;
      let found = variants.get(key);
      if (!found) { found = arenaOf(setup, next); variants.set(key, found); }
      return found;
    } };
  return self;
}

/** Le schede dei lottatori già fatte (vedi arenaOf), per set, campo, lato e rocce, con un limite. */
const fighterParts = new Map<string, FighterCard>();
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
onForget(() => { fighterParts.clear(); twins.clear(); sharedTables.clear(); });
/** Ogni set col suo numero (dal contenuto): le chiavi delle tabelle restano corte. */
export const setNum = setNumbering(50_000);
/** I quattro in campo, per le chiavi dei piani e delle partite salvate. */
export const fourKey = ({ mine, foes }: ClashSetup) => [...mine, ...foes].map(set => (set ? setNum(set) : '-')).join(',');
const wonderIds = new WeakMap<object, number>();
let wonderNext = 1;
export const wonderId = (w: ClashSetup['wonder']) => {
  if (!w) return 0;
  let id = wonderIds.get(w);
  if (id === undefined) { id = wonderNext++; wonderIds.set(w, id); }
  return id;
};
export const arenaFor = (setup: ClashSetup): Arena => {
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

/** Le mosse che tolgono metà della vita che resta. */
const HALVING = new Set(['ruination', 'superfang', 'naturesmadness']);

/** Le mosse con cui si cura il compagno: Pollen Puff, Heal Pulse e Floral Healing solo lui (metà); Life Dew e Lunar Blessing tutti e due (un quarto). */
const MEND_MOVES = new Set(['pollenpuff', 'healpulse', 'floralhealing', 'lifedew', 'lunarblessing']);

const factsStore = new WeakMap<ClashSetup, OpeningFacts>();
/** I fatti di uno scontro del singolo (tenuti per scontro). */
export function openingFacts(setup: ClashSetup): OpeningFacts {
  let found = factsStore.get(setup);
  if (!found) { found = factsOf(setup); factsStore.set(setup, found); }
  return found;
}
/**
 * Quello che la regia del singolo (singleBreak.ts) sa di un nostro contro la minaccia prima di giocare: rocce, velocità,
 * Regenerator, mossa di recupero, e il colpo migliore della minaccia su di lui a vita piena (quello che prende entrando).
 */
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
