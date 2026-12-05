import { metaThreats } from './attackers';
import { ownConditions } from './coverage';
import { bestHit, hasZMove, orbStatus, setKey, type FieldCondition, type Target } from './damage';
import type { EngineData } from './data';
import { attackSelfLoss, hazardRemover, sustainParts, threatHitsOf } from './defense';
import { battleAbility, battleSpecies, dex, getMove, hasPriorityAttack, toID } from './dex';
import { fieldSpeed } from './duel';
import { hitRules } from './formatRules';
import { conditionsOf } from './offense';
import type { TeamSet } from './sets';
import { setupBoosts } from './setupBoosts';
import { statsEntry } from './stats';
import { effectiveness } from './types';

/**
 * La prova di sfondamento (Meta unico, 2026-11-27). Ogni minaccia del meta entra contro il team: quanti membri porta via
 * prima di cadere? Il primo membro entra su un suo colpo (o mentre lei si potenzia), quelli dopo entrano gratis dopo un
 * KO; l'ordine lo sceglie il team (il migliore). Si contano i membri persi: i KO più la vita persa da chi la chiude.
 * È un modello, non una partita: l'avversario non cambia Pokémon e nessuno prevede le mosse dell'altro.
 */

/** Quanti turni dura al massimo uno scambio. */
export const EXCHANGE_TURNS = 12;
/** Membri persi che valgono zero contro una minaccia (scelta dell'utente, 2026-11-27: l'ordine è già il migliore). */
export const LOST_FOR_ZERO = 2;
/**
 * La franchigia (2026-11-28): fino a un terzo di membro perso contro una minaccia non costa niente. Chi la ferma entra
 * sempre su un colpo e paga le rocce: è il prezzo normale di una risposta buona (anche il miglior team trovato perde zero
 * solo contro 11 minacce su 40). Senza, il Meta aveva il tetto a 86 mentre le altre aree arrivano a 98–100; così il
 * massimo raggiungibile è 95. L'ordine dei team non cambia.
 */
export const LOST_FREE = 1 / 3;
/** Il punteggio contro una minaccia dai membri persi: 100 fino a LOST_FREE, 0 da LOST_FOR_ZERO, in mezzo in linea. */
export const breakScore = (lost: number): number => 100 * (1 - Math.min(1, Math.max(0, lost - LOST_FREE) / (LOST_FOR_ZERO - LOST_FREE)));
/**
 * Il voto contro una minaccia (le strade, 2026-12-01, utente): 70% la media delle giocate con ognuno dei membri già in
 * campo quando lei entra, 20% la seconda strada migliore, 10% la terza. Le altre strade premiano chi ha più risposte (un
 * team con tre strade vale più di uno con una sola). Misurato fuori dal motore (team-tornei/strade-prove.ts): media dei
 * controlli 75,2 → 77,7, meglio su ogni controllo.
 */
export const ROUTE_WEIGHTS = { front: 0.7, second: 0.2, third: 0.1 } as const;
export function routeScore(front: number[], routes: number[]): number {
  const avg = front.length ? front.reduce((acc, lost) => acc + breakScore(lost), 0) / front.length : 0;
  const others = routes.map(breakScore).sort((a, b) => b - a);
  return ROUTE_WEIGHTS.front * avg + ROUTE_WEIGHTS.second * (others[1] ?? 0) + ROUTE_WEIGHTS.third * (others[2] ?? 0);
}
/**
 * Se a fine scambio nessuno dei due è caduto la minaccia è fermata, ma un membro che non le ha tolto niente non la ferma
 * davvero: costa mezzo membro, a scalare fino a zero se le ha tolto tutta la vita che aveva. Valore scelto a mano: sui
 * controlli zero, mezzo e uno danno lo stesso ordine; da rivedere col livello del voto.
 */
export const STALL_COST = 0.5;
/** Regenerator: chi chiude la minaccia recupera un terzo quando esce. */
const REGENERATOR = 1 / 3;
const EPS = 1e-9;

/**
 * Il recupero dei membri dentro lo scambio: la mossa di recupero quando il prossimo colpo manderebbe KO, Leftovers a fine
 * turno. 'pressure' (la regola scelta, 2026-11-28): solo se il membro toglie alla minaccia almeno RECOVERY_PRESSURE della
 * vita a colpo, o le ha messo scottatura o veleno. Un muro del tutto passivo non ferma niente: in partita l'avversario
 * cambia o si potenzia.
 * Misurato sui 205 team da torneo (solo il Meta): senza recupero scala 86%, misti 74%, ma un team stall di sei muri
 * stava sotto tutti i team da torneo; col recupero per tutti scala 79%, misti 68%; con la pressione a un quarto scala 84%,
 * misti 71%, e lo stall sale a 69.
 */
export const RECOVERY_PRESSURE = 0.25;

const WEATHERS: FieldCondition[] = ['sun', 'rain', 'sand', 'snow'];
const isWeather = (c: FieldCondition) => WEATHERS.includes(c);
/**
 * Il campo durante lo scambio (2026-11-29): quello del membro (il suo e quello acceso dai compagni) più quello che la
 * minaccia porta con la sua abilità, dove il membro non ne ha uno dello stesso genere (un meteo e un terreno alla volta).
 * La minaccia è già in campo: il meteo o il terreno di chi entra dopo prende il posto del suo. Prima il campo della
 * minaccia c'era solo nei suoi colpi: Hydro Pump su Charizard-Mega-Y non era dimezzato dal suo sole, e Sucker Punch
 * colpiva Tapu Lele sul suo Psychic Terrain.
 */
const sharedField = (mine: FieldCondition[], theirs: FieldCondition[]): FieldCondition[] =>
  [...mine, ...theirs.filter(c => !mine.some(m => isWeather(m) === isWeather(c)))];
/** Tocca terra: i terreni valgono solo per chi non vola. */
const onGround = (types: string[], ability: string, item: string) => !types.includes('Flying') && ability !== 'levitate' && item !== 'airballoon';

type Stat = 'atk' | 'spa' | 'def' | 'spd' | 'spe';
const STATS: Stat[] = ['atk', 'spa', 'def', 'spd', 'spe'];
type Boosts = Record<Stat, number>;
const noBoosts = (): Boosts => ({ atk: 0, spa: 0, def: 0, spd: 0, spe: 0 });
const stage = (n: number) => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));
const clamp = (n: number) => Math.max(-6, Math.min(6, n));
const addBoosts = (to: Boosts, add: Partial<Boosts>) => { for (const k of STATS) to[k] = clamp(to[k] + (add[k] ?? 0)); };

/** Gli aumenti veri di una mossa di setup, su tutte le statistiche. */
function boostsOf(name: string): Partial<Boosts> {
  const move = getMove(name);
  if (!move) return {};
  if (move.id === 'bellydrum') return { atk: 6 };
  if (move.id === 'curse') return { atk: 1, def: 1, spe: -1 };
  if (move.id === 'tidyup') return { atk: 1, spe: 1 };
  return (move.boosts ?? {}) as Partial<Boosts>;
}

type StatusKind = 'brn' | 'par' | 'tox' | 'slp' | 'seed';
const STATUS_MOVES: Record<string, { kind: StatusKind; accuracy: number }> = {
  willowisp: { kind: 'brn', accuracy: 0.85 }, thunderwave: { kind: 'par', accuracy: 0.9 }, glare: { kind: 'par', accuracy: 1 },
  nuzzle: { kind: 'par', accuracy: 1 }, stunspore: { kind: 'par', accuracy: 0.75 }, toxic: { kind: 'tox', accuracy: 0.9 },
  spore: { kind: 'slp', accuracy: 1 }, sleeppowder: { kind: 'slp', accuracy: 0.75 }, hypnosis: { kind: 'slp', accuracy: 0.6 }, yawn: { kind: 'slp', accuracy: 1 },
  leechseed: { kind: 'seed', accuracy: 0.9 },
};
/** Mosse con cui la minaccia si protegge un turno sì e uno no mentre veleno, scottatura o Leech Seed lavorano. */
const PROTECT_MOVES = new Set(['protect', 'detect', 'spikyshield', 'banefulbunker', 'silktrap', 'burningbulwark']);
const NO_STATUS = new Set(['goodasgold', 'magicbounce', 'purifyingsalt', 'comatose', 'guts', 'quickfeet', 'marvelscale', 'poisonheal', 'naturalcure', 'shedskin']);
const NO_INTIMIDATE = new Set(['clearbody', 'whitesmoke', 'fullmetalbody', 'hypercutter', 'innerfocus', 'owntempo', 'oblivious', 'scrappy', 'guarddog', 'mirrorarmor']);
const PHAZE = ['roar', 'whirlwind', 'dragontail', 'circlethrow'];

interface MoveFacts { category: string; id: string; contact: boolean; punch: boolean; hits: number }
function moveFacts(name: string): MoveFacts {
  const move = getMove(name);
  const multi = move?.multihit;
  return { category: move?.category ?? 'Physical', id: move?.id ?? '', contact: !!move?.flags.contact, punch: !!move?.flags.punch, hits: Array.isArray(multi) ? 3 : multi ?? 1 };
}

/** Quello che serve sapere di una minaccia. */
interface Threat {
  set: TeamSet; species: string; speed: number; conditions: FieldCondition[]; setup: Partial<Boosts> | null; choice: boolean;
  types: string[]; ability: string; item: string; removable: boolean; itemHeal: number; heal: number; passive: number; attackLoss: number;
  noStatus: boolean; magicGuard: boolean; guts: boolean; unaware: boolean;
  /** Tocca terra (per i terreni). */
  earth: boolean;
  /** Ha una mossa d'attacco con priorità. */
  priority: boolean;
  /** Gli stati che mette (Toxic, Will-O-Wisp, Thunder Wave, Leech Seed) e se ha Protect: il modo in cui un muro logora. */
  status: { id: string; kind: StatusKind }[];
  protect: boolean;
  /** I nomi delle mosse di potenziamento, cura e Protect (per il diario dello scontro). */
  setupMove: string; healMove: string; protectMove: string;
  /** Da dove arriva quello che recupera o perde a fine turno (strumento, abilità, campo, sabbia), per il diario. */
  passiveSources: string[];
}
const threatCache = new Map<string, Threat>();
function threatOf(set: TeamSet): Threat {
  const key = setKey(set);
  const cached = threatCache.get(key);
  if (cached) return cached;
  const ability = toID(battleAbility(set));
  const item = toID(set.item);
  const types = [...(battleSpecies(set)?.types ?? [])] as string[];
  const setup = setupBoosts(set);
  // Recupero e perdite della minaccia: la mossa che cura, quello che cura o toglie ogni turno, quello che costa ogni attacco
  const parts = sustainParts(set, 1, null, ownConditions(set));
  let heal = 0, passive = 0, attackLoss = 0, healMove = '';
  const passiveSources: string[] = [];
  for (const gain of parts.gains) {
    const move = set.moves.includes(gain.source) ? getMove(gain.source) : null;
    if (move && move.category === 'Status') { heal = gain.heal; healMove = move.name; }
    else if (!move && toID(gain.source) !== 'regenerator') { passive += gain.heal; passiveSources.push(gain.source); }
  }
  // Life Orb costa a ogni attacco; contraccolpo e mosse che assorbono contano solo con la mossa usata (attackSelfLoss)
  for (const loss of parts.losses) {
    const id = toID(loss.source);
    if (id === 'lifeorb') attackLoss += loss.loss; else if (!set.moves.some(m => toID(m) === id)) { passive -= loss.loss; passiveSources.push(loss.source); }
  }
  const data = dex.items.get(item);
  // Knock Off non toglie megapietre, cristalli Z e strumenti legati al Pokémon
  const removable = !!item && ability !== 'stickyhold' && !data.megaStone && !data.zMove && !data.forcedForme && !data.itemUser?.length && !data.onPlate && !data.onMemory && !data.onDrive;
  const threat: Threat = {
    set, species: set.species, speed: fieldSpeed(set, [set]), conditions: ownConditions(set), setup: setup ? boostsOf(setup.move) : null,
    choice: ['choiceband', 'choicespecs', 'choicescarf'].includes(item) || ability === 'gorillatactics',
    // Regenerator: uscire e rientrare ridà un terzo, e costa alla minaccia il turno come una mossa di recupero
    types, ability, item, removable, itemHeal: item === 'leftovers' || item === 'blacksludge' ? 0.0625 : 0, heal: Math.max(heal, ability === 'regenerator' ? REGENERATOR : 0), passive, attackLoss,
    noStatus: NO_STATUS.has(ability) || !!orbStatus(set), magicGuard: ability === 'magicguard', guts: ability === 'guts', unaware: ability === 'unaware',
    priority: hasPriorityAttack(set),
    status: set.moves.map(m => toID(m)).filter(id => STATUS_MOVES[id] && STATUS_MOVES[id].kind !== 'slp').map(id => ({ id, kind: STATUS_MOVES[id].kind })),
    protect: set.moves.some(m => PROTECT_MOVES.has(toID(m))),
    setupMove: setup?.move ?? '', healMove: healMove || (ability === 'regenerator' ? 'Regenerator' : ''), passiveSources,
    protectMove: getMove(set.moves.find(m => PROTECT_MOVES.has(toID(m))) ?? '')?.name ?? '',
    earth: onGround(types, ability, item),
  };
  threatCache.set(key, threat);
  return threat;
}

/** Chi riceve uno stato: tipi, abilità, strumento, e se è immune agli stati in blocco. */
interface StatusTarget { types: string[]; ability: string; item: string; noStatus: boolean; earth: boolean }
/** Con che forza attecchisce lo stato sul bersaglio (0 = immune; sotto 1 la precisione della mossa). */
function statusLands(target: StatusTarget, moveId: string, kind: StatusKind, userTypes: string[], field: FieldCondition[] = []): number {
  const types = target.types;
  // I terreni proteggono chi tocca terra: Misty da ogni stato, Electric dal sonno
  if (target.earth && kind !== 'seed' && (field.includes('mistyterrain') || (kind === 'slp' && field.includes('electricterrain')))) return 0;
  if (kind === 'seed') return types.includes('Grass') || target.ability === 'magicbounce' || target.ability === 'goodasgold' ? 0 : STATUS_MOVES[moveId].accuracy;
  if (target.noStatus) return 0;
  if (kind === 'brn' && (types.includes('Fire') || ['waterveil', 'waterbubble', 'thermalexchange'].includes(target.ability))) return 0;
  if (kind === 'par' && (types.includes('Electric') || target.ability === 'limber')) return 0;
  if ((moveId === 'thunderwave' || moveId === 'nuzzle') && (types.includes('Ground') || ['voltabsorb', 'lightningrod', 'motordrive'].includes(target.ability))) return 0;
  if (kind === 'tox' && (types.includes('Poison') || types.includes('Steel') || target.ability === 'immunity')) return 0;
  if (kind === 'slp' && ['insomnia', 'vitalspirit', 'sweetveil'].includes(target.ability)) return 0;
  if (['spore', 'sleeppowder', 'stunspore'].includes(moveId) && (types.includes('Grass') || target.ability === 'overcoat' || target.item === 'safetygoggles')) return 0;
  return moveId === 'toxic' && userTypes.includes('Poison') ? 1 : STATUS_MOVES[moveId].accuracy;
}

/** Quello che serve sapere di un membro, nel suo team. */
interface Member {
  set: TeamSet; team: TeamSet[]; key: string; conditions: FieldCondition[]; speed: number; setup: Partial<Boosts> | null; regen: number; rocks: number;
  status: { id: string; kind: StatusKind }[]; haze: string | null; phaze: string | null; taunt: boolean; prankster: boolean; unaware: boolean;
  priority: boolean; types: string[]; intimidate: boolean; touch: number; knock: boolean;
  /** Ha Destiny Bond (2026-12-03): se cade per un colpo della minaccia mentre è attivo, la porta giù con sé. */
  destinyBond: boolean;
  /** Ditto con Imposter trasformato nella minaccia (2026-12-03): la specie in cui si è trasformato; copia i suoi aumenti entrando. */
  transformed?: string;
  /** Ha una mossa Z (il cristallo del tipo di una sua mossa). */
  z: boolean;
  /** Ha uno strumento Scelta: nello scambio resta su una mossa. */
  choice: boolean;
  bodyPress: boolean;
  /** Ha una mossa di recupero (Recover, Roost, Soft-Boiled…). */
  heals: boolean;
  ability: string; item: string; noStatus: boolean; magicGuard: boolean; guts: boolean; poisonHeal: boolean;
  /** Tocca terra, e i compagni il cui campo è acceso (per la velocità della minaccia sotto quel campo). */
  earth: boolean; fieldSets: TeamSet[];
  /** Quanto ridà la sua mossa di recupero e quanto recupera a fine turno (Leftovers, Black Sludge, Grassy Terrain). */
  heal: number; passive: number;
  /** Ha un solo PS (Shedinja): qualsiasi danno lo manda KO, anche rocce, veleno, scottatura e Leech Seed. */
  onePs: boolean;
  /** I nomi delle mosse di potenziamento e di cura (per il diario dello scontro). */
  setupMove: string; healMove: string;
  /** Da dove arriva quello che recupera a fine turno (strumento, abilità, Grassy Terrain), per il diario. */
  passiveSources: string[];
}
/** `field`: i compagni il cui meteo o campo è acceso mentre il membro combatte (col membro stesso); il resto viene dal team intero. */
function memberOf(set: TeamSet, team: TeamSet[], field: TeamSet[] = team): Member {
  const ability = toID(battleAbility(set));
  const ids = set.moves.map(m => toID(m));
  const teamField = [...new Set(field.flatMap(m => ownConditions(m)))];
  const parts = sustainParts(set, 1, hazardRemover(team), teamField);
  const setup = setupBoosts(set);
  const conditions = conditionsOf(set, field).all;
  const speed = fieldSpeed(set, field);
  const regen = ability === 'regenerator' ? REGENERATOR : 0;
  let heal = 0, passive = 0, healMove = '';
  const passiveSources: string[] = [];
  for (const gain of parts.gains) {
    const move = set.moves.includes(gain.source) ? getMove(gain.source) : null;
    if (move && move.category === 'Status') { heal = gain.heal; healMove = move.name; }
    else if (!move && toID(gain.source) !== 'regenerator') { passive += gain.heal; passiveSources.push(gain.source); }
  }
  // Un solo PS: la quota di vita non basta, ogni danno è un KO
  const onePs = battleSpecies(set)?.baseStats.hp === 1;
  return {
    set, team, conditions, speed, regen, earth: onGround([...(battleSpecies(set)?.types ?? [])] as string[], ability, toID(set.item)), fieldSets: field, rocks: onePs && parts.rocks > 0 ? 1 : parts.rocks, heal, passive, onePs,
    z: hasZMove(set), choice: toID(set.item).startsWith('choice') || ability === 'gorillatactics', bodyPress: ids.includes('bodypress'),
    ability, item: toID(set.item), noStatus: NO_STATUS.has(ability) || !!orbStatus(set), magicGuard: ability === 'magicguard', guts: ability === 'guts', poisonHeal: ability === 'poisonheal',
    heals: parts.gains.some(g => set.moves.includes(g.source) && getMove(g.source)?.category === 'Status'), key: `${setKey(set)}|${conditions.join(',')}|${speed}|${parts.rocks}`,
    setup: setup ? boostsOf(setup.move) : null, setupMove: setup?.move ?? '', healMove, passiveSources,
    status: ids.filter(id => STATUS_MOVES[id]).map(id => ({ id, kind: STATUS_MOVES[id].kind })),
    haze: ids.find(id => id === 'haze' || id === 'clearsmog') ?? null, phaze: ids.find(id => PHAZE.includes(id)) ?? null,
    taunt: ids.includes('taunt'), destinyBond: ids.includes('destinybond') && !(toID(set.item).startsWith('choice') || ability === 'gorillatactics'), prankster: ability === 'prankster', unaware: ability === 'unaware', priority: hasPriorityAttack(set),
    types: [...(battleSpecies(set)?.types ?? [])] as string[], intimidate: ability === 'intimidate',
    touch: (toID(set.item) === 'rockyhelmet' ? 1 / 6 : 0) + (ability === 'roughskin' || ability === 'ironbarbs' ? 1 / 8 : 0), knock: ids.includes('knockoff'),
  };
}

interface MemberHit { x: number; move: string; category: string; self: Partial<Boosts> | undefined }
type ThreatHit = MoveFacts & { x: number };
/** Un membro contro una minaccia: i colpi dell'uno sull'altra, calcolati una volta sola. */
interface Pair {
  member: Member; threat: Threat;
  /** Il colpo migliore della minaccia sul membro (quota dei PS) e la sua mossa: lo stesso numero della Difesa. */
  incoming: number; incomingMove: string;
  /** Il campo dello scambio (sharedField) e le velocità dei due sotto quel campo. */
  conditions: FieldCondition[]; memberSpeed: number; threatSpeed: number;
  /** Schermi, primo colpo, Tera e Z: il rapporto fra quel numero e il colpo nudo, da applicare alle altre mosse della minaccia (calcolato solo se serve). */
  factor: number | null;
  hits: Map<number, MemberHit>; locked: Map<string, ThreatHit>; priority: ThreatHit | null | undefined; duels: Map<string, Outcome>;
}
const PAIR_LIMIT = 60000;
const pairs = new Map<string, Pair>();
function pairOf(member: Member, threat: Threat, incoming: number, incomingMove: string): Pair {
  const key = `${member.key}|${setKey(threat.set)}|${incoming}|${incomingMove}`;
  let pair = pairs.get(key);
  if (!pair) {
    if (pairs.size >= PAIR_LIMIT) pairs.clear();
    const conditions = sharedField(member.conditions, threat.conditions);
    // Il campo dell'altro cambia la velocità di chi lo sfrutta (Chlorophyll col sole della minaccia, Swift Swim con la pioggia del team)
    const memberSpeed = conditions.length > member.conditions.length && threat.conditions.every(c => conditions.includes(c)) ? fieldSpeed(member.set, [...member.fieldSets, threat.set]) : member.speed;
    const threatSpeed = member.conditions.length ? fieldSpeed(threat.set, [threat.set, ...member.fieldSets]) : threat.speed;
    pair = { member, threat, incoming, incomingMove, conditions, memberSpeed, threatSpeed, factor: null, hits: new Map(), locked: new Map(), priority: undefined, duels: new Map() };
    pairs.set(key, pair);
  }
  return pair;
}
function factorOf(pair: Pair): number {
  if (pair.factor === null) {
    const raw = bestHit(pair.threat.set, pair.member.set, { conditions: pair.conditions, incoming: true })?.expected ?? 0;
    pair.factor = raw > 0 ? pair.incoming / raw : 1;
  }
  return pair.factor;
}
type HitKind = 'best' | 'priority' | 'z' | 'knock' | 'noKnock';
const KIND_CODE: Record<HitKind, number> = { best: 0, priority: 1, z: 2, knock: 3, noKnock: 4 };
/** Il colpo del membro sulla minaccia coi suoi aumenti: il migliore, il prioritario, con la mossa Z, solo Knock Off, o senza Knock Off. */
function memberHit(pair: Pair, given: Boosts, kind: HitKind): MemberHit {
  // La Difesa del membro cambia il suo danno solo con Body Press: senza, un calo di Difesa (Close Combat) non rifà il calcolo
  const b = pair.member.bodyPress || given.def === 0 ? given : { ...given, def: 0 };
  const key = ((((b.atk + 6) * 13 + (b.spa + 6)) * 13 + (b.def + 6)) * 5) + KIND_CODE[kind];
  let hit = pair.hits.get(key);
  if (!hit) {
    const { member, threat } = pair;
    const attacker = kind === 'knock' ? { ...member.set, moves: ['Knock Off'] }
      : kind === 'noKnock' ? { ...member.set, moves: member.set.moves.filter(m => toID(m) !== 'knockoff') } : member.set;
    const result = bestHit(attacker, threat.set, {
      // Senza aumenti le stesse opzioni dell'Offesa: il calcolo già fatto si riusa
      conditions: pair.conditions, ...(b.atk || b.spa || b.def ? { boosts: { atk: b.atk, spa: b.spa, def: b.def } } : {}),
      ...(kind === 'priority' ? { priorityOnly: true } : {}), ...(kind === 'z' ? { z: true } : {}),
    });
    const move = result ? getMove(result.move) : null;
    hit = { x: result?.expected ?? 0, move: result?.move ?? '', category: move?.category ?? 'Physical', self: kind === 'z' ? undefined : (move?.self?.boosts as Partial<Boosts> | undefined) };
    pair.hits.set(key, hit);
  }
  return hit;
}
/** La priorità di una mossa prioritaria: almeno +1 (Grassy Glide l'ha solo sul suo campo, come la sceglie bestHit). */
const priorityOf = (move: string) => Math.max(1, getMove(move)?.priority ?? 1);
/** Il colpo della minaccia con una mossa precisa (bloccata dalla Choice). */
function lockedHit(pair: Pair, move: string): ThreatHit {
  let hit = pair.locked.get(move);
  if (!hit) {
    const result = bestHit({ ...pair.threat.set, moves: [move] }, pair.member.set, { conditions: pair.conditions, incoming: true });
    hit = { x: factorOf(pair) * (result?.expected ?? 0), ...moveFacts(move) };
    pair.locked.set(move, hit);
  }
  return hit;
}
/** Il colpo prioritario della minaccia, o null. */
function priorityHit(pair: Pair): ThreatHit | null {
  if (!pair.threat.priority) return null;
  if (pair.priority === undefined) {
    const result = bestHit(pair.threat.set, pair.member.set, { conditions: pair.conditions, incoming: true, priorityOnly: true });
    pair.priority = result && result.expected > 0 ? { x: factorOf(pair) * result.expected, ...moveFacts(result.move) } : null;
  }
  return pair.priority;
}

/** Lo stato della minaccia: resta fra un membro e l'altro (non esce mai dal campo). */
export interface ThreatState {
  hp: number; boosts: Boosts; brn: number; par: number; tox: number; toxTurns: number; sleep: number;
  /** La mossa su cui la blocca la Choice. */
  lock: string | null; setups: number; taunted: number;
  /** Ha perso lo strumento (Knock Off). */
  knocked: boolean;
}
const freshThreat = (hp: number): ThreatState => ({ hp, boosts: noBoosts(), brn: 0, par: 0, tox: 0, toxTurns: 0, sleep: 0, lock: null, setups: 0, taunted: 0, knocked: false });
const stateKey = (s: ThreatState) => `${s.hp.toFixed(4)},${s.boosts.atk},${s.boosts.spa},${s.boosts.def},${s.boosts.spd},${s.boosts.spe},${s.brn},${s.par},${s.tox},${s.toxTurns},${s.sleep},${s.lock},${s.setups},${s.knocked ? 1 : 0},${s.taunted}`;

/** Come finisce uno scambio: il membro la chiude, cade, o nessuno dei due (né `kills` né `dies`). */
export interface Outcome {
  kills: boolean; dies: boolean;
  /** Vita tolta alla minaccia coi colpi, vita rimasta al membro. */
  dealt: number; hp: number;
  /**
   * Quota della vita che la minaccia aveva e che ha perso nello scambio (anche per stati e contraccolpi). Zero se la minaccia
   * ha una mossa di recupero: la sua vita va su e giù, e se in tutti i turni non è caduta il team non la sta buttando giù.
   */
  progress: number;
  state: ThreatState;
}
/** Il piano del membro: cosa fa al primo turno (poi attacca) e se usa solo la priorità. */
type Plan = { first: 'attack' | 'setup' | 'taunt' | 'knock' | { id: string; kind: StatusKind }; priority: boolean };
/**
 * Il piano della minaccia: 0 colpisce sempre; 1 apre potenziandosi (il primo membro entra illeso e agisce nello stesso turno); 2 si potenzia anche dopo, contro
 * chi non riesce a mandare KO in due colpi e non la sta per chiudere; 3 logora: mette il suo stato a ogni membro che
 * entra (Toxic, scottatura, paralisi, Leech Seed) e, se ha Protect, si protegge un turno sì e uno no mentre lo stato lavora.
 */
export type ThreatPlan = 0 | 1 | 2 | 3;

/** Chi agisce nel diario: il membro del team o la minaccia. */
export type DuelSide = 'me' | 'foe';
/**
 * Un evento del diario di uno scontro (solo per la scheda Meta, mai nel voto). `meHp`/`foeHp`: la vita (0–1) del membro
 * e della minaccia dopo l'evento; `side` di `move` è chi colpisce; i nomi delle mosse sono quelli inglesi dei set.
 */
export type DuelEvent =
  | { kind: 'enter'; rocks: number; meHp: number; foeHp: number }
  | { kind: 'turn'; n: number; first: DuelSide; why: 'speed' | 'priority' | 'prankster' | 'last'; meSpeed?: number; foeSpeed?: number }
  | { kind: 'move'; side: DuelSide; move: string; damage: number; meHp: number; foeHp: number; onEntry?: true; screened?: true } & HitRange
  | { kind: 'setup'; side: DuelSide; move: string }
  | { kind: 'field'; side: DuelSide; move: string }
  | { kind: 'status'; side: DuelSide; move: string; status: StatusKind }
  | { kind: 'heal'; side: DuelSide; move: string; meHp: number; foeHp: number }
  | { kind: 'protect' | 'taunt' | 'haze' | 'phaze' | 'knock'; side: DuelSide; move: string }
  | { kind: 'lock'; move: string }
  | { kind: 'touch'; source: string; foeHp: number }
  | { kind: 'end'; side: DuelSide; source: string; meHp: number; foeHp: number }
  | { kind: 'sleep'; side: DuelSide }
  | { kind: 'fail'; side: DuelSide; move: string }
  /** Destiny Bond (2026-12-03): usato (`both` assente) o andato a segno, i due cadono insieme (`both`). */
  | { kind: 'bond'; side: DuelSide; both?: true }
  /** Imposter (2026-12-03): il membro si trasforma nella minaccia entrando. */
  | { kind: 'transform'; species: string; boosts?: Boosts }
  | { kind: 'out' };
/**
 * Il danno di un colpo da tiro minimo a tiro massimo (quota dei PS, come nella Matchup) quando colpisce, e la precisione
 * se è sotto 100 (2026-12-02, utente). Solo nel diario: il voto usa il danno medio, `damage`, che ha dentro la precisione.
 */
export interface HitRange { min?: number; max?: number; acc?: number }
/** Il range di `damage` (il danno medio del diario) con la mossa `move` di `attacker` su `defender`. */
function hitRange(attacker: TeamSet, defender: TeamSet, move: string, damage: number, conditions: FieldCondition[], incoming: boolean): HitRange {
  if (damage <= 0 || !move) return {};
  const raw = bestHit({ ...attacker, moves: [move] }, defender, { conditions, ...(incoming ? { incoming: true } : {}) });
  if (!raw || raw.expected <= 0 || raw.max <= 0) return {};
  return { min: damage * raw.min / raw.expected, max: damage * raw.max / raw.expected, ...(raw.accuracy ? { acc: raw.accuracy } : {}) };
}
/** Il diario di uno scontro: gli eventi, il campo acceso, le velocità dei due sotto quel campo, Regenerator del membro. */
export interface DuelLog { events: DuelEvent[]; conditions: FieldCondition[]; meSpeed: number; foeSpeed: number; regen: number }
const moveName = (id: string) => getMove(id)?.name ?? id;

/**
 * Lo scambio fra un membro e una minaccia. `switchIn`: il membro entra mentre la minaccia agisce (colpisce o, con
 * `setupOnSwitch`, si potenzia); altrimenti entra gratis dopo un KO. A ogni turno agiscono tutti e due, prima il più
 * veloce (a pari velocità la minaccia); una mossa con priorità va prima.
 */
/**
 * I roll del danno rispetto alla media (1: il danno medio). Il voto usa sempre il danno medio: coi roll (9 mondi, media)
 * la separazione passava da 73,6 a 73,9 con 9 volte il calcolo (2026-12-02, team-tornei/roll-prove.ts, utente: niente).
 * Servono solo a rollRisk.
 */
interface Roll { me: number; foe: number }
const MEAN_ROLL: Roll = { me: 1, foe: 1 };
function exchange(pair: Pair, start: ThreatState, switchIn: boolean, setupOnSwitch: boolean, threatPlan: ThreatPlan, plan: Plan, hpStart: number, log?: DuelEvent[], screened = false, roll: Roll = MEAN_ROLL): Outcome {
  const { member: m, threat: t } = pair;
  const ts: ThreatState = { ...start, boosts: { ...start.boosts } };
  // Ditto trasformato copia gli aumenti che la minaccia ha quando entra
  const b = m.transformed ? { ...start.boosts } : noBoosts();
  let hp = hpStart - m.rocks, dealt = 0, zUsed = false;
  // Il diario (solo se chiesto: `log` assente nel voto). La vita dei due dopo ogni evento
  const life = () => ({ meHp: Math.max(0, hp), foeHp: Math.max(0, ts.hp) });
  log?.push({ kind: 'enter', rocks: m.rocks, ...life() });
  if (m.transformed) log?.push({ kind: 'transform', species: m.transformed, ...(Object.values(b).some(v => v !== 0) ? { boosts: { ...b } } : {}) });
  // Gli stati che la minaccia mette al membro (forza 0–1, come la precisione della mossa)
  const own = { brn: 0, par: 0, tox: 0, toxTurns: 0, seed: 0 };
  let lastProtect = false;
  // Destiny Bond: attivo dalla sua mossa alla prossima azione del membro; due volte di fila fallisce
  let bondActive = false, bondedLast = false;
  const target: StatusTarget = { types: m.types, ability: m.ability, item: m.item, noStatus: m.noStatus, earth: m.earth };
  // Psychic Terrain ferma le mosse con priorità su chi tocca terra: anche quelle di stato di Prankster
  const pranksterFails = m.prankster && (t.types.includes('Dark') || (t.earth && pair.conditions.includes('psychicterrain')));
  /** Lo stato che la minaccia può mettere adesso al membro, o null. */
  const threatStatus = () => t.status.map(st => ({ st, lands: statusLands(target, st.id, st.kind, t.types, pair.conditions) }))
    .find(x => x.lands > 0 && (x.st.kind === 'seed' ? !own.seed : !own.brn && !own.par && !own.tox)) ?? null;
  const applyThreatStatus = (): boolean => {
    const found = threatStatus();
    if (!found) return false;
    if (found.st.kind === 'seed') own.seed = found.lands;
    else if (found.st.kind === 'brn') own.brn = found.lands;
    else if (found.st.kind === 'par') own.par = found.lands;
    else { own.tox = found.lands; own.toxTurns = 1; }
    log?.push({ kind: 'status', side: 'foe', move: moveName(found.st.id), status: found.st.kind });
    return true;
  };
  const done = (kills: boolean, dies: boolean): Outcome =>
    ({ kills, dies, dealt, hp: Math.max(0, hp), state: ts, progress: t.heal > 0 ? 0 : Math.min(1, Math.max(0, (start.hp - ts.hp) / start.hp)) });
  if (hp <= EPS) return done(false, true);
  if (m.intimidate && !NO_INTIMIDATE.has(t.ability)) {
    ts.boosts.atk = clamp(ts.boosts.atk + (t.ability === 'defiant' || t.ability === 'contrary' ? 1 : -1));
    if (t.ability === 'competitive') ts.boosts.spa = clamp(ts.boosts.spa + 2);
  }
  /** Il danno di una mossa della minaccia adesso: aumenti, strumento tolto, scottatura, paralisi, difese del membro. */
  const scaled = (hit: { x: number; category: string; id: string }): number => {
    const boost = hit.id === 'bodypress' ? ts.boosts.def : hit.category === 'Special' ? ts.boosts.spa : ts.boosts.atk;
    let v = hit.x * roll.foe * (m.unaware ? 1 : stage(boost));
    if (ts.knocked) v /= t.item === 'choiceband' && hit.category === 'Physical' ? 1.5 : t.item === 'choicespecs' && hit.category === 'Special' ? 1.5 : t.item === 'lifeorb' ? 1.3 : 1;
    if (hit.category === 'Physical' && !t.guts) v *= 1 - 0.5 * ts.brn;
    v *= 1 - 0.25 * ts.par;
    if (!t.unaware) v /= stage(hit.category === 'Special' ? b.spd : b.def);
    return v;
  };
  const mainMove = (): ThreatHit => (ts.lock && !ts.knocked ? lockedHit(pair, ts.lock) : { x: pair.incoming, ...moveFacts(pair.incomingMove) });
  const mainHit = () => scaled(mainMove());
  const priorityNow = () => {
    const q = priorityHit(pair);
    return !q || (ts.lock && toID(ts.lock) !== q.id) ? 0 : scaled(q);
  };
  const threatAttacks = (usePriority: boolean, onEntry = false): string => {
    const used = usePriority ? priorityHit(pair)! : mainMove();
    const damage = scaled(used);
    hp -= damage;
    if (log) {
      const name = moveName(used.id) || pair.incomingMove;
      log.push({ kind: 'move', side: 'foe', move: name, damage, ...life(), ...hitRange(t.set, m.set, name, damage, pair.conditions, true), ...(onEntry ? { onEntry: true as const } : {}),
        ...(screened && toID(name) === toID(pair.incomingMove) ? { screened: true as const } : {}) });
    }
    if (m.touch > 0 && !t.magicGuard && t.item !== 'protectivepads' && t.ability !== 'longreach' && used.contact && !(used.punch && t.item === 'punchingglove')) {
      ts.hp -= m.touch * used.hits;
      log?.push({ kind: 'touch', source: m.item === 'rockyhelmet' ? 'Rocky Helmet' : dex.abilities.get(m.ability).name, foeHp: Math.max(0, ts.hp) });
    }
    if (t.choice && !ts.lock && !(ts.knocked && t.ability !== 'gorillatactics')) {
      ts.lock = usePriority ? getMove(used.id)?.name ?? pair.incomingMove : pair.incomingMove;
      log?.push({ kind: 'lock', move: ts.lock });
    }
    // La mossa usata, se ha fatto danno: contraccolpo e cura di chi assorbe dipendono da lei
    return damage > 0 ? used.id : '';
  };
  const boosted = () => ts.boosts.atk > 0 || ts.boosts.spa > 0 || ts.boosts.def > 0 || ts.boosts.spe > 0;
  // Il potenziamento costa un turno (2026-11-30, utente): la minaccia che apre potenziandosi non colpisce il membro che
  // entra, ma si potenzia al primo turno mentre lui, già in campo, agisce. Prima il potenziamento era gratis.
  const opensWithSetup = switchIn && setupOnSwitch && !!t.setup;
  if (switchIn && !opensWithSetup) {
    if (threatPlan === 3 && !ts.lock && applyThreatStatus()) { /* il membro entra illeso, ma con lo stato */ }
    else { threatAttacks(false, true); if (hp <= EPS) return done(false, true); }
  }
  let lastOut = memberHit(pair, b, 'best').x;
  for (let turn = 1; turn <= EXCHANGE_TURNS; turn++) {
    const mySpeed = pair.memberSpeed * stage(b.spe) * (own.par >= 0.85 ? 0.5 : 1);
    const foeSpeed = pair.threatSpeed * stage(ts.boosts.spe) * (ts.par >= 0.85 ? 0.5 : 1) / (ts.knocked && t.item === 'choicescarf' ? 1.5 : 1);
    // L'azione prevista del membro (serve per l'ordine del turno)
    const knockNow = turn === 1 && plan.first === 'knock';
    let action: 'attack' | 'priority' | 'setup' | 'status' | 'haze' | 'phaze' | 'taunt' | 'bond' = plan.priority ? 'priority' : 'attack';
    if (turn === 1 && plan.first !== 'attack' && !knockNow) action = plan.first === 'setup' ? 'setup' : plan.first === 'taunt' ? 'taunt' : 'status';
    /** Il danno del membro sulla minaccia adesso: le sue difese alzate, scottatura e paralisi del membro, strumento tolto. */
    const out = (x: number, category: string) => roll.me * (m.unaware ? x : x / stage(category === 'Special' ? ts.boosts.spd : ts.boosts.def))
      * (category === 'Physical' && !m.guts ? 1 - 0.5 * own.brn : 1) * (1 - 0.25 * own.par)
      * (ts.knocked ? (t.item === 'eviolite' ? 1.5 : t.item === 'assaultvest' && category === 'Special' ? 1.5 : 1) : 1);
    const ready = memberHit(pair, b, action === 'priority' ? 'priority' : 'best');
    // Haze o Whirlwind contro una minaccia potenziata, ma non se il colpo la chiude adesso: Whirlwind va per ultimo
    if (boosted() && !m.unaware && out(ready.x, ready.category) < ts.hp - EPS) {
      if (m.haze && !(m.haze === 'clearsmog' && t.types.includes('Steel'))) action = 'haze';
      else if (m.phaze && !(m.phaze === 'dragontail' && t.types.includes('Fairy')) && !(m.phaze === 'circlethrow' && t.types.includes('Ghost'))) action = 'phaze';
    }
    const mainNow = mainHit();
    const prioNow = priorityNow();
    const asleep = ts.sleep > 0;
    const setsUp = !asleep && !!t.setup && ts.taunted <= 0 && ((opensWithSetup && turn === 1) || (threatPlan === 2 && ts.setups < 4
      && Math.max(ts.boosts.atk, ts.boosts.spa, ts.boosts.def) < 6 && mainNow < hp / 2 && lastOut * 2 < ts.hp));
    // Piano 3: prima lo stato; poi, con Protect, un turno sì e uno no mentre veleno, scottatura o Leech Seed lavorano
    const wears = threatPlan === 3 && !asleep && ts.taunted <= 0 && !ts.lock;
    const putsStatus = wears && !!threatStatus();
    const protects = wears && !putsStatus && t.protect && !lastProtect && (own.tox > 0 || own.brn > 0 || own.seed > 0);
    const threatPriority = !asleep && !setsUp && !putsStatus && !protects && prioNow > 0 && prioNow >= hp - EPS;
    // Destiny Bond (2026-12-03): quando il prossimo colpo della minaccia lo manderebbe KO e lui non la chiude adesso. Il
    // membro non prevede: lo usa anche se lei quel turno si potenzia (e allora va sprecato)
    if (m.destinyBond && !bondedLast && Math.max(mainNow, prioNow) >= hp - EPS && out(ready.x, ready.category) < ts.hp - EPS) action = 'bond';
    // Destiny Bond colpisce chi lo usa: Prankster vale anche contro un Dark e sul Psychic Terrain
    const myPriority = action === 'priority' ? priorityOf(ready.move) : action === 'phaze' ? -6 : action === 'bond' ? (m.prankster ? 1 : 0) : (action === 'status' || action === 'taunt' || action === 'haze') && m.prankster && !pranksterFails ? 1 : 0;
    // La priorità vera delle mosse (2026-12-03): Extreme Speed (+2) e Fake Out (+3) vanno prima delle +1
    const foeP = threatPriority ? priorityOf(priorityHit(pair)!.id) : 0;
    const memberFirst = myPriority !== foeP ? myPriority > foeP : mySpeed > foeSpeed;
    if (log) {
      const why = protects ? 'priority' : myPriority === foeP ? 'speed' : myPriority > foeP ? (action === 'priority' ? 'priority' : 'prankster') : myPriority < 0 ? 'last' : 'priority';
      log.push({ kind: 'turn', n: turn, first: memberFirst && !protects ? 'me' : 'foe', why, meSpeed: Math.round(mySpeed), foeSpeed: Math.round(foeSpeed) });
    }
    const memberActs = () => {
      let a = action;
      // Più lento: decide dopo il colpo della minaccia, con la vita che gli resta (il legame resta attivo fino alla sua prossima azione)
      if (a !== 'bond' && m.destinyBond && !bondedLast && !memberFirst && Math.max(mainHit(), priorityNow()) >= hp - EPS) {
        const now = memberHit(pair, b, a === 'priority' ? 'priority' : 'best');
        if (out(now.x, now.category) < ts.hp - EPS) a = 'bond';
      }
      bondActive = false;
      bondedLast = a === 'bond';
      if (a === 'bond') { bondActive = true; log?.push({ kind: 'bond', side: 'me' }); return; }
      // Il recupero del membro: solo se sta mettendo pressione alla minaccia
      const pressing = lastOut >= RECOVERY_PRESSURE || ts.brn > 0 || ts.tox > 0;
      const mayHeal = m.heal > 0 && pressing;
      // Mentre la minaccia si protegge il membro ne approfitta per curarsi
      if (protects && mayHeal && hp < 1 - EPS) { hp = Math.min(1, hp + m.heal); log?.push({ kind: 'heal', side: 'me', move: m.healMove, ...life() }); return; }
      // Protect ferma tutto quello che il membro fa alla minaccia; potenziarsi resta possibile
      if (protects && a !== 'setup') return;
      const planned = memberHit(pair, b, a === 'priority' ? 'priority' : 'best');
      // Se può chiuderla adesso attacca, qualunque fosse il piano
      if (a !== 'attack' && a !== 'priority' && out(planned.x, planned.category) >= ts.hp - EPS) a = 'attack';
      // Si cura se il prossimo colpo lo manderebbe KO, curandosi resta in piedi e non può chiuderla adesso
      const next = mainHit();
      if (mayHeal && out(planned.x, planned.category) < ts.hp - EPS && hp <= next + EPS && Math.min(1, hp + m.heal) > next + EPS) { hp = Math.min(1, hp + m.heal); log?.push({ kind: 'heal', side: 'me', move: m.healMove, ...life() }); return; }
      if (a === 'setup') { if (m.setup) { addBoosts(b, m.setup); log?.push({ kind: 'setup', side: 'me', move: m.setupMove }); } return; }
      if (a === 'taunt') { if (!pranksterFails) { ts.taunted = 3; log?.push({ kind: 'taunt', side: 'me', move: 'Taunt' }); } else log?.push({ kind: 'fail', side: 'me', move: 'Taunt' }); return; }
      if (a === 'haze' || a === 'phaze') { ts.boosts = noBoosts(); log?.push({ kind: a, side: 'me', move: moveName((a === 'haze' ? m.haze : m.phaze) ?? '') }); return; }
      if (a === 'status') {
        const status = plan.first as { id: string; kind: StatusKind };
        const lands = ts.brn || ts.par || ts.tox || ts.sleep || pranksterFails ? 0 : statusLands(t, status.id, status.kind, m.types, pair.conditions);
        if (lands <= 0) { log?.push({ kind: 'fail', side: 'me', move: moveName(status.id) }); return; }
        if (status.kind === 'brn') ts.brn = lands;
        else if (status.kind === 'par') ts.par = lands;
        else if (status.kind === 'tox') { ts.tox = lands; ts.toxTurns = 1; }
        else ts.sleep = lands >= 0.9 ? 2 : 1;
        log?.push({ kind: 'status', side: 'me', move: moveName(status.id), status: status.kind });
        return;
      }
      let hit = a === 'priority' ? planned : knockNow ? memberHit(pair, b, 'knock') : memberHit(pair, b, 'best');
      // La mossa Z una volta sola, se fa più danno
      if (m.z && !zUsed && a !== 'priority') { const z = memberHit(pair, b, 'z'); if (z.x > hit.x + EPS) { hit = z; zUsed = true; } }
      // Knock Off fa una volta e mezza solo finché la minaccia ha lo strumento: dopo torna normale (o si usa un'altra mossa)
      if (ts.knocked && toID(hit.move) === 'knockoff') { const other = memberHit(pair, b, 'noKnock'); hit = other.x > hit.x / 1.5 && !m.choice ? other : { ...hit, x: hit.x / 1.5 }; }
      const x = out(hit.x, hit.category);
      ts.hp -= x; dealt += Math.max(0, x); lastOut = x;
      if (log) log.push({ kind: 'move', side: 'me', move: moveName(hit.move), damage: x, ...life(), ...hitRange(m.set, t.set, moveName(hit.move), x, pair.conditions, false) });
      if (t.removable && !ts.knocked && toID(hit.move) === 'knockoff' && x > 0) { ts.knocked = true; ts.lock = null; log?.push({ kind: 'knock', side: 'me', move: 'Knock Off' }); }
      if (hit.self) addBoosts(b, hit.self);
    };
    const threatActs = () => {
      if (asleep) { ts.sleep--; log?.push({ kind: 'sleep', side: 'foe' }); return; }
      if (protects) { lastProtect = true; log?.push({ kind: 'protect', side: 'foe', move: t.protectMove }); return; }
      lastProtect = false;
      if (putsStatus) { applyThreatStatus(); return; }
      // Un Taunt arrivato prima nello stesso turno ferma il potenziamento: la minaccia attacca
      if (setsUp && ts.taunted <= 0) { addBoosts(ts.boosts, t.setup!); ts.setups++; log?.push({ kind: 'setup', side: 'foe', move: t.setupMove }); return; }
      // La minaccia si cura se il prossimo colpo la manda KO, curandosi resta in piedi e non sta per chiudere lei
      if (t.heal > 0 && ts.taunted <= 0 && !ts.lock && mainNow < hp - EPS && ts.hp <= lastOut + EPS && Math.min(1, ts.hp + t.heal) > lastOut + EPS) { ts.hp = Math.min(1, ts.hp + t.heal); log?.push({ kind: 'heal', side: 'foe', move: t.healMove, ...life() }); return; }
      // Sucker Punch fallisce contro una mossa di stato: Destiny Bond scelto in questo turno
      if (action === 'bond' && toID((threatPriority ? priorityHit(pair)! : mainMove()).id) === 'suckerpunch') { log?.push({ kind: 'fail', side: 'foe', move: 'Sucker Punch' }); return; }
      const usedMove = threatAttacks(threatPriority);
      const moveLoss = usedMove ? attackSelfLoss(usedMove, t.ability) : 0;
      // Mai sopra la vita piena: una cura da assorbimento non si porta al membro dopo
      const selfLoss = Math.max(-0.2, (ts.knocked && t.item === 'lifeorb' ? t.attackLoss - 0.1 : t.attackLoss) + moveLoss);
      ts.hp = Math.min(1, ts.hp - selfLoss);
      if (log && Math.abs(selfLoss) > EPS) log.push({ kind: 'end', side: 'foe', source: moveLoss < 0 ? 'drain' : moveLoss ? usedMove : t.item === 'lifeorb' && !ts.knocked ? 'Life Orb' : usedMove, ...life() });
    };
    // Caduto per il colpo della minaccia con Destiny Bond attivo: la porta giù con sé
    const fallen = (): Outcome => { if (!bondActive) return done(false, true); ts.hp = 0; log?.push({ kind: 'bond', side: 'me', both: true }); return done(true, true); };
    if (memberFirst && !protects) { memberActs(); if (ts.hp <= EPS) return done(true, false); threatActs(); if (hp <= EPS) return fallen(); }
    else { threatActs(); if (hp <= EPS) return fallen(); memberActs(); if (ts.hp <= EPS) return done(true, false); }
    // Fine turno: scottatura e veleno, Leftovers della minaccia
    // Nel diario un evento per ogni cosa che cambia la vita di uno dei due
    let wasMe = hp, wasFoe = ts.hp;
    const ended = (side: DuelSide, source: string) => {
      if (!log) return;
      if (Math.abs(hp - wasMe) > EPS || Math.abs(ts.hp - wasFoe) > EPS) log.push({ kind: 'end', side, source, ...life() });
      wasMe = hp; wasFoe = ts.hp;
    };
    if (!t.magicGuard) { ts.hp -= ts.brn / 16; ended('foe', 'brn'); if (ts.tox) { ts.hp -= ts.tox * Math.min(15, ts.toxTurns) / 16; ts.toxTurns++; ended('foe', 'tox'); } }
    if (ts.taunted > 0) ts.taunted--;
    ts.hp = Math.min(1, ts.hp + t.passive - (ts.knocked ? t.itemHeal : 0));
    if (log) ended('foe', t.passiveSources.filter(src => !(ts.knocked && toID(src) === t.item)).join(' + ') || 'passive');
    hp = Math.min(1, hp + m.passive);
    if (log) ended('me', m.passiveSources.join(' + ') || 'passive');
    // Gli stati del membro: scottatura, veleno che cresce (Poison Heal lo cura), Leech Seed che passa la vita alla minaccia
    if (!m.magicGuard) {
      hp -= own.brn / 16;
      ended('me', 'brn');
      if (own.tox) { hp += m.poisonHeal ? own.tox / 8 : -own.tox * Math.min(15, own.toxTurns) / 16; own.toxTurns++; ended('me', 'tox'); }
      if (own.seed) { hp -= own.seed / 8; ts.hp = Math.min(1, ts.hp + own.seed / 8); ended('me', 'seed'); }
      // Con un solo PS il primo danno di stato è un KO (pesato per la precisione della mossa)
      if (m.onePs && !m.poisonHeal) hp -= Math.max(own.brn, own.tox, own.seed);
      hp = Math.min(1, hp);
      ended('me', 'status');
    }
    if (ts.hp <= EPS) return done(true, false);
    if (hp <= EPS) return done(false, true);
  }
  return done(false, false);
}

/**
 * Ditto con Imposter (2026-12-03): entrando diventa la minaccia (specie in battaglia, abilità, mosse, natura, EV,
 * statistiche) e tiene il suo strumento e i suoi PS base. Le statistiche base vanno date tutte: il calcolo mette 100 a
 * quelle che mancano.
 */
export function transformedSet(ditto: TeamSet, threat: TeamSet): Target {
  const into = battleSpecies(threat);
  const hp = battleSpecies(ditto)?.baseStats.hp ?? 48;
  if (!into) return ditto;
  const { hp: _, ...rest } = into.baseStats;
  return { ...threat, species: into.name, ability: battleAbility(threat), item: ditto.item, baseStats: { hp, ...rest } };
}
const isImposter = (set: TeamSet) => toID(battleAbility(set)) === 'imposter';
/** Il membro Ditto trasformato: Stealth Rock lo colpisce entrando, prima che si trasformi (la vita persa del Ditto normale). */
const transformedMember = (into: Member, plain: Member, species: string): Member =>
  ({ ...into, transformed: species, rocks: plain.rocks, key: `${into.key}|ditto${plain.rocks}` });
/** Il colpo della minaccia su Ditto trasformato: col campo dello scambio, come gli altri colpi della prova. */
function transformedHit(threatSet: TeamSet, threat: Threat, shape: Target, member: Member, rules: ReturnType<typeof hitRules> = {}): IncomingHit {
  const h = bestHit(threatSet, shape, { incoming: true, conditions: sharedField(member.conditions, threat.conditions), ...rules });
  return h ? { expected: h.expected, move: h.move } : null;
}
/** Lo scambio chiude la partita con la minaccia: il membro resta in piedi, o cade portandola giù (Destiny Bond). */
const ends = (o: Outcome) => !o.dies || o.kills;
/** Il risultato del passo: la chiude (anche cadendo con lei), cade, o la ferma. */
const resultOf = (o: Outcome): BreakStep['result'] => (o.kills ? 'closes' : o.dies ? 'ko' : 'stops');
/** La vita del membro dopo lo scambio: chi ha Regenerator recupera un terzo. */
const hpAfter = (m: Member, o: Outcome) => (o.dies ? 0 : Math.min(1, o.hp + m.regen));
/**
 * Quanto costa al team lo scambio, in membri. Un KO costa la vita che il membro aveva. Chi la chiude paga la vita persa.
 * Chi la ferma senza chiuderla paga STALL_COST (meno, se le ha tolto vita) più la vita persa, mai più di un KO; la vita
 * persa non conta se ha una mossa di recupero: contro una minaccia che in tutti quei turni non l'ha buttato giù si cura.
 */
function costOf(m: Member, o: Outcome, hpStart: number): number {
  if (o.dies) return hpStart;
  const lost = Math.max(0, hpStart - hpAfter(m, o));
  return o.kills ? lost : Math.min(hpStart, (m.heals ? 0 : lost) + STALL_COST * (1 - o.progress));
}
function plansOf(pair: Pair, threatPlan: ThreatPlan): Plan[] {
  const { member: m, threat: t } = pair;
  const plans: Plan[] = [{ first: 'attack', priority: false }];
  // Strumento Scelta (2026-11-28): una mossa sola per tutto lo scambio, il colpo migliore o la priorità; niente setup,
  // stato, Taunt o Knock Off seguito da un'altra mossa
  if (m.choice) { if (m.priority) plans.push({ first: 'attack', priority: true }); return plans; }
  // La priorità serve solo a chi non è già più veloce (o contro una minaccia che può alzarsi la Velocità): il colpo migliore fa almeno lo stesso danno
  if (m.priority && (pair.memberSpeed <= pair.threatSpeed || (t.setup?.spe ?? 0) > 0)) plans.push({ first: 'attack', priority: true });
  if (m.setup) plans.push({ first: 'setup', priority: false });
  for (const status of m.status) plans.push({ first: status, priority: false });
  // Taunt ferma i potenziamenti ripetuti (piano 2) e il logorio di un muro (piano 3: stati, Protect, recupero)
  if (threatPlan !== 0 && m.taunt) plans.push({ first: 'taunt', priority: false });
  if (m.knock && t.removable) plans.push({ first: 'knock', priority: false });
  return plans;
}
const DUEL_LIMIT = 400;
/** Il confronto dei piani del membro: resta in piedi se può; se può chiuderla la chiude; poi il costo più basso. Se cade, toglie più vita che può. */
const betterOutcome = (o: Outcome, cost: number, top: Outcome | null, topCost: number) => !top ? true
  : o.dies !== top.dies ? !o.dies
    : o.dies ? (o.kills !== top.kills ? o.kills : o.dealt > top.dealt + EPS)
      : o.kills !== top.kills ? o.kills
        : cost < topCost - EPS;
/** Da dove parte lo scontro di un passo (per rigiocarlo col diario: duelLog). Fuori dal passo, così i passi restano uguali. */
interface DuelStart { pair: Pair; state: ThreatState; switchIn: boolean; setupOnSwitch: boolean; threatPlan: ThreatPlan; hpStart: number; screened: boolean }
const duelStarts = new WeakMap<BreakStep, DuelStart>();
/**
 * Chi entra a portare il campo (meteo, schermi) o a fare da pivot lento: breakOf non gioca uno scontro, somma i colpi
 * che prende. Qui gli stessi addendi, per scriverne il diario.
 */
interface CarrierInfo {
  rocks: number; foeHp: number; entry: number | null; setup: string | null; move: string; faster: boolean; set: TeamSet; regen: number; foeSet: TeamSet;
  /** Le velocità dei due (per la riga del turno). */
  meSpeed: number; foeSpeed: number;
  extra: { kind: 'field' | 'screen' | 'pivot'; damage: number; screened: boolean }[];
}
const carriersInfo = new WeakMap<BreakStep, CarrierInfo>();
function carrierLog(info: CarrierInfo): DuelLog {
  const move = getMove(info.move)?.name ?? info.move;
  const moves = info.set.moves.map(m => getMove(m)).filter(m => !!m);
  const fieldMove = moves.find(m => m.weather || m.terrain)?.name ?? '';
  const screens = moves.filter(m => SCREEN_MOVES.includes(m.id)).map(m => m.name);
  const pivot = moves.find(m => PIVOT_MOVES.includes(m.id))?.name ?? '';
  let me = 1 - info.rocks;
  const foeHp = Math.max(0, info.foeHp);
  const events: DuelEvent[] = [{ kind: 'enter', rocks: info.rocks, meHp: Math.max(0, me), foeHp }];
  if (info.setup !== null) events.push({ kind: 'setup', side: 'foe', move: info.setup });
  const range = (damage: number) => hitRange(info.foeSet, info.set, move, damage, [], true);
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
 * Il diario dello scontro di un passo della giocata (solo per la scheda Meta, mai nel voto): rifà la scelta del piano del
 * membro come bestExchange e rigioca quello vincente con il diario acceso. Null se il passo non ha uno scontro.
 */
/** Il piano del membro che bestExchange ha scelto per lo scontro di un passo. */
function chosenPlan({ pair, state, switchIn, setupOnSwitch, threatPlan, hpStart }: DuelStart): { plan: Plan; outcome: Outcome } {
  let top: Outcome | null = null, topCost = Infinity, best: Plan | null = null;
  for (const plan of plansOf(pair, threatPlan)) {
    const o = exchange(pair, state, switchIn, setupOnSwitch, threatPlan, plan, hpStart);
    const cost = costOf(pair.member, o, hpStart);
    if (betterOutcome(o, cost, top, topCost)) { top = o; topCost = cost; best = plan; }
  }
  return { plan: best!, outcome: top! };
}
export function duelLog(step: BreakStep): DuelLog | null {
  if (step.result === 'out') return { events: [{ kind: 'out' }], conditions: [], meSpeed: 0, foeSpeed: 0, regen: 0 };
  const carrier = carriersInfo.get(step);
  if (carrier) return carrierLog(carrier);
  const start = duelStarts.get(step);
  if (!start) return null;
  const { pair, state, switchIn, setupOnSwitch, threatPlan, hpStart, screened } = start;
  const events: DuelEvent[] = [];
  const outcome = exchange(pair, state, switchIn, setupOnSwitch, threatPlan, chosenPlan(start).plan, hpStart, events, screened);
  return { events, conditions: pair.conditions, meSpeed: pair.memberSpeed, foeSpeed: pair.threatSpeed, regen: outcome.dies ? 0 : pair.member.regen };
}
/** Il tiro più basso e più alto rispetto alla media: i roll vanno dall'85% al 100% (media 92,5%). */
const LOW_ROLL = 0.85 / 0.925, HIGH_ROLL = 1 / 0.925;
/**
 * Se l'esito dello scontro di un passo dipende dai roll (2026-12-02, utente; solo da mostrare, il voto usa il danno
 * medio): lo stesso scontro coi roll sfortunati (il membro tira basso, la minaccia alto) e fortunati (il contrario).
 * `unlucky`: 'noKill' non la manda più KO, 'dies' cade; `lucky`: 'kills' la manda KO, 'survives' resta in piedi.
 * Null se non cambia niente o se il passo non ha uno scontro (chi porta il campo, chi esce).
 */
export interface RollRisk { unlucky?: 'noKill' | 'dies'; lucky?: 'kills' | 'survives' }
export function rollRisk(step: BreakStep): RollRisk | null {
  const start = duelStarts.get(step);
  if (!start || carriersInfo.has(step)) return null;
  const { pair, state, switchIn, setupOnSwitch, threatPlan, hpStart } = start;
  const { plan, outcome } = chosenPlan(start);
  const play = (roll: Roll) => exchange(pair, state, switchIn, setupOnSwitch, threatPlan, plan, hpStart, undefined, false, roll);
  const bad = play({ me: LOW_ROLL, foe: HIGH_ROLL }), good = play({ me: HIGH_ROLL, foe: LOW_ROLL });
  const risk: RollRisk = {};
  if (!outcome.dies && bad.dies) risk.unlucky = 'dies';
  else if (outcome.kills && !bad.kills) risk.unlucky = 'noKill';
  if (!outcome.kills && good.kills) risk.lucky = 'kills';
  else if (outcome.dies && !good.dies) risk.lucky = 'survives';
  return risk.unlucky || risk.lucky ? risk : null;
}
/** Lo scambio col piano migliore del membro: resta in piedi se può; se può chiuderla la chiude; poi il costo più basso. Se cade, toglie più vita che può. */
function bestExchange(pair: Pair, state: ThreatState, switchIn: boolean, setupOnSwitch: boolean, threatPlan: ThreatPlan, hpStart: number): { outcome: Outcome; cost: number } {
  const key = `${switchIn ? 1 : 0}|${setupOnSwitch ? 1 : 0}|${threatPlan}|${hpStart.toFixed(4)}|${stateKey(state)}`;
  const cached = pair.duels.get(key);
  if (cached) return { outcome: cached, cost: costOf(pair.member, cached, hpStart) };
  let top: Outcome | null = null, topCost = Infinity;
  for (const plan of plansOf(pair, threatPlan)) {
    const o = exchange(pair, state, switchIn, setupOnSwitch, threatPlan, plan, hpStart);
    const cost = costOf(pair.member, o, hpStart);
    if (betterOutcome(o, cost, top, topCost)) { top = o; topCost = cost; }
  }
  if (pair.duels.size < DUEL_LIMIT) pair.duels.set(key, top!);
  return { outcome: top!, cost: topCost };
}

/** Un passo dello sfondamento: chi è entrato e com'è finita. */
export interface BreakStep {
  species: string;
  /**
   * 'sets': è entrato per portare il campo (meteo, terreno, schermi) a un compagno ed è rimasto in piedi. 'pivot': ha preso
   * il colpo ed è uscito con U-turn, Flip Turn e simili (più lento), facendo entrare il compagno gratis (2026-12-01).
   */
  result: 'ko' | 'closes' | 'stops' | 'sets' | 'out' | 'pivot';
  /** Vita rimasta al membro (0–1) e quanto è costato lo scambio (in membri). */
  hp: number; cost: number;
  /** È entrato per portare il campo (se `result` è 'ko' è caduto facendolo). */
  carrier?: true;
  /** Come è entrato: sotto il colpo della minaccia, gratis (dopo un KO o col pivot lento), o a portare il campo. */
  entry: 'hit' | 'free' | 'field' | 'front';
  /** Un membro qualsiasi che cade senza fare niente (l'alternativa 'any' delle strade): non ha un nome né un diario. */
  anon?: true;
}
export interface BreakRow {
  species: string;
  set: TeamSet;
  weight: number;
  /** Membri persi contro la minaccia col gioco migliore del team (KO più la vita persa da chi la chiude). */
  lost: number;
  /** 0–100: fino a LOST_FREE membri persi 100, LOST_FOR_ZERO membri persi 0 (breakScore). */
  score: number;
  /** Com'è andata, membro per membro, nel caso peggiore fra i piani della minaccia. */
  steps: BreakStep[];
  /** Membri persi con ognuno dei membri conosciuti già in campo quando lei entra (resta o esce, il meglio dei due). */
  front: number[];
  /** Le strade: per ogni membro che la chiude (posto fra i membri conosciuti), il costo e la giocata; dalla più economica. */
  routes: BreakRoute[];
}
export interface BreakRoute { member: number; species: string; lost: number; steps: BreakStep[]; options: RouteOption[] }
/**
 * Come entra chi la chiude (2026-12-01, utente: "chi c'era prima"): 'direct' nessuno prima (entra sotto il colpo o è già
 * in campo), 'pivot' dopo chi esce col pivot, 'field' dopo chi porta il campo, 'sacrifice' dopo chi cade (col suo danno),
 * 'any' dopo un membro qualsiasi che cade senza fare niente (solo da mostrare: non conta nel voto).
 */
export type OpeningKind = 'direct' | 'pivot' | 'field' | 'sacrifice' | 'any';
export interface RouteOption { kind: OpeningKind; lost: number; steps: BreakStep[] }
/** Il tipo di ingresso di una strada: dal passo subito prima di chi la chiude. */
export function openingOf(steps: BreakStep[]): OpeningKind {
  const prev = steps[steps.length - 2];
  if (!prev || prev.result === 'out') return 'direct';
  if (prev.anon) return 'any';
  if (prev.result === 'pivot') return 'pivot';
  if (prev.carrier) return 'field';
  return 'sacrifice';
}
export interface TeamBreakthrough {
  /** 0–100: la media dei punteggi delle minacce, tutte con lo stesso peso. */
  value: number;
  rows: BreakRow[];
}

/** Abilità che ignorano Wonder Guard, e il meteo che fa danno a ogni turno. */
const IGNORES_ABILITY = new Set(['moldbreaker', 'teravolt', 'turboblaze']);
/**
 * Wonder Guard (Shedinja) contro una minaccia: il set più usato spesso non ha la mossa che lo tocca, ma altri set sì
 * (Knock Off su Great Tusk, Shadow Ball su Tapu Lele). Il colpo vale la quota di set della minaccia che hanno almeno una
 * mossa che gli fa danno: superefficace, o uno stato che logora, o un'abilità che ignora la sua. Si prende la mossa più
 * usata fra quelle (stima prudente). Senza, in un solo confronto fermava da solo 16 minacce su 40.
 */
function wonderReach(threatSet: TeamSet, memberTypes: string[], data: EngineData): number {
  const ability = toID(battleAbility(threatSet));
  if (IGNORES_ABILITY.has(ability) || ability === 'sandstream') return 1;
  const moves = statsEntry(data.stats ?? null, threatSet.species)?.moves ?? {};
  let reach = 0;
  for (const [id, usage] of Object.entries(moves) as [string, number][]) {
    const move = getMove(id);
    if (!move) continue;
    const hurts = move.category === 'Status'
      ? ['toxic', 'willowisp', 'leechseed'].includes(toID(id)) && !(toID(id) === 'toxic' && (memberTypes.includes('Poison') || memberTypes.includes('Steel')))
      : effectiveness(move.type as Parameters<typeof effectiveness>[0], memberTypes) > 1;
    if (hurts) reach = Math.max(reach, usage);
  }
  return Math.min(1, reach);
}

/**
 * Il campo si paga (2026-11-28, utente): il meteo, il terreno e gli schermi di un compagno ci sono solo se chi li porta è
 * entrato prima, e il suo ingresso costa. Prima erano sempre accesi e gratis: un attaccante fragile col sole "di squadra"
 * entrava su un colpo e chiudeva un quarto del meta. Contro ogni minaccia il team sceglie la strada che gli costa meno:
 * - senza campo: i membri combattono col solo campo che portano da sé;
 * - col campo: chi lo porta entra per primo e prende il colpo della minaccia (più le rocce); un turno in più, e un altro
 *   colpo, per il meteo messo con una mossa e per ogni schermo (dimezzato quando lo schermo giusto è già su). Poi entra il
 *   compagno, su un colpo, col campo acceso davvero (pieno, non a metà). Con un pivot lento chi porta il campo prende un
 *   colpo in più e il compagno entra gratis.
 * Il campo copre un compagno solo: chi entra dopo un KO non lo trova più. Chi lo ha portato resta disponibile, ferito.
 * Coi piani 1 e 2 la minaccia usa l'ingresso di chi porta il campo per potenziarsi invece di colpirlo.
 */
const SCREEN_MOVES = ['reflect', 'lightscreen', 'auroraveil'];
const PIVOT_MOVES = ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'chillyreception', 'batonpass', 'shedtail'];
/** Quanti pivot lenti senza campo si provano davanti a chi la chiude (oltre a chi porta il campo). */
const PIVOT_LIMIT = 2;
/** Quanti compagni al massimo possono portare il campo nella stessa prova (oltre, le combinazioni non aggiungono niente). */
const CARRIER_LIMIT = 3;
type IncomingHit = { expected: number; move: string; screened?: true } | null;
/** Il colpo migliore della minaccia sul membro `k` mentre è acceso il campo di `field` (il membro e i compagni che lo portano). */
type HitSource = (k: number, field: TeamSet[]) => IncomingHit;
const screenCut = (carrier: TeamSet, category: string): boolean => {
  const ids = carrier.moves.map(m => toID(m));
  return ids.includes('auroraveil') || (category === 'Physical' && ids.includes('reflect')) || (category === 'Special' && ids.includes('lightscreen'));
};

/** I piani che la minaccia può giocare: colpire sempre; potenziarsi (1, 2) se ha un setup; logorare (3) se mette stati. */
const plansOfThreat = (threat: Threat): ThreatPlan[] =>
  [0, ...(threat.setup ? [1, 2] as ThreatPlan[] : []), ...(threat.status.length ? [3] as ThreatPlan[] : [])];

/** Lo sfondamento di una minaccia contro il team: i membri persi col gioco migliore del team, nel piano peggiore della minaccia. */
/**
 * `members`: i dati dei membri non dipendono dalla minaccia; chi prova più minacce sullo stesso team (teamBreakthrough)
 * passa la stessa mappa, così si costruiscono una volta sola invece che una per minaccia.
 */
/**
 * `front`: il posto del membro già in campo quando entra la minaccia (-1: nessuno). `stayOnly`: con `front`, solo la
 * giocata in cui resta (lo scambio gratis); le altre sono quelle di sempre, e chi le vuole le prende da una ricerca senza
 * `front` (`plans`: il costo piano per piano della scelta d'ingresso migliore, per combinare le due). `routes`: anche le
 * strade, una per membro che la chiude (gli altri solo sacrificio, danno a pezzi o campo), col suo ingresso scelto al buio.
 */
type FoundRoute = { lost: number; steps: BreakStep[]; options: RouteOption[] };
interface BreakResult { lost: number; steps: BreakStep[]; plans: number[]; routes?: Map<number, FoundRoute> }
function breakOf(team: TeamSet[], threatSet: TeamSet, hitOf: HitSource, members = new Map<string, Member>(), front = -1,
  opts: { stayOnly?: boolean; routes?: boolean; rules?: ReturnType<typeof hitRules> } = {}): BreakResult {
  const threat = threatOf(threatSet);
  const all = team.map((_, k) => k);
  const ids = team.map(set => set.moves.map(m => toID(m)));
  // Calcolati una volta: nei cicli qui sotto si chiedono migliaia di volte
  const fielded = team.map(set => ownConditions(set).length > 0);
  const hasField = (k: number) => fielded[k];
  const screensOf = (k: number) => ids[k].filter(id => SCREEN_MOVES.includes(id)).length;
  const carriers = all.filter(k => hasField(k) || screensOf(k) > 0).slice(0, CARRIER_LIMIT);
  // I pivot lenti senza campo (2026-12-01, utente: Alomomola col Flip Turn) si aggiungono dopo, quando c'è memberAt
  const bitOf = (q: number) => 1 << carriers.indexOf(q);
  // Il campo acceso è una maschera di chi lo ha portato; il membro stesso non conta (il suo campo lo ha sempre)
  const others = (k: number, mask: number) => carriers.filter(q => q !== k && (mask & bitOf(q)) !== 0);
  const incoming = new Map<string, IncomingHit>();
  // Ditto con Imposter si trasforma nella minaccia, tranne quando è già in campo mentre lei entra (`plain`): i suoi dati
  // dipendono dalla minaccia, quindi la chiave la porta (la cache `members` vale per tutte le minacce del team)
  const shape = team.map(set => (isImposter(set) ? transformedSet(set, threatSet) : null));
  const transforms = (k: number, plain: boolean) => !plain && !!shape[k];
  const threatKey = shape.some(Boolean) ? setKey(threatSet) : '';
  const memberAt = (k: number, mask: number, plain = false): Member => {
    const weather = others(k, mask).filter(hasField);
    const into = transforms(k, plain);
    const key = `${k}|${weather.join(',')}${into ? `|${threatKey}` : ''}`;
    let member = members.get(key);
    if (!member) {
      const set = into ? shape[k]! : team[k];
      member = memberOf(set, team, [set, ...weather.map(q => team[q])]);
      if (into) member = transformedMember(member, memberAt(k, mask, true), shape[k]!.species);
      members.set(key, member);
    }
    return member;
  };
  const hitAt = (k: number, mask: number, plain = false): IncomingHit => {
    const on = others(k, mask);
    const into = transforms(k, plain);
    const key = `${k}|${on.join(',')}${into ? '|t' : ''}`;
    if (incoming.has(key)) return incoming.get(key)!;
    const raw = into ? transformedHit(threatSet, threat, shape[k]!, memberAt(k, mask), opts.rules) : hitOf(k, [team[k], ...on.filter(hasField).map(q => team[q])]);
    // Uno schermo acceso davvero dimezza il colpo dal suo lato
    const category = getMove(raw?.move ?? '')?.category ?? 'Status';
    const hit = raw && on.some(q => screenCut(team[q], category)) ? { ...raw, expected: raw.expected / 2, screened: true as const } : raw;
    incoming.set(key, hit);
    return hit;
  };
  const pairsAt = new Map<number, Pair>();
  const pairAt = (k: number, mask: number, plain = false) => {
    // La maschera ha al massimo CARRIER_LIMIT bit; sopra, Ditto non trasformato
    const key = ((k << (CARRIER_LIMIT + PIVOT_LIMIT)) | mask) + (transforms(k, plain) || !shape[k] ? 0 : 1 << 20);
    let pair = pairsAt.get(key);
    if (!pair) { const hit = hitAt(k, mask, plain); pair = pairOf(memberAt(k, mask, plain), threat, hit?.expected ?? 0, hit?.move ?? ''); pairsAt.set(key, pair); }
    return pair;
  };
  const name = (k: number) => battleSpecies(team[k])?.name ?? team[k].species;
  const plans = plansOfThreat(threat);
  /** Chi porta il campo può far entrare il compagno gratis: ha una mossa pivot ed esce dopo il colpo (più lento, o Teleport). */
  const slowPivot = (q: number) => ids[q].some(id => PIVOT_MOVES.includes(id)) && (ids[q].includes('teleport') || memberAt(q, 0).speed <= threat.speed);
  /**
   * Il pivot lento senza campo (2026-12-01, utente): prende il colpo, esce col pivot e fa entrare il compagno gratis, come
   * chi porta il campo; niente campo da accendere. Al massimo PIVOT_LIMIT, dopo chi porta il campo.
   */
  const pivotOnly = new Set(all.filter(k => !carriers.includes(k) && slowPivot(k)).slice(0, PIVOT_LIMIT));
  carriers.push(...pivotOnly);
  /** Il campo arriva dall'abilità (è su dall'ingresso) o solo da una mossa (un turno in più). */
  const byAbility = new Map<number, boolean>();
  const abilityField = (q: number) => {
    let value = byAbility.get(q);
    if (value === undefined) { value = conditionsOf(team[q], [team[q]]).moveOnly.length < ownConditions(team[q]).length; byAbility.set(q, value); }
    return value;
  };

  // Le strade: per membro che la chiude, le alternative d'ingresso (da mostrare); costo e giocata vengono dal primo ingresso al buio
  const routes = opts.routes ? new Map<number, FoundRoute>() : undefined;
  /**
   * Il primo ingresso al buio (2026-12-02, utente): chi entra per primo (con chi porta il campo prima di lui e l'uscita col
   * pivot) si sceglie una volta sola, prima di sapere il piano della minaccia, e deve reggerli tutti; dopo il primo KO il
   * team ha visto cosa fa e si adatta. Prima il team sceglieva l'ordine piano per piano, come se lo sapesse già.
   * Misurato (team-tornei/buio-prove.ts): separazione 73,0 → 73,7, meglio o pari su ogni controllo, Meta medio −0,7.
   * Per ogni scelta d'ingresso (chiave) il costo e la giocata in ogni piano; lo stesso per le strade di ogni membro.
   */
  const byConfig = new Map<string, { lost: number; steps: BreakStep[] }[]>();
  const routeByConfig = new Map<number, Map<string, { lost: number; steps: BreakStep[] }[]>>();
  let curKey = '';
  for (const [planIndex, plan] of plans.entries()) {
    const setsUp = (plan === 1 || plan === 2) && !!threat.setup;
    const planRoutes = new Map<number, { lost: number; steps: BreakStep[] }>();
    // La migliore per ogni modo di farlo entrare (le alternative della strada, da mostrare)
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
    /**
     * Dopo un KO (la minaccia nello stato `state`): ognuno di `left` che entra gratis e la chiude (o la ferma) è una strada;
     * poi si va avanti col sacrificio che le toglie più vita (il danno a pezzi), che può aprire la strada a un altro.
     */
    const explore = (state: ThreatState, lost: number, left: Set<number>, hp: number[], steps: BreakStep[]) => {
      if (lost >= LOST_FOR_ZERO - EPS) return;
      let chip = -1, chipQ: { outcome: Outcome; cost: number } | null = null;
      for (const k of left) {
        const pair = pairAt(k, 0);
        const q = bestExchange(pair, state, false, false, plan, hp[k]);
        if (ends(q.outcome)) {
          const step: BreakStep = { species: name(k), result: resultOf(q.outcome), hp: hpAfter(pair.member, q.outcome), cost: q.cost, entry: 'free' };
          duelStarts.set(step, { pair, state, switchIn: false, setupOnSwitch: false, threatPlan: plan, hpStart: hp[k], screened: false });
          record(k, lost + q.cost, [...steps, step]);
        } else if (!chipQ || q.outcome.dealt > chipQ.outcome.dealt + EPS) { chip = k; chipQ = q; }
      }
      if (!chipQ || left.size < 2) return;
      const rest = new Set(left); rest.delete(chip);
      const chipStep: BreakStep = { species: name(chip), result: 'ko', hp: 0, cost: chipQ.cost, entry: 'free' };
      duelStarts.set(chipStep, { pair: pairAt(chip, 0), state, switchIn: false, setupOnSwitch: false, threatPlan: plan, hpStart: hp[chip], screened: false });
      explore(chipQ.outcome.state, lost + chipQ.cost, rest, hp, [...steps, chipStep]);
    };
    // Chi è già in campo si prova per primo, così a parità di costo resta lui (il sacrificio è lui, senza cambi). Con
    // `stayOnly` solo lui: le giocate in cui esce sono quelle senza `front`
    const order = front >= 0 ? (opts.stayOnly ? [front] : [front, ...all.filter(k => k !== front)]) : all;
    for (const first of order) for (let lead = 0; lead < 1 << carriers.length; lead++) {
      const chain = carriers.filter(q => (lead & bitOf(q)) !== 0);
      // Chi combatte per primo non entra anche "prima" a portare il campo
      if (chain.includes(first)) continue;
      // `front` è già in campo quando entra la minaccia: o resta (scambio gratis, niente campo), o esce e il resto è la prova di sempre
      if (first === front && lead !== 0) continue;
      const last = chain[chain.length - 1];
      // Il pivot senza campo serve solo se esce per ultimo: in mezzo alla fila prenderebbe colpi per niente
      if (chain.some(q => pivotOnly.has(q) && q !== last)) continue;
      for (const pivots of last === undefined ? [false] : pivotOnly.has(last) ? [true] : slowPivot(last) ? [false, true] : [false]) {
        curKey = `${first}|${lead}|${pivots ? 1 : 0}`;
        let lost = 0, free = false, mask = 0, boosted = false;
        const hp = all.map(() => 1), left = new Set(all), steps: BreakStep[] = [];
        // La minaccia è già dentro (2026-12-01, utente: peggior caso): i tuoi hazard non le tolgono niente; Stealth Rock e
        // Spikes contano già come ruolo (Hazard) nel voto
        let state = freshThreat(1);
        if (front >= 0 && first !== front) steps.push({ species: name(front), result: 'out', hp: 1, cost: 0, entry: 'front' });
        if (first === front) free = true;
        for (const q of chain) {
          const member = memberAt(q, 0), hit = hitAt(q, 0)?.expected ?? 0;
          const cut = screensOf(q) > 0 && screenCut(team[q], getMove(hitAt(q, 0)?.move ?? '')?.category ?? 'Status');
          const pivotOut = pivots && q === last;
          /** Quanto gli costa: `entry` se entra sotto il colpo (o mentre lei si potenzia); il diario con gli stessi addendi. */
          const carry = (entry: boolean) => {
            let damage = member.rocks, setup = false;
            const info: CarrierInfo = { rocks: member.rocks, foeHp: state.hp, entry: null, setup: null, extra: [], move: hitAt(q, 0)?.move ?? '', faster: member.speed > threat.speed, set: team[q], regen: 0, meSpeed: member.speed, foeSpeed: threat.speed, foeSet: threatSet };
            // L'ingresso: su un colpo, o gratis dopo un KO; coi piani 1 e 2 la minaccia si potenzia invece di colpire
            if (entry) { if (setsUp && !boosted) { setup = true; info.setup = threat.setupMove; } else { damage += hit; info.entry = hit; } }
            const fallsOnEntry = damage >= 1 - EPS;
            // Un turno, e un colpo, per il meteo messo con una mossa e per ogni schermo: il primo schermo è quello giusto
            if (!fallsOnEntry) {
              if (hasField(q) && !abilityField(q)) { damage += hit; info.extra.push({ kind: 'field', damage: hit, screened: false }); }
              for (let n = 0; n < screensOf(q); n++) { const half = cut && (n > 0 || member.speed > threat.speed); damage += hit * (half ? 0.5 : 1); info.extra.push({ kind: 'screen', damage: hit * (half ? 0.5 : 1), screened: half }); }
              if (pivotOut) { damage += hit * (cut ? 0.5 : 1); info.extra.push({ kind: 'pivot', damage: hit * (cut ? 0.5 : 1), screened: cut }); }
            }
            return { damage, setup, info, fallsOnEntry };
          };
          let c = carry(!free), inFront = false;
          // Come il sacrificio: il primo che cadrebbe entrando sotto il colpo è già in campo quando entra la minaccia
          // (2026-12-01, utente: versione 2, la stessa regola per tutti; media Meta +1,5, separazione 73,5 → 73,0)
          if (!free && steps.length === 0 && c.damage >= 1 - EPS) { c = carry(false); inFront = true; }
          if (c.setup) { addBoosts(state.boosts, threat.setup!); state.setups++; boosted = true; }
          const { damage, info, fallsOnEntry } = c;
          const entry: BreakStep['entry'] = inFront ? 'front' : 'field';
          if (damage >= 1 - EPS) {
            // Caduto: il campo dell'abilità è su dall'ingresso; il resto solo se non è caduto subito
            lost += 1; hp[q] = 0; left.delete(q); free = true;
            if ((hasField(q) && abilityField(q)) || !fallsOnEntry) mask |= bitOf(q);
            const step: BreakStep = { species: name(q), result: 'ko', hp: 0, cost: 1, carrier: true, entry };
            carriersInfo.set(step, info);
            steps.push(step);
          } else {
            // Chi esce col pivot recupera con Regenerator (resta disponibile, ferito)
            const regen = pivotOut ? Math.min(member.regen, damage) : 0;
            info.regen = regen;
            lost += damage - regen; hp[q] = 1 - damage + regen; free = pivotOut; mask |= bitOf(q);
            const step: BreakStep = { species: name(q), result: pivotOnly.has(q) ? 'pivot' : 'sets', hp: hp[q], cost: damage - regen, carrier: true, entry };
            carriersInfo.set(step, info);
            steps.push(step);
          }
        }
        let current = first, switchIn = !free, explored = false;
        for (;;) {
          left.delete(current);
          // Chi è già in campo e resta non si trasforma (Ditto: è trasformato nell'avversario di prima)
          let plain = current === front && first === front && steps.length === 0;
          let pair = pairAt(current, mask, plain);
          let setupOnSwitch = switchIn && setsUp && !boosted;
          let { outcome, cost } = bestExchange(pair, state, switchIn, setupOnSwitch, plan, hp[current]);
          // Il sacrificio non entra sotto il colpo: è già in campo quando entra la minaccia (2026-12-01, utente; separazione
          // 77,3 → 76,2, tenuto per realismo). Il primo che combatte e cade anche da già in campo: niente colpo d'ingresso
          let inFront = current === front && first === front && steps.length === 0;
          // Chi cade è già in campo (la stessa regola del sacrificio): Ditto lì non è trasformato, e uno scambio con Destiny
          // Bond entrando non si butta per uno da già in campo che cade senza portarla giù
          if (switchIn && steps.length === 0 && outcome.dies) {
            const stayPair = pairAt(current, mask, true);
            const stay = bestExchange(stayPair, state, false, false, plan, hp[current]);
            if (stay.outcome.dies && (stay.outcome.kills || !outcome.kills)) { ({ outcome, cost } = stay); pair = stayPair; plain = true; switchIn = false; setupOnSwitch = false; inFront = true; }
          }
          lost += cost;
          const step: BreakStep = { species: name(current), result: resultOf(outcome), hp: hpAfter(pair.member, outcome), cost, entry: inFront ? 'front' : switchIn ? 'hit' : 'free' };
          duelStarts.set(step, { pair, state, switchIn, setupOnSwitch, threatPlan: plan, hpStart: hp[current], screened: !!hitAt(current, mask, plain)?.screened });
          steps.push(step);
          if (ends(outcome)) {
            // Il primo che combatte e la chiude è la sua strada; quelli dopo un KO li ha già contati `explore`
            if (routes && !explored) record(current, lost, [...steps]);
            break;
          }
          // Il campo copre un compagno solo: chi entra dopo un KO non lo trova più
          state = outcome.state; switchIn = false; mask = 0;
          // Le strade da qui: una volta per giocata, al primo KO (`explore` segue da sé il sacrificio col danno a pezzi)
          if (routes && !explored) { explored = true; explore(state, lost, left, hp, [...steps]); }
          // Sono caduti tutti: la minaccia si porta via il team, quanti che siano i membri. Con un membro solo il conto si
          // fermava a uno (60 su 100), e aggiungere un secondo membro poteva far scendere il Meta
          if (!left.size) { lost = Math.max(lost, LOST_FOR_ZERO); break; }
          // Ogni scelta d'ingresso serve intera in ogni piano: si taglia solo da due membri persi (vale già zero)
          if (lost >= LOST_FOR_ZERO - EPS) break;
          let next = -1, nextCost = Infinity, nextDealt = -1, nextEnds = false;
          for (const candidate of left) {
            const q = bestExchange(pairAt(candidate, 0), state, false, false, plan, hp[candidate]);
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
      // Un membro qualsiasi cade senza fare niente, poi lui entra gratis contro la minaccia intatta: solo da mostrare
      if (all.length > 1) {
        for (const k of planRoutes.keys()) {
          const pair = pairAt(k, 0), fresh = freshThreat(1);
          const q = bestExchange(pair, fresh, false, false, plan, 1);
          if (!ends(q.outcome)) continue;
          const anon: BreakStep = { species: '', result: 'ko', hp: 0, cost: 1, entry: 'front', anon: true };
          const step: BreakStep = { species: name(k), result: resultOf(q.outcome), hp: hpAfter(pair.member, q.outcome), cost: q.cost, entry: 'free' };
          duelStarts.set(step, { pair, state: fresh, switchIn: false, setupOnSwitch: false, threatPlan: plan, hpStart: 1, screened: false });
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
  // Il primo ingresso scelto una volta: quello col piano peggiore meno caro; il piano peggiore dà costo e giocata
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
      // Chi non ha una strada in nessuna scelta resta senza
      for (const k of all) if (!routeByConfig.has(k)) { const had = routes.get(k)!; routes.set(k, { ...had, lost: LOST_FOR_ZERO }); }
    }
  }
  return { ...worst, plans: perPlan, routes };
}

/**
 * Lo sfondamento di una minaccia contro il team. `hits`: il colpo migliore della minaccia su ogni membro, senza il campo
 * dei compagni (qui non si ricalcola col campo acceso: lo fa teamBreakthrough, che ha i dati del formato).
 */
export function breakAgainst(team: TeamSet[], threatSet: TeamSet, hits: IncomingHit[]): { lost: number; steps: BreakStep[] } {
  return breakOf(team, threatSet, k => hits[k]);
}

const TEAM_LIMIT = 300;
const teamCache = new Map<string, { threats: ReturnType<typeof metaThreats>; result: TeamBreakthrough }>();
/** La chiave di un team per le memorie (teamCache, roleCache): il formato e i set dei membri conosciuti. */
const teamKey = (known: TeamSet[], data: EngineData) => `${data.formatId ?? 'ou'}|${known.map(set => setKey(set)).join('|')}`;

/**
 * Quello che la prova e i ruoli preparano una volta per team: i dati dei membri e, per membro e campo acceso, i colpi di
 * tutte le minacce. `hitOf(i, set)` dà la fonte dei colpi della minaccia i-esima.
 */
function prepareTeam(known: TeamSet[], data: EngineData) {
  const types = known.map(set => [...(battleSpecies(set)?.types ?? [])] as string[]);
  const wonder = known.map(set => toID(battleAbility(set)) === 'wonderguard');
  const members = new Map<string, Member>();
  const allHits = new Map<string, ReturnType<typeof threatHitsOf>>();
  const hitsFor = (k: number, field: TeamSet[]) => {
    const key = `${k}|${field.map(set => known.indexOf(set)).join(',')}`;
    let list = allHits.get(key);
    if (!list) { list = threatHitsOf(known[k], data, field, { fieldShare: 1, screens: false, fieldWins: true }); allHits.set(key, list); }
    return list;
  };
  // Il colpo della minaccia col campo acceso davvero (pieno) e senza gli schermi a quota: gli schermi li mette breakOf
  const hitOf = (i: number, set: TeamSet): HitSource => (k, field) => {
    const hit = hitsFor(k, field)[i];
    // Wonder Guard: il colpo è almeno la quota di set della minaccia che hanno una mossa che lo tocca
    const reach = wonder[k] && (hit?.expected ?? 0) < 1 ? wonderReach(set, types[k], data) : 0;
    return reach > (hit?.expected ?? 0) ? { expected: reach, move: '' } : hit;
  };
  return { members, hitOf };
}

/** La prova di sfondamento del team contro le minacce del meta; null senza meta o senza membri conosciuti. */
export function teamBreakthrough(team: TeamSet[], data: EngineData): TeamBreakthrough | null {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!threats.length || !known.length) return null;
  // Lo stesso team si vota più volte di fila (tipi vicini, Coaching, schermate): il risultato si tiene
  const key = teamKey(known, data);
  const cached = teamCache.get(key);
  if (cached && cached.threats === threats) return cached.result;
  // Tutte le minacce valgono uguale (2026-11-29, utente): il meta sarà una lista che si può cambiare, senza dati d'uso.
  // Sui controlli l'ordine dei team non cambia (il Meta scende di mezzo punto a tutti)
  const weight = 1 / threats.length;
  let total = 0, weights = 0;
  // Uguali per tutte le minacce: i dati dei membri e, per membro e campo acceso, i colpi di tutte le minacce
  const { members, hitOf } = prepareTeam(known, data);
  const rows = threats.map(({ set }, i): BreakRow => {
    const hit = hitOf(i, set);
    const { lost, steps, plans, routes: found } = breakOf(known, set, hit, members, -1, { routes: true, rules: hitRules(data) });
    // Il membro già in campo: resta (la sola giocata nuova) o esce (la giocata di sempre), il meglio dei due piano per piano
    const front = known.map((_, k) => {
      const stay = breakOf(known, set, hit, members, k, { stayOnly: true, rules: hitRules(data) }).plans;
      // Restare o uscire si decide prima di sapere il piano della minaccia (il primo ingresso al buio)
      return Math.min(Math.max(...plans), Math.max(...stay));
    });
    const routes = [...found!.entries()].filter(([, r]) => r.lost < LOST_FOR_ZERO)
      .map(([k, r]): BreakRoute => ({ member: k, species: battleSpecies(known[k])?.name ?? known[k].species, lost: r.lost, steps: r.steps, options: r.options }))
      .sort((a, b) => a.lost - b.lost);
    const score = routeScore(front, routes.map(r => r.lost));
    total += weight * score; weights += weight;
    return { species: set.species, set, weight, lost, score, steps, front, routes };
  });
  const result = { value: weights ? total / weights : 0, rows };
  if (teamCache.size >= TEAM_LIMIT) teamCache.clear();
  teamCache.set(key, { threats, result });
  return result;
}

/**
 * I ruoli dei membri contro le minacce (scheda Meta, 2026-11-30). Ogni membro gioca da solo, col suo campo e basta, in due
 * modi: entrando sotto il colpo (s) ed entrando gratis dopo un KO (g, la minaccia fresca: solo gli hazard del team).
 * - counter: s resta in piedi, la manda KO e gli resta almeno metà vita;
 * - wall: s resta in piedi senza mandarla KO né cadere; oppure (raro) s cade, ma g la regge senza mandarla KO;
 * - revenge: s cade, g la manda KO senza farsi toccare (la vita finale è la vita meno le rocce);
 * - check: la batte in uno dei due modi, in tutti gli altri casi;
 * - avoid: cade in tutti e due i modi;
 * - inPlay (solo memberRoles): da solo sarebbe avoid, ma nella giocata la chiude, la ferma o porta il campo.
 */
export type MemberRole = 'counter' | 'wall' | 'revenge' | 'check' | 'avoid' | 'inPlay' | 'chip';
/** Come finisce uno scambio da solo: cade, la manda KO, vita rimasta al membro (0–1), vita tolta alla minaccia coi colpi. */
export interface DuelFacts { dies: boolean; kills: boolean; hp: number; dealt: number }
/** I due scambi del ruolo (s = sotto il colpo, g = gratis), e se il membro è più veloce o ha la priorità. */
export interface RoleFacts { onHit: DuelFacts; free: DuelFacts; faster: boolean; priority: boolean }
export interface MemberRoleRow {
  species: string;
  /** Il posto del membro nel team. */
  slot: number;
  role: MemberRole;
  facts: RoleFacts;
  /** Il passo della giocata in cui il membro compare (undefined se non c'è). */
  step?: BreakStep;
  /** Per 'inPlay' e per chi nella giocata cade: chi è entrato prima di lui nella giocata (vuoto se non c'è). */
  after: string[];
  /** La vita che gli resta entrando gratis contro la minaccia intatta, dopo Regenerator (per chipHelps). */
  freeAfter?: number;
}

/** Sotto questa vita in più per chi viene dopo, il danno di chi cade non conta: poteva cadere chiunque. */
export const CHIP_MIN = 0.05;
/**
 * Chip damage (2026-12-01, utente): il danno di chi cade (`step`) serve a chi viene subito dopo (`next`, che la chiude o
 * la ferma): da solo, entrando gratis contro la minaccia intatta, non ce la farebbe, o ce la fa ma ne esce con almeno
 * CHIP_MIN di vita in meno. `closer`: il ruolo di chi viene dopo. Chi porta il campo non è chip damage.
 */
export function chipHelps(step: BreakStep, next: BreakStep | undefined, closer: MemberRoleRow | undefined): boolean {
  if (step.result !== 'ko' || step.carrier || !next || !closer || (next.result !== 'closes' && next.result !== 'stops')) return false;
  const free = closer.facts.free;
  // Chi viene dopo e la porta giù con Destiny Bond ce la fa anche da solo: il chip serve solo se grazie a lui resta in piedi
  if (free.dies && free.kills) return next.hp > 0;
  if (free.dies || (next.result === 'closes' && !free.kills)) return true;
  return next.hp - (closer.freeAfter ?? free.hp) >= CHIP_MIN;
}
export interface ThreatRoles { species: string; roles: MemberRoleRow[] }

/** L'ordine dei ruoli, dal migliore al peggiore: il primo che vale vince, fra i piani si tiene il peggiore. */
const ROLE_ORDER: Exclude<MemberRole, 'inPlay' | 'chip'>[] = ['counter', 'wall', 'revenge', 'check', 'avoid'];
/** Il ruolo da solo dai due scambi; `rocks`: la vita che il membro perde entrando (Stealth Rock). */
export function roleOf(onHit: DuelFacts, free: DuelFacts, rocks: number): Exclude<MemberRole, 'inPlay' | 'chip'> {
  if (!onHit.dies && onHit.kills && onHit.hp >= 0.5) return 'counter';
  if ((!onHit.dies && !onHit.kills) || (onHit.dies && !free.dies && !free.kills)) return 'wall';
  if (onHit.dies && !free.dies && free.kills && free.hp >= 1 - rocks - 0.01) return 'revenge';
  // Anche chi la porta giù cadendo con lei (Destiny Bond, 2026-12-03)
  if (onHit.kills || free.kills) return 'check';
  return 'avoid';
}
const factsOf = (o: Outcome): DuelFacts => ({ dies: o.dies, kills: o.kills, hp: o.hp, dealt: o.dealt });
const PLAYED: BreakStep['result'][] = ['closes', 'stops', 'sets', 'pivot'];

const roleCache = new Map<string, { threats: ReturnType<typeof metaThreats>; result: ThreatRoles[] }>();
/**
 * Il ruolo di ogni membro contro ogni minaccia, nello stesso ordine di teamBreakthrough(...).rows; null dove la prova è
 * null. Solo per la scheda Meta, mai dentro il voto (ogni membro gioca due scambi per piano contro ogni minaccia). Si
 * tiene per team, come teamCache.
 */
export function memberRoles(team: TeamSet[], data: EngineData): ThreatRoles[] | null {
  const proof = teamBreakthrough(team, data);
  if (!proof) return null;
  const threats = metaThreats(data);
  const slots = team.map((set, slot) => ({ set, slot })).filter(x => !!battleSpecies(x.set));
  const known = slots.map(x => x.set);
  // Anche i posti nella chiave: tolto un membro sconosciuto, gli stessi set conosciuti stanno in altri posti (le sprite delle tessere)
  const key = `${teamKey(known, data)}|${slots.map(x => x.slot).join(',')}`;
  const cached = roleCache.get(key);
  if (cached && cached.threats === threats) return cached.result;
  const { hitOf } = prepareTeam(known, data);
  // Il membro col solo campo suo: lo stesso di breakOf quando nessun compagno ha portato il campo
  const members = known.map(set => memberOf(set, known, [set]));
  const result = threats.map(({ set }, i): ThreatRoles => {
    const threat = threatOf(set);
    const plans = plansOfThreat(threat);
    const source = hitOf(i, set);
    const steps = proof.rows[i].steps;
    const roles = known.map((m, k): MemberRoleRow => {
      // Ditto con Imposter: il ruolo è quello del Ditto trasformato nella minaccia (entra sempre dopo di lei)
      const shape = isImposter(m) ? transformedSet(m, set) : null;
      const member = shape ? transformedMember(memberOf(shape, known, [shape]), members[k], shape.species) : members[k];
      const hit = shape ? transformedHit(set, threat, shape, member, hitRules(data)) : source(k, [m]);
      const pair = pairOf(member, threat, hit?.expected ?? 0, hit?.move ?? '');
      // Il piano della minaccia che dà il ruolo peggiore: s e g vengono dallo stesso piano
      let worst = -1, role: Exclude<MemberRole, 'inPlay' | 'chip'> = 'avoid', onHit: Outcome | null = null, free: Outcome | null = null;
      for (const plan of plans) {
        const setsUp = (plan === 1 || plan === 2) && !!threat.setup;
        const state = freshThreat(1);
        const s = bestExchange(pair, state, true, setsUp, plan, 1).outcome;
        const g = bestExchange(pair, state, false, false, plan, 1).outcome;
        const r = roleOf(factsOf(s), factsOf(g), member.rocks);
        if (ROLE_ORDER.indexOf(r) > worst) { worst = ROLE_ORDER.indexOf(r); role = r; onHit = s; free = g; }
      }
      const species = battleSpecies(m)?.name ?? m.species;
      // Il suo passo nella giocata: l'ultimo in cui la chiude, la ferma o porta il campo, altrimenti l'ultimo
      const mine = steps.filter(st => st.species === species);
      const step = mine.filter(st => PLAYED.includes(st.result)).pop() ?? mine[mine.length - 1];
      const after = step ? [...new Set(steps.slice(0, steps.indexOf(step)).map(st => st.species).filter(name => name !== species))] : [];
      // Nella giocata (2026-11-30, utente): chi la chiude, la ferma o porta il campo non è mai Sconsigliato
      const played = role === 'avoid' && !!step && PLAYED.includes(step.result);
      return {
        species, slot: slots[k].slot, role: played ? 'inPlay' : role, step, after,
        facts: { onHit: factsOf(onHit!), free: factsOf(free!), faster: pair.memberSpeed > pair.threatSpeed, priority: member.priority },
        freeAfter: hpAfter(member, free!),
      };
    });
    // Chip damage: chi da solo è da non mandare, ma nella giocata cade e il suo danno serve a chi viene dopo
    steps.forEach((st, at) => {
      const fell = roles.find(r => r.species === st.species);
      if (fell?.role === 'avoid' && chipHelps(st, steps[at + 1], roles.find(r => r.species === steps[at + 1]?.species))) fell.role = 'chip';
    });
    return { species: set.species, roles };
  });
  if (roleCache.size >= TEAM_LIMIT) roleCache.clear();
  roleCache.set(key, { threats, result });
  return result;
}

/** Le strade contro una minaccia (per i test): come breakAgainst, con le strade dei membri. */
export function routesAgainst(team: TeamSet[], threatSet: TeamSet, hits: IncomingHit[], rules?: ReturnType<typeof hitRules>): { lost: number; steps: BreakStep[]; routes: Map<number, FoundRoute> } {
  const r = breakOf(team, threatSet, k => hits[k], new Map(), -1, { routes: true, rules });
  return { lost: r.lost, steps: r.steps, routes: r.routes! };
}
